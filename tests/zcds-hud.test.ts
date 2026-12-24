import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { easing } from 'cc';
import { buildSeatProfiles } from '../assets/script/app/zcds/model/ZCRankBoard';
import { ZCGameStatus, ZCUnitBattleState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZC_ARTIFACT_WATER_IMPACT_SECONDS } from '../assets/script/app/zcds/model/ZCArtifactWaterFx';
import { assetPath } from './helpers/asset-paths';

/**
 * ZCGameViewUtil 在**模块作用域**就 `new Color(...)` 建了四个血表配色常量，
 * 所以 `cc` 桩必须给出真能 new 的类 —— 只给 `{}` 会在 require 期就抛
 * `Color is not a constructor`，挂在 import 链上表现为「整条用例莫名崩」。
 */
const STUB_CC = {
    Color: class { constructor(public r = 0, public g = 0, public b = 0, public a = 255) {} },
    Graphics: class { moveTo() {} lineTo() {} close() {} stroke() {} fill() {} clear() {} },
    ProgressBar: class {},
    // 下面三个是「装饰器组件模块」（`ZCGameHudScoreSlot`）在**类定义期**要用的 ——
    // 少了 `_decorator` 就 `@ccclass(...)` 直接抛，整个模块 require 失败。
    // ⚠️ `ccclass` 必须返回**装饰器函数**：`@ccclass('X')` 展开后是 `__decorate([ccclass('X')], Y)`，
    //    `ccclass` 直接把入参（字符串 'X'）返回的话，`__decorate` 会拿字符串当函数调 ⇒
    //    运行期抛 `d is not a function`（踩过，报错信息完全指不到真因）。
    _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
    Component: class {},
    Label: class {},
    Sprite: class {},
    SpriteFrame: class {},
    easing,
    Vec3: class { constructor(public x = 1, public y = 1, public z = 1) {} },
};

/**
 * 加载纯逻辑模块：按工程真源逐个解析相对路径。
 *
 * ⚠️ 别用 `require: () => cc` 一把梭给全部依赖 —— 那样 `HexGridLayout` 的格距常量
 * 会变成 undefined，`mapToViewX/Y` 全返回 NaN，而 **NaN 的任何比较都是 false**，
 * 表现为「断言莫名失败」而不是「数值不对」，极难归因。
 */
function loadPureModule(entry: string) {
    const cache = new Map<string, any>();
    const exists = (path: string): boolean => {
        try { readFileSync(path); return true; } catch { return false; }
    };
    const load = (rel: string): any => {
        if (cache.has(rel)) return cache.get(rel);
        const code = ts.transpileModule(readFileSync(rel, 'utf8'), {
            // ⚠️ `experimentalDecorators` 必开：要load 的 `ZCGameHudScoreSlot` 是 `@ccclass` 装饰器组件，
            //    不开的话 tsc 按新语义降级成 `__esDecorate` 的 polyfill 形式，
            //    运行期直接抛 `(0 , decorators[i]) is not a function`（踩过）。
            //    对纯逻辑模块无副作用 —— 它们本来就没装饰器。
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
                experimentalDecorators: true,
            },
        }).outputText;
        const module = { exports: {} as any };
        const fromDir = dirname(rel);
        new Function('require', 'module', 'exports', code)((name: string) => {
            if (name === 'cc') return STUB_CC;
            const abs = join(fromDir, name);
            return load(exists(abs + '.ts') ? abs + '.ts' : abs + '/index.ts');
        }, module, module.exports);
        cache.set(rel, module.exports);
        return module.exports;
    };
    return load(entry);
}

// 运行真实 HUD 脚本，仅替换 Cocos 的节点和事件基础设施。
function createHud(
    hexes = [{ x: -500, y: -700 }, { x: 500, y: 700 }],
    headFrameResult: unknown = null,
) {
    class FakeNode {
        static EventType = { TOUCH_START: 'start', TOUCH_MOVE: 'move', TOUCH_END: 'end', TOUCH_CANCEL: 'cancel', MOUSE_WHEEL: 'mouse-wheel', SIZE_CHANGED: 'size' };
        listeners: Array<{ event: string; callback: Function; target: unknown; capture: boolean }> = [];
        position = { x: 0, y: 0, z: 0 };
        scale = { x: 1, y: 1, z: 1 };
        //  `UITransform` 桩要够 `fitMapBackground` 用：它读 width/height 并回写 setContentSize。
        //  `convertToNodeSpaceAR` 是双指 / 滚轮缩放的锚点换算（规则里视口局部坐标），
        //  夹具里视口恒等于屏幕、原点也重合 ⇒ 恒等映射就够，别在这里模拟相机矩阵。
        transform = {
            width: 720, height: 1280,
            setContentSize(width: number, height: number) { this.width = width; this.height = height; },
            convertToNodeSpaceAR(point: { x: number; y: number }) { return { x: point.x, y: point.y }; },
        };
        getComponent() { return this.transform; }
        getChildByPath() { return null; }
        //  `fitMapBackground` 要按名字取 `MapLayer/content/Background`（那边缺节点会抛），
        // 夹具给一个**按名字稳定**的假子节点（反复取拿到同一个，和真引擎一致）。
        private childByName = new Map<string, FakeNode>();
        getChildByName(name: string) {
            let child = this.childByName.get(name);
            if (!child) { child = new FakeNode(); this.childByName.set(name, child); }
            return child;
        }
        setScale(x: any, y?: number, z?: number) { this.scale = typeof x === 'object' ? x : { x, y, z }; }
        setPosition(x: any, y?: number, z?: number) { this.position = typeof x === 'object' ? x : { x, y, z }; }
        on(event: string, callback: Function, target: unknown, capture = false) { this.listeners.push({ event, callback, target, capture }); }
        off(event: string, callback: Function, target: unknown, capture = false) {
            this.listeners = this.listeners.filter(item => !(item.event === event && item.callback === callback && item.target === target && item.capture === capture));
        }
        emit(event: string, argument?: unknown) {
            for (const item of [...this.listeners]) if (item.event === event) item.callback.call(item.target, argument);
        }
    }
    class FakeButton { static EventType = { CLICK: 'click' }; node = new FakeNode(); interactable = true; }
    class FakeComponent {
        enabledInHierarchy = true;
        node = new FakeNode();
        scheduled: Function[] = [];
        unschedule(callback: Function) { this.scheduled = this.scheduled.filter(fn => fn !== callback); }
        scheduleOnce(callback: Function, delay = 0) {
            //  `delay` 记在函数对象上（不换成对象数组）：其它用例直接把它当回调列表遍历调用。
            (callback as any).__delay = delay;
            this.scheduled.push(callback);
        }
    }
    const cc = {
        _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
        Component: FakeComponent, Node: FakeNode, Button: FakeButton,
        Vec3: class { constructor(public x: number, public y: number, public z: number) {} },
        Label: class {}, Sprite: class {}, SpriteFrame: class {}, ScrollView: class {}, UITransform: class {},
        Color: class { constructor(public r: number, public g: number, public b: number, public a: number) {} },
        easing,
        // 开局「对战开始」横幅走 spine（`ZCUISpineBannerFx` 用 `sp.Skeleton` 挂组件）。
        // 这里只求 require 期不炸：本组用例不演那条横幅（骨架恒 null ⇒ `playBattleStartEffect` 直接返回）。
        sp: { Skeleton: class {}, SkeletonData: class {} },
    };
    // 纯逻辑模块跑工程真源（`cc` 才走桩）—— 见 loadPureModule 的警告：
    // 旧写法 `require: () => cc` 会让格距常量变 undefined，`mapToViewX/Y` 全是 NaN。
    const view = loadPureModule('assets/script/app/zcds/view/ZCGameViewUtil.ts');
    assert.ok(Number.isFinite(view.mapToViewX(36)), '夹具自检：mapToViewX 必须是有限数');
    // 界面意图事件契约（`ZCGameUiEvent`）：用例拿它当事件名，也断言"点了哪个按钮"。
    const events = loadPureModule('assets/script/app/zcds/application/ZCGameHudEvents.ts');
    // 事件中控（`framework/event/EventMgr`，纯 TS 单例）：视图 `emit` 到它、控制器在它上面订阅，
    // 所以用例也拿**同一个单例**断言"点了哪个按钮"。夹具必须把同一个模块对象喂给视图，单例才是同一个。
    const managerModule = loadPureModule('assets/script/framework/event/EventMgr.ts');
    const mgr = managerModule.EventMgr.instance;
    assert.ok(events.ZCGameUiEvent?.OpenDamageStats, '夹具自检：契约必须能加载出 ZCGameUiEvent');
    const dependencies: Record<string, unknown> = {
        cc,
        // 「多队伍」改造后 HUD 不再引用 GamePlayerItem / GameVS（两方版节点已从 prefab 删除），
        // 改为引用两个新的行组件 + 头像加载器。
        // 顶部尺寸与数字互斥由真实组件负责，夹具只记录 HUD 的派发数据。
        './ZCGameHudScoreSlot': loadPureModule('assets/script/app/zcds/view/ZCGameHudScoreSlot.ts'),
        './ZCGameHudPlayerRow': { ZCGameHudPlayerRow: class {} },
        '../../../vscrollview/VScrollView': { VirtualScrollView: class {} },
        '../../HeadArt': { HeadArt: { loadHeadFrame: async () => headFrameResult } },
        '../model/ZCCombatCatalog': { getPlayerDeck: () => [{ name: '测试卡' }] },
        '../model/ZCGameTypes': { ZCGameStatus, ZCUnitBattleState },
        // R22 相机：HUD 的倍率**默认值**直接从模型层取（`ZC_MAP_ZOOM_*_DEFAULT`），
        // 所以这是**值导入**、不是 `import type`，夹具必须给（不给会在 require 期断言炸掉）。
        '../model/ZCMapConfig': loadPureModule('assets/script/app/zcds/model/ZCMapConfig.ts'),
        './ZCGameViewUtil': view,
        '../application/ZCGameHudEvents': events,
        '../../../framework/event/EventMgr': managerModule,
        // 开局横幅（2026-11-25 需求）：组件组装在 `ZCUISpineBannerFx`，口径在 `ZCUISpineBannerStyle`
        // 与 `ZCBattleStartStyle`。本组用例只验 HUD 的其它行为，横幅一律给空壳。
        './ZCUISpineBannerFx': {
            createZCUISpineBannerNode: () => ({ root: new FakeNode('UISpineBanner'), skeleton: { clearTracks() {} } }),
            destroyZCUISpineBanner: () => {},
            isZCUISpineBannerAlive: () => true,
        },
        './ZCUISpineBannerStyle': loadPureModule('assets/script/app/zcds/view/ZCUISpineBannerStyle.ts'),
        './ZCBattleStartStyle': loadPureModule('assets/script/app/zcds/view/ZCBattleStartStyle.ts'),
        './ZCBossWarningStyle': loadPureModule('assets/script/app/zcds/view/ZCBossWarningStyle.ts'),
        '../model/ZCArtifactWaterFx': loadPureModule('assets/script/app/zcds/model/ZCArtifactWaterFx.ts'),
        // 新手引导 4-3：双指 / 滚轮真改了倍率就上报 `battleZoomed`（纯 TS，无 cc）。
        '../../guide/application/GuideEvents': loadPureModule('assets/script/app/guide/application/GuideEvents.ts'),
        './ZCTheme': loadPureModule('assets/script/app/zcds/view/ZCTheme.ts'),
    };
    const source = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true } }).outputText;
    const context = { exports: {} as any, require: (name: string) => { assert.ok(name in dependencies, name); return dependencies[name]; } };
    runInNewContext(code, context);
    const hud = new context.exports.ZCGameHUDView();
    hud.setMap(hexes);
    hud.mapViewport = new FakeNode();
    hud.mapLayer = new FakeNode();
    // 铺底大图：`fitMapBackground` 现在走 prefab 绑定的 `mapBackground`（不再按名找子节点）。
    hud.mapBackground = new FakeNode();
    hud.mapScrollView = { enabled: true, stopAutoScroll() {} };
    // 三块「按模式收起」的面板：`render()` 现在会按「是否守城局」开关 `topInfoPanel`
    // （守城局顶部信息带整个收起），夹具必须把节点给上，否则第一帧就炸在 `.active` 上。
    for (const key of ['topInfoPanel', 'bottomInfoPanel', 'leftPanel']) hud[key] = new FakeNode();
    for (const key of ['artifactButton', 'rankButton', 'guideButton', 'retreatButton', 'resetCameraButton']) {
        hud[key] = new FakeButton();
    }
    for (const key of ['timeLabel', 'goldLabel', 'logLabel', 'deckLabel']) hud[key] = { string: '' };
    // 金币不足时跳动的那个图标（`BottomInfoPanel/CoinPanel/coin`）：`flashInsufficientGold` 会读它的
    // position / scale，缺了就是运行期崩 —— 与 prefab 上「必填引用」同一口径。
    hud.goldIcon = new FakeNode();
    hud.artifactIcon = { grayscale: false };
    hud.artifactProgress = { fillRange: 0, grayscale: false };
    hud.artifactCountLabel = { string: '' };
    // 神器按钮边缘光（prim_ring Sprite 染色 + UITransform 尺寸；呼吸只改 UIOpacity）。
    let glowColorWrites = 0;
    let glowColorValue: any = null;
    hud.artifactGlow = {
        isValid: true,
        node: new FakeNode('Glow'),
        get color() { return glowColorValue; },
        set color(v: any) { glowColorValue = v; glowColorWrites += 1; },
        get colorWrites() { return glowColorWrites; },
    };
    hud.artifactGlowOpacity = { isValid: true, opacity: 0 };
    // 拿到一次次数时的扩散光环（prim_ring Sprite + UIOpacity + 节点 scale）。
    let burstColorWrites = 0;
    let burstColorValue: any = null;
    hud.artifactBurst = {
        isValid: true,
        node: new FakeNode('GlowBurst'),
        get color() { return burstColorValue; },
        set color(v: any) { burstColorValue = v; burstColorWrites += 1; },
        get colorWrites() { return burstColorWrites; },
    };
    hud.artifactBurstOpacity = { isValid: true, opacity: 0 };
    // 按钮 119×119（蓝湖稿）：环半径按它的 UITransform 现算 ⇒ 61。
    // ⚠️ 本夹具的 `getComponent` 恒返回 `node.transform`（不读 `size`），尺寸要写在这里。
    hud.artifactButton.node.transform.width = 119;
    hud.artifactButton.node.transform.height = 119;
    // 「多队伍」：顶部四格 + 左侧玩家列表。
    // 左侧是**虚拟列表**：条目由 `setTotalCount` 造、`getItemByIndex` 取，行的 `render`
    // 通过条目节点的 `getComponent` 拿到（与真引擎的取法一致）。
    hud.scoreCalls = [];
    hud.layoutUpdates = 0;
    hud.scoreLayout = { updateLayout() { hud.layoutUpdates++; } };
    hud.rowCalls = [];
    for (let i = 1; i <= 4; i++) {
        const slot = {
            node: new FakeNode(),
            render(data: unknown) { hud.scoreCalls.push(data); return true; },
        };
        hud[`scoreSlot${i}`] = slot;
    }
    const rowNodes: { getComponent: () => unknown }[] = [];
    const makeRowNode = (index: number) => ({
        getComponent: () => ({
            node: new FakeNode(),
            render(data: Record<string, unknown>) { hud.rowCalls.push({ index, ...data }); },
        }),
    });
    hud.playerListWidget = { top: 159, updateAlignment() {} };
    hud.playerList = {
        totalCount: 0,
        isValid: true,
        setTotalCount(count: number) {
            this.totalCount = count;
            while (rowNodes.length < count) rowNodes.push(makeRowNode(rowNodes.length));
        },
        getItemByIndex(index: number) { return rowNodes[index] ?? null; },
    };
    // ⚠️ 不要在这里覆盖 `scheduleOnce`/`unschedule` —— 夹具的 `FakeComponent` 已经把它们
    // 记进 `hud.scheduled`，测试靠 `hud.scheduled` 手动跑"下一帧"的回调（覆盖会让拖动用例变红）。
    const model = {
        snapshot: { playerGold: 123.9, artifactReadyUses: 1, artifactCharge: 0, artifactCooldown: 0, status: 'playing', resultReason: '', units: [
            { owner: 'player', battleState: 'idle' }, { owner: 'player', battleState: 'dead' },
            { owner: 'enemy', battleState: 'attack' }, { owner: 'enemy', battleState: 'move' },
        ] },
        remainingSeconds: 60.1, unitCap: 100, playerTerritoryCount: 70, enemyTerritoryCount: 68, playerBonds: ['羁绊A'],
        artifactChargeFull: 100, artifactMaxStored: 2, artifactCooldownDuration: 1,
        // 「多队伍」后 HUD 按**席位**渲染：`owners` 给席位序，`territoryCountOf` 给逐席地块数。
        // 2 人局只给 2 席（后两格应被 render 关掉）。
        owners: ['player', 'enemy'] as const,
        territoryCountOf(owner: string) { return owner === 'player' ? 70 : owner === 'enemy' ? 68 : 0; },
    };
    return { hud, model, mgr, view, events, hudModule: context.exports };
}

