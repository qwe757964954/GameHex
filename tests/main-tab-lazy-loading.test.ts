import * as rallyLineup from '../assets/script/app/rally/application/RallyLineup';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { OfferController } from '../assets/script/app/main/OfferController';
import { MainTabController } from '../assets/script/app/main/MainTabController';
import { MainTab, isMainTabLocked } from '../assets/script/app/main/MainTabModel';
import { MainTabEvent, MainTabOutput } from '../assets/script/app/main/MainTabEvents';
import { MAIN_JUMP_EVENT } from '../assets/script/app/main/MainJump';
import { TerritoryCellEvent, TerritoryViewEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { componentControllerModule } from './helpers/controller-context';
import { createControllerContext } from './helpers/controller-context';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { assetPath } from './helpers/asset-paths';

function harness(worldGate?: Promise<void>) {
    const releasedOwners: object[] = [];
    const scheduled: (() => void)[] = [];
    const afterDraw = new Set<() => void>();
    let worldOpened = false, warmups = 0, battleWarmups = 0, firstRechargeChecks = 0, pauses = 0, worldOpenCalls = 0;
    let buttonSelect: (() => void) | undefined;
    const buttons: { tabType: number; select?: () => void; setEnabled(): void; bindSelect(callback: () => void): void; bindRedDotExpr(): void; node: { position: { x: number }; on(event: string, handler: (button?: { node: unknown }) => void, target?: unknown): void } }[] = [6].map(tabType => ({ tabType, node: { position: { x: 0 }, on(_event, handler, target) { buttonSelect = () => handler.call(target, { node: buttons[0].node }); } }, setEnabled() {}, bindSelect(callback) { this.select = callback; }, bindRedDotExpr() {} }));
    const requests: { path: string; bundle: string | undefined; scope: ResourceScope; resolve(value: object): void; reject(error: Error): void }[] = [];
    const pages: { name: string; active: boolean; destroyed: boolean }[] = [];
    const lifecycleCalls: string[] = [];
    const createdNodes: { name: string; isValid: boolean }[] = [];
    const context = createControllerContext();
    let embeddedMap: { initialize(): void; onFirstReady(callback: () => void): void } | null = null;
    const selected: number[] = [];
    let host: InstanceType<HostType>;
    type HostType = new () => { activateBackgroundWarmup(): void; onLoad(): void; navBar: unknown; defaultTab: number; switchTab(index: number): Promise<void>; onDestroy(): void; renderNav(index: number): void; currentTab: number; whenFirstScreenReady: Promise<void>; };
    const resolveImport = (name: string): unknown => {
        if (name.endsWith('/ControllerBase')) return { ControllerBase };
        if (name.endsWith('/MainTabHost')) return { MainTabHost: host.constructor, MainTab };
        if (name.endsWith('/MainPageComposition')) return { MainPageComposition: class {
            territory = embeddedMap;
            guideHudRefs = null;
            constructor(_context: unknown, private readonly node: { name?: string; destroy(): void }, private readonly presented: () => void) {}
            start() {
                if (embeddedMap) {
                    embeddedMap.initialize();
                    embeddedMap.onFirstReady(this.presented);
                } else {
                    this.presented();
                }
            }
            suspendTerritory() { lifecycleCalls.push(`suspend:${this.node.name ?? ''}`); }
            resumeTerritory() { lifecycleCalls.push(`resume:${this.node.name ?? ''}`); }
            dispose() { lifecycleCalls.push(`dispose:${this.node.name ?? ''}`); } // 页面节点由创建并挂载它的 MainTabsComposition 销毁
        } };
        if (name.endsWith('/OfferController')) return { OfferController };
        if (name.endsWith('/MainTabController')) return { MainTabController };
        if (name.endsWith('/MainTabModel')) return { MainTab, isMainTabLocked, mainTabFeatureUrl: () => null };
        if (name.endsWith('/MainTabEvents')) return { MainTabEvent, MainTabOutput };
        // 底栏功能锁：表没热 ⇒ 锁态不更新（本文件不测解锁，只要桩可调用）。
        if (name.endsWith('/RallyLineup')) return rallyLineup;
        if (name.endsWith('/FormationService')) return { fetchFormations: async () => [], getCachedFormations: () => [] };
        if (name.endsWith('/MainRoleRow')) return { readRoleRow: () => null };
        if (name.endsWith('/MainFeatureAccess')) return {
            watchBattleLevel: () => () => {},
            queryFeatureLocksSync: () => null,
            FEATURE_OPEN_TABLE: 'open',
        };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/ComponentController')) return componentControllerModule(context);
        if (name.endsWith('/GameNet')) return { GameNet: { instance: { removeCaller: (owner: object) => releasedOwners.push(owner) } } };
        if (name.endsWith('/ProcedureManager')) return { ProcedureManager: { instance: { context: createControllerContext() } } };
        if (name === 'cc') {
            class MockNode {
                public name: string;
                public isValid = true;
                public layer = 0;
                private readonly comps: unknown[] = [];
                constructor(nodeName = '') { this.name = nodeName; createdNodes.push(this); }
                addComponent<T>(component: new () => T): T {
                    const instance = new component();
                    this.comps.push(instance);
                    return instance;
                }
                getComponentByName<T>(name: string): T | null {
                    return (this.comps.find((entry) => entry.constructor.name === name) as T) ?? null;
                }
                componentNames(): string[] {
                    return this.comps.map((entry) => entry.constructor.name);
                }
                setParent(): void {}
                destroy(): void { this.isValid = false; }
            }
            return { Button: { EventType: { CLICK: 'click' } }, _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
                Component: class {
                    isValid = true;
                    scheduleOnce(callback: () => void): void { scheduled.push(callback); }
                    schedule(callback: () => void): void { scheduled.push(callback); }
                    unschedule(callback: () => void): void {
                        const index = scheduled.indexOf(callback);
                        if (index >= 0) scheduled.splice(index, 1);
                    }
                },
                Director: { EVENT_AFTER_DRAW: 'after-draw' },
                director: { once(_event: string, callback: () => void) { afterDraw.add(callback); }, off(_event: string, callback: () => void) { afterDraw.delete(callback); } },
                Vec3: { ZERO: {} }, Prefab: class {}, Node: MockNode,
                Color: class { constructor(public r = 0, public g = 0, public b = 0, public a = 255) {} },
                UITransform: class { setContentSize(): void {} },
                Widget: class {
                    static AlignMode = { ON_WINDOW_RESIZE: 2, ALWAYS: 1, ONCE: 0 };
                    isAlignTop = false; isAlignBottom = false; isAlignLeft = false; isAlignRight = false;
                    isAlignHorizontalCenter = false; isAlignVerticalCenter = false;
                    top = 0; bottom = 0; left = 0; right = 0;
                },
                Graphics: class { fillColor: unknown; clear(): void {} rect(): void {} fill(): void {} },
                BlockInputEvents: class {},
                Layers: { Enum: { UI_2D: 33554432 } },
                Sprite: class {
                    static SizeMode = { RAW: 0, CUSTOM: 1, TRIMMED: 2 };
                    public sizeMode = 0;
                    private frame: unknown = null;
                    get spriteFrame(): unknown { return this.frame; }
                    set spriteFrame(value: unknown) { this.frame = value; }
                },
                SpriteFrame: class {},
                UIOpacity: class { opacity = 255; },
                view: { getVisibleSize: () => ({ width: 480, height: 800 }) },
                tween: () => {
                    const chain: { to(): typeof chain; call(fn: () => void): typeof chain; start(): void; fn: (() => void) | null } = {
                        to() { return chain; },
                        call(fn) { chain.fn = fn; return chain; },
                        start() { if (chain.fn) chain.fn(); },
                        fn: null,
                    };
                    return chain;
                },
                instantiate: (prefab: { name: string }) => {
                    const node = { name: prefab.name, active: true, isValid: true, destroyed: false, getComponent: () => null, getComponentInChildren: () => embeddedMap,
                        setParent() {}, setPosition() {}, destroy() { this.destroyed = true; this.isValid = false; } };
                    pages.push(node);return node;
                } };
        }
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/MainJump')) return { MAIN_JUMP_EVENT };
        if (name.endsWith('/TerritoryEvents')) return { TerritoryViewEvent, TerritoryCellEvent };
        if (name.endsWith('/BundleCatalog')) return { MAIN_PAGES_BUNDLE: 'main-pages' };
        if (name.endsWith('/BigMapEntry')) return { BigMapEntry: { shared: () => ({ get isOpen() { return worldOpened; }, open: async () => { worldOpenCalls++; if (worldGate) await worldGate; worldOpened = true; }, close() { worldOpened = false; } }) } };
        // 世界格点击会先上报「玩家点击界面」（mark=2）；这里桩成 no-op，不参与切页断言。
        if (name.endsWith('/GameViewClickService')) return { GAME_VIEW_MARK: { World: 2 }, reportGameViewClick: () => Promise.resolve(true) };
        if (name.endsWith('/MainTabItems')) return { mainTabItem: () => ({}) };
        if (name.endsWith('/FirstRechargeAutoOpen')) return { checkFirstRechargeOnEnterMain: async () => { firstRechargeChecks++; } };
        if (name.endsWith('/CardRepository')) return { cardRepository: { loadArtConfig: async () => ({}), loadLineupSnapshot: () => null } };
        return {};
    };
    const load = (path: string) => {
        const exports: Record<string, unknown> = {};
        runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true } }).outputText, { exports, console: { warn() {} }, require: resolveImport });
        return exports;
    };
    const exports = load('assets/script/app/main/MainTabHost.ts');
    const Host = exports.MainTabHost as new () => {
        activateBackgroundWarmup(): void;
        onLoad(): void; navBar: unknown; defaultTab: number;
        switchTab(index: number): Promise<void>; onDestroy(): void;
        renderNav(index: number): void; currentTab: number;
        whenFirstScreenReady: Promise<void>;
    };
    host = new Host();host.renderNav = (index) => { selected.push(index); };
    Object.assign(context.assets, { load: (path: string, _type: unknown, options: { scope: ResourceScope; bundle?: string }) => new Promise((resolve,reject) => {
        requests.push({path,bundle:options.bundle,scope:options.scope,resolve,reject});
    }) });
    host.navBar = { getComponentsInChildren: () => buttons };
    Object.assign(context.sessionAssets, { pauseWarmup() { pauses++; }, warmup: async () => { warmups++; }, warmupBattle: async () => { battleWarmups++; } });
    const Composition = load('assets/script/app/bootstrap/main/MainTabsComposition.ts').MainTabsComposition as new (context: unknown, host: unknown) => { tabs: MainTabController<unknown>; start(): void; dispose(): void };
    const composition = new Composition(context, host);
    composition.tabs.start();
    // The navigation tests call the external controller; actual view routes are tested separately.
    host.switchTab = index => composition.tabs.switchTab(index);
    Object.defineProperty(host, 'currentTab', { get: () => composition.tabs.snapshot.currentTab });
    const attachMap = () => {
        let ready: (() => void) | null = null;
        embeddedMap = {
            initialize() {},
            onFirstReady(callback) { ready = callback; },
        };
        return { fireReady() { if (ready) ready(); } };
    };
    return { clickWorld() { buttonSelect?.(); }, releasedOwners, lifecycleCalls, fireAfterDraw() { for (const cb of [...afterDraw]) { afterDraw.delete(cb); cb(); } }, composition, host, requests, pages, selected, buttons, scheduled, createdNodes, attachMap, get pauses() { return pauses; }, get worldOpenCalls() { return worldOpenCalls; }, get warmups() { return warmups; }, get battleWarmups() { return battleWarmups; }, get firstRechargeChecks() { return firstRechargeChecks; }, get worldOpened() { return worldOpened; } };
}

