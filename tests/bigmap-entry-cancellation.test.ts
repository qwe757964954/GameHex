import { createControllerContext, createControllerResources } from './helpers/controller-context';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { toIdString } from '../assets/script/app/net/RequestGuard';
import * as artifactPaths from '../assets/script/app/ArtPaths';
// core 纯 TS：直接拿真源常量，别在桩里写死 'bigmap'（改名后断言要跟着红）。
import * as BundleCatalog from '../assets/script/core/asset/BundleCatalog';
import { isResourceLoadCancelled } from '../assets/script/core/asset/ResourceLoadQueue';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { withBigMapLayoutWorldSize } from '../assets/script/app/bigmap/model/BigMapLayout';

test('加载配置期间切走页面，取消的世界入口不能稍后弹出覆盖新页', async () => {
    let finishConfig: (config: object) => void = () => undefined;
    const config = new Promise<object>((resolve) => { finishConfig = resolve; });
    let canvasLookups = 0;
    const source = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, { exports, console: { warn: () => undefined },
        require: (name: string) => {
            if (name.endsWith('/EventMgr')) return { EventMgr };
            if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/ResourceLoadQueue')) return { isResourceLoadCancelled };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { director: { getScene: () => { canvasLookups += 1; return null; } } };
            if (name === './BigMapConfigLoader') return { loadBigMapConfig: () => config };
        if (name.endsWith('/RallyConfig')) return { loadRallyConfig: async () => ({}) };
        if (name.endsWith('/RallyEntry')) return { RallyEntry: class {
            start() {}
            create() {}
            openList() {}
            openAutoJoin() {}
            dispose() {}
        } };
            if (name.endsWith('/MainRoleRow')) return { readRoleRow: () => null };
            return {};
        },
    });
    const Entry = exports.BigMapEntry as new () => { open(config: object): Promise<void>; close(): void };
    const entry = new Entry();
    const opening = entry.open({});
    entry.close();
    finishConfig({});
    await opening;
    assert.equal(canvasLookups, 0);
});