/** 推进 HUD 的动画时钟（镜头补间 / 金币跳动都由 update(dt) 驱动）。 */
function advanceHud(hud: { update(dt: number): void }, seconds: number): void {
    hud.update(seconds);
}

test('开局先以居中全景展示完整棋盘，再收进倍率区间的中点档位', () => {
    const { hud, mgr } = createHud();
    hud.initialize();
    const overviewScale = hud.mapLayer.scale.x;
    assert.ok(overviewScale > 0 && overviewScale < 1, '起手应缩到全景倍率');
    assert.equal(hud.mapLayer.scale.x, hud.mapLayer.scale.y);
    assert.equal(hud.mapLayer.position.x, 0);
    assert.equal(hud.mapLayer.position.y, 0);
    advanceHud(hud, 0.2);
    assert.equal(hud.mapLayer.scale.x, overviewScale, '全景停留期间保持不动');
    advanceHud(hud, 2);
    //  2026-12-04 需求：初始镜头高度 = 最高档与最低档的中间值（缺省 0.6~1.2 ⇒ 0.9），不再是 1。
    assert.equal(hud.mapLayer.scale.x, 0.9, '推镜终点 = 区间中点');
    assert.equal(hud.mapLayer.scale.y, 0.9);
    assert.equal(hud.mapLayer.position.x, 0);
    assert.equal(hud.mapLayer.position.y, 0);
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(hud.mapLayer.scale.x, 0.9, '重复初始化不应重复播放开局镜头');
});

test('开局镜头停在我方主城那一格，而不是整盘中心（3 / 4 人图上中心落在中立空白处）', () => {
    // 复刻 3 人图（standard_3）的取样：主城在左下角，明显偏离整盘中心。
    const hexes = [{ x: -500, y: -500 }, { x: 500, y: 700 }];
    const { hud, view, mgr } = createHud(hexes);
    // 落点按工程真源换算（`mapToViewX/Y`），别手抄数字 —— 抄错会静默变成"断言在测一个错的东西"。
    const home = { x: view.mapToViewX(-300), y: view.mapToViewY(-400) };
    // centerAt 复刻 HUD 的 mapCenterAtScale，**连 `|| 0` 一起抄** ——
    // 少了它期望值是 -0 而实际是 0，assert.equal 用 Object.is 判 -0 !== 0，
    // 报出来是"0 不等于 -0"，完全看不出是公式抄漏了一个归一化。
    const centerAt = (scale: number) => ({
        x: -(view.mapToViewX(-500) + view.mapToViewX(500)) / 2 * scale || 0,
        y: -(view.mapToViewY(-500) + view.mapToViewY(700)) / 2 * scale || 0,
    });
    const center = centerAt(1);
    hud.setMapFocus(home);
    hud.initialize();
    // 全景起始仍是整盘中心（要看得见完整棋盘），只有收尾落点改。
    const startScale = hud.mapLayer.scale.x;
    assert.ok(startScale > 0 && startScale < 1, `全景应是缩小的整盘视图，实际 ${startScale}`);
    assert.ok(Math.abs(hud.mapLayer.position.x / startScale - centerAt(1).x) < 1e-6, '全景起点 X 居中');
    assert.ok(Math.abs(hud.mapLayer.position.y / startScale - centerAt(1).y) < 1e-6, '全景起点 Y 居中');
    advanceHud(hud, 2);

    assert.notEqual(hud.mapLayer.position.x, center.x, '落点不应停在整盘中心 X');
    assert.notEqual(hud.mapLayer.position.y, center.y, '落点不应停在整盘中心 Y');
    // 镜头要真的朝己方挪（不是换了个中心那么简单）：主城那一格必须落在视口内。
    const onScreenX = home.x * hud.mapLayer.scale.x + hud.mapLayer.position.x;
    const onScreenY = home.y * hud.mapLayer.scale.y + hud.mapLayer.position.y;
    assert.ok(Math.abs(onScreenX) <= 360, `主城应落在视口内 X，实际 ${onScreenX}`);
    assert.ok(Math.abs(onScreenY) <= 640, `主城应落在视口内 Y，实际 ${onScreenY}`);
    assert.ok(
        Math.abs(hud.mapLayer.position.x - center.x) + Math.abs(hud.mapLayer.position.y - center.y) > 1,
        '镜头相对整盘中心必须有位移',
    );
});

test('落点必须活过 resize 夹取：夹取后再夹一次不动，否则镜头会自己弹回整盘中心', () => {
    const hexes = [{ x: -500, y: -500 }, { x: 500, y: 700 }];
    const { hud, view, mgr } = createHud(hexes);
    hud.onLoad(); // 引擎在节点激活时触发一次：监听在此绑定（规范 7.2），initialize 不再负责绑事件
    hud.setMapFocus({ x: view.mapToViewX(-300), y: view.mapToViewY(-400) });
    hud.initialize();
    advanceHud(hud, 2);
    const settled = { x: hud.mapLayer.position.x, y: hud.mapLayer.position.y };
    // 触发一次视口尺寸变化 —— applyMapOffset 会重新夹取
    hud.mapViewport.transform.width = 900;
    hud.mapViewport.emit('size');
    assert.equal(hud.mapLayer.position.x, settled.x, 'resize 后落点不应被弹走');
    assert.equal(hud.mapLayer.position.y, settled.y, 'resize 后落点不应被弹走');
});

test('没给落点时退回整盘中心（2 人图与旧行为一致）', () => {
    const hexes = [{ x: -500, y: -500 }, { x: 500, y: 700 }];
    const { hud, view, mgr } = createHud(hexes);
    // 整盘中心与缩放无关，按当前倍率换算 —— 初始档 0.9 后不能再用 1:1 的坐标比对。
    const centerAt = (scale: number) => ({
        x: -(view.mapToViewX(-500) + view.mapToViewX(500)) / 2 * scale || 0,
        y: -(view.mapToViewY(-500) + view.mapToViewY(700)) / 2 * scale || 0,
    });
    hud.initialize();
    advanceHud(hud, 2);
    const center = centerAt(hud.mapLayer.scale.x);
    assert.equal(hud.mapLayer.position.x, center.x);
    assert.equal(hud.mapLayer.position.y, center.y);
});

test('结算拉远仍回整盘居中，不受开局落点影响', () => {
    const hexes = [{ x: -500, y: -500 }, { x: 500, y: 700 }];
    const { hud, view, mgr } = createHud(hexes);
    const center = {
        x: -(view.mapToViewX(-500) + view.mapToViewX(500)) / 2 || 0,
        y: -(view.mapToViewY(-500) + view.mapToViewY(700)) / 2 || 0,
    };
    hud.setMapFocus({ x: view.mapToViewX(-300), y: view.mapToViewY(-400) });
    hud.initialize();
    advanceHud(hud, 2);
    hud.startSettlementOverview();
    assert.equal(hud.settlementOverviewSettled, false, '结算镜头由 update 推进');
    advanceHud(hud, 1);
    assert.equal(hud.settlementOverviewSettled, true);
    // 结算拉到 overviewScale（不是 1），按 `位置 / 缩放` 断言整盘居中。
    const scale = hud.mapLayer.scale.x;
    assert.ok(scale > 0 && scale < 1, `结算应拉远到整盘视图，实际 ${scale}`);
    assert.ok(Math.abs(hud.mapLayer.position.x / scale - center.x) < 1e-6, '结算要看整盘，必须居中');
    assert.ok(Math.abs(hud.mapLayer.position.y / scale - center.y) < 1e-6, '结算要看整盘，必须居中');
});