test('主界面组合释放时统一解除宿主的网络回调', () => {
    const h = harness();
    h.composition.dispose();
    h.host.onDestroy();
    assert.deepEqual(h.releasedOwners, [h.host]);
});

test('主界面已进入且真实绘制后才静默下载，切页或销毁取消迟到任务', async () => {
    for (const cancel of ['none', 'switch', 'destroy']) {
        const h = harness();
        const entering = h.host.switchTab(3); h.requests[0].resolve({ name: 'arena' }); await entering;
        for (const cb of [...h.scheduled]) cb();
        assert.equal(h.warmups, 0, '登录预加载期间不能派发');
        h.host.activateBackgroundWarmup();
        assert.equal(h.warmups, 0, 'onEnter 当帧不能派发');
        if (cancel === 'switch') void h.host.switchTab(0);
        if (cancel === 'destroy') { h.composition.dispose(); h.host.onDestroy(); }
        h.fireAfterDraw();
        assert.equal(h.warmups, cancel === 'none' ? 1 : 0);
        assert.equal(h.battleWarmups, 0, '不再从页面主动解析 Prefab');
        if (cancel !== 'destroy') { h.composition.dispose(); h.host.onDestroy(); }
    }
});

test('主城页走首包、功能页走 main-pages bundle', async () => {
    const h = harness();
    const arena = h.host.switchTab(3);
    assert.deepEqual(h.requests.map(r=>[r.path,r.bundle]), [['ui/main/ArenaRoot', undefined]]);
    h.requests[0].resolve({name:'arena'}); await arena;
    const shop = h.host.switchTab(0);
    assert.deepEqual(h.requests.map(r=>[r.path,r.bundle]).slice(1), [['ui/Store/Store', 'main-pages']]);
    h.requests[1].resolve({name:'store'}); await shop;
    assert.equal(h.host.currentTab, 0);
    h.composition.dispose();
    h.host.onDestroy();
});