function createOwnerHarness(config: Promise<object> = Promise.resolve({}), layout: Promise<object | null> = Promise.resolve(null)) {
    const context = createControllerContext();
    // 记录所有经 `AssetService` 的加载：页面宿主 prefab 必须走这条通道（bundle 的远程
    // url/version 只有它从热更 manifest 解析），见文件末尾那条回归用例。
    const assetLoads: { path: string; type: unknown; options?: { bundle?: string; scope?: ResourceScope } }[] = [];
    const loadAsset = context.assets.load.bind(context.assets);
    context.assets.load = async (path, type, options) => {
        assetLoads.push({ path, type, options });
        return loadAsset(path, type, options);
    };
    let role = { id: '9007199254740993', selectServerId: '1' };
    const nodes: FakeNode[] = [];
    const presenters: FakePresenter[] = [];
    const events = new EventMgr();
    const preloads: { assets: unknown; battle: unknown }[] = [];
    const routes: { route: string; params: Record<string, unknown> }[] = [];
    const settledListeners: ((entered: boolean) => void)[] = [];
    // 冒险章节集合：默认「服务端还没回包」（`current = null`），用例可以 `setChapters` 注入。
    let chapterSnapshot: { idleTime: number; chapters: readonly number[] } | null = null;
    let chapterRequests = 0;
    let manualChapterRefresh = false;
    let chapterRefreshWaiters: (() => void)[] = [];
    const chapterRepo = {
        get current(): { idleTime: number; chapters: readonly number[] } | null { return chapterSnapshot; },
        get availableChapters(): readonly number[] {
            return chapterSnapshot && chapterSnapshot.chapters.length > 0 ? chapterSnapshot.chapters : [1];
        },
        refresh(): Promise<void> {
            chapterRequests += 1;
            if (!manualChapterRefresh) return Promise.resolve();
            return new Promise<void>((resolve) => { chapterRefreshWaiters.push(resolve); });
        },
    };
    let finishPage: (() => void) | null = null;
    let pageWait: Promise<void> | null = null;
    let slgWait: Promise<boolean> = Promise.resolve(true);
    let finishSlg: (value: boolean) => void = () => {};
    let slgRequests = 0;
    class Transform { setContentSize(): void {} }
    class Widget {}
    class Opacity { opacity = 255; }
    const detailCallbacks: ((open: boolean) => void)[] = [];
    const cancelledEnters: number[] = [];
    class Page {
        async initialize(...args: unknown[]) {
            if (typeof args[6] === 'function') detailCallbacks.push(args[6] as (open: boolean) => void);
            if (pageWait) await pageWait;
        }
        cancelEnteringBattle(): void { cancelledEnters.push(1); }
    }
    class FakeNode {
        isValid = true;
        active = true;
        layer = 0;
        private readonly comps = new Map<unknown, unknown>();
        constructor(public name: string) { nodes.push(this); }
        // 宿主 prefab 的组件由 `instantiate` 预先挂好（真实引擎就是这么来的），
        // 所以 `getComponent` 必须是「取已有 / 缺了才补」而不是永远新建。
        addComponent(type: unknown) {
            const component = type === Transform ? new Transform()
                : type === Widget ? new Widget() : type === Opacity ? new Opacity() : new Page();
            this.comps.set(type, component);
            return component;
        }
        getComponent(type: unknown) { if (!this.comps.has(type)) this.addComponent(type); return this.comps.get(type); }
        setParent(): void {}
        // 世界页会按 `Popup` 名字找常驻弹窗节点再插到它之前；这个 harness 不维护子节点，
        // 给 null 即可（层级顺序由 `bigmap-page-readiness` 那条用例钉）。
        getChildByName(): null { return null; }
        getSiblingIndex(): number { return 0; }
        setSiblingIndex(): void {}
        destroy() { this.isValid = false; }
    }
    let unlockRefreshes = 0;
    class FakePresenter {
        constructor(public deps: { config?: { world: { rows: number; cols: number } }; adventureChapter(): number;
            canRequestBattle?: boolean; selfRoleId?: string }) { presenters.push(this); }
        initializeSlg(): Promise<boolean> { slgRequests += 1; return slgWait; }
        refreshUnlockContext(): void { unlockRefreshes += 1; }
        dispose(): void {}
    }
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console: { warn() {} }, require(name: string) {
        if (name.endsWith('/EventMgr')) return { EventMgr: { instance: events } };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/ResourceLoadQueue')) return { isResourceLoadCancelled };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { Node: FakeNode, UITransform: Transform, Widget, UIOpacity: Opacity,
            // ⚠️ 刻意不提供 `assetManager`：页面宿主 prefab 必须经 `AssetService` 加载，
            //    直连 `assetManager.loadBundle` 会在这里 TypeError。
            Prefab: class {},
            // 页面宿主改为 instantiate prefab：这里造一个「组件已挂好」的节点，等价于 prefab 内容。
            instantiate: () => {
                const node = new FakeNode('BigMapPage');
                node.addComponent(Transform); node.addComponent(Widget);
                node.addComponent(Opacity); node.addComponent(Page);
                return node;
            },
            Layers: { Enum: { UI_2D: 33554432 } }, view: { getVisibleSize: () => ({ width: 720, height: 1280 }) },
            director: { getScene: () => ({ getChildByName: () => ({ getChildByName: () => null }) }) } };
        if (name.endsWith('/ZCBattlePreparation')) return { createZCBattleSession: (_context: unknown, { params }: { params: { battle: unknown } }) => {
            const preload = { battle: params.battle, assets: context.assets };
            preloads.push(preload);
            return preload;
        } };
        if (name.endsWith('/MainRoleRow')) return { readRoleRow: () => role };
        // 背包读取链（ItemBag → CacheMgr → … → cc）在沙箱里不打桩会直接 require 'cc' 失败。
        if (name.endsWith('/ItemBag')) return { readItemCounts: () => new Map<string, number>() };
        if (name.endsWith('/RequestGuard')) return { toIdString };
        if (name.endsWith('/ArtPaths')) return artifactPaths;
        if (name.endsWith('/BundleCatalog')) return BundleCatalog;
        if (name.endsWith('/GameRoute')) return { GameRoute: { Battle: 'battle' } };
        if (name.endsWith('/ProcedureManager')) return { ProcedureManager: {
            instance: { context },
            navigate: (route: string, params: Record<string, unknown>) => { routes.push({ route, params }); },
            onSwitchSettled: (listener: (entered: boolean) => void) => {
                settledListeners.push(listener);
                return () => {
                    const index = settledListeners.indexOf(listener);
                    if (index >= 0) settledListeners.splice(index, 1);
                };
            },
        } };
        if (name === './BigMapConfigLoader') return { loadBigMapConfig: () => config };
        if (name.endsWith('/RallyConfig')) return { loadRallyConfig: async () => ({}) };
        if (name.endsWith('/RallyEntry')) return { RallyEntry: class {
            start() {}
            create() {}
            openList() {}
            openAutoJoin() {}
            dispose() {}
        } };
        if (name === '../model/BigMapLayout') return { withBigMapLayoutWorldSize };
        if (name === './BigMapLayoutLoader') return { loadBigMapLayout: () => layout };
        if (name === './BigMapSaveKeys') return { BIGMAP_STATE_SLOT: 'state', createMemoryBigMapStorage: () => ({}) };
        if (name.endsWith('/GameNet')) return { GameNet: { instance: {} } };
        if (name === './BigMapModel') return { BigMapModel: FakePresenter };
        if (name === './BigMapController') return { BigMapController: class { readonly eventScope = 'entry-scope'; resources = createControllerResources(context);
            constructor(private model: FakePresenter) {}
            start() {} get snapshot() { return {}; }
            initialize() { return this.model.initializeSlg(); }
            refreshUnlockContext() { this.model.refreshUnlockContext(); }
            cancelEnteringBattle() { cancelledEnters.push(1); }
            dispose() { this.model.dispose(); }
        } };
        if (name.endsWith('/BigMapPage')) return { BigMapPage: Page };
        if (name === './NpcBigMapRankProvider') return { NpcBigMapRankProvider: class {} };
        if (name === './RemoteBigMapRankProvider') return { RemoteBigMapRankProvider: class {} };
        if (name === './BigMapCampRepository') return { BigMapCampRepository: class {} };
        if (name === './GameNetBigMapCampGateway') return { GameNetBigMapCampGateway: class {} };
        if (name === './BigMapSlgRepository') return { BigMapSlgRepository: class {} };
        if (name === './GameNetBigMapSlgGateway') return { GameNetBigMapSlgGateway: class {} };
        if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: { instance: chapterRepo } };
        return {};
    } });
    const Entry = exports.BigMapEntry as new () => {
        open(configs: object): Promise<void>; close(): void; isOpen: boolean;
    };
    const entry = new Entry();
    return { entry, context, presenters, nodes, routes, preloads, detailCallbacks,
        cancelledEnters, assetLoads,
        setChapters(chapters: readonly number[] | null) {
            chapterSnapshot = chapters ? { idleTime: 0, chapters: [...chapters] } : null;
        },
        holdChaptersRefresh() { manualChapterRefresh = true; },
        finishChaptersRefresh() {
            const waiters = chapterRefreshWaiters;
            chapterRefreshWaiters = [];
            for (const resolve of waiters) resolve();
        },
        chapterRequests: () => chapterRequests,
        unlockRefreshes: () => unlockRefreshes,
        settleSwitch(entered: boolean) { for (const listener of [...settledListeners]) listener(entered); },
        finishBattle(battle: unknown, battleType = 1004) { events.emit(mvcEvents.BIGMAP_BATTLE_READY, { battle, battleType }); },
        switchRole(id: string, serverId = '1') { role = { id, selectServerId: serverId }; },
        waitPage() { pageWait = new Promise<void>((resolve) => { finishPage = resolve; }); },
        finishPage() { finishPage?.(); pageWait = null; },
        waitSlg() { slgWait = new Promise((resolve) => { finishSlg = resolve; }); },
        finishSlg() { finishSlg(true); },
        slgRequests: () => slgRequests,
        emitPageDisposed(scope: string) {
            events.emit(mvcEvents.BigMapUiEvent.Disposed, { scope });
        },
        disposePageExternally() {
            nodes[nodes.length - 1]?.destroy();
            events.emit(mvcEvents.BigMapUiEvent.Disposed, { scope: 'entry-scope' });
        },
    };
}