test('buildPlayerHomeFocus 恒取 homes[0]（我方主城），与人数无关；select 图未选点时不给落点', () => {
    const { buildPlayerHomeFocus, mapToViewX, mapToViewY } = loadPureModule('assets/script/app/zcds/view/ZCGameViewUtil.ts');

    // 3 / 4 人图：homes 有 3~4 项，落点必须始终是第 0 项（我方），不能被长度带偏。
    const hexes = [
        { x: -100, y: -100 }, { x: 0, y: 0 }, { x: 100, y: 100 },
        { x: -200, y: 200 }, { x: 200, y: -200 },
    ];
    for (const homes of [[0], [0, 2], [0, 2, 4], [0, 2, 4, 1]]) {
        const focus = buildPlayerHomeFocus({ homes, playerHomeId: -1, hexes });
        assert.deepEqual(focus, { x: mapToViewX(-100), y: mapToViewY(-100) }, `homes=${JSON.stringify(homes)}`);
    }
    // 无 homes 时退回 playerHomeId（v1 / v2 老图口径）
    assert.deepEqual(
        buildPlayerHomeFocus({ playerHomeId: 2, hexes }),
        { x: mapToViewX(100), y: mapToViewY(100) },
    );
    // select 图：homes 只是默认建议，真正主城要等选点 ⇒ 不给落点
    assert.equal(buildPlayerHomeFocus({ homes: [0], playerHomeId: 0, cityMode: 'select', hexes }), null);
    // 没定主城（homes 空 + playerHomeId = -1）
    assert.equal(buildPlayerHomeFocus({ homes: [], playerHomeId: -1, hexes }), null);
});

test('每张工程地图的开局落点都成立：主城在屏内、且不被 resize 弹走', () => {
    const { buildPlayerHomeFocus, mapToViewX, mapToViewY, ZC_HEX_VIEW_WIDTH, ZC_HEX_VIEW_HEIGHT } =
        loadPureModule('assets/script/app/zcds/view/ZCGameViewUtil.ts');
    const mapConfig = loadPureModule('assets/script/app/zcds/model/ZCMapConfig.ts');
    const dir = assetPath('config/maps');
    // 与 HUD 的常量保持一致（ZCGameHUDView 的 MAP_EDGE_MARGIN_* 与 prefab 上的 720×1280 视口）
    const VIEW_W = 720, VIEW_H = 1280, MARGIN_X = 80, MARGIN_Y = 230;
    let checked = 0;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        mapConfig.configureZCMap(JSON.parse(readFileSync(join(dir, file), 'utf8')));
        const hexes = mapConfig.ZC_HEX_CONFIG;
        const focus = buildPlayerHomeFocus({
            homes: mapConfig.ZC_MAP_HOMES,
            playerHomeId: mapConfig.ZC_PLAYER_HOME_ID,
            cityMode: mapConfig.ZC_MAP_CITY_MODE,
            hexes,
        });
        const xs = hexes.map((h: { x: number }) => mapToViewX(h.x));
        const ys = hexes.map((h: { y: number }) => mapToViewY(h.y));
        const bounds = {
            minX: Math.min(...xs) - ZC_HEX_VIEW_WIDTH / 2, maxX: Math.max(...xs) + ZC_HEX_VIEW_WIDTH / 2,
            minY: Math.min(...ys) - ZC_HEX_VIEW_HEIGHT / 2, maxY: Math.max(...ys) + ZC_HEX_VIEW_HEIGHT / 2,
        };
        const center = { x: -(bounds.minX + bounds.maxX) / 2, y: -(bounds.minY + bounds.maxY) / 2 };
        const limitX = Math.max(0, (bounds.maxX - bounds.minX) / 2 - VIEW_W / 2 + MARGIN_X);
        const limitY = Math.max(0, (bounds.maxY - bounds.minY) / 2 - VIEW_H / 2 + MARGIN_Y);
        const clamp = (x: number, y: number) => ({
            x: Math.max(center.x - limitX, Math.min(center.x + limitX, x)),
            y: Math.max(center.y - limitY, Math.min(center.y + limitY, y)),
        });
        // select 图未选点时没有落点，走整盘中心 —— 那是预期行为，不参与落点断言
        if (!focus) continue;
        const rest = clamp(-focus.x, -focus.y);
        // ① 主城那一格在视口内 ② 夹取幂等（resize 不会把镜头弹走）
        assert.ok(Math.abs(focus.x + rest.x) <= VIEW_W / 2, `${file}: 主城 X 出屏 ${(focus.x + rest.x).toFixed(1)}`);
        assert.ok(Math.abs(focus.y + rest.y) <= VIEW_H / 2, `${file}: 主城 Y 出屏 ${(focus.y + rest.y).toFixed(1)}`);
        const again = clamp(rest.x, rest.y);
        assert.ok(
            Math.abs(again.x - rest.x) < 0.01 && Math.abs(again.y - rest.y) < 0.01,
            `${file}: 落点会被 resize 弹走`,
        );
        checked += 1;
    }
    assert.ok(checked >= 8, `应至少覆盖 8 张固定主城图，实际 ${checked}`);
});

test('HUD 按区域刷新：顶部计时与金币、逐席位地块数与兵力', () => {
    const { hud, model, mgr } = createHud();
    hud.initialize();
    hud.setSeatProfiles(new Map([
        ['player', { name: '蓝方', headKey: '' }],
        ['enemy', { name: '红方', headKey: '' }],
    ]) as any);
    // ★★ 自选主城的**选点阶段**专用：那时 `ZCGame.update` 会在 `if (this.spawnSelection)` 里
    // 提前 return、`this.model` 也还没建 ⇒ `render` 一次都不会跑。
    // 所以 `setSeatProfiles` 必须**当场**把四行刷出来，否则左侧只有 prefab 默认的
    // 「四个圆盘 + 空名字、没头像」（真机实测症状）。
    assert.equal(hud.rowCalls.length, 2, '★setSeatProfiles 必须立刻刷行（选点阶段没有 render）');
    assert.equal(hud.rowCalls[0].name, '蓝方');
    assert.equal(hud.rowCalls[1].name, '红方');
    assert.equal(hud.rowCalls[0].unitText, null, '★选点阶段还没有兵力数据 ⇒ 兵力整组收掉');
    hud.rowCalls.length = 0;
    hud.render(model);
    assert.equal(hud.timeLabel.string, '1:01');
    assert.equal(hud.goldLabel.string, '123');
    // ⚠️ `scoreCalls` 是**累积**的（render 每帧都往里push），所以只 render 这一次再断言。
    //    之前多render 了一次却忘了清，结果条数翻倍（4 !== 2）。
    // 顶部四格：2 人局只给 2 席 ⇒ 只该渲染 2 格；地块数 70 / 68 都 > 0 ⇒ 都不显示红 X。
    // ⚠️ 逐字段 `assert.equal`，不用 `deepEqual`：`render` 里 new 出来的对象是在
    //    `runInNewContext` 的**另一个 realm** 里造的，原型不同 ⇒ deepEqual 会报
    //    "same structure but not reference-equal"（踩过）。
    assert.equal(hud.scoreCalls.length, 2, '只有 2 个席位 ⇒ 只该渲染 2 格');
    assert.equal(hud.scoreCalls[0].value, 70);
    assert.equal(hud.scoreCalls[0].finished, false);
    assert.equal(hud.scoreCalls[1].value, 68);
    assert.equal(hud.scoreCalls[1].finished, false);
    // 70 > 68 ⇒ 第 1 格唯一领先；横向 Layout 自动居中。
    assert.equal(hud.scoreCalls[0].leading, true, '★地块数唯一领先的那格才变大');
    assert.equal(hud.scoreCalls[1].leading, false);
    assert.equal(hud.layoutUpdates, 1, '尺寸或人数变化后刷新 Layout');
    // 左侧四行：名字来自席位档案；**兵力四行都显示**（2026-10-09 用户要求，设计稿只画了第 1 行），
    // 按 `unit.owner` 现数活口（夹具里 player 1 个非 dead、enemy 2 个非 dead）。
    assert.equal(hud.rowCalls.length, 2);
    assert.equal(hud.rowCalls[0].name, '蓝方');
    assert.equal(hud.rowCalls[0].unitText, '1/100');
    assert.equal(hud.rowCalls[1].name, '红方');
    assert.equal(hud.rowCalls[1].unitText, '2/100', '★兵力四行都显示（不再只第 1 行）');
});

test('塔防局玩家列表只保留本人行：其他 NPC 席位的头像与名字不展示，切回普通对局恢复', () => {
    const { hud, model } = createHud();
    hud.setDefenceMode(true);
    hud.initialize();
    const profiles = new Map([
        ['player', { name: '我方玩家', headKey: '' }],
        ['enemy', { name: '敌方NPC', headKey: '' }],
    ]) as any;
    hud.setSeatProfiles(profiles);
    assert.equal(hud.playerList.totalCount, 1, '塔防选点阶段也只刷本人一行');
    assert.equal(hud.rowCalls[0].owner, 'player');
    assert.equal(hud.rowCalls[0].name, '我方玩家');
    hud.rowCalls.length = 0;
    hud.render({ ...model, defenceWaveProgress: { spawnedWaves: 1 } } as any);
    assert.equal(hud.playerList.totalCount, 1, '塔防战斗中 NPC 行不展示');
    assert.deepEqual(hud.rowCalls.map((row: { owner: string }) => row.owner), ['player']);
    assert.equal(hud.rowCalls[0].name, '我方玩家');
    assert.equal(hud.rowCalls[0].unitText, '1/100', '本人行的兵力仍按原席位数据');

    // 切回普通匹配局：两行整组恢复（虚拟列表复用不能残留塔防过滤）。
    const normal = createHud();
    normal.hud.initialize();
    normal.hud.setSeatProfiles(new Map([
        ['player', { name: '蓝方', headKey: '' }],
        ['enemy', { name: '红方', headKey: '' }],
    ]) as any);
    assert.equal(normal.hud.playerList.totalCount, 2);
    normal.hud.rowCalls.length = 0;
    normal.hud.render(normal.model);
    assert.deepEqual(normal.hud.rowCalls.map((row: { owner: string }) => row.owner), ['player', 'enemy']);
});

test('神器按钮可释放时画一圈 3px 边缘光并呼吸；不可释放即熄、再亮从最暗起表', () => {
    const { hud, model, hudModule } = createHud();
    const {
        zcArtifactGlowOpacity, ARTIFACT_GLOW_WIDTH_PX, ARTIFACT_GLOW_PERIOD_SECONDS,
        ARTIFACT_GLOW_MIN_OPACITY, ARTIFACT_GLOW_MAX_OPACITY,
    } = hudModule;
    // 纯函数口径先行：两端最暗、半周期最亮、非法入参退最暗（NaN 会让整圈光消失且零报错）。
    assert.equal(ARTIFACT_GLOW_WIDTH_PX, 3, '需求原文「大约 3px」');
    assert.equal(zcArtifactGlowOpacity(0), ARTIFACT_GLOW_MIN_OPACITY);
    assert.equal(zcArtifactGlowOpacity(ARTIFACT_GLOW_PERIOD_SECONDS / 2), ARTIFACT_GLOW_MAX_OPACITY);
    assert.equal(zcArtifactGlowOpacity(ARTIFACT_GLOW_PERIOD_SECONDS), ARTIFACT_GLOW_MIN_OPACITY, '整周期回到最暗');
    assert.equal(zcArtifactGlowOpacity(Number.NaN), ARTIFACT_GLOW_MIN_OPACITY);
    assert.equal(zcArtifactGlowOpacity(-1), ARTIFACT_GLOW_MIN_OPACITY);
    const rising = zcArtifactGlowOpacity(ARTIFACT_GLOW_PERIOD_SECONDS / 4);
    assert.ok(rising > ARTIFACT_GLOW_MIN_OPACITY && rising < ARTIFACT_GLOW_MAX_OPACITY, '1/4 周期应在两档之间');

    hud.initialize();
    hud.render(model); // 夹具默认：readyUses 1 / 无冷却 / playing ⇒ 可释放
    assert.ok(hud.artifactGlow.color, '可释放必须给光环 Sprite 染色');
    // 环心落在按钮外缘：119 / 2 + 3 / 2 = 61 ⇒ 尺寸 61 * 2 + 2 = 124。
    assert.equal(hud.artifactGlow.node.transform.width, 124, '环尺寸要按按钮 UITransform 现算');
    assert.equal(hud.artifactGlow.node.transform.height, 124);
    assert.equal(hud.artifactGlowOpacity.opacity, ARTIFACT_GLOW_MIN_OPACITY, '起表是最暗，不能一上来就最亮');

    hud.update(ARTIFACT_GLOW_PERIOD_SECONDS / 2);
    assert.equal(hud.artifactGlowOpacity.opacity, ARTIFACT_GLOW_MAX_OPACITY, '半周期到最亮');
    hud.update(ARTIFACT_GLOW_PERIOD_SECONDS / 2);
    assert.equal(hud.artifactGlowOpacity.opacity, ARTIFACT_GLOW_MIN_OPACITY, '跑满一圈接着下一圈');

    // 不可释放（次数用光）⇒ 熄，且熄灭后 update 不再点亮。
    hud.render({ ...model, snapshot: { ...model.snapshot, artifactReadyUses: 0 } });
    assert.equal(hud.artifactGlowOpacity.opacity, 0, '不可释放必须熄灭');
    hud.update(1);
    assert.equal(hud.artifactGlowOpacity.opacity, 0, '熄了以后 update 不该再写亮度');
    // 冷却中同样算不可释放（与图标去灰同一个判据）。
    hud.render({ ...model, snapshot: { ...model.snapshot, artifactCooldown: 0.5 } });
    assert.equal(hud.artifactGlowOpacity.opacity, 0, '冷却中不亮');

    // 重新可用：从最暗重新起表，而不是接上一段停在最亮；尺寸没变不重复写。
    hud.render(model);
    assert.equal(hud.artifactGlowOpacity.opacity, ARTIFACT_GLOW_MIN_OPACITY, '再亮必须重新起表');
    assert.equal(
        hud.artifactGlow.colorWrites, 1,
        '按钮尺寸没变就不该重复刷新光环',
    );
});