test('MainRoot 不再强引用五个功能页，首屏只请求主城页', async () => {
    const prefab = readFileSync(assetPath('ui/main/MainRoot.prefab'),'utf8');
    for (const field of ['arenaPage','rolePage','roleMainPage','alliancePage','shopPage']) {
        assert.ok(!prefab.includes(`"${field}"`), `${field} 会把未打开页面带进首屏依赖`);
    }
    const h=harness();const task=h.host.switchTab(3);
    assert.deepEqual(h.requests.map(r=>r.path),['ui/main/ArenaRoot']);
    h.requests[0].resolve({name:'arena'});await task;
    assert.equal(h.host.currentTab,3);h.composition.dispose();h.host.onDestroy();
});

test('快速切页和重复点击只显示最后目标，过期资源释放', async () => {
    // 2026-11-05 角色格恢复开放；这里仍取「最后一格」= 领地(3) 作覆盖，与锁名单无关。
    const h=harness();const first=h.host.switchTab(0),duplicate=h.host.switchTab(0),last=h.host.switchTab(3);
    assert.equal(h.requests.length,2);
    assert.equal(h.requests[0].scope.disposed,true);
    h.requests[1].resolve({name:'arena'});await last;
    h.requests[0].resolve({name:'shop'});await Promise.all([first,duplicate]);
    assert.deepEqual(h.pages.map(p=>p.name),['arena']);assert.deepEqual(h.selected,[3]);
    h.composition.dispose();
    h.host.onDestroy();assert.equal(h.requests[1].scope.disposed,true);
});