test('SLG 同步与页面准备并行，缺少服务端回包不阻塞世界显示或再次进入', async () => {
    const h = createOwnerHarness();
    for (let attempt = 0; attempt < 2; attempt += 1) {
        h.waitPage();
        h.waitSlg();
        let finished = false;
        const opening = h.entry.open({}).then(() => { finished = true; });
        await new Promise((resolve) => setImmediate(resolve));
        try {
            assert.equal(h.slgRequests(), attempt + 1, '资源未就绪时已经启动数据同步');
            h.finishPage();
            await new Promise((resolve) => setImmediate(resolve));
            assert.equal(finished, true, '显示地图不等待 SLG 回包或超时');
            assert.equal(h.nodes[h.nodes.length - 1]?.active, true);
            h.entry.close();
            assert.equal(h.nodes[h.nodes.length - 1]?.isValid, false);
        } finally {
            h.finishPage();
            h.finishSlg();
            await opening;
            h.entry.close();
        }
    }
});

test('入口把角色身份交给模型，换号重开时关闭旧页', async () => {
    const h = createOwnerHarness();
    await h.entry.open({});
    assert.equal(h.presenters[0].deps.selfRoleId, '9007199254740993');
    h.switchRole('B', '2');
    await h.entry.open({});
    assert.equal(h.nodes[0].isValid, false, '换号重开时关闭旧角色页面');
    assert.equal(h.presenters[1].deps.selfRoleId, 'B');
    h.entry.close();
});

