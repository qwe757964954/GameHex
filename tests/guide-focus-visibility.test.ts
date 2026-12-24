import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { guideDialogBottom, guideFocusHintText, unionGuideFocusRects } from '../assets/script/app/guide/model/GuidePresentation';
import { HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT } from '../assets/script/core/hex/HexGridLayout';
import { GuideMaskType } from '../assets/script/app/guide/model/GuideStepConfig';

// 执行真实定位方法，隔离引擎渲染；覆盖贴边按钮与滚动视口的裁剪判断。
const VIEW_PATH = 'assets/script/app/guide/ui/GuideDialogView.ts';
const PRESENTER_PATH = 'assets/script/app/guide/ui/GuidePortraitPresenter.ts';
const OVERLAY_PATH = 'assets/script/app/guide/ui/GuideFocusOverlay.ts';
const viewText = readFileSync(VIEW_PATH, 'utf8');
const presenterText = readFileSync(PRESENTER_PATH, 'utf8');
const overlayText = readFileSync(OVERLAY_PATH, 'utf8');
const source = ts.createSourceFile('GuideDialogView.ts', viewText, ts.ScriptTarget.Latest, true);
const view = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView') as ts.ClassDeclaration;
const methodOf = (name: string) =>
    view.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === name)!;
const method = methodOf('placeFocusRing');
const unionMethod = methodOf('unionWithExtras');
const handMethod = methodOf('placeFocusHand');
const blockMethod = methodOf('needsFullScreenBlock');
const viewHelpers = ['usesFocusHole', 'dialogTopY', 'choiceAnchorY', 'hidePortrait']
    .map(methodOf).map(node => node.getText(source)).join(' ');
const hintHelper = source.statements.find(
    node => ts.isFunctionDeclaration(node) && node.name?.text === 'isFocusHintHidden',
)!;