test('新页失败保留当前页，销毁宿主后迟到完成不能创建页面', async () => {
    const h=harness();const first=h.host.switchTab(3);h.requests[0].resolve({name:'arena'});await first;
    const failed=h.host.switchTab(0);h.requests[1].reject(new Error('offline'));await failed;
    assert.equal(h.pages[0].destroyed,false);assert.equal(h.host.currentTab,3);
    // 迟到的那次也走已开放的商店格（locked 不发请求 ⇒ 断不到「迟到完成」）
    const late=h.host.switchTab(0);h.composition.dispose();h.host.onDestroy();h.requests[2].resolve({name:'store'});await late;
    assert.equal(h.pages.length,1);assert.equal(h.requests[2].scope.disposed,true);
});


test('真实世界按钮取消未完成切页，迟到页不能覆盖世界高亮', async () => {
    const h = harness(); h.host.defaultTab = 3; h.host.onLoad(); h.composition.start();
    h.clickWorld();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.requests[0].scope.disposed, true);
    h.requests[0].resolve({ name: 'late-arena' });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.pages, []);
    assert.deepEqual(h.selected, [6]);
    assert.equal(h.worldOpened, true);
    h.composition.dispose();
    h.host.onDestroy();
});

test('首屏失败或被另一前台切页取消后不弹首充、不重新派发预热', async () => {
    for (const cancelled of [false, true]) {
        const h = harness(); h.host.defaultTab = 3; h.host.onLoad(); h.composition.start();
        const other = cancelled ? h.host.switchTab(0) : null;
        if (cancelled) h.requests[0].resolve({ name: 'late-arena' });
        else h.requests[0].reject(new Error('offline'));
        await new Promise(resolve => setImmediate(resolve));
        for (const callback of h.scheduled) callback();
        assert.equal(h.firstRechargeChecks, 0);
        assert.equal(h.warmups, 0);
        if (other) { h.requests[1].resolve({ name: 'store' }); await other; }
        h.composition.dispose();
        h.host.onDestroy();
    }
});

test('首屏 ready Promise 在默认页首次 ready 并渲染一帧后 resolve', async () => {
    const h = harness();
    const map = h.attachMap();
    h.host.defaultTab = 3;
    let resolved = false;
    void h.host.whenFirstScreenReady.then(() => { resolved = true; });
    h.host.onLoad(); h.composition.start();
    const task = h.host.switchTab(3);
    h.requests[0].resolve({ name: 'arena' });
    await task;
    assert.equal(resolved, false, '页面 ready 前首屏 Promise 不应 resolve');
    map.fireReady();
    assert.equal(resolved, false, '当帧只登记下一帧回调，尚未 resolve');
    for (const callback of h.scheduled) callback();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, true, '引擎渲染一帧后首屏 Promise resolve');
    h.composition.dispose();
    h.host.onDestroy();
});