test('世界入口把城池配置 ID 字符串交给现有服务，成功后进入战斗，流程落定才关闭覆盖页', async () => {
    const h = createOwnerHarness();
    await h.entry.open({});
    assert.equal(h.presenters[0].deps.canRequestBattle, true);
    assert.equal(h.routes.length, 0, '开战成功前不导航');
    const battle = { battleId: 'server-1', units: [], seed: '123' };
    h.finishBattle(battle);
    assert.equal(h.routes[0].route, 'battle');
    assert.equal(h.routes[0].params.battle, battle);
    assert.equal(h.routes[0].params.slgBattleType, 1004);
    assert.equal(h.routes[0].params.selfRoleId, '9007199254740993');
    // 🔴 不能在这里就关：`navigate` 只是开始预加载，关早了露出来的是主界面的领地 tab
    // （「点攻打先跑回领地再进战斗」，2026-10-26 用户反馈）。
    assert.equal(h.entry.isOpen, true, '战斗预加载期间世界页必须留着');
    h.settleSwitch(true);
    assert.equal(h.entry.isOpen, false, '流程真正切走后才关覆盖页');
});

test('战斗预加载失败时世界页保留，并撤掉「正在进入」遮罩让玩家重试', async () => {
    const h = createOwnerHarness();
    await h.entry.open({});
    h.finishBattle({ battleId: 'server-2', units: [], seed: '1' }, 1003);
    assert.equal(h.routes.length, 1);
    h.settleSwitch(false);
    assert.equal(h.entry.isOpen, true, '没进战斗就不该关页面');
    assert.equal(h.cancelledEnters.length, 1, '遮罩要撤掉，否则玩家卡死在「正在进入」');
    h.entry.close();
});

test('关页或换服后，迟到的战斗交接事件不能导航', async () => {
    for (const interrupt of ['close', 'switch'] as const) {
        const h = createOwnerHarness();
        await h.entry.open({});
        if (interrupt === 'close') h.entry.close();
        else h.switchRole('B', '2');
        h.finishBattle({ battleId: 'late' });
        assert.equal(h.routes.length, 0);
        h.entry.close();
    }
});

test('配置加载期间切号，旧入口不创建页面和存档适配器', async () => {
    let finish: (value: object) => void = () => {};
    const h = createOwnerHarness(new Promise((resolve) => { finish = resolve; }));
    const opening = h.entry.open({});
    h.switchRole('B');
    finish({});
    await opening;
    assert.equal(h.nodes.length, 0);
    assert.equal(h.presenters.length, 0);
});

test('页面加载期间切号，旧页面不能在加载完成后显示', async () => {
    const h = createOwnerHarness();
    h.waitPage();
    const opening = h.entry.open({});
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.nodes.length, 1);
    h.switchRole('B');
    h.finishPage();
    await opening;
    assert.equal(h.nodes[0].isValid, false);
    assert.equal(h.entry.isOpen, false);
});