test('拿到一次次数（×N 上涨）时按钮播一圈扩散光环：0.45s 扩到 1.55 倍并淡出', () => {
    const { hud, model, hudModule } = createHud();
    const {
        zcArtifactBurstOpacity, zcArtifactBurstScale, ARTIFACT_BURST_SECONDS, ARTIFACT_BURST_SCALE,
        ARTIFACT_BURST_WIDTH_PX, ARTIFACT_BURST_START_OPACITY,
    } = hudModule;
    // 纯函数口径：起手最亮、末尾归零、非法入参一律 0（NaN 会让 UIOpacity 卡死）。
    assert.equal(zcArtifactBurstOpacity(0), ARTIFACT_BURST_START_OPACITY);
    assert.equal(zcArtifactBurstOpacity(ARTIFACT_BURST_SECONDS), 0);
    assert.equal(zcArtifactBurstOpacity(ARTIFACT_BURST_SECONDS * 2), 0, '超时之后一直是 0');
    assert.equal(zcArtifactBurstOpacity(-1), 0);
    assert.equal(zcArtifactBurstOpacity(Number.NaN), 0);
    const midway = zcArtifactBurstOpacity(ARTIFACT_BURST_SECONDS / 2);
    assert.ok(midway > 0 && midway < ARTIFACT_BURST_START_OPACITY, '半程要淡下去');
    assert.equal(zcArtifactBurstScale(0), 1);
    assert.equal(zcArtifactBurstScale(ARTIFACT_BURST_SECONDS), ARTIFACT_BURST_SCALE);
    assert.equal(zcArtifactBurstScale(ARTIFACT_BURST_SECONDS * 5), ARTIFACT_BURST_SCALE, '越界夹在终点，不外抛');

    hud.initialize();
    // 首帧只记基线：一进对局就炸一圈是噪音（此时 ×N = 0）。
    hud.render({ ...model, snapshot: { ...model.snapshot, artifactReadyUses: 0 } });
    assert.equal(hud.artifactBurstOpacity.opacity, 0, '首帧不许播爆发');

    // ×0 → ×1：播一次，尺寸与呼吸光同半径口径（(61 + 5) * 2 + 2 = 134）。
    hud.render(model);
    assert.ok(hud.artifactBurst.color, '爆发环必须给 Sprite 染色');
    assert.equal(hud.artifactBurst.node.transform.width, (61 + ARTIFACT_BURST_WIDTH_PX) * 2 + 2);
    assert.equal(hud.artifactBurstOpacity.opacity, ARTIFACT_BURST_START_OPACITY, '起手最亮');
    assert.equal(hud.artifactBurst.node.scale.x, 1, '起手 1 倍');

    // 同一档连看若干帧：只是「和上一拍相同」，不许重播（`render` 每 0.15s 一次）。
    hud.render(model);
    assert.equal(
        hud.artifactBurst.colorWrites, 1,
        '同一档位不该重复刷新/重播',
    );

    hud.update(ARTIFACT_BURST_SECONDS / 2);
    assert.ok(hud.artifactBurstOpacity.opacity < ARTIFACT_BURST_START_OPACITY, '半程开始淡');
    assert.ok(hud.artifactBurst.node.scale.x > 1, '半程已经扩出去');

    hud.update(ARTIFACT_BURST_SECONDS);
    assert.equal(hud.artifactBurstOpacity.opacity, 0, '走完收干净');
    assert.equal(hud.artifactBurst.node.scale.x, 1, '缩放复位，下一发不用先清场');
});

test('自选顶栏不盖住第一位玩家，重复切换后回到预制体设定的战斗位置', () => {
    const { hud } = createHud();
    const data = JSON.parse(readFileSync(assetPath('ui/ZCGameHUD.prefab'), 'utf8'));
    const spawn = JSON.parse(readFileSync(assetPath('ui/ZCSpawnSelection.prefab'), 'utf8'));
    const binding = data.find(item => item.playerListWidget);
    const widget = data[binding.playerListWidget.__id__];
    assert.equal(widget.__type__, 'cc.Widget');
    assert.equal(widget.node.__id__, data[binding.playerList.__id__].node.__id__);
    const band = spawn.findIndex(item => item._name === 'SpawnInfoBand');
    const top = spawn.find(item => item.__type__ === 'cc.Widget' && item.node.__id__ === band)._top;
    const height = spawn.find(item => item.__type__ === 'cc.UITransform' && item.node.__id__ === band)._contentSize.height;
    hud.spawnListTop = binding.spawnListTop;
    hud.playerListWidget.top = widget._top;
    hud.onLoad();
    hud.initialize();
    hud.setSpawnSelectionMode(true);
    hud.setSpawnSelectionMode(true);
    assert.ok(hud.playerListWidget.top > top + height);
    hud.setSpawnSelectionMode(false);
    assert.equal(hud.playerListWidget.top, widget._top);
});

test('普通对局倒计时最后十秒金色、三秒红色，塔防与重开恢复常色', () => {
    const { hud, model } = createHud();
    hud.initialize();
    const { ZC_COUNTDOWN_COLORS: colors } = loadPureModule('assets/script/app/zcds/view/ZCTheme.ts');
    for (const [remainingSeconds, color] of [
        [10.01, colors.normal], [10, colors.warning], [3.01, colors.warning],
        [3, colors.urgent], [0, colors.urgent], [null, colors.normal], [60, colors.normal],
    ] as const) {
        hud.render({ ...model, remainingSeconds });
        assert.deepEqual(hud.timeLabel.color, color);
    }
});

test('塔防 HUD 不保留三分钟倒计时，切回普通对战恢复计时', () => {
    const { hud, model } = createHud();
    hud.initialize();
    hud.render(model);
    assert.equal(hud.timeLabel.string, '1:01');
    hud.render({ ...model, remainingSeconds: null, defenceWaveProgress: { spawnedWaves: 1 } });
    assert.equal(hud.topInfoPanel.active, false);
    assert.equal(hud.timeLabel.string, '', '无时限模式清除上一局剩余时间');
    hud.render(model);
    assert.equal(hud.timeLabel.string, '1:01');
});

test('四格顶栏：领先者变化和并列时，尺寸状态同步交给 Layout', () => {
    const { hud, mgr } = createHud();
    const four = ['player', 'enemy', 'enemy2', 'enemy3'] as const;
    const counts: Record<string, number> = { player: 10, enemy: 20, enemy2: 30, enemy3: 40 };
    const model = {
        snapshot: {
            playerGold: 0, artifactReadyUses: 0, artifactCharge: 0, artifactCooldown: 0,
            artifactChargeFull: 100, artifactMaxStored: 3, artifactCooldownDuration: 1,
            status: 'playing', resultReason: '', units: [],
        },
        remainingSeconds: 60, unitCap: 100,
        owners: four,
        territoryCountOf: (owner: string) => counts[owner] ?? 0,
    };
    hud.scoreCalls.length = 0;
    hud.render(model);
    const lead = (i: number) => hud.scoreCalls[i].leading;
    // 第 4 席唯一领先，其余保持普通尺寸。
    assert.deepEqual([lead(0), lead(1), lead(2), lead(3)], [false, false, false, true]);
    assert.equal(hud.layoutUpdates, 1);

    // 换领先者：旧格恢复普通尺寸，新格变大。
    counts.enemy3 = 5;
    counts.enemy = 99;
    hud.scoreCalls.length = 0;
    hud.render(model);
    assert.deepEqual([lead(0), lead(1), lead(2), lead(3)], [false, true, false, false], '★换领先者后标记跟着换');
    assert.equal(hud.layoutUpdates, 2);

    // 并列第一 ⇒ 全部恢复普通尺寸。
    counts.enemy = 50;
    counts.enemy2 = 50;
    hud.scoreCalls.length = 0;
    hud.render(model);
    assert.deepEqual([lead(0), lead(1), lead(2), lead(3)], [false, false, false, false], '★并列第一不算领先');
    assert.equal(hud.layoutUpdates, 3);
});

test('神器三态与进度同步；不可充能时按钮仍可点，只有结算后才禁用', () => {
    const { hud, model, events, mgr } = createHud();
    let uses = 0;
    hud.onLoad(); // 引擎在节点激活时触发一次：按钮点击监听在此绑定（规范 7.2）
    // 控制器那侧就是这么接的（`ZCGame.bindHudEvents`）：视图只 emit，谁订阅谁处理。
    mgr.on(events.ZCGameUiEvent.UseArtifact, () => { uses += 1; });
    hud.initialize();
    for (const [usesCount, charge, cooldown, status, ready, progress] of [
        [0, 50, 0, 'playing', false, 0.5],
        [1, 0, 0.5, 'playing', false, 0.5],
        [1, 25, 0, 'playing', true, 0.25],
        [2, 0, 0, 'playing', true, 1],
        [2, 0, 0, 'victory', false, 1],
    ] as const) {
        Object.assign(model.snapshot, { artifactReadyUses: usesCount, artifactCharge: charge, artifactCooldown: cooldown, status, resultReason: '胜利' });
        hud.render(model);
        // 不可充能时按钮**仍须可点**：interactable=false 会让 Button 不再派发 CLICK，
        // 点击被整段静默吞掉，「神器尚未充满」这句原因就永远送不到玩家眼前。
        // 「不可用」的表达交给 grayscale，不靠 interactable。
        assert.equal(hud.artifactButton.interactable, status === 'playing');
        assert.equal(hud.artifactIcon.grayscale, !ready);
        assert.equal(hud.artifactProgress.fillRange, progress);
        assert.equal(hud.artifactCountLabel.string, `×${usesCount}`);
        hud.artifactButton.node.emit('click');
    }
    // 5 行里 4 行 status='playing' → 每一下点击都送达动作层（由模型决定成败与文案）；
    // 只有结算后那一行不再派发。
    assert.equal(uses, 4);
});

test('五个按钮各自派发对应意图事件（视图不再持有任何回调）', () => {
    // 事件化之后视图**不知道**上层有没有接：点一下就必须派发。
    // 「漏接」的风险从视图侧搬到了控制器侧（`ZCGame.bindHudEvents`），由 wiring 用例钉住。
    const { hud, model, events, mgr } = createHud();
    hud.onLoad();
    const seen: string[] = [];
    // 契约是**全界面共用**的（还含结算页 / 选点的意图），这里只取 HUD 那 5 个来对表。
    // 2026-12-16：书本（HurtBtn）已删；柱状图 RankBtn 改为打开战斗统计，局内不再有排行榜入口。
    const hudEvents = ['UseArtifact', 'OpenGuide', 'OpenDamageStats', 'Retreat', 'ResetCamera'] as const;
    for (const key of hudEvents) {
        mgr.on(events.ZCGameUiEvent[key], () => seen.push(events.ZCGameUiEvent[key]));
    }
    hud.initialize();
    hud.render(model);
    hud.rankButton.node.emit('click');
    hud.guideButton.node.emit('click');
    hud.artifactButton.node.emit('click');
    hud.retreatButton.node.emit('click');
    hud.resetCameraButton.node.emit('click');
    assert.deepEqual(
        [...seen].sort(),
        hudEvents.map((key) => events.ZCGameUiEvent[key]).sort(),
        '★五个按钮必须各自派发自己的意图事件 —— 少一个就是那个按钮点了没反应',
    );
});