test('非领地默认页（排位赛返回挑战页）ready 当帧直接 resolve 首屏 Promise，不等 8 秒兜底', async () => {
    const h = harness();
    h.host.defaultTab = 3;
    let resolved = false;
    void h.host.whenFirstScreenReady.then(() => { resolved = true; });
    h.host.onLoad(); h.composition.start();
    const task = h.host.switchTab(3);
    h.requests[0].resolve({ name: 'arena' });
    await task;
    for (const callback of h.scheduled.slice(1)) callback();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, true, '没有领地地图的页面上报首屏就绪，不能等 8 秒兜底');
    h.composition.dispose();
    h.host.onDestroy();
});

test('SLG 战斗返回的覆盖页就绪后结束首屏等待，不依赖 8 秒兜底', async () => {
    let finishWorld!: () => void;
    const worldGate = new Promise<void>(resolve => { finishWorld = resolve; });
    const h = harness(worldGate);
    h.host.defaultTab = 6;
    let resolved = false;
    void h.host.whenFirstScreenReady.then(() => { resolved = true; });
    h.host.onLoad(); h.composition.start();
    assert.equal(resolved, false);
    finishWorld();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, false);
    for (const callback of h.scheduled.slice(1)) callback();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, true);
    h.composition.dispose();
    h.host.onDestroy();
});

test('首屏 ready 信号丢失时兜底回调强制 resolve，避免永久卡死', async () => {
    const h = harness();
    h.attachMap();
    h.host.defaultTab = 3;
    let resolved = false;
    void h.host.whenFirstScreenReady.then(() => { resolved = true; });
    h.host.onLoad(); h.composition.start();
    h.scheduled[0]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, true, '兜底回调应强制结束首屏等待');
    h.composition.dispose();
    h.host.onDestroy();
});


test('重复点击已打开世界不暂停后台下载，初始化在途时合并且不提前预热', async () => {
    const h = harness();
    h.host.activateBackgroundWarmup();
    await h.host.switchTab(6); h.fireAfterDraw();
    const pauses = h.pauses, warmups = h.warmups;
    await h.host.switchTab(6); h.fireAfterDraw();
    assert.equal(h.pauses, pauses); assert.equal(h.warmups, warmups);
    h.composition.dispose();
    h.host.onDestroy();
    let finish: () => void = () => {};
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const pending = harness(gate); pending.host.activateBackgroundWarmup();
    const first = pending.host.switchTab(6), second = pending.host.switchTab(6);
    pending.fireAfterDraw();
    try {
        assert.equal(pending.worldOpenCalls, 1);
        assert.equal(pending.warmups, 0, '世界初始化中不启动后台下载');
    } finally { finish(); await Promise.all([first, second]); pending.composition.dispose(); pending.host.onDestroy(); }
});

test('切走领地挂起保活、切回领地瞬时恢复，离开主城才统一销毁', async () => {
    const h = harness();
    const enterArena = h.host.switchTab(3);
    h.requests[0].resolve({ name: 'arena' });
    await enterArena;
    assert.equal(h.pages.length, 1);
    assert.equal(h.pages[0].active, true);
    assert.equal(h.pages[0].destroyed, false);

    // 切去商店：领地节点隐藏挂起，不销毁、不释放 scope。
    const enterShop = h.host.switchTab(0);
    h.requests[1].resolve({ name: 'store' });
    await enterShop;
    assert.equal(h.pages[0].active, false);
    assert.equal(h.pages[0].destroyed, false);
    assert.equal(h.pages[1].active, true);
    assert.equal(h.pages[1].destroyed, false);
    assert.deepEqual(h.lifecycleCalls, ['suspend:arena']);

    // 切回领地：同步恢复原领地节点，不重建 ArenaRoot，同时销毁商店页。
    await h.host.switchTab(3);
    assert.equal(h.requests.length, 2, '回领地不再发起 ArenaRoot 加载');
    assert.equal(h.pages.length, 2, '回领地不再实例化新的 ArenaRoot 节点');
    assert.equal(h.pages[0].active, true);
    assert.equal(h.pages[0].destroyed, false);
    assert.equal(h.pages[1].destroyed, true);
    assert.deepEqual(h.lifecycleCalls, ['suspend:arena', 'resume:arena', 'dispose:store']);

    // 退出主城流程：保活的领地页统一销毁一次。
    h.composition.dispose();
    h.host.onDestroy();
    assert.equal(h.pages[0].destroyed, true);
    assert.deepEqual(h.lifecycleCalls, ['suspend:arena', 'resume:arena', 'dispose:store', 'dispose:arena']);
});