function numberConst(text: string, name: string): number {
    const hit = text.match(new RegExp(`const ${name}\\s*(?::[^=]+)?=\\s*(-?[\\d.]+)`));
    if (!hit) throw new Error(`找不到常量 ${name}`);
    return Number(hit[1]);
}
function stringArrayConst(text: string, name: string): string[] {
    const hit = text.match(new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`));
    if (!hit) throw new Error(`找不到常量 ${name}`);
    return [...hit[1].matchAll(/'([^']*)'/g)].map(match => match[1]);
}

const presenterExports: Record<string, any> = {};
runInNewContext(ts.transpileModule(presenterText, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, {
    exports: presenterExports,
    console,
    require: (path: string) => {
        if (path === 'cc') return { UITransform: class {}, Sprite: { SizeMode: { CUSTOM: 0 } }, instantiate: () => ({}) };
        if (path.endsWith('GuideDialogConfig')) return { getGuidePortraitAsset: () => null, getGuidePortraitSide: () => -1 };
        if (path.endsWith('GuidePresentation')) return { fitGuidePortrait: () => ({ width: 0, height: 0 }), PORTRAIT_BOX_WIDTH_RATIO: 149 / 720 };
        throw new Error(`Unexpected presenter import: ${path}`);
    },
});
const RealGuidePortraitPresenter = presenterExports.GuidePortraitPresenter as new (nodes: Record<string, unknown>) => Record<string, any>;

const overlayExports: Record<string, any> = {};
runInNewContext(ts.transpileModule(overlayText, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, {
    exports: overlayExports,
    console,
    require: (path: string) => {
        if (path === 'cc') return { Button: { Transition: { NONE: 0 }, EventType: { CLICK: 'click' } }, Graphics: class {}, instantiate: () => ({}), Node: class {}, Sprite: class {}, UIOpacity: class {}, UITransform: class {}, Widget: class {} };
        if (path.endsWith('GuidePresentation')) return { maskRectsAroundHoles: () => [] };
        if (path.endsWith('GuideStepConfig')) return { GuideMaskType };
        throw new Error(`Unexpected overlay import: ${path}`);
    },
});
const RealGuideFocusOverlay = overlayExports.GuideFocusOverlay as new (host: Record<string, unknown>) => Record<string, any>;

const exports: { Cls?: { prototype: object } } = {};
runInNewContext(ts.transpileModule(
    `${hintHelper.getText(source)}\nexports.Cls = class { ${method.getText(source)} ${unionMethod.getText(source)} ${handMethod.getText(source)} ${blockMethod.getText(source)} ${viewHelpers} };`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, {
    exports, HEX_GRID_CONTENT_LIFT: 0, GuideMaskType, guideDialogBottom, unionGuideFocusRects,
    UITransform: class {},
    HINT_ABOVE_FOCUS: numberConst(viewText, 'HINT_ABOVE_FOCUS'),
    HINT_HIDDEN_PREFIXES: stringArrayConst(viewText, 'HINT_HIDDEN_PREFIXES'),
    NO_FOCUS_RECTS: [],
});

/**
 * 把一个桩宿主包成「沙箱类的实例」。
 *
 * 真实组件是**同一个实例逐帧跑**，状态（`narrationPending` / `focusShapeDrawn` / `focusWidth`…）
 * 要跨帧留着 —— 每帧重建等于每帧都是首帧，「放过了就不再放」「值没变不重画」这类守卫就测不出来。
 *
 * 用 Proxy 而不是 `Object.assign` 拷贝：用例中途改 `host.xxx`（`canAdvance` / `focusTransform.width`
 * …）要和视图里读到的**是同一个值**，视图写回的标量也要能从 `host` 读回来。
 * 宿主没有的键回落到原型（`placeFocusRing` / `unionWithExtras` / `drawFocusShape` / `needsFullScreenBlock`）。
 */
function viewOf(host: object): { placeFocusRing(): void } {
    const base = Object.create(exports.Cls!.prototype) as object;
    return new Proxy(base, {
        get: (target, prop) => (Object.prototype.hasOwnProperty.call(host, prop)
            ? (host as Record<string | symbol, unknown>)[prop] : Reflect.get(target, prop)),
        set: (target, prop, value) => (Object.prototype.hasOwnProperty.call(host, prop)
            ? ((host as Record<string | symbol, unknown>)[prop] = value, true) : Reflect.set(target, prop, value)),
    }) as { placeFocusRing(): void };
}

function fixture(x: number, y: number) {
    const point = () => ({ x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { Object.assign(this, { x, y, z }); } });
    // `placeFocusRing` 现在会先比较再写（每帧不重复标脏），所以桩节点要有 `position`。
    // `setPosition` 真写值：第 25 条的「立绘换边」靠它验（换了哪一侧）。
    const node = () => ({
        active: false, position: { x: 0, y: 0, z: 0, equals: () => false },
        setPosition(x: number | { x: number; y: number }, y?: number) {
            const point = typeof x === 'object' && x ? { x: x.x, y: x.y } : { x, y };
            this.position = { x: point.x, y: point.y as number, z: 0, equals: () => false };
        },
        setScale() {},
    });
    const transform = { width: 100, height: 152, anchorX: 0.5, anchorY: 0.5,
        convertToWorldSpaceAR: (p: { x: number; y: number }, out: object) => Object.assign(out, { x: p.x + x, y: p.y + y }) };
    const masks: number[][] = [];
    // 立绘宿主桩：所有立绘方法共用这一个节点（`portraitNode` / `portraitSprite.node`）。
    const portraitHost = node();
    const hostTransform = { width: 720, height: 1560, convertToNodeSpaceAR: (p: object, out: object) => Object.assign(out, p) };
    const dialogTransform = { width: 660, height: 184 };
    const dialogWidget = { bottom: 168 };
    const portraitSprite = { spriteFrame: {} as unknown, node: portraitHost, enabled: true };
    const focusGraphics = { clear() {}, stroke() {}, moveTo() {}, lineTo() {}, close() {}, roundRect() {} };
    const focusRing = node();
    const focusHand = node();
    const mapHint = node();
    const focusMasks = [node(), node(), node(), node()];
    const presenterNodes = {
        portraitNode: portraitHost,
        portraitSprite,
        portraitTransform: { setContentSize() {} },
        hostTransform,
        dialogTransform,
        dialogWidget,
        namePlateTransform: null as null | { height: number; anchorY: number; node: { position: { x: number; y: number } } },
        nameLabelNode: node(),
        portraitHeight: 233,
    };
    const portraitPresenter = new RealGuidePortraitPresenter(presenterNodes);
    const focusOverlay = new RealGuideFocusOverlay({
        owner: {},
        rootNode: node(),
        hostTransform,
        portraitNode: portraitHost,
        focusRing,
        focusHand,
        mapHint,
        focusGraphics,
        focusMasks,
        focusMaskSprites: [],
        maskButtons: [],
        maskTransforms: [],
        onHoleTap() {},
        onMaskSwallow() {},
    });
    focusOverlay.layoutSingleHoleMasks = (mx: number, my: number, mw: number, mh: number) => {
        masks.push([mx, my, mw, mh]);
    };
    focusOverlay.syncHoleCatchers = () => {};
    focusOverlay.syncExtraHoleRings = () => {};
    focusOverlay.isPopupFocusNode = () => false;
    focusOverlay.syncIndicatorLayerOrder = () => {};

    const host = {
        focusTarget: { shape: 'rect', node: { isValid: true, activeInHierarchy: true } }, focusTransform: transform,
        hostTransform,
        focusWidth: 108, focusHeight: 160, focusBaseWidth: 108, focusBaseHeight: 160,
        focusClips: [] as object[], focusKey: 'Main/CardEntry',
        focusExtra: [] as object[], focusHoleNodes: [] as object[], extraWorld: point(), extraCornerWorld: point(), extraCornerLocal: point(),
        focusGraphics,
        focusShapeHex: false,
        focusCorner: point(), focusWorld: point(), focusLocal: point(), focusEdgeWorld: point(), clipCenter: point(), clipCorner: point(),
        focusHandLocal: point(), focusHandNode: null as null | object, focusHandHidden: false,
        focusRingHidden: false, ringOpacity: { opacity: 255 },
        hintDismissed: false,
        lastFocusDirty: true, lastFocusVisible: false, lastFocusX: Number.NaN, lastFocusY: Number.NaN,
        lastFocusHalfW: -1, lastFocusHalfH: -1, lastHostW: -1, lastHostH: -1, lastDialogClosed: false, lastHintDismissed: false,
        focusRing, focusHand, mapHint, dimNode: node(), dialogBox: node(), blockerNode: node(),
        hintTextVisible: true,
        portraitNode: portraitHost,
        portraitSprite,
        portraitPresenter,
        focusOverlay,
        focusMasks, hintTransform: { width: 250 }, dialogTransform,
        dialogWidget, defaultDialogBottom: 168, beats: [{}], currentMaskType: GuideMaskType.Full,
        canAdvance: false, dialogClosed: false,
        narrationPending: false, narrationLines: [] as number[],
        playLine(index: number) { host.narrationLines.push(index); },
        get portraitShown(): boolean { return portraitPresenter.shown; },
        set portraitShown(value: boolean) { portraitPresenter.shown = value; },
        get portraitSuppressed(): boolean { return portraitPresenter.suppressed; },
        set portraitSuppressed(value: boolean) { portraitPresenter.suppressed = value; },
        get portraitSide(): 1 | -1 { return portraitPresenter.side; },
        set portraitSide(value: 1 | -1) { portraitPresenter.side = value; },
        get portraitHomeSide(): 1 | -1 { return portraitPresenter.homeSide; },
        set portraitHomeSide(value: 1 | -1) { portraitPresenter.homeSide = value; },
        get portraitDisplayWidth(): number { return portraitPresenter.displayWidth; },
        set portraitDisplayWidth(value: number) { portraitPresenter.displayWidth = value; },
        get portraitDisplayHeight(): number { return portraitPresenter.displayHeight; },
        set portraitDisplayHeight(value: number) { portraitPresenter.displayHeight = value; },
        get namePlateTransform() { return presenterNodes.namePlateTransform; },
        set namePlateTransform(value) { presenterNodes.namePlateTransform = value; },
        layoutBlocker() {},
    };
    const view = viewOf(host);
    return { host, masks, place: () => { view.placeFocusRing(); },
        layout: () => { portraitPresenter.placePortrait(); },
        choiceAnchor: () => (view as unknown as { choiceAnchorY(): number }).choiceAnchorY(),
        sync: (visible: boolean, halfWidth: number, halfHeight: number) => {
            const usesHole = host.currentMaskType === GuideMaskType.Hole
                || host.currentMaskType === GuideMaskType.HoleThrough
                || host.currentMaskType === GuideMaskType.HoleLock;
            portraitPresenter.syncPortraitSuppression(visible, usesHole, host.focusLocal.x, host.focusLocal.y, halfWidth, halfHeight);
        } };
}

test('底栏卡牌入口贴屏幕底边时，装饰留白不得隐藏高亮和手指', () => {
    const f = fixture(-200, -704);
    f.place();
    assert.equal(f.host.focusRing.active, true);
    assert.equal(f.host.focusHand.active, true);
    assert.equal(f.host.dimNode.active, false);
    assert.ok(f.host.focusMasks.every(node => node.active));
    assert.equal(f.host.dialogWidget.bottom, 392, '底栏入口的手指与提示条上方留出对话位置');
    f.host.focusTarget.node.activeInHierarchy = false;
    f.place();
    assert.equal(f.host.dialogWidget.bottom, 168, '焦点失活后恢复预制体留白');
});

test('横向贴边也可高亮，真实控件离屏或失活仍隐藏', () => {
    const f = fixture(310, 0);
    f.place();
    assert.equal(f.host.focusRing.active, true);
    f.host.focusTransform.width = 102;
    f.place();
    assert.equal(f.host.focusRing.active, false);
    f.host.focusTransform.width = 100;
    f.host.focusTarget.node.activeInHierarchy = false;
    f.place();
    assert.equal(f.host.focusHand.active, false);
});

test('弱引导点击后（hintDismissed）：同一步重画不再画回光圈 / 手指，复位后照常显示', () => {
    const f = fixture(0, 0);
    f.host.currentMaskType = GuideMaskType.None;
    f.place();
    assert.equal(f.host.focusRing.active, true);
    assert.equal(f.host.focusHand.active, true);
    f.host.hintDismissed = true;
    f.place();
    assert.equal(f.host.focusRing.active, false, '点击收起后同一步重画（面板开关 / 云层过渡）不许把光圈画回来');
    assert.equal(f.host.focusHand.active, false, '手指同样保持收起');
    f.host.hintDismissed = false;
    f.place();
    assert.equal(f.host.focusRing.active, true, '复位（换步）后照常提示');
    assert.equal(f.host.focusHand.active, true);
});

test('点击即隐按步号保持：hide 清空 stepId 后重画同一步仍收起，换到别的步才复位', () => {
    const renderText = methodOf('render').getText(source);
    const hideText = methodOf('hide').getText(source);
    assert.match(renderText, /const keepDismissed = !!state\.stepId && state\.stepId === this\.hintDismissedStepId;/,
        '换步判据要认「是不是刚点过的那一步」');
    assert.match(renderText, /this\.hintDismissed = keepDismissed;/, '同一步 hide 后回来保持收起');
    assert.doesNotMatch(hideText, /this\.hintDismissedStepId\s*=\s*''/,
        'hide() 不许清掉已点击的步号（弹窗 / 云层让位回来同一步还要收起）');
    assert.match(renderText, /this\.hintDismissedStepId = '';/,
        '整段引导结束 / 换到别的步时作废步号');
});

test('多孔步：手指落在点名的那一块（要点的按钮），不是主孔中心', () => {
    const f = fixture(0, 0);
    // 主孔在 (0,0)（奖励栏），按钮在宿主本地 (0,-260)、300×90（升级宝箱）。
    // 用户 12-09 第 1 条：手指该指按钮，否则看着像让玩家点奖励图标。
    const handTransform = { width: 300, height: 90, anchorX: 0.5, anchorY: 0.5,
        convertToWorldSpaceAR: (p: { x: number; y: number }, out: object) =>
            Object.assign(out, { x: p.x, y: p.y - 260 }) };
    const handNode = { isValid: true, activeInHierarchy: true, getComponent: () => handTransform };
    f.host.focusHandNode = handNode;
    f.place();
    assert.equal(f.host.focusHand.active, true, '光圈与手指照旧只按主孔判可见');
    assert.equal(f.host.focusHandLocal.y, -260, '手指必须落在按钮中心');
    // 按钮收起 / 面板销毁 ⇒ 退回主孔中心，不能留在上一帧的按钮上。
    handNode.activeInHierarchy = false;
    f.place();
    assert.equal(f.host.focusHandLocal.y, 0, '目标失活时手指退回光圈中心');
});

test('救援宝箱手指上抬量（handOffsetY）：落格心与点名按钮都叠加，默认不抬', () => {
    // 用户 2026-12-18：巡逻宝箱 1001 头顶的讲话气泡被手指盖住 ⇒ 焦点目标带 handOffsetY=50 上抬。
    const f = fixture(0, 0);
    f.place();
    assert.equal(f.host.focusHandLocal.y, 0, '不带 handOffsetY 的焦点照旧落格心（其它步不受影响）');
    f.host.focusTarget = { shape: 'rect', node: { isValid: true, activeInHierarchy: true }, handOffsetY: 50 };
    f.place();
    assert.equal(f.host.focusHandLocal.y, 50, '默认落格心时叠加 handOffsetY（+y 为屏幕上移）');
    assert.equal(f.host.focusHandLocal.x, 0, '只抬纵向，横向不动');
    const handTransform = { width: 300, height: 90, anchorX: 0.5, anchorY: 0.5,
        convertToWorldSpaceAR: (p: { x: number; y: number }, out: object) =>
            Object.assign(out, { x: p.x, y: p.y - 260 }) };
    f.host.focusHandNode = { isValid: true, activeInHierarchy: true, getComponent: () => handTransform };
    f.place();
    assert.equal(f.host.focusHandLocal.y, -210, '点名具体按钮时同样叠加在上抬后的落点上');
});

test('巡逻宝箱（hideRing）：橙色描边透明、手指照旧；呼吸动画每帧也保持透明', () => {
    // 用户 2026-12-21：新手引导点巡逻宝箱不需要橙色描边地块提示 UI，只留手指点击。
    const f = fixture(0, 0);
    f.host.focusRingHidden = true;
    f.place();
    assert.equal(f.host.focusRing.active, true, '环节点仍占位（点击区收缩 / 焦点可见性照旧按它判）');
    assert.equal(f.host.ringOpacity.opacity, 0, 'hideRing：橙色描边整体透明');
    assert.equal(f.host.focusHand.active, true, '手指照旧显示');
    assert.match(viewText, /const alpha = this\.focusRingHidden \? 0 : Math\.round\(RING_ALPHA_MAX \* motion\.ringAlpha\);/,
        '呼吸动画每帧写回透明度，隐藏态也要恒为 0');
    // 其它焦点（hideRing=false）透明度和以前一样由呼吸动画驱动。
    f.host.focusRingHidden = false;
    f.host.ringOpacity.opacity = 255;
    f.place();
    assert.equal(f.host.ringOpacity.opacity, 255, '未隐藏的焦点不在 placeFocusRing 里改透明度');
});

test('纯展示区（hideHand）：光圈照留，手指不出', () => {
    // 用户 2026-12-09 第 4 条：巡逻宝箱「但守箱的怪物也会更强」高亮的是守护怪三格，
    // 点开只有属性浮层 ⇒ 手指杵在中间那只怪上像让玩家去点它。
    const f = fixture(0, -195);
    f.host.focusHandHidden = true;
    f.place();
    assert.equal(f.host.focusRing.active, true, '光圈要照旧标出「看这块」');
    assert.equal(f.host.focusHand.active, false, '没有可点的东西就不许伸手指');
    f.host.focusHandHidden = false;
    f.place();
    assert.equal(f.host.focusHand.active, true, '换回有交互的锚点要恢复手指');
});

test('卡牌贴滚动视口边缘时忽略装饰留白，真实内容被裁剪时仍隐藏', () => {
    const f = fixture(0, -124);
    f.host.focusClips.push({ width: 300, height: 400, anchorX: 0.5, anchorY: 0.5,
        convertToNodeSpaceAR: (p: object, out: object) => Object.assign(out, p) });
    f.place();
    assert.equal(f.host.focusRing.active, true);
    f.host.focusTransform.height = 154;
    f.place();
    assert.equal(f.host.focusRing.active, false);
});

test('结算步（BattleResult/*）只留光圈与手指，不给气泡文案', () => {
    const f = fixture(0, -300);
    f.host.focusKey = 'Main/CardEntry';
    f.place();
    assert.equal(f.host.mapHint.active, true, '有专用文案的步照常弹气泡');
    f.host.focusKey = 'BattleResult/BtnOk';
    f.place();
    assert.equal(f.host.mapHint.active, false, '结算那颗确定不弹气泡（台词语义已经说明）');
    assert.equal(f.host.focusRing.active, true, '光圈和手指仍要指出点哪');
    assert.equal(f.host.focusHand.active, true);
});

// 用户 2026-12-07：泛指的「点击高亮区域」删掉 —— 手指已经按在目标上，气泡只挡视线。
test('没有专用文案的步不弹气泡，光圈与手指照留', () => {
    const f = fixture(0, -300);
    f.host.hintTextVisible = false;
    f.place();
    assert.equal(f.host.mapHint.active, false, '文案为空就不出气泡');
    assert.equal(f.host.focusRing.active, true, '高亮照旧');
    assert.equal(f.host.focusHand.active, true, '手指照旧');
});

// 第 24 条：`Map/Level_*` 的步要「等手指落到关卡地块上再开口」，否则台词先于光圈出现，
// 玩家读到「点击关卡」却看不出该点哪一格（现场：光圈跑到隔壁价格格、甚至压根没画）。
test('关卡步等光圈：焦点没解析出来时不开对话条、不放第一句，解析出来那一帧才开口', () => {
    const f = fixture(310, 0);
    f.host.focusKey = 'Map/Level_10001';
    f.host.narrationPending = true;
    f.host.canAdvance = false;
    // 横向离屏 ⇒ 光圈不可见。
    f.host.focusTransform.width = 102;
    f.place();
    assert.equal(f.host.focusRing.active, false);
    assert.equal(f.host.dialogBox.active, false, '光圈没到就不许亮对话条（否则台词比手指早）');
    assert.deepEqual(f.host.narrationLines, [], '一句都不许放');

    // 地块进入可解析状态 ⇒ 同一帧放第一句，并清掉待播标记（不会重复放）。
    f.host.focusTransform.width = 100;
    f.place();
    assert.equal(f.host.focusRing.active, true);
    assert.deepEqual(f.host.narrationLines, [0]);
    assert.equal(f.host.narrationPending, false, '放出去之后待播标记要清掉');
    assert.equal(f.host.dialogBox.active, true, '光圈到位后对话条跟着亮');
    f.place();
    assert.deepEqual(f.host.narrationLines, [0], '已经放过了就不再放第二遍');
});

test('焦点没就绪时「点对话条推进」的步铺满屏；等世界动作的步只守对话条、绝不铺满（否则宝箱点不动）', () => {
    const f = fixture(310, 0);
    // 横向离屏 ⇒ 没有孔。
    f.host.focusTransform.width = 102;
    f.host.dialogClosed = false;
    f.host.canAdvance = true;
    f.place();
    assert.equal(f.host.focusRing.active, false);
    assert.equal(f.host.blockerNode.active, true, '台词步没有孔也要挡：孔外点哪都算点对话条');
    assert.equal(f.host.dimNode.active, true);

    // 2-1/2-2 这类等的是「点地块 / 点宝箱」，铺满屏等于把玩家唯一能点的目标锁在外面。
    f.host.canAdvance = false;
    f.place();
    assert.equal(f.host.dimNode.active, false, '不压暗、不铺满屏，否则点屏幕任意地方都无反馈');
    // 但对话条自己那一块仍要能点：第 19 条现场（5-2 焦点解析不出来）就是这里空着，
    // 点它没反应、8s 超时推到末句也收不掉 —— 尺寸由 `layoutBlocker` 收缩到对话条。
    assert.equal(f.host.blockerNode.active, true, '对话条那一块必须留点击区，否则是死区');
});

test('断点恢复的 click 步（对话已收起且可推进）：整屏点击区仍亮，不能只剩空壳', () => {
    const f = fixture(310, 0);
    f.host.focusTransform.width = 102;
    f.host.canAdvance = true;
    f.host.dialogClosed = true;
    f.place();
    assert.equal(f.host.focusRing.active, false);
    assert.equal(f.host.blockerNode.active, true, '恢复的 click 步必须重新铺满点击区');
    assert.equal(f.host.dimNode.active, true);
});

// 第 25 条：`hole` 步不再「一律藏立绘」。5-3（升级按钮）的孔在右下、立绘在对话框上方靠右，
// 旧口径下「升级卡牌」整段的 NPC 形象都没了（用户截图：立绘位置空着，只剩气泡和手指）。
// 新口径三级让位：默认侧（左，2026-12-07 起）站得下 → 挡住就换右侧 → 两侧都挡才收起来。
test('hole 步的立绘三级让位：站左侧 → 换右侧 → 两侧都挡才收', () => {
    // 对话框宽 660、立绘宽 108 ⇒ 贴边 x = ±(330 − 54) = ±276；
    // 脚点 y = −468、高 160 ⇒ 立绘占 y ∈ [−468, −308]。
    // 这里直接驱动「避让决策」，绕开 `placeFocusRing` 里「对话框为焦点让位」那一层 ——
    // 否则焦点一挪，对话框连带立绘一起被抬走，永远造不出「挡」。
    const f = fixture(0, -400);
    f.host.currentMaskType = 'hole';
    f.host.portraitShown = true;
    f.host.portraitDisplayWidth = 108;
    f.host.portraitDisplayHeight = 160;
    f.host.portraitNode.active = true;   // 已由 `applyPortrait` 点亮
    f.layout();                          // `applyPortrait` 会顺手摆一次位置，这里手动补上

    // ① 孔在屏幕中间、立绘在左侧 ⇒ 不挡，站左侧（2026-12-07 起的默认位置）。
    f.host.focusLocal.x = 0;
    f.host.focusLocal.y = -400;
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, true, '不挡孔就不许藏 —— 旧口径按 maskType 一刀切会白丢立绘');
    assert.equal(f.host.portraitNode.position.x, -276, '默认站左侧');

    // ② 孔挪到左边（底栏 / 左侧卡牌那几步）⇒ 换到右侧，**仍然露脸**。
    f.host.focusLocal.x = -276;
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, true, '换边能站下就不许收');
    assert.equal(f.host.portraitNode.position.x, 276, '让到孔的右侧');

    // ③ 立绘宽到两侧都压住孔（660 宽的卡牌详情那种）⇒ 只好收起来，这时它真的没有落脚处。
    f.host.portraitDisplayWidth = 440;
    f.host.focusLocal.x = 0;
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, false, '两侧都挡才收');

    // ④ `full` / `none` 步不参与判定：暗层已经把世界压住（`none` 连暗层都没有），立绘站着是设计要的。
    f.host.currentMaskType = 'full';
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, true);
    assert.equal(f.host.portraitSide, -1, '不参与判定时回到默认左侧（宽度还是上一轮的 440）');
});

test('冒险家固有右侧站位：孔占右边时临时让到左侧，回 full 步回右侧', () => {
    const f = fixture(0, -400);
    f.host.currentMaskType = 'hole';
    f.host.portraitShown = true;
    f.host.portraitDisplayWidth = 108;
    f.host.portraitDisplayHeight = 160;
    f.host.portraitNode.active = true;
    f.host.portraitHomeSide = 1;
    f.host.portraitSide = 1;
    f.layout();

    // 孔在左侧（不挡右侧立绘）⇒ 冒险家站固有右侧。
    f.host.focusLocal.x = -276;
    f.host.focusLocal.y = -400;
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, true);
    assert.equal(f.host.portraitNode.position.x, 276, '冒险家默认站右侧');

    // 孔挪到右侧 ⇒ 临时让到左侧，仍然露脸。
    f.host.focusLocal.x = 276;
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.active, true);
    assert.equal(f.host.portraitNode.position.x, -276, '右侧被孔占了就换到左侧');

    // 回到 full 步 ⇒ 回说话人固有右侧，而不是整套默认的左侧。
    f.host.currentMaskType = 'full';
    f.sync(true, 54, 80);
    assert.equal(f.host.portraitNode.position.x, 276, '不参与判定时回冒险家固有右侧');
    assert.equal(f.host.portraitSide, 1);
});

// 用户 2026-12-07：选项按钮不许压住说话人名字。名字底板（`DialogBox/NamePlate`）在 prefab 里
// y=97、高 54、锚点 0.5 ⇒ 比对话条框体上沿高出 32px，按钮立足线要算上这一截。
test('选项按钮立足线：名字底板凸出多少就抬多少，没有底板退回框体上沿', () => {
    const f = fixture(0, -400);
    const dialogTop = -1560 / 2 + 168 + 184;   // = -428
    assert.equal(f.choiceAnchor(), dialogTop, '没有名字底板时按框体上沿');
    f.host.namePlateTransform = { height: 54, anchorY: 0.5, node: { position: { x: -170, y: 97 } } };
    // 97 + 54 × 0.5 − 184 / 2 = 32 ⇒ 立足线抬到框体上沿之上 32px。
    assert.equal(f.choiceAnchor(), dialogTop + 32, '最下那颗按钮底边落在名字底板之上');
    // 底板比框体还低（异常摆放）时不往下拉按钮 —— 只取「高者」。
    f.host.namePlateTransform = { height: 54, anchorY: 0.5, node: { position: { x: -170, y: -40 } } };
    assert.equal(f.choiceAnchor(), dialogTop, '底板没凸出就按框体上沿，不许把按钮压进对话条');
});

const overlaySource = ts.createSourceFile('GuideFocusOverlay.ts', overlayText, ts.ScriptTarget.Latest, true);
const overlayClass = overlaySource.statements.find(
    node => ts.isClassDeclaration(node) && node.name?.text === 'GuideFocusOverlay',
) as ts.ClassDeclaration;
const maskMethod = overlayClass.members.find(
    node => ts.isMethodDeclaration(node) && node.name.getText(overlaySource) === 'placeMask',
)!;
const maskExports: { place?: (this: object, index: number, x: number, y: number, width: number, height: number) => void } = {};
runInNewContext(ts.transpileModule(`exports.place = class { ${maskMethod.getText(overlaySource)} }.prototype.placeMask;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, { exports: maskExports });

function maskFixture() {
    let posWrites = 0, sizeWrites = 0;
    const node = {
        position: { x: 100, y: 200 },
        setPosition(x: number, y: number) { posWrites++; this.position = { x, y }; },
    };
    const size = {
        width: 300, height: 400,
        setContentSize(width: number, height: number) {
            if (width === this.width && height === this.height) return;
            sizeWrites++;
            this.width = width;
            this.height = height;
        },
    };
    const host = { host: { focusMasks: [node], maskTransforms: [size] } };
    return { host, place: (x: number, y: number, w: number, h: number) => maskExports.place!.call(host, 0, x, y, w, h),
        writes: () => ({ posWrites, sizeWrites }) };
}

test('关卡焦点把编号气泡一起圈进来：孔向上长，四块遮罩跟着长', () => {
    // 地块：焦点盒 108×160（中心落在 (0,0)）⇒ 孔 y ∈ [-80, 80]。
    // 气泡：94×45、中心抬到 (0,130) ⇒ 并集 y ∈ [-80, 152.5]。
    const bubble = {
        isValid: true, activeInHierarchy: true,
        getComponent: () => ({
            width: 94, height: 45, anchorX: 0.5, anchorY: 0.5,
            convertToWorldSpaceAR: (p: { x: number; y: number }, out: object) =>
                Object.assign(out, { x: p.x, y: p.y + 130 }),
        }),
    };
    const withBubble = fixture(0, 0);
    withBubble.host.focusExtra.push(bubble);
    withBubble.place();
    const [cx, cy, halfW, halfH] = withBubble.masks.at(-1)!;
    assert.equal(cx, 0);
    assert.equal(cy, 36.25, '并集中心被气泡抬上去');
    assert.equal(halfW, 54, '宽度还是地块的（气泡没超出）');
    assert.equal(halfH, 116.25, '高度吃到气泡上沿 152.5');

    // 没有附加节点 ⇒ 老口径一格不动（回归守卫）。
    const plain = fixture(0, 0);
    plain.place();
    assert.deepEqual(plain.masks.at(-1), [0, 0, 54, 80]);

    // 气泡没显示（例如这一格还没解锁 / 被隐藏）⇒ 退化成只圈地块。
    const hidden = fixture(0, 0);
    hidden.host.focusExtra.push({ ...bubble, activeInHierarchy: false });
    hidden.place();
    assert.deepEqual(hidden.masks.at(-1), [0, 0, 54, 80]);
});

test('焦点静止时遮罩不再逐帧重设尺寸/位置，只有真变化才写节点', () => {
    const f = maskFixture();
    f.place(100, 200, 300, 400);
    assert.deepEqual(f.writes(), { posWrites: 0, sizeWrites: 0 }, '与当前值一致时不得写节点');
    f.place(100, 200, 300, 400);
    assert.deepEqual(f.writes(), { posWrites: 0, sizeWrites: 0 }, '连帧重复调用同样不写');
    f.place(110, 200, 300, 400);
    assert.deepEqual(f.writes(), { posWrites: 1, sizeWrites: 0 }, '只有位置变了才写位置');
    f.place(110, 200, 320, 400);
    assert.deepEqual(f.writes(), { posWrites: 1, sizeWrites: 1 }, '只有尺寸变了才写尺寸');
    // 负尺寸夹成 0。
    f.place(110, 200, -5, 400);
    assert.deepEqual(f.writes(), { posWrites: 1, sizeWrites: 2 });
});

/**
 * 第 27 条现场（用户 2026-11-18）：6-1 弱引导把对话条点掉之后，豌豆游侠还杵在右下角 ——
 * 「已经没有相关的对话了，这个角色怎么突然出现」。
 *
 * 收对话条的口子不止一处（点哪都收 / 空台词 / 等光圈 / 战斗焦点 / 被全屏弹窗顶掉），
 * 逐个补 `hidePortrait()` 迟早漏一处。判据收到一处：**对话条不显示 ⇒ 立绘不显示**，
 * 由 `placeFocusRing` 逐帧兜底（节点 `active` 才是最终结果）。
 */
test('对话条一关，立绘跟着收：不许留一个没有台词的「光杆角色」', () => {
    const f = fixture(0, 0);
    // 这一句有立绘且正站着（骨骼立绘 `豌豆游侠` 的宿主就是 `portraitNode`）。
    f.host.portraitShown = true;
    f.host.portraitDisplayWidth = 120;
    f.host.portraitDisplayHeight = 200;
    f.host.portraitNode.active = true;
    // 对话条已经收掉（`dismissDialog` 把 `dialogClosed` 置真之后的状态）。
    f.host.dialogClosed = true;
    f.place();
    assert.equal(f.host.dialogBox.active, false);
    assert.equal(f.host.portraitNode.active, false, '对话条收掉后立绘必须一起收');
    assert.equal(f.host.portraitShown, false, '标记也要清：否则下一帧的遮挡判定会把它重新点亮');
});

test('对话条还在时不动立绘（别把「让位」逻辑的输入改没了）', () => {
    const f = fixture(0, 0);
    f.host.portraitShown = true;
    f.host.portraitDisplayWidth = 120;
    f.host.portraitDisplayHeight = 200;
    f.host.portraitNode.active = true;
    f.place();
    assert.equal(f.host.dialogBox.active, true, '台词还在播 ⇒ 对话条亮着');
    assert.equal(f.host.portraitNode.active, true, '立绘照站（挡不挡孔交给避让判定）');
});

/**
 * 7-1（用户 2026-11-19）：主线任务入口在底栏，尺寸 111×79。
 *
 * 三件事必须同时成立，缺一个玩家就看不到「点这里」：
 * ① 圈和手指真的画出来（入口贴底、靠右，不能因为边界判定被当成「离屏」）；
 * ② 四块遮罩拼出来的孔正好罩住入口，**孔内不许有任何压暗**（不然手指和图标都被盖住）；
 * ③ 全屏 `Dim` 让位（有孔时它是关的，否则孔也白挖）。
 */
test('7-1 主线任务入口挖孔高亮：圈与手指可见，孔内没有任何遮罩覆盖', () => {
    const f = fixture(267.5, -86.5);
    f.host.hostTransform.height = 1280;
    // 真实入口尺寸 111×79（`MainTaskEntry.prefab` 根节点）；`resolveFocus` 会按它算出
    // `focusWidth = 控件 + 8` 的留白口径，这里直接摆好同口径的四个字段。
    f.host.focusTransform.width = 111;
    f.host.focusTransform.height = 79;
    f.host.focusWidth = 119;
    f.host.focusHeight = 87;
    f.host.focusBaseWidth = 119;
    f.host.focusBaseHeight = 87;
    f.masks.length = 0;
    f.place();
    assert.equal(f.host.focusRing.active, true, '入口在右下贴底，圈必须画出来');
    assert.equal(f.host.focusHand.active, true, '手指跟着圈走');
    assert.equal(f.host.dimNode.active, false, '有孔时全屏暗层必须让位');
    assert.ok(f.host.focusMasks.every(node => node.active), '四块遮罩都亮着（孔外的压暗靠它们）');

    // 孔 = 焦点中心 ± (宽+8)/2、(高+8)/2（`resolveFocus` 的留白口径）；
    // 四块遮罩由 `layoutFocusMasks` 按同一个孔拼出来（孔外才算遮罩），这里钉住孔本身。
    assert.deepEqual(f.masks.at(-1), [267.5, -86.5, (111 + 8) / 2, (79 + 8) / 2],
        '孔必须正好罩住入口（含 8px 留白），圈和手指才落在图标上');
    // 入口若解析成「贴左」布局（Widget 位组合不同），同样要能高亮，不能判成离屏。
    const left = fixture(-304.5, -86.5);
    left.host.hostTransform.height = 1280;
    left.host.focusTransform.width = 111;
    left.host.focusTransform.height = 79;
    left.host.focusWidth = 119;
    left.host.focusHeight = 87;
    left.host.focusBaseWidth = 119;
    left.host.focusBaseHeight = 87;
    left.place();
    assert.equal(left.host.focusRing.active, true, '贴左的入口也要画圈（边界判定别把它当离屏）');
});

test('气泡文案跟着焦点目标走：救援宝箱回退到 1-1 关卡格时改说「点击关卡」', () => {
    // `resolveFocus` 是类字段箭头函数（`private readonly resolveFocus = (): void => {...}`），
    // 不是原型方法；把它的初始化表达式抠出来在沙箱里执行真实逻辑。
    const prop = view.members.find(node => ts.isPropertyDeclaration(node)
        && node.name.getText(source) === 'resolveFocus') as ts.PropertyDeclaration | undefined;
    assert.ok(prop?.initializer, 'GuideDialogView 里找不到 resolveFocus');
    const exports: { create?: () => Record<string, unknown> & { resolveFocus: () => void } } = {};
    // 箭头函数不认 `call` 的 this ⇒ 放进类实例的字段里，`this` 才绑到宿主上。
    runInNewContext(ts.transpileModule(`exports.create = () => new (class { resolveFocus = ${prop.initializer.getText(source)}; })();`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText, {
        exports,
        UITransform: class {},
        Mask: class {},
        HEX_GRID_FACE_WIDTH,
        HEX_GRID_FACE_HEIGHT,
        NO_FOCUS_HOLES: [],
        NO_FOCUS_EXTRA: [],
        guideFocusHintText,
    });
    const spawn = (focusKey: string, levelFallback?: boolean, hideRing?: boolean) => Object.assign(exports.create!(), {
        focusKey,
        focusRequireAction: 'click',
        focusProvider: () => ({
            node: { isValid: true, activeInHierarchy: true, getComponent: () => null },
            shape: 'hex',
            levelFallback,
            hideRing,
        }),
        focusTarget: null,
        focusTransform: null,
        focusExtra: [],
        focusHoleNodes: [],
        focusHandNode: null,
        focusHandHidden: false,
        focusRingHidden: false,
        focusClips: [],
        focusWidth: 0,
        focusHeight: 0,
        focusBaseWidth: 0,
        focusBaseHeight: 0,
        focusShapeHex: false,
        focusHintText: { string: '' },
        hintTextVisible: false,
        rings: 0,
        placeFocusRing() { this.rings += 1; },
    }) as { resolveFocus: () => void; focusHintText: { string: string }; hintTextVisible: boolean; focusRingHidden: boolean; rings: number };
    // 用户 2026-12-15：1-1 未通过 → 6-1 的救援宝箱回退指到 1-1 关卡格，气泡还写「点击打开宝箱」。
    const fallback = spawn('Map/Chest_Rescue', true);
    fallback.resolveFocus();
    assert.equal(fallback.focusHintText.string, '点击关卡', '回退到关卡格 ⇒ 文案换成「点击关卡」');
    assert.equal(fallback.hintTextVisible, true);
    assert.equal(fallback.focusRingHidden, false, '回退指关卡格照旧画橙色圈');
    assert.equal(fallback.rings, 1, '文案必须在 placeFocusRing 之前写好（它按 hintTextVisible 显隐）');
    // 前置已通关 ⇒ 焦点还是救援宝箱，照旧「点击打开宝箱」；用户 2026-12-21 起不画橙色描边。
    const normal = spawn('Map/Chest_Rescue', undefined, true);
    normal.resolveFocus();
    assert.equal(normal.focusHintText.string, '点击打开宝箱');
    assert.equal(normal.focusRingHidden, true, '巡逻宝箱焦点目标带 hideRing ⇒ 视图记下隐藏描边');
    const noFlag = spawn('Map/Chest_Rescue', undefined, false);
    noFlag.resolveFocus();
    assert.equal(noFlag.focusRingHidden, false, '没带 hideRing 时描边照旧显示');
    // 没专用文案的步（泛指）照旧空串、不出气泡。
    const quiet = spawn('Main/CardEntry', undefined);
    quiet.resolveFocus();
    assert.equal(quiet.focusHintText.string, '');
    assert.equal(quiet.hintTextVisible, false);
});