test('神器 / 撤退在非对局进行中不派发（按钮也置灰）', () => {
    const { hud, model, events, mgr } = createHud();
    hud.onLoad();
    const seen: string[] = [];
    mgr.on(events.ZCGameUiEvent.UseArtifact, () => seen.push('artifact'));
    mgr.on(events.ZCGameUiEvent.Retreat, () => seen.push('retreat'));
    hud.initialize();
    model.snapshot.status = 'victory';
    hud.render(model);
    assert.equal(hud.artifactButton.interactable, false);
    assert.equal(hud.retreatButton.interactable, false);
    hud.artifactButton.node.emit('click');
    hud.retreatButton.node.emit('click');
    assert.deepEqual(seen, [], '结算后神器与撤退都不该再派发');
});

test('视口组件由 prefab 保证：全类只在缓存 getter 里查一次，且直写不再判空', () => {
    const HUD_SRC = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    // MapScrollView/view 在 ZCGameHUD.prefab 上静态挂着 UITransform，且全工程无人给 mapViewport 赋值
    // ⇒取不到就是 prefab 错误，应当场爆，不需要降级分支。
    // 2026-10-16（R22 相机）：`mapOverviewScale` / `fitMapBackground` / `clampMapOffset` 各查一遍，
    // 再加双指缩放的锚点换算就是四处 ⇒ 收敛成 `mapViewportTransform` 一处缓存。
    // 不收敛的话，每多一个调用点就多一次「顺手判个空」的机会，这条用例也就守不住了。
    const probes = HUD_SRC.match(/mapViewport\.getComponent\(UITransform\)/g) ?? [];
    assert.equal(probes.length, 1, `只该有 1 处（mapViewportTransform getter），实际 ${probes.length} 处`);
    assert.equal((HUD_SRC.match(/mapViewport\.getComponent\(UITransform\)!/g) ?? []).length, 0,
        '组件查询直接访问，不使用非空断言');
    assert.match(
        HUD_SRC, /private get mapViewportTransform\(\): UITransform/,
        '视口查询要收在 mapViewportTransform getter 里（缓存 + 唯一入口）',
    );
    assert.ok(!/getComponent\(UITransform\);\s*\n\s*if \(!viewport/.test(HUD_SRC), '不应再有「取到不去就退回」的判空分支');
    // 视口尺寸由 Widget 四边拉伸 + ON_WINDOW_RESIZE 决定，恒等于窗口宽高 ⇒ 不可能是 0，
    // 所以 mapOverviewScale 里不应存在 `width > 0` 尺寸兜底。
    assert.ok(!/viewport\.width > 0/.test(HUD_SRC), '不应再有「视口宽高为 0」的尺寸兜底');
    // 正常路径不受影响：视口有尺寸时照常走下去。
    const { hud, model, mgr } = createHud();
    hud.onLoad();
    hud.initialize();
    Object.assign(model.snapshot, { status: 'victory', resultReason: '胜利' });
    hud.render(model);
    hud.startSettlementOverview();
    assert.equal(hud.mapLayer.scale.x > 0, true, '镜头应正常带一个正缩放');
});

test('视口只查一次：缓存之后每帧（applyMapOffset）不再 getComponent', () => {
    const { hud, mgr } = createHud();
    // 布局刷新和拖动夹取共用同一份视口缓存。
    let probes = 0;
    // 在 onLoad 绑定 SIZE_CHANGED 之前替换。
    const viewport = hud.mapViewport as unknown as { getComponent: () => unknown };
    viewport.getComponent = () => { probes += 1; return { width: 720, height: 1280 }; };
    hud.onLoad();
    hud.initialize();
    assert.equal(probes, 1, `initialize 期间应恰好查 1 次视口（缓存），实际 ${probes} 次`);
    probes = 0; // 跳过 initialize 期间的查询，只算运行期的
    hud.mapViewport.emit('size');
    assert.equal(probes, 0, `applyMapOffset 应完全走缓存、一次都不再查视口，实际 ${probes} 次`);
    //  换一局要重新取：`initialize` 把缓存清掉（同一个 HUD 实例复用、万一换了视口节点）。
    hud.initialize();
    assert.equal(probes, 1, '重新 initialize 应重新取一次视口（缓存不跨局复用）');

    // 整个类里只该有 getter 那一处查询。任何地方再往 mapViewport 上加 getComponent 都会红。
    const HUD_SRC = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    const probesInSrc = (HUD_SRC.match(/mapViewport\.getComponent\(UITransform\)/g) ?? []).length;
    assert.equal(probesInSrc, 1, `mapViewport.getComponent 只该有 1 处（mapViewportTransform），实际 ${probesInSrc} 处`);
});

test('SLG 空名字 NPC 在选点阶段和正式战斗均显示第二行敌方信息', async () => {
    const { hud, model } = createHud();
    hud.onLoad();
    hud.initialize();
    const profiles = buildSeatProfiles([
        { campId: 1, roleId: '22211', name: '指挥官:22211', avatarId: '10001' },
        { campId: 2, roleId: '0', name: '', avatarId: '0' },
    ], '22211');
    hud.setSeatProfiles(profiles);
    assert.equal(hud.playerList.totalCount, 2);
    assert.equal(hud.rowCalls[1].name, '');
    hud.rowCalls.length = 0;
    hud.render(model);
    assert.equal(hud.rowCalls[1].owner, 'enemy');
    assert.equal(hud.rowCalls[1].name, '');
    assert.equal(hud.rowCalls[1].unitText, '2/100');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(hud.playerList.totalCount, 2, '空头像异步返回不能删除 NPC 行');
});

test('头像异步到货：HUD 已销毁时不刷行（CCObject.isValid 不能删）', async () => {
    const hexes = [{ x: -500, y: -700 }, { x: 500, y: 700 }];
    const frame = { name: 'head.png' };
    const { hud, mgr } = createHud(hexes, frame);
    hud.onLoad();
    hud.initialize();
    // 头像是异步的：resolve 时 HUD 可能已经 destroy（退出对局）。
    // 此时再刷行就是向已销毁的节点树写了。
    hud.setSeatProfiles(new Map([['player', { name: '蓝方', headKey: 'blue' }]]) as never);
    hud.rowCalls.length = 0;
    hud.isValid = false;
    hud.headFrames = null;
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(hud.headFrames, null, '引擎已清理的头像缓存不能再被异步回调访问');
    assert.equal(hud.rowCalls.length, 0, '已销毁后不应再刷行（会向已销毁节点树写入）');
    // headKey 为空时直接 continue，不走异步分支。
    const { hud: hud2 } = createHud(hexes, frame);
    hud2.onLoad();
    hud2.initialize();
    hud2.setSeatProfiles(new Map([['player', { name: '蓝方', headKey: '' }]]) as never);
    assert.equal(hud2.rowCalls.length, 1, 'headKey 为空时仍要当场刷一遍（选点阶段靠这一遍）');
});

test('重绘回调是稳定引用：unschedule 能撤掉重复排程（方法不是箭头字段时也成立）', () => {
    const { hud, model, mgr } = createHud();
    hud.onLoad();
    hud.initialize();
    hud.setSeatProfiles(new Map([['player', { name: '蓝方', headKey: '' }]]));
    // paintPlayerRows 里是`unschedule(...)` + `scheduleOnce(...)` 配对，靠的是两次拿到同一个函数引用。
    // 若把 repaintPlayerRows 改成每次新建的闭包，unschedule 就拿不到、会重复排程。
    assert.equal(hud.scheduled.length, 1, '应只有一个待跑回调');
    hud.setSeatProfiles(new Map([['player', { name: '蓝方', headKey: '' }]]));
    assert.equal(hud.scheduled.length, 1, '重复设置不得重复排程');
    for (const callback of hud.scheduled) callback.call(hud);
    assert.ok(hud.rowCalls.length > 0, '排程回调应当跑出行数据');
    hud.render(model);
});

test('绑定只在 onLoad 完成一次；重复 initialize 不重复注册；onDestroy 不碰业务状态', () => {
    const { hud, model, events, mgr } = createHud();
    let statsOpens = 0;
    mgr.on(events.ZCGameUiEvent.OpenDamageStats, () => { statsOpens += 1; });
    hud.onLoad(); // 引擎保证 onLoad 每实例只跑一次 ⇒ 没有 bound 守卫（规范 7.2）
    hud.initialize();
    hud.initialize();
    hud.render(model);
    // 战斗统计（原 RankBtn）/ 指南整局都可点（不再按"上层有没有接"来置灰）；神器 / 撤退只在进行中可点。
    assert.equal(hud.rankButton.interactable, true);
    assert.equal(hud.guideButton.interactable, true);
    assert.equal(hud.retreatButton.interactable, true);
    hud.rankButton.node.emit('click');
    assert.equal(statsOpens, 1, '★柱状图 RankBtn 现在派发 OpenDamageStats（战斗统计），不再开排行榜');
    // 重复 initialize 不重复注册监听 ⇒ 再点一次只 +1
    hud.rankButton.node.emit('click');
    assert.equal(statsOpens, 2);
    assert.equal(hud.mapScrollView.enabled, false);
    // 6 = 三条触摸 + 一条 TOUCH_CANCEL + 滚轮缩放（R22）+ SIZE_CHANGED；只在 onLoad 绑一次。
    assert.equal(hud.mapViewport.listeners.length, 6, '棋盘触摸/滚轮监听仍只在 onLoad 绑一次');
    assert.equal(hud.rankButton.node.listeners.length, 1, '按钮点击监听不被 initialize 重复注册');
    //  `onDestroy` 现在**不碰任何业务状态**（视图没有回调可清）⇒ 只要不抛就算过。
    //  ⚠️ 别拿"销毁后再 emit 一次，看 ranks 变不变"当判据：真引擎里监听随节点销毁回收，
    //  而夹具的 `FakeNode` 不会模拟回收，拿它断言等于把一个**夹具假象**固化成设计（规则 263c）。
    hud.onDestroy();
});

test('地图空白处点一下派发 MapBlankClick 意图；拖动 / 双指 / 取消不派发', () => {
    const { hud, events, mgr } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    const seen: string[] = [];
    const onBlank = () => seen.push('blank');
    mgr.on(events.ZCGameUiEvent.MapBlankClick, onBlank);
    try {
        // 普通单指轻点（无移动）：松手派发一次。
        hud.mapViewport.emit('start');
        hud.mapViewport.emit('end', { getAllTouches: () => [] });
        assert.deepEqual(seen, ['blank'], '轻点空白处应派发空白点击意图');
        for (const callback of hud.scheduled) callback.call(hud);

        // 拖动超过阈值：松手不算点击。
        hud.mapViewport.emit('start');
        hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 30, y: 0 }) });
        hud.mapViewport.emit('end', { getAllTouches: () => [] });
        assert.deepEqual(seen, ['blank'], '拖动松手不派发');
        for (const callback of hud.scheduled) callback.call(hud);

        // 双指缩放：两根手指先后抬起都不算点击。
        hud.mapViewport.emit('start', pinchEvent(50));
        hud.mapViewport.emit('move', pinchEvent(100));
        hud.mapViewport.emit('end', { getAllTouches: () => [touchAt(-100, 0)] });
        for (const callback of hud.scheduled) callback.call(hud);
        hud.mapViewport.emit('end', { getAllTouches: () => [] });
        assert.deepEqual(seen, ['blank'], '双指手势结束后不派发空白点击');

        // 触摸被系统取消（CANCEL）：不派发。
        hud.mapViewport.emit('start');
        hud.mapViewport.emit('cancel', { getAllTouches: () => [] });
        assert.deepEqual(seen, ['blank'], 'TOUCH_CANCEL 不算点击');
    } finally {
        mgr.off(events.ZCGameUiEvent.MapBlankClick, onBlank);
    }
});

test('地图拖动标记保持到触摸结束派发后，并随视口尺寸重新约束', () => {
    const { hud, mgr } = createHud();
    hud.onLoad(); // 引擎在节点激活时触发一次：棋盘触摸监听在此绑定（规范 7.2）
    hud.initialize();
    advanceHud(hud, 2);
    hud.mapViewport.emit('start');
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 10000, y: 10000 }) });
    assert.equal(hud.dragMoved, true);
    const oldX = hud.mapLayer.position.x;
    hud.mapViewport.transform.width = 1000;
    hud.mapViewport.emit('size');
    assert.ok(hud.mapLayer.position.x < oldX);
    hud.mapViewport.emit('end');
    assert.equal(hud.dragMoved, true);
    for (const callback of hud.scheduled) callback.call(hud);
    assert.equal(hud.dragMoved, false);
});

