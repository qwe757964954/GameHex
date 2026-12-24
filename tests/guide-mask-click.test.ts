/**
 * 引导对话条的「孔外点击区」守卫。
 *
 * 需求（2026-11-16）：对话框一出现就屏蔽主界面点击，**孔外点哪都等于点对话条**（推进台词），
 * 只有焦点孔内留给原控件（地块 / 弹窗按钮）。
 *
 * 这条链路有两个不报错的失败点，所以用守卫盯着：
 * ① `FocusMaskTop/Left/Bottom/Right` 四块如果丢了 `cc.Button`（重导 prefab 最容易），
 *    代码里的 `on(CLICK)` 绑不上，孔外点击会**直接漏给底栏**——玩家能切页，引导卡死；
 * ② `layoutBlocker` 若退回「按 maskType 判」，焦点未就绪的 hole 步会把整屏点击漏下去；
 * ③ 反过来，点击区连**对话条自己**都不盖的时候（没有孔、又不是「点对话条推进」的步），
 *    对话条就是死区：点不点都没反应、8s 超时也收不掉（2026-11-17 第 19 条，5-2 卡牌页）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { GuideMaskType } from '../assets/script/app/guide/model/GuideStepConfig';

const PREFAB = 'assets/bundles/main-pages/ui/Guide/GuideDialog.prefab';
const VIEW = 'assets/script/app/guide/ui/GuideDialogView.ts';
const OVERLAY = 'assets/script/app/guide/ui/GuideFocusOverlay.ts';
const MASKS = ['FocusMaskTop', 'FocusMaskLeft', 'FocusMaskBottom', 'FocusMaskRight'];

interface IPrefabObject {
    readonly __type__?: string;
    readonly __id__?: number;
    readonly _name?: string;
    readonly _components?: readonly { readonly __id__?: number }[];
    readonly [key: string]: unknown;
}

const prefab = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];

/** 节点 → 它挂的组件对象。 */
function componentsOf(node: IPrefabObject): IPrefabObject[] {
    return (node._components ?? []).map(ref => prefab[ref.__id__ ?? -1]).filter(Boolean) as IPrefabObject[];
}

test('四块焦点遮罩都挂着可点的 Button（丢了就绑不上 CLICK，孔外点击会漏给底栏）', () => {
    for (const name of MASKS) {
        const node = prefab.find(item => item.__type__ === 'cc.Node' && item._name === name);
        assert.ok(node, `${name} 节点不存在`);
        const button = componentsOf(node).find(item => item.__type__ === 'cc.Button');
        assert.ok(button, `${name} 缺少 cc.Button：孔外点击会穿透到主界面`);
        // transition=NONE：点一下不能让遮罩变色（它同时是半透明 Dim）。
        assert.equal(button._transition, 0, `${name} 的 Button 应为 NONE transition`);
        assert.notEqual(button._interactable, false, `${name} 的 Button 必须可交互`);
    }
});

// 12-08 改口径（用户第 3 条）：黑区**只挡不推进**，孔内那份点击区才是「点一下继续」。
test('遮罩的 CLICK 只吞不推进；孔上的点击区才绑推进', () => {
    const text = readFileSync(VIEW, 'utf8');
    const lines = text.split('\n');
    const maskBound = lines.filter(line => line.includes('focusMasks') && line.includes('Button.EventType.CLICK'));
    assert.ok(maskBound.some(line => line.includes('this.swallowTap')),
        'focusMasks 应绑 swallowTap：点黑区不该把台词翻过去');
    assert.ok(!maskBound.some(line => line.includes('this.onTap')),
        'focusMasks 不许再绑 onTap');
    const overlayText = readFileSync(OVERLAY, 'utf8');
    assert.match(overlayText, /node\.on\(Button\.EventType\.CLICK, this\.host\.onHoleTap, this\.host\.owner\);[\s\S]{0,400}?holeCatchers\[index\]/,
        '孔上的点击区要绑 onTap（点孔内 = 继续对话）');
});