test('旧入口仍在加载时新角色重新打开，旧回调不会取消新入口', async () => {
    let finish: (value: object) => void = () => {};
    const h = createOwnerHarness(new Promise((resolve) => { finish = resolve; }));
    const first = h.entry.open({});
    h.switchRole('B', '2');
    const second = h.entry.open({});
    finish({});
    await Promise.all([first, second]);
    assert.equal(h.presenters.length, 1);
    assert.equal(h.presenters[0].deps.selfRoleId, 'B');
    assert.equal(h.entry.isOpen, true);
    h.entry.close();
});

test('布局加载期间换服，旧入口不创建页面和存档适配器', async () => {
    let finish: (value: null) => void = () => {};
    const h = createOwnerHarness(Promise.resolve({}), new Promise((resolve) => { finish = resolve; }));
    const opening = h.entry.open({});
    await new Promise((resolve) => setImmediate(resolve));
    h.switchRole('9007199254740993', '2');
    finish(null);
    await opening;
    assert.equal(h.nodes.length, 0);
    assert.equal(h.presenters.length, 0);
});

test('大地图按服务端章节集合的最高章算冒险进度，不受本地「上次所在章节」影响', async () => {
    const h = createOwnerHarness();
    // 用户现场：`ChapterInfo.chapters = [3,2,1]`（归一化后 [1,2,3]），本地从没进过冒险页。
    h.setChapters([3, 2, 1]);
    await h.entry.open({});
    assert.equal(h.presenters[0].deps.adventureChapter(), 3,
        '服务端章节集合才是解锁真源；否则通关了粮食田（第 2 章）还是灰的');
    h.entry.close();
});

test('服务端章节还没回包时按第 1 章兜底', async () => {
    const h = createOwnerHarness();
    await h.entry.open({});
    assert.equal(h.presenters[0].deps.adventureChapter(), 1);
    h.entry.close();
});

test('章节集合晚到：回包后补一次刷新，否则建筑要等重进页面才亮', async () => {
    const h = createOwnerHarness();
    h.holdChaptersRefresh();
    await h.entry.open({});
    assert.equal(h.chapterRequests(), 1, '快照为空时入口自己拉一次');
    assert.equal(h.unlockRefreshes(), 0, '回包前不刷新');
    h.setChapters([1, 2, 3]);
    h.finishChaptersRefresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.unlockRefreshes(), 1, '回包到达后必须叫一声，让页面重算建造列表');
    assert.equal(h.presenters[0].deps.adventureChapter(), 3);
    h.entry.close();
});

test('页面初始化后宿主节点失效，入口自动关闭并解绑战斗监听', async () => {
    const h = createOwnerHarness();
    let closed = 0;
    h.waitPage();
    const opening = (h.entry as any).open({}, { onClose: () => { closed += 1; } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.nodes.length, 1);
    h.nodes[0].destroy();
    h.finishPage();
    await opening;
    assert.equal(h.entry.isOpen, false);
    assert.equal(closed, 1);
    h.finishBattle({ battleId: 'late', units: [], seed: '1' });
    assert.equal(h.cancelledEnters.length, 0);
});

test('页面就绪后被外部销毁，入口自动关闭、执行 onClose 并解绑战斗监听', async () => {
    const h = createOwnerHarness();
    let closed = 0;
    await (h.entry as any).open({}, { onClose: () => { closed += 1; } });
    assert.equal(h.entry.isOpen, true);

    h.emitPageDisposed('other-scope');
    assert.equal(h.entry.isOpen, true, '其他作用域的销毁事件不能关闭当前入口');

    h.disposePageExternally();
    assert.equal(h.entry.isOpen, false);
    assert.equal(closed, 1, '外部销毁页面也必须走完整 close 回调');
    assert.equal(h.nodes[0].isValid, false);

    h.finishBattle({ battleId: 'late', units: [], seed: '1' });
    assert.equal(h.routes.length, 0, '外部销毁后残留入口不能响应战斗就绪事件');
});

test('旧角色页面初始化期间新角色重开，旧初始化完成不关闭新页', async () => {
    const h = createOwnerHarness();
    h.waitPage();
    const first = h.entry.open({});
    await new Promise((resolve) => setImmediate(resolve));
    h.switchRole('B', '2');
    const second = h.entry.open({});
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.nodes[0].isValid, false);
    h.finishPage();
    await Promise.all([first, second]);
    assert.equal(h.nodes[1].isValid, true);
    assert.equal(h.nodes[1].active, true);
    assert.equal(h.entry.isOpen, true);
    assert.equal(h.presenters[1].deps.selfRoleId, 'B');
    h.entry.close();
});