test('HUD prefab 的直接引用与嵌套组件引用完整且没有旧字段', () => {
    const read = (name: string) => JSON.parse(readFileSync(assetPath(`ui/${name}.prefab`), 'utf8'));
    const data = read('ZCGameHUD');
    const component = data.find((o: any) => o.mapViewport && o.mapLayer && o.artifactButton);
    for (const key of ['statLabel', 'hintLabel', 'artifactLabel', 'resetButton']) assert.ok(!(key in component));
    // ⚠️ `resetButton` 是**旧字段黑名单**里的名字（历史遗留），和 R22 新加的 `resetCameraButton`
    // 是两回事 —— 别因为名字像就被顺手并进黑名单，那样会把真的绑定当成残留删掉。
    assert.ok('resetCameraButton' in component, '★R22 相机：一键复位按钮必须绑上');
    for (const key of ['mapScrollView', 'mapViewport', 'mapLayer', 'mapBackground', 'timeLabel', 'goldLabel', 'artifactButton', 'artifactIcon', 'artifactProgress', 'artifactCountLabel', 'artifactGlow', 'artifactGlowOpacity', 'rankButton', 'guideButton', 'retreatButton', 'resetCameraButton', 'topInfoPanel', 'bottomInfoPanel', 'leftPanel']) {
        const target = data[component[key].__id__];
        assert.ok(target, key);
        if (target.__type__ !== 'cc.Node') assert.ok(target.node && data[target.node.__id__], key);
    }
    const artifactProgressNode = data.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'ArtifactChargeFill');
    const artifactCountNode = data.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'ArtifactCountLabel');
    assert.ok(artifactProgressNode && artifactCountNode, '神器进度与次数节点由 MCP 创建');
    const artifactButtonNode = data[data[component.artifactButton.__id__].node.__id__];
    assert.equal(data[artifactProgressNode._parent.__id__], artifactButtonNode);
    assert.equal(data[artifactCountNode._parent.__id__], artifactButtonNode);
    const baseSprite = data.find((o: any) => o.__type__ === 'cc.Sprite' && data[o.node?.__id__] === artifactButtonNode);
    const progressSprite = data.find((o: any) => o.__type__ === 'cc.Sprite' && data[o.node?.__id__] === artifactProgressNode);
    // 2026-11-13 按蓝湖「多队伍」设计稿替换为设计稿切图：
    //   底环 `artifact_ring_bg`（暗色，119×119）/ 进度环 `jindutiao_01`（黄色，109×109）。
    // ⚠️ 底环必须是**独立文件**：`jindutiao_bg`（76×17、九宫格 6/6/8/8）是单位血条底槽，
    //    被 `ZCGameUnit` / `ZCGameHex` 引用，直接覆盖它会把血条一起改坏。
    assert.equal(baseSprite._spriteFrame.__uuid__, 'd9617a06-02ba-4635-96cc-b512ff34ea6c@f9941');
    assert.notEqual(baseSprite._spriteFrame.__uuid__, 'c259abc1-2774-41a9-80da-53fbbba0071c@f9941',
        '★底环不能复用血条底槽 jindutiao_bg（ZCGameUnit / ZCGameHex 也在用）');
    assert.equal(progressSprite._spriteFrame.__uuid__, 'd5c69f90-8aa4-4c24-8cc0-66ea05fe7a1c@f9941');
    assert.equal(progressSprite._type, 3, '充能层必须使用 FILLED Sprite');
    assert.equal(progressSprite._fillType, 2, '充能层必须使用 RADIAL 填充');
    assert.ok(data.some((o: any) => o.__type__ === 'cc.Label' && data[o.node?.__id__] === artifactCountNode));
    // ×N 角标贴在**图标右下角**（2026-12-07 用户）：原值 (0, 82) 挂在按钮正上方，像一枚悬浮章。
    // 判据只认象限与相对图标的距离，不改字号/描边 —— 那两项是美术口径。
    const countPos = artifactCountNode._lpos;
    assert.ok(countPos.x > 0 && countPos.y < 0,
        `×N 必须在图标右下象限，实际 (${countPos.x}, ${countPos.y})`);
    assert.ok(countPos.y > -60, '角标不许跑出按钮（按钮半高 59.5）');
    assert.ok(countPos.x < 60, '角标不许跑出按钮（半宽 59.5）');
    // 神器按钮边缘光（2026-12-04）：「激活时边缘发光呼吸，3px 循环」。
    // Glow 必须排在三个内容节点**之后**（手画的环压在图标/进度/角标之上，只露 119 外那 3px），
    // 带 cc.Graphics（线宽 3）与自己那份 UIOpacity（初始 0）。
    const glowNode = data.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'Glow');
    assert.ok(glowNode, '神器按钮缺 Glow 节点（由 tools/ui/add_artifact_button_glow.py 生成）');
    assert.equal(data[glowNode._parent.__id__], artifactButtonNode, 'Glow 必须挂在 ArtifactButton 下');
    const buttonChildNames = artifactButtonNode._children.map((ref: any) => data[ref.__id__]._name);
    const glowIndex = buttonChildNames.indexOf('Glow');
    for (const before of ['ArtifactIcon', 'ArtifactChargeFill', 'ArtifactCountLabel']) {
        assert.ok(buttonChildNames.indexOf(before) < glowIndex, `Glow 必须排在 ${before} 之后`);
    }
    // 拿到一次次数的爆发环（2026-12-07）：排在 Glow 之后、按钮最后（压在所有内容之上）。
    const burstNode = data.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'GlowBurst');
    assert.ok(burstNode, '神器按钮缺 GlowBurst 节点（由 tools/ui/add_artifact_button_burst.py 生成）');
    assert.equal(data[burstNode._parent.__id__], artifactButtonNode, 'GlowBurst 必须挂在 ArtifactButton 下');
    assert.equal(buttonChildNames.indexOf('GlowBurst'), buttonChildNames.length - 1, 'GlowBurst 必须是最后一个子节点');
    assert.ok(buttonChildNames.indexOf('Glow') < buttonChildNames.indexOf('GlowBurst'), '先呼吸、后爆发（爆发压在上面）');
    const burstSprite = data.find((o: any) => o.__type__ === 'cc.Sprite' && data[o.node?.__id__] === burstNode);
    assert.ok(burstSprite, 'GlowBurst 上缺 cc.Sprite（prim_ring）');
    assert.equal(component.artifactBurst.__id__, data.indexOf(burstSprite), '视图必须接的是 GlowBurst 的 Sprite');
    const burstOpacity = data[component.artifactBurstOpacity.__id__];
    assert.equal(burstOpacity.__type__, 'cc.UIOpacity', '爆发淡出只改 UIOpacity');
    assert.equal(burstOpacity._opacity, 0, '初始必须全透明');
    const glowSprite = data.find((o: any) => o.__type__ === 'cc.Sprite' && data[o.node?.__id__] === glowNode);
    assert.ok(glowSprite, 'Glow 上缺 cc.Sprite（prim_ring）');
    assert.equal(component.artifactGlow.__id__, data.indexOf(glowSprite), '视图必须接的是 Glow 的 Sprite');
    const glowOpacity = data[component.artifactGlowOpacity.__id__];
    assert.equal(glowOpacity.__type__, 'cc.UIOpacity', '★呼吸只改 UIOpacity，不能每帧重画 Graphics');
    assert.equal(glowOpacity._opacity, 0, '初始必须全透明：不可释放时不能先亮一帧');
    // 两方时代的三个嵌套实例（LeftPlayer / RightPlayer / GameVS）已随 HUD 多队伍改造删除，
    // 根节点上的 `targetOverrides` 必须**一起清干净**。
    //
    // ⚠️ 旧断言是「遍历这三个 key，检查条目存在 + source 指向本组件 + targetInfo.localID 能在源 prefab 里找到」
    // —— 这三条对 **`target: null` 的悬空条目**同样成立（source 还在、targetInfo 还在），
    // 所以实例删掉之后它**照样是绿的**（实测：3 条悬空条目溜过去一整轮）。
    // 正确判据是「一条都不该有」。
    const rootInfo = data[data[1]._prefab.__id__];
    const dangling = (rootInfo.targetOverrides ?? []).length;
    assert.equal(
        dangling, 0,
        `★根 PrefabInfo 上不该再有 targetOverrides（实测残留 ${dangling} 条悬空条目：`
        + 'propertyPath 指向的字段在组件上已不存在、target 为 null）',
    );
});