// 执行真实 layoutBlocker，隔离引擎；判据只有一条 —— 该铺满就铺满，其余只守对话条。
const source = ts.createSourceFile('GuideDialogView.ts', readFileSync(VIEW, 'utf8'), ts.ScriptTarget.Latest, true);
const view = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView') as ts.ClassDeclaration;
const methodText = (name: string): string => {
    const found = view.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === name);
    assert.ok(found, `GuideDialogView 缺少 ${name}`);
    return found.getText(source);
};
const exports: { Cls?: new () => { layoutBlocker(): void } } = {};
// `layoutBlocker` 现在先问同类的 `needsFullScreenBlock()`（整屏拦截的唯一判据），两个一起搬；
// 因为要互相调用，`this` 必须是**真原型链上的实例**（`Object.create(Cls.prototype)`），不能直接拿桩当 this。
runInNewContext(ts.transpileModule(
    `exports.Cls = class { ${methodText('needsFullScreenBlock')} ${methodText('layoutBlocker')} };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, { exports });

function fixture(hasHole: boolean) {
    const host = {
        focusRing: { active: hasHole },
        // `layoutBlocker` 现在会问 `needsFullScreenBlock()`：要靠这些字段判「这一刻铺不铺满屏」。
        canAdvance: false, dialogClosed: false, beats: [] as readonly object[], focusKey: '',
        blockerNode: {
            position: { x: 0, y: 0 },
            setPosition(x: number | { x: number; y: number }, y?: number) {
                this.position = typeof x === 'object' ? { x: x.x, y: x.y } : { x, y: y ?? 0 };
            },
        },
        blockerTransform: { width: 0, height: 0, setContentSize(width: number, height: number) { Object.assign(this, { width, height }); } },
        dialogWidget: { updateAlignment() {} },
        dialogTransform: { width: 640, height: 180 },
        dialogBox: { active: false, position: { x: 0, y: -380 } },
        hostTransform: { width: 720, height: 1560 },
    };
    return {
        host,
        layout: () => {
            const instance = Object.assign(Object.create(exports.Cls!.prototype), host) as { layoutBlocker(): void };
            instance.layoutBlocker();
        },
    };
}

test('没有焦点孔时点击区铺满全屏：hole 步焦点没就绪也不会把点击漏给主界面', () => {
    const f = fixture(false);
    f.layout();
    assert.equal(f.host.blockerTransform.width, 720);
    assert.equal(f.host.blockerTransform.height, 1560);
    assert.deepEqual(f.host.blockerNode.position, { x: 0, y: 0 });
});

/**
 * 第 19 条现场：5-2 卡牌页的 `CardList/Card_68001` 没解析出来 ⇒ 没有孔、`fullBlock` 也 false，
 * 于是点击区整条关掉，对话条成了死区：点它没反应，8s 超时推到末句照样收不掉。
 * 规则改成「有对话条就至少盖住对话条自己」—— 但**绝不许铺满屏**（那一步要等玩家点卡牌）。
 */
test('焦点没就绪但有对话条：点击区收缩到对话条，绝不铺满屏', () => {
    const f = fixture(false);
    f.host.dialogBox.active = true;
    f.layout();
    assert.equal(f.host.blockerTransform.width, 640, '只盖对话条：世界该能点的照旧能点');
    assert.equal(f.host.blockerTransform.height, 180);
    assert.deepEqual(f.host.blockerNode.position, { x: 0, y: -380 });
});

test('靠点对话条推进、孔还没就绪：即使有对话条也要铺满屏（漏一条缝就点到底栏）', () => {
    const f = fixture(false);
    f.host.dialogBox.active = true;
    f.host.canAdvance = true;
    f.host.beats = [{}];
    f.layout();
    // 「铺满屏」这一条优先于「只盖对话条」：整屏都算点对话条，底栏点不到。
    assert.equal(f.host.blockerTransform.width, 720);
    assert.equal(f.host.blockerTransform.height, 1560);
    assert.deepEqual(f.host.blockerNode.position, { x: 0, y: 0 });
});

/**
 * `2-3 开宝箱奖励`（v02 起**没有台词**）：`completeCond: click` 靠「点一下」往前推。
 *
 * 2026-12-14 现场 ——「点击 1-1 关卡的引导没有衔接上」：玩家在这一步点了 1-1 关卡格（银币扣了、
 * 格子变成已解锁），引导一步没动。病根是 `needsFullScreenBlock()` 原先还要求 `beats.length > 0`：
 * 空台词 ⇒ 不铺整屏；这一步又没孔、没对话条，四块焦点遮罩只跟 `visible` 亮 ⇒
 * 屏幕上没有任何接点击的东西，只有一只「点哪都行」的手势。
 */
test('空台词但靠点击推进的步（2-3）：点击区照样铺满，否则整屏没有东西接这一下', () => {
    const f = fixture(false);
    f.host.canAdvance = true; // completeCond === 'click'
    f.host.beats = [];        // v02 这一步没有台词 ⇒ beats 为空是**正常态**，不是缺表
    f.layout();
    assert.equal(f.host.blockerTransform.width, 720, '空台词也得铺满：没孔、没对话条，漏出去就没人接');
    assert.equal(f.host.blockerTransform.height, 1560);
    assert.deepEqual(f.host.blockerNode.position, { x: 0, y: 0 });
});

test('`needsFullScreenBlock` 不许再按「有没有台词」判（空台词 click 步会整屏失联）', () => {
    const text = methodText('needsFullScreenBlock');
    assert.equal(/beats\.length/.test(text), false,
        '判据只能是 canAdvance / dialogClosed / 战斗焦点；带上 beats 就会让空台词 click 步既无遮罩也无点击区');
});

test('有焦点孔时点击区只守对话条，孔内外分工交给四块遮罩与原控件', () => {
    const f = fixture(true);
    f.layout();
    assert.equal(f.host.blockerTransform.width, 640);
    assert.equal(f.host.blockerTransform.height, 180);
    assert.deepEqual(f.host.blockerNode.position, { x: 0, y: -380 });
});

/**
 * 弱引导（`maskType: none`，用户 2026-11-17 第 12 条）：两个翻地块步骤
 * **不压暗、不挡点击、不弹气泡文案，只留光圈 + 手指**。
 *
 * 这几条只能靠源码守卫：《GuideDialogView` 是 cc.Component，整类跑起来要 prefab
 * 和引擎节点；而这里错的后果是「屏幕上多一层灰」或「手指没了」，都不是报错型失败。
 */
test('弱引导：dim / 遮罩 / 气泡全关，点击区只留对话条那一块，光圈与手指照留', () => {
    const text = readFileSync(VIEW, 'utf8');
    assert.match(text, /const noMask = this\.currentMaskType === GuideMaskType\.None;/, '要先判出弱引导形态');
    assert.match(text, /this\.dimNode\.active = !noMask && fullBlock;/, '弱引导不许压暗');
    // 点击区不再跟着 `noMask` 一起关：关掉的话对话条就是死区（第 19 条）。
    // 现在的写法是「`fullBlock` 或 有对话条」，而 `layoutBlocker` 在非 `fullBlock` 时只盖对话条，
    // 所以弱引导的世界点击照样漏不下去。
    assert.match(text, /this\.blockerNode\.active = fullBlock \|\| this\.dialogBox\.active;/, '弱引导只许盖对话条，不许铺满屏');
    assert.match(text, /if \(!this\.needsFullScreenBlock\(\) && \(this\.focusRing\.active \|\| this\.dialogBox\.active\)\) \{/,
        '非 fullBlock 时点击区收缩到对话条');
    // 多孔（12-07）改成按下标显隐，判据还是「弱引导一律不显」。
    assert.match(text, /\.active = i < maskCount && !noMask && visible;/, '四块焦点遮罩也要关');
    assert.match(text, /this\.mapHint\.active = hintVisible && !noMask && !isFocusHintHidden\(this\.focusKey\) && this\.hintTextVisible;/,
        '气泡提示文案要关（手指已经说明点哪；改用无分配原生循环 helper 避免 update 热路径内联 Lambda）');
    assert.match(text, /function isFocusHintHidden\(focusKey: string\): boolean/, '按焦点前缀统一掐气泡，别在每处各写一遍');
    assert.match(text, /const HINT_HIDDEN_PREFIXES = \['BattleResult\/'\];/, '结算步不出气泡');
    // 光圈与手指**不受影响**（只受「弱引导被点过」的 `hintDismissed` 管：2026-12-16 起
    // 弱引导点击后收起光圈 / 手指，直到换步才恢复；`hideHand` 的纯展示区照旧不画手）。
    assert.match(text, /const hintVisible = visible && !this\.hintDismissed;/, '弱引导点击收起要能压住光圈与手指');
    assert.match(text, /this\.focusRing\.active = hintVisible;/);
    assert.match(text, /this\.focusHand\.active = hintVisible && !this\.focusHandHidden;/);
    // alpha 也归零：只关节点的话，显隐时序差一帧就会闪一层灰。
    assert.match(text, /maskType === GuideMaskType\.None \? 0/, '弱引导的遮罩 alpha 必须归零');
});

/**
 * 第 19 条：点对话条必须收得起来（焦点解析不出来的步最明显）。
 *
 * 两条链缺一不可：① 有对话条就得有点击区盖住它；② 收起时不能再看「有没有孔」——
 * 旧判据 `!this.focusRing.active` 让这类步永远收不掉：点不掉、8s 超时也点不掉。
 */
test('点对话条能收起：收起判据不看「有没有孔」，点击区也不要求有孔', () => {
    const text = readFileSync(VIEW, 'utf8');
    assert.doesNotMatch(text, /this\.dialogClosed \|\| !this\.focusRing\.active/,
        '没有孔时也必须能收起，否则对话条钉在屏幕底部');
    assert.match(text, /private dismissDialog\(\): void \{\r?\n        if \(this\.dialogClosed \|\| this\.canAdvance\) return;/,
        '只拦「靠点对话条推进」的步（那一类走 Advance，不会进这里）');
    assert.match(text, /this\.blockerNode\.active = false;/,
        '收起的同一帧就撤掉点击区，别白吃一次点击（玩家的感受就是「点了没反应」）');
});

/**
 * 弱引导「点任意地方收起对话条」（用户 2026-11-18 第 27 条：6-1 解锁地块）。
 *
 * 这几步**不能**铺一块全屏点击区来接这个活儿 —— 需求同时要求「可以点其他地块」，
 * 而 Cocos 的 UI 事件命中即止，铺满屏就等于把地块吃掉。所以走全局 `input` 监听：
 * 只读不吞，地块照常收到点击。
 *
 * 下面直接跑真方法，把引擎隔在外面。
 */
const tapExports: { Cls?: new () => ITapHost } = {};
interface ITapHost {
    dismissed: boolean;
    currentMaskType: string;
    node: { activeInHierarchy: boolean };
    dialogClosed: boolean;
    hintDismissed: boolean;
    hintDismissedStepId: string;
    stepId: string;
    focusRing: { active: boolean };
    focusHand: { active: boolean };
    mapHint: { active: boolean };
    extraRings: { node: { active: boolean } }[];
    canAdvance: boolean;
    tapped: number;
    onTap(): void;
    onAnywhereTap(event: { getUILocation(): { x: number; y: number } }): void;
    dismissStepHint(stepId: string): void;
}
runInNewContext(ts.transpileModule(
    `exports.Cls = class {
        constructor() { this.dismissed = false; this.currentMaskType = 'none'; this.alive = true; this.node = { activeInHierarchy: true }; this.dialogClosed = false;
            this.hintDismissed = false;
            this.hintDismissedStepId = '';
            this.stepId = '4-2';
            this.focusRing = { active: true };
            this.focusHand = { active: true };
            this.mapHint = { active: true };
            this.extraRings = [];
            this.focusOverlay = { hideExtraRings() {}, syncHoleCatchers() {} };
            this.dialogBox = { active: true };
            this.idleArmed = true;
            this.canAdvance = false;
            this.tapped = 0;
            this.dialogTransform = { getBoundingBoxToWorld: () => ({ contains: (p) => p.x >= 0 && p.x <= 100 }) }; }
        isClickProbeActive() { return false; }
        unschedule() {}
        syncHoleCatchers() {}
        dismissDialog() { this.dismissed = true; }
        onTap() { this.tapped += 1; }
        ${methodText('dismissFocusHint')}
        ${methodText('dismissStepHint')}
        ${methodText('onAnywhereTap')}
    };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, { exports: tapExports, GuideMaskType, NO_FOCUS_RECTS: [], devLog: () => {} });

function tapFixture(): { host: ITapHost & { dialogBox: { active: boolean } }; tap(x: number): boolean } {
    const host = new tapExports.Cls!() as ITapHost & { dialogBox: { active: boolean } };
    return { host, tap: (x: number) => { host.onAnywhereTap({ getUILocation: () => ({ x, y: 10 }) }); return host.dismissed; } };
}

test('弱引导点对话条以外的地方：收起对话条，同时光圈 / 手指 / 气泡立即消失（点击后即隐）', () => {
    const outside = tapFixture();
    assert.equal(outside.tap(400), true, '点屏幕别处 → 收起对话条');
    assert.equal(outside.host.hintDismissed, true, '弱引导被点过 ⇒ 光圈 / 手指收起（换步前保持）');
    assert.equal(outside.host.focusRing.active, false, '光圈当场关掉');
    assert.equal(outside.host.focusHand.active, false, '手指当场关掉');
    assert.equal(outside.host.mapHint.active, false, '气泡一并收掉');
    const inside = tapFixture();
    assert.equal(inside.tap(50), false, '点对话条自己 → 交给 onTap 逐句推进，不许一碰就关');
    assert.equal(inside.host.hintDismissed, false, '点对话条推进台词时还不收光圈 / 手指');
});

test('弱引导无对话条时（4-2 点开始战斗 / 6-1）：点击即收起光圈和手指，云层过渡期间不再画回', () => {
    const host = tapFixture();
    host.host.dialogBox.active = false;
    assert.equal(host.tap(400), false, '没有对话条可收，只收提示，不产生 dismiss 推进');
    assert.equal(host.host.hintDismissed, true, '4-2 点开始战斗 / 6-1 点击后进入收起态');
    assert.equal(host.host.focusRing.active, false);
    assert.equal(host.host.focusHand.active, false);
});

test('只有弱引导（none）吃「点哪都收」；full / hole 的收起路径是遮罩与 Blocker', () => {
    const full = tapFixture();
    full.host.currentMaskType = 'full';
    assert.equal(full.tap(400), false, 'full 步点别处会推进台词，不能顺带把对话条关掉');
    assert.equal(full.host.hintDismissed, false, '非弱引导步不收起光圈 / 手指');
    const hole = tapFixture();
    hole.host.currentMaskType = 'hole';
    assert.equal(hole.tap(400), false);
    assert.equal(hole.host.hintDismissed, false);
});

test('本层没显示时全局触摸什么都不做；台词已收 / 对话条已关时只收提示不误推', () => {
    const hidden = tapFixture();
    hidden.host.node.activeInHierarchy = false;
    assert.equal(hidden.tap(400), false, '引导层不在显示时不许吃掉别处的点击语义');
    assert.equal(hidden.host.hintDismissed, false, '没显示时不许改状态');
    const closed = tapFixture();
    closed.host.dialogClosed = true;
    assert.equal(closed.tap(400), false);
    assert.equal(closed.host.hintDismissed, true, '台词已收后再点屏幕，光圈 / 手指同样消失');
    const noBox = tapFixture();
    noBox.host.dialogBox.active = false;
    assert.equal(noBox.tap(400), false);
    assert.equal(noBox.host.hintDismissed, true, '没有对话条时点一下也要收提示');
});

test('弱引导 click 步断点恢复（对话已收、canAdvance）：点屏幕仍交给 onTap 推进', () => {
    const f = tapFixture();
    f.host.dialogClosed = true;
    f.host.canAdvance = true;
    f.host.onAnywhereTap({ getUILocation: () => ({ x: 400, y: 10 }) });
    assert.equal(f.host.tapped, 1, '对话已收也必须推进');
    assert.equal(f.host.dismissed, false);
});

test('点击即隐记步号（dismissStepHint / 全局触摸）：弹窗让位 hide 后同一步重画保持收起，换步才复位', () => {
    const active = tapFixture();
    active.host.stepId = '6-1';
    active.host.dismissStepHint('6-1');
    assert.equal(active.host.hintDismissed, true, '业务侧兜底调 dismissStepHint ⇒ 当前步立即收起');
    assert.equal(active.host.hintDismissedStepId, '6-1', '记住是哪一步（hide 让位后同一步回来仍收起）');
    assert.equal(active.host.focusRing.active, false);
    assert.equal(active.host.focusHand.active, false);
    assert.equal(active.host.mapHint.active, false);
    // 本层已 hide（stepId 清空）时只记步号，等重画同一步时由 render 恢复成收起态。
    const hidden = tapFixture();
    hidden.host.stepId = '';
    hidden.host.dismissStepHint('4-2');
    assert.equal(hidden.host.hintDismissed, false, '层没显示不改当前的显隐字段');
    assert.equal(hidden.host.hintDismissedStepId, '4-2', '步号留着，render 按它保持收起');
    // 点击全局触摸也要把步号记成当前步，别让 hide / 重画把它清掉。
    const tapped = tapFixture();
    tapped.host.stepId = '4-2';
    tapped.host.dialogBox.active = false;
    tapped.tap(400);
    assert.equal(tapped.host.hintDismissedStepId, '4-2');
});

/**
 * 挖孔穿透（`maskType: holeThrough`，用户 2026-11-25：7-1 收尾）。
 *
 * 原话：「遮罩不屏蔽点击改为弱引导，**挖孔高亮的形式不变**，仅在 7-1 允许点击穿透」。
 * ⇒ 压暗 / 挖孔 / 光圈 / 手指 / 气泡**全留**，只放开孔外那层的点击。
 *
 * 为什么必须真跑 `applyMaskStyle`：`hole` 与 `holeThrough` 的差别**只在
 * `Button.enabled`** —— 少停用一个按钮，整屏又把玩家锁死；多停用一个，该挡的步漏点击。
 * 两种都不报错、界面上也看不出（遮罩照画），只能靠这条盯着。
 */
const styleSource = readFileSync(VIEW, 'utf8');

/** 从源码里取 alpha 常量，别在测试里抄一份数字（遮罩透明度改了两边就对不上）。 */
function alphaConst(name: string): number {
    const found = new RegExp(`const ${name} = (\\d+);`).exec(styleSource);
    assert.ok(found, `GuideDialogView 缺常量 ${name}`);
    return Number(found[1]);
}

interface IStyleHost {
    dimColor: { a: number };
    maskColors: { a: number }[];
    maskButtons: { enabled: boolean }[];
    blockerTransform: { width: number; height: number };
    applyMaskStyle(type: string): void;
}

const styleExports: { Cls?: new () => IStyleHost } = {};
runInNewContext(ts.transpileModule(
    `const HOLE_MASK_ALPHA = ${alphaConst('HOLE_MASK_ALPHA')};
     const FULL_MASK_ALPHA = ${alphaConst('FULL_MASK_ALPHA')};
     exports.Cls = class {
        constructor() {
            const mk = () => ({ r: 0, g: 0, b: 0, a: 255, clone() { return { r: this.r, g: this.g, b: this.b, a: this.a }; } });
            const dimColor = mk();
            this.dimColor = dimColor;
            this.maskColors = [mk(), mk(), mk(), mk()];
            this.focusMaskSprites = this.maskColors.map(c => ({ get color() { return c; }, set color(v) { c.a = v.a; } }));
            this.dimSprite = { get color() { return dimColor; }, set color(v) { dimColor.a = v.a; } };
            this.maskButtons = [{ enabled: true }, { enabled: true }, { enabled: true }, { enabled: true }];
            // 下面这批只喂给 layoutBlocker：7-1 有孔 ⇒ 有孔时点击区只盖对话条。
            this.focusRing = { active: true };
            this.canAdvance = false;
            this.dialogClosed = false;
            this.beats = [];
            this.focusKey = '';
            this.dialogBox = { active: true, position: { x: 0, y: -380 } };
            this.dialogWidget = { bottom: 0, updateAlignment() {} };
            this.dialogTransform = { width: 640, height: 180 };
            this.hostTransform = { width: 720, height: 1560 };
            this.blockerNode = { position: { x: 0, y: 0 }, setPosition(x, y) { this.position = { x, y }; } };
            this.blockerTransform = { width: 0, height: 0, setContentSize(w, h) { this.width = w; this.height = h; } };
        }
        ${methodText('applyMaskStyle')}
        ${methodText('needsFullScreenBlock')}
        ${methodText('layoutBlocker')}
     };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
).outputText, { exports: styleExports, GuideMaskType });

/** 压暗的实测 alpha：`[Dim, 上, 左, 下, 右]`。 */
function alphas(host: IStyleHost): number[] {
    return [host.dimColor.a, ...host.maskColors.map(color => color.a)];
}

/** 四块遮罩的 Button 开关状态（`Array.from` 是为了跳出 vm 那个 realm 的数组原型）。 */
function buttonStates(host: IStyleHost): boolean[] {
    return Array.from(host.maskButtons, button => button.enabled);
}

test('挖孔穿透：压暗与挖孔跟 hole 一模一样，只有四块遮罩的 Button 被停用', () => {
    const host = new styleExports.Cls!();
    const hold = alphaConst('HOLE_MASK_ALPHA');
    host.applyMaskStyle('holeThrough');
    assert.deepEqual(alphas(host), [hold, hold, hold, hold, hold], '「挖孔高亮的形式不变」：孔与压暗必须照旧');
    assert.deepEqual(buttonStates(host), [false, false, false, false],
        '孔外那层不许再接点击 —— 玩家要能直接点到底下的底栏 / 地块');
    // 对话条自己的点击区必须留着：台词还得靠它逐句推进，关掉就是死区（第 19 条踩过）。
    assert.equal(host.blockerTransform.width, 640, '点击区只许收缩到对话条');
    assert.equal(host.blockerTransform.height, 180);
});

test('别的形态照旧吃掉孔外点击：只有 holeThrough 放开', () => {
    const host = new styleExports.Cls!();
    const full = alphaConst('FULL_MASK_ALPHA');
    const hold = alphaConst('HOLE_MASK_ALPHA');
    // 逐档切回来，顺带验证幂等：先跑穿透再跑别的，Button 必须能被重新启用。
    for (const [type, want] of [['full', full], ['hole', hold], ['none', 0]] as const) {
        host.applyMaskStyle(type);
        assert.deepEqual(buttonStates(host), [true, true, true, true],
            `${type} 步的孔外点击仍要用来推进台词，不许跟着穿透`);
        assert.deepEqual(alphas(host), [want, want, want, want, want], `${type} 的压暗档位`);
    }
});


test('挖孔锁屏（holeLock）：压暗与挖孔跟 hole 一样，孔外照挡、点击区仍在对话条上', () => {
    // 用户 2026-12-09（卡牌升级 5-2 / 5-3）：只有光圈内的卡牌 / 升级按钮能点。
    // 视觉与 hole 完全一致，差别只有「对话条吃不吃点击」—— 那条走 `onTap` 的 `forcedGuide`，
    // 这里只管遮罩：四块照挡，点击区仍只盖对话条（靠它把点击吞掉，不是不铺）。
    const host = new styleExports.Cls!();
    const hold = alphaConst('HOLE_MASK_ALPHA');
    host.applyMaskStyle('holeLock');
    assert.deepEqual(alphas(host), [hold, hold, hold, hold, hold], '锁屏步的压暗档位同 hole');
    assert.deepEqual(buttonStates(host), [true, true, true, true],
        '孔外必须继续吃点击 —— 放开就成了「点哪都行」');
    assert.equal(host.blockerTransform.width, 640, '有孔 ⇒ 点击区收缩到对话条');
    assert.equal(host.blockerTransform.height, 180);
});

/**
 * 2026-12-08 实机：`2-1`（`Map/Tile_1`，`hole` + `completeCond=tileFlipped`）点地块无反应。
 *
 * 日志证据（`[guide-click]`）：
 *   `overlay 吃掉 · step=2-1 · mask=hole · focus=Map/Tile_1 · canAdvance=false · holes=0@691,469 128x80`
 *   紧跟 `overlay 收层（不推进）`，而**没有** `intent` —— 地块从头到尾没收到 CLICK。
 *
 * 真因：孔上那块透明 `FocusHoleCatcher` 之前只看 `maskType === hole` 就铺，`Button` 命中即止，
 * 把本该给地块 / 宝箱 / 关卡条目的点击吃掉了。它存在的理由只有一条 ——「点孔内继续说话」，
 * 所以判据必须带上 `canAdvance`。
 */
test('12-08：要玩家点孔下控件的步（canAdvance=false）不铺孔上点击区', () => {
    const catcherSource = ts.createSourceFile(OVERLAY, readFileSync(OVERLAY, 'utf8'), ts.ScriptTarget.Latest, true)
    , catcherClass = catcherSource.statements.find(node =>
        ts.isClassDeclaration(node) && node.name?.text === 'GuideFocusOverlay') as ts.ClassDeclaration
    , catcherMethod = catcherClass.members.find(node =>
        ts.isMethodDeclaration(node) && node.name.getText(catcherSource) === 'syncHoleCatchers');
    assert.ok(catcherMethod, 'GuideFocusOverlay 缺少 syncHoleCatchers');
    const catcherExports: { Cls?: new () => Record<string, unknown> } = {};
    const catcherCode = ts.transpileModule(`exports.Cls = class { ${catcherMethod!.getText(catcherSource)} };`,
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
    runInNewContext(catcherCode,
        { exports: catcherExports, console, Math, GuideMaskType }, { filename: OVERLAY });

    const hostFor = (): Record<string, any> => {
        const host = new catcherExports.Cls!() as Record<string, any>;
        host.holeCatchers = [];
        host.ensureHoleCatcher = (index: number): Record<string, any> => {
            const catcher: Record<string, any> = {
                node: { active: false, position: { x: 0, y: 0 },
                    setPosition(x: number, y: number) { catcher.node.position = { x, y }; } },
                transform: { contentSize: { width: 0, height: 0 },
                    setContentSize(width: number, height: number) { catcher.transform.contentSize = { width, height }; } },
            };
            host.holeCatchers[index] = catcher;
            return catcher;
        };
        return host;
    };
    const holes = [{ x: 10, y: 20, halfWidth: 64, halfHeight: 40 }];
    const activeCount = (host: Record<string, any>): number =>
        (host.holeCatchers as { node: { active: boolean } }[]).filter(catcher => catcher.node.active).length;

    const playerStep = hostFor();
    playerStep.syncHoleCatchers(holes, GuideMaskType.Hole, false);
    assert.equal(activeCount(playerStep), 0,
        '2-1 / 2-2 / 6-1 这类 tileFlipped 步不铺：铺了地块点击会被吃掉，tileFlipped 永不上报');

    const dialogueStep = hostFor();
    dialogueStep.syncHoleCatchers(holes, GuideMaskType.Hole, true);
    assert.equal(activeCount(dialogueStep), 1, 'canAdvance 步仍要铺（点孔内 = 继续对话）');

    dialogueStep.syncHoleCatchers(holes, GuideMaskType.Hole, false);
    assert.equal(activeCount(dialogueStep), 0, 'canAdvance 变 false 后必须撤掉旧 catcher');
});