test('世界开页不主动解析战斗资源，预下载由主界面绘制时机统一调度', async () => {
    const h = createOwnerHarness(); let warmed = 0, paused = 0;
    Object.assign(h.context.sessionAssets, { warmupBattle: async () => { warmed++; }, pauseWarmup: () => { paused++; } });
    await h.entry.open({});
    assert.equal(warmed, 0);
    assert.equal(h.detailCallbacks.length, 0);
    h.entry.close(); assert.equal(paused, 1);
});

test('大地图回包后把统一预加载移交战斗入口', async () => {
    const h = createOwnerHarness(); const sharedAssets = {};
    Object.assign(h.context.sessionAssets, { reusableAssets: sharedAssets, warmupBattle: async () => {} });
    await h.entry.open({});
    const battle = { battleId: 'actual', seed: '1', units: [] };
    h.finishBattle(battle);
    assert.equal(h.preloads.length, 1);
    assert.equal(h.preloads[0].battle, battle);
    assert.equal(h.routes[0].params.session, h.preloads[0]);
    h.entry.close();
});


test('入口按正式布局尺寸创建模型，不修改共享配置快照', async () => {
    const source = { world: { worldId: 1, rows: 40, cols: 40 } };
    const h = createOwnerHarness(Promise.resolve(source), Promise.resolve({ rows: 100, columns: 100 }));
    await h.entry.open({});
    assert.equal(h.presenters.length, 1);
    assert.equal(h.presenters[0].deps.config?.world.rows, 100);
    assert.equal(h.presenters[0].deps.config?.world.cols, 100);
    assert.equal(source.world.rows, 40);
    h.entry.close();
});

/**
 * `bigmap` 在热更 manifest 里是 `onDemand`（`build_hotupdate.mjs` 默认只把 `remoteRef` 设为
 * startup），所以热更后第一次进大世界时它必然是未加载状态。bundle 的远程 url 与 version
 * 只有 `CocosAssetService` 会从 `CocosBundleRegistry` 解析 —— 直连 `assetManager.loadBundle(name)`
 * 会落到 Creator 构建期地址，拿到旧包或 404，而且全程零报错。这条用例把通道钉住。
 */
test('页面宿主 prefab 经 AssetService 显式指定 bigmap bundle 加载', async () => {
    const h = createOwnerHarness();
    await h.entry.open({});
    const hostLoads = h.assetLoads.filter((item) => item.path === 'ui/BigMapPageHost');
    assert.equal(hostLoads.length, 1, '页面宿主只加载一次');
    // 不做整对象 deepEqual：沙箱（vm）里造的对象与用例线程的对象原型不同，比较恒失败。
    assert.equal(hostLoads[0].options?.bundle, BundleCatalog.BIGMAP_BUNDLE,
        '必须走 AssetService 并显式指定 bundle，否则热更后拿不到远程地址/版本');
    const scope = hostLoads[0].options?.scope;
    assert.ok(scope instanceof ResourceScope, '页面宿主 prefab 必须由大地图会话作用域持有');
    assert.equal(scope.disposed, false);
    h.entry.close();
    assert.equal(scope.disposed, true, '关闭大地图后释放宿主 prefab 引用');
});

test('布局加载被关闭取消时安静收尾，不把取消当失败抛给调用方', async () => {
    let failLayout: (error: Error) => void = () => {};
    const layout = new Promise<object | null>((_resolve, reject) => { failLayout = reject; });
    const h = createOwnerHarness(Promise.resolve({}), layout);
    const opening = h.entry.open({});
    await new Promise((resolve) => setImmediate(resolve));
    const cancelled = new Error('资源加载已取消');
    cancelled.name = 'ResourceLoadCancelledError';
    failLayout(cancelled);
    await assert.doesNotReject(opening);
    assert.equal(h.entry.isOpen, false);
    assert.equal(h.nodes.length, 0);
});