test('ZCGameHUDView 的 27 个引用全部声明为 null! 且不再运行时按名找节点', () => {
    const source = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    // 反例断言先剥注释（规则 104）：类注释里会讲旧实现
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    // 「多队伍 + 虚拟列表」后：左侧四行不再是四个静态引用，改成**一个** `playerList`（虚拟列表）。
    // 2026-10-16（R22 相机）：+`mapBackground`（背景改为 prefab 绑定、不再按名找）、
    //   +`resetCameraButton`（镜头一键复位）⇒ 23 → 25。
    // 2026-12-04（神器按钮边缘光）：+`artifactGlow` / `artifactGlowOpacity` ⇒ 25 → 27。
    const refs = ['mapScrollView', 'mapViewport', 'mapLayer', 'mapBackground',
        'scoreLayout', 'scoreSlot1', 'scoreSlot2', 'scoreSlot3', 'scoreSlot4',
        'playerList', 'playerListWidget', 'timeLabel',
        'goldIcon', 'goldLabel', 'artifactButton', 'artifactIcon', 'artifactProgress', 'artifactCountLabel',
        'artifactGlow', 'artifactGlowOpacity',
        'rankButton', 'guideButton', 'retreatButton', 'resetCameraButton',
        'topInfoPanel', 'bottomInfoPanel', 'leftPanel'];
    assert.equal(refs.length, 27, '引用清单应与本条用例的标题同步');
    for (const key of refs) {
        assert.match(code, new RegExp(`${key}: [A-Za-z]+ = null!;`), `${key} 应声明为 null!`);
        assert.doesNotMatch(code, new RegExp(`this\\.${key}\\?\\.`), `${key} 是必填引用，不该有 ?.`);
    }
    assert.doesNotMatch(code, /getChildByName\(|getChildByPath\(/, '视图结构由 prefab 承载，不再按名找节点');
    assert.doesNotMatch(code, /private artifactProgress|private artifactCountLabel/, '神器两个子节点已收进 @property');
});

/**
 * 金币栏「钱不够」反馈：`ZCGame.onHexClick` 判定 `reason === 'insufficientGold'` 时调。
 *
 * 判据钉三件事：
 *  1. 图标确实起了一段跳动，且**起止都在静止态**（半路被打断也不会歪在半空）；
 *  2. 幅度就是需求口径 —— 放大缩小（峰值 > 1）+ 轻微 1~2 px 位移；
 *  3. 数字闪红是**跳变**、且偶数拍收尾 ⇒ 一定回到原色，不留一块红字在屏幕上。
 */
test('金币不足：金币图标跳动（1~2px）+ 数字闪红，收尾落回静止态', () => {
    const { hud, hudModule, mgr } = createHud();
    hud.goldIcon.setPosition(11, 22, 0);
    hud.goldLabel.color = { r: 10, g: 20, b: 30, a: 255 };

    hud.flashInsufficientGold();
    assert.deepEqual([hud.goldIcon.position.x, hud.goldIcon.position.y], [11, 22], '起手停在静止位置');

    // ① 幅度即需求：「放大缩小」+「轻微 1~2 px」。数值导出给用例读，别把魔法数钉进断言。
    assert.ok(hudModule.ZC_GOLD_DENY_POP_SCALE > 1, '要「放大再缩回」，峰值倍率必须 > 1');
    assert.ok(
        hudModule.ZC_GOLD_DENY_LIFT_PIXELS >= 1 && hudModule.ZC_GOLD_DENY_LIFT_PIXELS <= 2,
        `位移要「轻微 1~2 px」，实际 ${hudModule.ZC_GOLD_DENY_LIFT_PIXELS}`,
    );
    assert.equal(hudModule.zcGoldDenyBounceScale(0), 1, '纯函数起点 1');
    assert.ok(hudModule.zcGoldDenyBounceScale(0.09) === hudModule.ZC_GOLD_DENY_POP_SCALE, '第一拍到峰值');
    assert.equal(hudModule.zcGoldDenyBounceScale(0.18), 1, '第二拍回到 1');
    assert.ok(Math.abs(hudModule.zcGoldDenyBounceScale(0.27) - hudModule.ZC_GOLD_DENY_POP_SCALE * 0.8) < 1e-6, '第三拍到 0.8 峰');
    assert.equal(hudModule.zcGoldDenyBounceScale(0.36), 1, '第四拍收尾回 1');
    assert.equal(hudModule.zcGoldDenyBounceLift(0.09), hudModule.ZC_GOLD_DENY_LIFT_PIXELS, '第一拍上移 2px');
    assert.equal(hudModule.zcGoldDenyBounceLift(0.18), 0, '第二拍落回');
    assert.equal(hudModule.zcGoldDenyBounceLift(0.36), 0, '收尾落回');
    assert.equal(hudModule.zcGoldDenyBounceScale(Number.NaN), 1, '非法时间回静止');
    assert.equal(hudModule.zcGoldDenyBounceLift(Number.NaN), 0, '非法时间不移位');

    advanceHud(hud, 0.045);
    assert.ok(hud.goldIcon.scale.x > 1 && hud.goldIcon.scale.x < hudModule.ZC_GOLD_DENY_POP_SCALE, '跳动上升中');
    assert.ok(hud.goldIcon.position.y > 22 && hud.goldIcon.position.y < 22 + hudModule.ZC_GOLD_DENY_LIFT_PIXELS, '轻微上移中');

    // ② 第一拍数字就是红的（跳变，不是补间渐变）
    assert.deepEqual(
        [hud.goldLabel.color.r, hud.goldLabel.color.g, hud.goldLabel.color.b],
        [255, 91, 91],
        '第一拍数字应变红',
    );

    // ③ 收尾：图标回到原大小、原位置；数字闪完回到原色
    advanceHud(hud, 1);
    assert.deepEqual([hud.goldIcon.scale.x, hud.goldIcon.scale.y, hud.goldIcon.scale.z], [1, 1, 1], '收尾回到原大小');
    assert.deepEqual([hud.goldIcon.position.x, hud.goldIcon.position.y, hud.goldIcon.position.z], [11, 22, 0], '收尾回到原位置');

    // ④ 把剩下的拍子跑完 ⇒ 回到原色
    let guard = 32;
    while (hud.scheduled.length > 0 && guard-- > 0) hud.scheduled.shift()!.call(hud);
    assert.deepEqual(
        [hud.goldLabel.color.r, hud.goldLabel.color.g, hud.goldLabel.color.b],
        [10, 20, 30],
        '闪完必须回到静止色，不能留一块红字',
    );
});

test('金币不足：连点不叠定时器，也不把图标留在半空', () => {
    const { hud, mgr } = createHud();
    hud.goldIcon.setPosition(11, 22, 0);

    hud.flashInsufficientGold();
    advanceHud(hud, 0.045);
    assert.ok(hud.goldIcon.scale.x > 1, '第一次跳动进行中');
    const pending = hud.scheduled.length;
    hud.flashInsufficientGold();
    hud.flashInsufficientGold();

    assert.equal(hud.scheduled.length, pending, '闪红定时器先 unschedule 再重排，连点不会越排越多');
    assert.deepEqual([hud.goldIcon.scale.x, hud.goldIcon.scale.y], [1, 1], '连点后从原大小重起');
    assert.deepEqual([hud.goldIcon.position.x, hud.goldIcon.position.y], [11, 22], '连点后仍停在原位置');
    advanceHud(hud, 1);
    assert.deepEqual([hud.goldIcon.scale.x, hud.goldIcon.scale.y], [1, 1], '收尾回到原大小');
    assert.deepEqual([hud.goldIcon.position.x, hud.goldIcon.position.y], [11, 22], '收尾回到原位置');
});

/**
 * 🔴 `onDestroy` 里**只能**取消驱动（tween / 定时器），一个子节点都不许碰。
 *
 * 真机栈（2026-10-14 结算页点「确定」→ 退出对局）：
 * `ZCGameHUDView.onDestroy:603 → stopGoldDenyFx:542 → Node.setScale:2559 → Vec3.set:102`
 * ⇒ `Cannot set properties of null (setting 'x')`。
 *
 * 机理：Cocos 销毁节点是**先子节点、再组件**（`Node._onPreDestroyBase` → 子节点
 * `_destroyImmediate` → `Component._onPreDestroy`），所以组件 `onDestroy` 跑的时候
 * `this.goldIcon._lscale` 已经是 **null**。而那个异常会**打断组件销毁循环**
 * ⇒ 引擎随后再销毁一遍 ⇒ 成片 `You are trying to destroy a object twice or more`
 * —— 两条日志是同一个根因。
 *
 * 判据写成**源码切片 + 反注释**（MEMORY 104）：注释里就写着 `stopGoldDenyFx` 这个词
 * （说明「为什么不能用」），连注释一起匹配会永远红。
 * 同类先例：`HangEntryButton._stopShake` 用 `isValid` 守卫、`ActivityProgressBox.stopBreath`
 * 用 `chestButton.isValid` 守卫 —— 都是这个坑，HUD 这次漏了。
 */
test('HUD 销毁期不许碰子节点：onDestroy 只调 cancelGoldDenyFx，禁止 stopGoldDenyFx', () => {
    const src = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    const codeOnly = (from: string, to: string): string => {
        const body = src.slice(src.indexOf(from), src.indexOf(to));
        assert.ok(body.length > 0, `切片失败：找不到 ${from} … ${to}`);
        return body
            .split('\n')
            .filter((line) => !line.trim().startsWith('*') && !line.trim().startsWith('//')
                && !line.trim().startsWith('/*'))
            .join('\n');
    };

    const onDestroyBody = codeOnly('protected onDestroy()', 'private updateButtons()');
    assert.ok(!onDestroyBody.includes('this.stopGoldDenyFx()'),
        'onDestroy 不能调 stopGoldDenyFx —— 它会 setScale/setPosition 到已被引擎销毁的子节点上，'
        + `抛 vec3 null 并打断销毁循环（连带 destroy twice）。当前：\n${onDestroyBody}`);
    assert.ok(onDestroyBody.includes('this.cancelGoldDenyFx()'),
        'onDestroy 必须调 cancelGoldDenyFx 收掉 tween 与定时器，否则金币栏的 tween 会漏到下一局');

    // 反方向：cancelGoldDenyFx 自己也不许碰节点（它是销毁期专用分支）。
    // ⚠️ 切片终点要用**带类型标注**的定义串：`resetMapPosition()` 在文件里有调用点（214 行）
    // 早于它的定义（568 行），用裸名字会切出空串。
    const cancelBody = codeOnly('private cancelGoldDenyFx()', 'resetMapPosition(): void');
    for (const forbidden of ['setScale', 'setPosition', 'setRotation', '.color =', '.active =']) {
        assert.ok(!cancelBody.includes(forbidden),
            `cancelGoldDenyFx 里不能出现 ${forbidden}（销毁期子节点已失效，只能取消驱动）`);
    }

    // 但「恢复静止态」的能力不能被删掉：重复初始化仍要走 stopGoldDenyFx（那时节点还活着）。
    const rebuildBody = codeOnly('private stopGoldDenyFx()', 'private cancelGoldDenyFx()');
    assert.ok(rebuildBody.includes('this.goldIcon.setScale(1, 1, 1)'),
        'stopGoldDenyFx 必须保留复位逻辑（重复初始化 / 重置时用，节点还活着）');
});


/**
 * ────────────────────────────── R22「【战斗】相机」相机行为 ──────────────────────────────
 *
 * 需求原文（`v0.1战斗DEMO` 第 22 行，功能/低）：
 *   1. 局内战斗的支持地图缩放（每个地图配置对应的最大和最小倍率
 *   2. 开场动画：进入战场推镜头（展示全地图，推进放大到默认的相机高度
 *   3. 镜头一键复位，回到初始点位，主城位于中心点下方100px
 *   4. 结算拉高镜头看占据格子变化动画
 *
 * 第 2、4 条是既有的 `playMapIntro` / `startSettlementOverview`（另有用例钉住），
 * 这里补的是第 1、3 条：**倍率区间**与**一键复位**。
 */

/** 滚轮事件桩：`getUILocation` 给锚点位置（夹具里视口原点与屏幕中心重合）。 */
function wheelEvent(scrollY: number, x = 0, y = 0) {
    return { getScrollY: () => scrollY, getUILocation: () => ({ x, y }) };
}

/** 触点桩（只需要 `getAllTouches` 里元素的 `getID` / `getUILocation`）。 */
function touchAt(x: number, y: number) {
    return { getID: () => 1, getUILocation: () => ({ x, y }) };
}

/** 双指事件桩：两根触点对称摆在 `±half` 上 ⇒ 中点恒为视口原点、指间距 = 2×half。 */
function pinchEvent(half: number, extra: Record<string, unknown> = {}) {
    return { getAllTouches: () => [touchAt(-half, 0), touchAt(half, 0)], ...extra };
}

test('★镜头一键复位：回到开局初始点位，主城落在视口中心点下方 100px', () => {
    const { hud, view } = createHud();
    hud.onLoad();
    // 主城取**整盘正中那一格**：这样"不设偏移"时镜头就停在 (0,0)，
    // 断言 -100 才是在测那个偏移本身，而不是在测"主城本来就不居中"。
    hud.setMapFocus({
        x: (view.mapToViewX(-500) + view.mapToViewX(500)) / 2,
        y: (view.mapToViewY(-700) + view.mapToViewY(700)) / 2,
    });
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(Math.round(hud.mapLayer.position.x), 0);
    assert.equal(Math.round(hud.mapLayer.position.y), -100, '★主城应落在中心点下方 100px（屏幕 y 向上为正）');
    const initial = { x: hud.mapLayer.position.x, y: hud.mapLayer.position.y };

    // 拖走 + 滚轮缩一下，再一键复位。
    hud.mapViewport.emit('start');
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 137, y: 89 }) });
    hud.mapViewport.emit('end');
    hud.mapViewport.emit('mouse-wheel', wheelEvent(1));
    assert.notEqual(hud.mapLayer.scale.x, 0.9, '滚一下应当真的缩放了');
    assert.notDeepEqual({ x: hud.mapLayer.position.x, y: hud.mapLayer.position.y }, initial, '拖动+缩放后不该还在原点');

    hud.resetCamera();
    assert.deepEqual(
        { x: hud.mapLayer.position.x, y: hud.mapLayer.position.y }, initial,
        '★一键复位必须回到开局那一帧的初始点位（同一个公式，不是另算一个）',
    );
    assert.equal(hud.mapLayer.scale.x, 0.9, '★复位也要把倍率放回初始档（区间中点）');
});

test('★初始镜头档位 = 倍率区间中点：公式只有纯函数一处', () => {
    const view = loadPureModule('assets/script/app/zcds/view/ZCGameViewUtil.ts');
    assert.equal(view.zcMapSettleScaleOf(0.6, 1.2), 0.9, '缺省区间 0.6~1.2 ⇒ 初始 0.9');
    assert.equal(view.zcMapSettleScaleOf(1.2, 0.6), 0.9, '上下限写反也按中点');
    assert.equal(view.zcMapSettleScaleOf(0.8, 0.8), 0.8, '单档区间中点就是它自己');
    assert.equal(view.zcMapSettleScaleOf(Number.NaN, 1.2), 1, '脏数据退回设计基准机位（倍率链不能被 NaN 污染）');
});

test('★玩家使用神器：镜头拉到最高档，特效与扣血飘字播完再落回初始档', () => {
    const { hud } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(hud.mapLayer.scale.x, 0.9, '初始档 = 区间中点');

    // 不给神器壳 / 序列帧：缺资源只是没有转场，扣血照旧发生 ⇒ 镜头节奏不该跟着丢。
    hud.playArtifactWater();
    assert.equal(hud.mapLayer.scale.x, 0.9, '拉远起手仍在当前机位');
    advanceHud(hud, 0.45);
    assert.equal(hud.mapLayer.scale.x, 0.6, '★最高档 = 本图 zoomMin（缺省 0.6）');

    // 拉远 + 停留期间吞掉拖动：否则手指和动画同时写 mapLayer，镜头当场抖一下。
    const dragged = hud.mapLayer.position.x;
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 60, y: 0 }) });
    assert.equal(hud.mapLayer.position.x, dragged, '★神器演出期间不接棋盘拖动');

    // 回落时刻 = 特效总时长 + 扣血飘字时长（模型那一拍才结算伤害）。
    assert.equal(hud.scheduled.length, 1, '应只排一条回落定时器');
    const delay = (hud.scheduled[0] as any).__delay as number;
    const expected = ZC_ARTIFACT_WATER_IMPACT_SECONDS + 0.85;
    assert.ok(Math.abs(delay - expected) < 1e-6, `回落应排在 ${expected}s，实际 ${delay}s`);

    hud.scheduled.shift()!.call(hud);
    assert.equal(hud.mapLayer.scale.x, 0.6, '回落起手仍在最高档');
    advanceHud(hud, 0.45);
    assert.equal(hud.mapLayer.scale.x, 0.9, '★飘字播完落回初始档');
    const settledX = hud.mapLayer.position.x;
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 60, y: 0 }) });
    assert.notEqual(hud.mapLayer.position.x, settledX, '回落结束后棋盘必须能拖（忙标记已清）');
});

test('小地图从拖动边缘释放神器，拉远、回落和手动缩放始终铺满视口', () => {
    const { hud } = createHud([{ x: -144, y: -126 }, { x: 180, y: 210 }]);
    const viewport = hud.mapViewport.transform;
    const background = hud.mapBackground;
    const layer = hud.mapLayer;
    background.transform.spriteFrame = { originalSize: { width: 2304, height: 2560 } };
    let layoutWrites = 0;
    const transform = background.transform;
    const setContentSize = transform.setContentSize;
    transform.setContentSize = (width: number, height: number) => {
        layoutWrites++;
        setContentSize.call(transform, width, height);
    };
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);

    function assertCovered() {
        const scale = layer.scale.x;
        const cx = layer.position.x + background.position.x * scale;
        const cy = layer.position.y + background.position.y * scale;
        const halfWidth = background.transform.width * scale / 2;
        const halfHeight = background.transform.height * scale / 2;
        assert.ok(halfWidth >= viewport.width / 2 + Math.abs(cx) - 1e-6, '左右露边');
        assert.ok(halfHeight >= viewport.height / 2 + Math.abs(cy) - 1e-6, '上下露边');
    }

    for (const [width, height, min] of [[720, 1600, 0.6], [1024, 1280, 0.3], [720, 1280, 0.8]]) {
        viewport.setContentSize(width, height);
        hud.mapViewport.emit('size');
        hud.setMapZoomRange(min, 1.2);
        layoutWrites = 0;
        hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 3000, y: -3000 }) });
        assertCovered();
        hud.playArtifactWater();
        advanceHud(hud, 0.45);
        assert.equal(layer.scale.x, min);
        assertCovered();
        hud.scheduled.shift().call(hud);
        advanceHud(hud, 0.45);
        assertCovered();
        for (let i = 0; i < 32 && layer.scale.x > min; i++) {
            hud.mapViewport.emit('mouse-wheel', wheelEvent(-120, 180, 320));
            assertCovered();
        }
        assert.equal(layer.scale.x, min);
        assert.equal(layoutWrites, 0, '拖动和缩放时不重复铺底');
    }
});

test('★复位 / 结算镜头会收掉神器演出：回落定时器一起撤，忙标记一起清', () => {
    const { hud, model } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    hud.playArtifactWater();
    assert.equal(hud.mapLayer.scale.x, 0.9);
    assert.equal(hud.scheduled.length, 1);

    hud.resetCamera();
    assert.equal(hud.mapLayer.scale.x, 0.9, '复位直接落回初始档');
    assert.equal(hud.scheduled.length, 0, '★神器回落定时器必须一起撤掉');
    const afterReset = hud.mapLayer.position.x;
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 60, y: 0 }) });
    assert.notEqual(hud.mapLayer.position.x, afterReset, '复位后棋盘要能拖（忙标记已清）');

    // 结算拉远接管同一条 mapLayer：神器那段必须让位，不能两条镜头同时写。
    hud.playArtifactWater();
    hud.startSettlementOverview();
    assert.equal(hud.scheduled.length, 0, '神器回落定时器应被结算收掉');
    assert.equal(hud.settlementOverviewSettled, false, '结算镜头由 update 推进');
    advanceHud(hud, 1);
    assert.equal(hud.settlementOverviewSettled, true);
    hud.render(model);
});

test('★局内缩放夹在本图倍率区间内：滚轮与双指同一套约束', () => {
    const { hud } = createHud();
    hud.onLoad();
    // 一张"只能小幅缩放"的地图：区间 0.8~0.9，不含默认机位 1。
    hud.setMapZoomRange(0.8, 0.9);
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(
        hud.mapLayer.scale.x, 0.85,
        '★初始档 = 区间中点（0.8~0.9 ⇒ 0.85），既不贴上限也不贴下限',
    );
    for (let i = 0; i < 12; i += 1) hud.mapViewport.emit('mouse-wheel', wheelEvent(1));
    assert.equal(hud.mapLayer.scale.x, 0.9, '放到顶就停在 zoomMax');
    for (let i = 0; i < 24; i += 1) hud.mapViewport.emit('mouse-wheel', wheelEvent(-1));
    assert.equal(hud.mapLayer.scale.x, 0.8, '缩到底就停在 zoomMin');

    // 双指猛张同样只能到 zoomMax（两条输入路径共用一个 clamp）。
    hud.mapViewport.emit('start', pinchEvent(40));
    hud.mapViewport.emit('move', pinchEvent(4000));
    assert.equal(hud.mapLayer.scale.x, 0.9, '★双指猛张也只能到 zoomMax');
});

test('★双指缩放钉住两指中点，且不算棋盘拖动（松手不会被当成点选地块）', () => {
    const { hud } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    // 视口原点处的棋盘坐标 —— 锚点就是两指中点（夹具里 = 视口原点），缩放前后它必须不动。
    const anchorBefore = hud.mapLayer.position.y / hud.mapLayer.scale.y;

    hud.mapViewport.emit('start', pinchEvent(50));
    assert.equal(hud.dragMoved, true, '★双指落下就应标记"已移动"，否则松手会被当成点选地块');
    hud.mapViewport.emit('move', pinchEvent(100)); // 指间距翻倍 ⇒ 目标 ×2，被夹到默认上限 1.2
    assert.equal(hud.mapLayer.scale.x, 1.2, '指间距翻倍应放大（并被夹到默认 zoomMax 1.2）');
    assert.ok(
        Math.abs(hud.mapLayer.position.y / hud.mapLayer.scale.y - anchorBefore) < 1e-6,
        '★锚点处的棋盘坐标必须不动 —— 不钉锚点的缩放会变成"缩放 + 平移"混合，手感是地图被推了一下',
    );

    // 抬掉一根手指：剩下的单指只能拖动，不许再缩放。
    hud.mapViewport.emit('end', { getAllTouches: () => [touchAt(-100, 0)] });
    hud.mapViewport.emit('move', {
        getAllTouches: () => [touchAt(-100, 0)],
        getUIDelta: () => ({ x: 0, y: 0 }),
    });
    assert.equal(hud.mapLayer.scale.x, 1.2, '★只剩一根手指就不该再缩放');
});

test('★一键复位同时收掉结算镜头（否则复位完又被结算拉走）', () => {
    const { hud, model, mgr } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    hud.render(model);
    hud.startSettlementOverview();
    assert.equal(hud.settlementOverviewSettled, false);
    advanceHud(hud, 1);
    assert.equal(hud.settlementOverviewSettled, true);
    hud.resetCamera();
    assert.equal(hud.settlementOverviewSettled, false, '★复位后不该还停在"结算已拉远"的状态上');
    // 也不能还留着"结算镜头正在跑"的忙标记 —— 否则复位后棋盘直接拖不动。
    const before = hud.mapLayer.position.x;
    hud.mapViewport.emit('move', { getUIDelta: () => ({ x: 60, y: 0 }) });
    assert.notEqual(hud.mapLayer.position.x, before, '复位后棋盘必须能拖动（忙标记已清）');
});

test('倍率区间注入顺序颠倒不炸整局（模型层已拦，视图只做就地纠正）', () => {
    const { hud } = createHud();
    hud.setMapZoomRange(1.1, 0.9);
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(hud.mapLayer.scale.x, 1, '区间写成 1.1~0.9 时按 0.9~1.1 理解，默认机位 1 仍在区间内');
});

test('没注入倍率区间时走模型层的缺省 0.6/1.2（不写死第二份默认值）', () => {
    const { hud, hudModule } = createHud();
    hud.onLoad();
    hud.initialize();
    advanceHud(hud, 2);
    for (let i = 0; i < 40; i += 1) hud.mapViewport.emit('mouse-wheel', wheelEvent(1));
    // 缺省上限取自 `ZCMapConfig.ZC_MAP_ZOOM_MAX_DEFAULT`（HUD 侧不重复写 1.2）。
    assert.equal(hud.mapLayer.scale.x, 1.2, '缺省上限应为模型层的 ZC_MAP_ZOOM_MAX_DEFAULT');
    assert.equal(
        hudModule.ZC_MAP_HOME_CENTER_OFFSET_Y, 100,
        '「主城位于中心点下方100px」的偏移量导出给用例读，别把 100 钉进断言里',
    );
});

test('HUD 地图边界按实例注入并缓存，不依赖共享地图', () => {
    const { hud } = createHud();
    hud.setMap([{ x: 10, y: 20 }, { x: 50, y: 80 }]);
    const first = hud.mapBounds;
    assert.strictEqual(hud.mapBounds, first);
    const another = createHud().hud;
    another.setMap([{ x: -500, y: -700 }]);
    assert.strictEqual(hud.mapBounds, first);
    hud.setMap([{ x: 100, y: 200 }]);
    assert.notStrictEqual(hud.mapBounds, first);
});

test('★1-1 战场教学：镜头按在全景不推镜，放行后从全景推回对局机位', () => {
    const { hud } = createHud();
    hud.initialize();
    advanceHud(hud, 2);
    assert.equal(hud.mapLayer.scale.x, 0.9, '先收进对局机位');
    // 按住 = 拉到整盘全景（比对局机位小）并停住，不进推镜那一条。
    hud.setTutorialCamera('overview');
    assert.equal(hud.mapLayer.scale.x, 0.9, '起手仍在当前机位');
    advanceHud(hud, 0.45);
    const overviewScale = hud.mapLayer.scale.x;
    assert.ok(overviewScale < 1, '全景倍率必须小于对局机位（要看得见整盘）');
    // 4-3 → 4-4 会再按一次：重新对准全景（不是推镜）。
    hud.setTutorialCamera('overview');
    advanceHud(hud, 0.45);
    assert.equal(hud.mapLayer.scale.x, overviewScale, '重复按住仍对准全景');
    // 放行 = 从全景推回对局机位（这一步才是「正式进入对局」）。
    hud.setTutorialCamera('release');
    assert.equal(hud.mapLayer.scale.x, overviewScale, '放行起手回到全景');
    advanceHud(hud, 0.4);
    assert.equal(hud.mapLayer.scale.x, overviewScale, '放行要复刻入场节奏：先停一拍再推');
    advanceHud(hud, 0.5);
    assert.ok(hud.mapLayer.scale.x > overviewScale && hud.mapLayer.scale.x < 0.9, '停留结束后开始推镜');
    advanceHud(hud, 1);
    assert.equal(hud.mapLayer.scale.x, 0.9, '终点是初始档（区间中点 0.9）');
    // 幂等：没按住过的放行、以及重复放行，都不能再播一次入场。
    const settled = hud.mapLayer.scale.x;
    hud.setTutorialCamera('release');
    advanceHud(hud, 1);
    assert.equal(hud.mapLayer.scale.x, settled, '重复放行不许重播入场镜头');

    const fresh = createHud();
    fresh.hud.initialize();
    advanceHud(fresh.hud, 2);
    fresh.hud.setTutorialCamera('release');
    assert.equal(fresh.hud.mapIntroPlaying, false, '没被按住过的对局，release 不该凭空补一段入场');
    advanceHud(fresh.hud, 1);
    assert.equal(fresh.hud.mapLayer.scale.x, 0.9);
});

test('神器镜头的「扣血飘字」等待与模型同值（两处 0.85 不许各自走偏）', () => {
    const HUD_SRC = readFileSync('assets/script/app/zcds/view/ZCGameHUDView.ts', 'utf8');
    const MODEL_SRC = readFileSync('assets/script/app/zcds/model/ZCGameModel.ts', 'utf8');
    const held = /MAP_ARTIFACT_IMPACT_TEXT_SECONDS = ([\d.]+)/.exec(HUD_SRC);
    const model = /const FLOAT_TEXT_DAMAGE_SECONDS = ([\d.]+)/.exec(MODEL_SRC);
    assert.ok(held && model, '两处常量都应存在（改名要同步改这条守卫）');
    assert.equal(held![1], model![1], '★神器回落等的就是扣血飘字时长，HUD 不许自己写第二份');
});
