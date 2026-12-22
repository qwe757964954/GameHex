import { createControllerContext, createControllerResources } from './helpers/controller-context';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import * as bigMapTypes from '../assets/script/app/bigmap/model/BigMapTypes';
import * as bigMapViewState from '../assets/script/app/bigmap/application/BigMapViewState';
import * as bigMapCampRoleInfo from '../assets/script/app/bigmap/model/BigMapCampRoleInfo';

test('页面初始化的完成信号必须等待美术加载，而不是仅完成线框搭建', async () => {
    let finishArt: () => void = () => undefined;
    const artReady = new Promise<void>((resolve) => { finishArt = resolve; });
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, { exports, require: (name: string) => {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value }, Component: class {} };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        // 世界入口开页时会读冒险章节集合（建筑解锁的唯一依据），需给一份空快照。
        if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: {
            instance: { current: null, availableChapters: [1], refresh: async () => undefined } } };
        if (name.endsWith('/BigMapTypes')) return bigMapTypes;
        if (name.endsWith('/BigMapViewState')) return bigMapViewState;
        if (name.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        return {};
    } });
    const Page = exports.BigMapPage as new () => {
        buildUi(): void; refreshAll(): void; loadArt(): Promise<void>; loadWorldView(): Promise<void>; loadPageLayout(): Promise<void>; isValid: boolean;
        initialize(data: object, assets: object): Promise<void>;
    };
    const page = new Page();
    page.isValid = true;
    page.loadWorldView = async () => undefined;
    page.loadPageLayout = async () => undefined;
    page.buildUi = () => undefined;
    (page as any).render = () => {}; page.refreshAll = () => undefined;
    page.loadArt = () => artReady;
    let finished = false;
    const initialization = Promise.resolve(page.initialize({}, createControllerResources()))
        .then(() => { finished = true; });
    await new Promise((resolve) => setImmediate(resolve));
    try { assert.equal(finished, false); }
    finally { finishArt(); await initialization; }
    assert.equal(finished, true);
});

test('页面模板、世界地图与美术并行准备，完整美术就绪前不绘制备用地形', async () => {
    const started: string[] = [];
    let finish: () => void = () => {};
    const ready = new Promise<void>((resolve) => { finish = resolve; });
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require(name: string) {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value }, Component: class { isValid = true; } };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        // 世界入口开页时会读冒险章节集合（建筑解锁的唯一依据），需给一份空快照。
        if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: {
            instance: { current: null, availableChapters: [1], refresh: async () => undefined } } };
        if (name.endsWith('/BigMapTypes')) return bigMapTypes;
        if (name.endsWith('/BigMapViewState')) return bigMapViewState;
        if (name.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        return {};
    } });
    const Page = exports.BigMapPage as new () => {
        initialize(data: object, assets: object): Promise<void>;
        loadWorldView(): Promise<void>; loadPageLayout(): Promise<void>; loadArt(): Promise<void>;
        buildUi(): void; refreshAll(): void;
    };
    const page = new Page();
    for (const [method, label] of [['loadPageLayout', 'page'], ['loadWorldView', 'world'], ['loadArt', 'art']] as const) {
        page[method] = async () => { started.push(label); await ready; };
    }
    let builds = 0;
    page.buildUi = () => { builds += 1; };
    (page as any).render = () => {}; page.refreshAll = () => {};
    const opening = page.initialize({}, createControllerResources());
    await new Promise((resolve) => setImmediate(resolve));
    try {
        assert.deepEqual(started, ['page', 'world', 'art']);
        assert.equal(builds, 0, '资源就绪前不创建完整备用地形');
    } finally { finish(); await opening; }
    assert.equal(builds, 1);
});

for (const cancelledBy of ['page', 'scope'] as const) for (const fails of [false, true]) test(`${cancelledBy === 'page' ? '节点销毁' : '资源域先释放'}时，迟到${fails ? '失败' : '资源'}不实例化节点或搭建页面`, async () => {
    let finishPrefab: (value: object) => void = () => undefined;
    let failPrefab: (error: Error) => void = () => undefined;
    const prefabReady = new Promise<object>((resolve, reject) => { finishPrefab = resolve; failPrefab = reject; });
    let instances = 0;
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, { exports, require: (name: string) => {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value },
            Component: class { isValid = true; }, Prefab: class {}, instantiate: () => { instances += 1; } };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        // 世界入口开页时会读冒险章节集合（建筑解锁的唯一依据），需给一份空快照。
        if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: {
            instance: { current: null, availableChapters: [1], refresh: async () => undefined } } };
        if (name.endsWith('/BigMapTypes')) return bigMapTypes;
        if (name.endsWith('/BigMapViewState')) return bigMapViewState;
        if (name.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        return {};
    } });
    const Page = exports.BigMapPage as new () => {
        isValid: boolean; artScope: ResourceScope; buildUi(): void;
        loadArt(): Promise<void>;
        initialize(data: object, assets: object): Promise<void>;
    };
    const page = new Page();
    page.loadArt = async () => {};
    let built = false;
    page.buildUi = () => { built = true; };
    const paths: string[] = [];
    const opening = page.initialize({}, { ...createControllerResources(), assets: { load: (path: string) => { paths.push(path); return prefabReady; } } });
    // 2026-10-27：`BigMapPlayerLevelPanel`（异步据点）和 `BigMapLevelInfoPanel`（关卡界面）
    // 都搬去领地页了，世界页这两个弹窗全部下线 ⇒ 页面外壳与世界地图两个预制体一起等待，取消须同时生效。
    // 2026-11-02：城池弹窗改继承 `PopupBase`、由 `PopupManager` 按需打开，**不再并进页面初始化链**
    // （它只在选中城池时才加载），所以这里仍然只有两个。
    assert.deepEqual(paths, ['ui/BigMapPage', 'ui/BigMapWorldView']);
    if (cancelledBy === 'page') page.isValid = false;
    else page.artScope.dispose();
    if (fails) failPrefab(new Error('load failed after close'));
    else finishPrefab({});
    await opening;
    assert.equal(instances, 0);
    assert.equal(built, false);
});

// 2026-10-27：世界页的两个目标弹窗（`BigMapLevelInfoPanel` / `BigMapPlayerLevelPanel`）
// 都已搬去领地页并换了专用组件 ⇒ 世界页不再加载弹窗预制体，「弹窗加载期间关闭页面」这两条用例失去对象，
// 由上面「地图预制体加载期间关闭页面」+「美术准备期间切走」两条覆盖同类时序风险。

function createEntryHarness() {
    let finishArt: () => void = () => undefined;
    const artReady = new Promise<void>((resolve) => { finishArt = resolve; });
    class UITransform {
        width = 720;
        height = 1466;
        get contentSize() { return { width: this.width, height: this.height }; }
        setContentSize(width: number, height: number) { this.width = width; this.height = height; }
    }
    class Widget {}
    class UIOpacity { opacity = 255; }
    class Page {
        node: FakeNode;
        dock = new FakeNode('DesignDock');
        dockListener: ((visible: boolean) => void) | null = null;
        setDockVisibilityListener(listener: ((visible: boolean) => void) | null) { this.dockListener = listener; }
        initialize() {
            assert.equal(this.node.active, true, '准备阶段必须激活节点，让 Graphics 在绘制前初始化材质');
            return artReady;
        }
    }
    class FakeNode {
        name: string;
        active = true;
        isValid = true;
        parent: FakeNode | null = null;
        position = { x: 0, y: 0, z: 0 };
        constructor(name = '') { this.name = name; }
        components = new Map<unknown, unknown>();
        children: FakeNode[] = [];
        addComponent<T>(Component: new () => T): T {
            const component = new Component();
            if (component instanceof Page) component.node = this;
            this.components.set(Component, component);
            return component;
        }
        getComponent(Component: unknown) { return this.components.get(Component); }
        setParent(parent: FakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number, z = 0) { this.position = { x, y, z }; }
        getChildByName(name: string): FakeNode | null { return this.children.find((child) => child.name === name) ?? null; }
        getSiblingIndex(): number { return this.parent ? this.parent.children.indexOf(this) : 0; }
        setSiblingIndex(index: number) {
            if (!this.parent) return;
            const siblings = this.parent.children;
            const from = siblings.indexOf(this);
            if (from < 0) return;
            siblings.splice(from, 1);
            siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, this);
        }
        destroy() { this.isValid = false; }
    }
    const canvas = new FakeNode('Canvas');
    // 主界面：Content 与 BottomNav 同级，世界页要插在两者之间。
    const mainRoot = new FakeNode('MainRoot');
    mainRoot.addComponent(UITransform);
    mainRoot.setParent(canvas);
    // 场景常驻弹窗根节点（Toast / LoadingPopup / 各类弹窗都挂它下面），排在 MainRoot 之后。
    const popupRoot = new FakeNode('Popup');
    popupRoot.setParent(canvas);
    const content = new FakeNode('Content');
    content.setParent(mainRoot);
    const navigation = new FakeNode('BottomNav');
    navigation.setParent(mainRoot);
    //生产代码通过 `MainTabHost` 的绑定取底栏节点 / 高度，并由它挂覆盖页、切底栏显隐。
    const tabHost = {
        isValid: true,
        node: mainRoot,
        navBar: navigation,
        navBarHeight: 150,
        mountOverlay: (node: FakeNode) => {
            node.setParent(mainRoot);
            node.setSiblingIndex(navigation.getSiblingIndex());
        },
        setNavBarVisible: (visible: boolean) => { navigation.active = visible; },
    };
    const source = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, { exports, console,
        require: (name: string) => {
            if (name.endsWith('/EventMgr')) return { EventMgr };
            if (name.endsWith('/ResourceScope')) return { ResourceScope };
            if (name.endsWith('/ResourceLoadQueue')) return { isResourceLoadCancelled: (error: unknown) => error instanceof Error && error.name === 'ResourceLoadCancelledError' };
            if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { Node: FakeNode, UITransform, Widget, UIOpacity,
                Prefab: class {}, AssetManager: class {},
                // 页面宿主改为 instantiate prefab：造一个「组件已挂好」的节点，等价于 prefab 内容。
                instantiate: () => {
                    const node = new FakeNode('BigMapPage');
                    node.addComponent(UITransform); node.addComponent(Widget);
                    node.addComponent(UIOpacity);
                    const page = node.addComponent(Page);
                    page.dock.setParent(node);
                    return node;
                },
                assetManager: { getBundle: () => ({ load: (_p: string, _t: unknown, cb: (e: null, a: unknown) => void) => cb(null, {}) }) },
                Layers: { Enum: { UI_2D: 1 } }, view: { getVisibleSize: () => ({ width: 720, height: 1466 }) },
                director: { getScene: () => ({ getChildByName: () => canvas }) } };
            if (name === './BigMapConfigLoader') return { loadBigMapConfig: async () => ({}) };
            if (name.endsWith('/RallyConfig')) return { loadRallyConfig: async () => ({}) };
            if (name.endsWith('/RallyEntry')) return { RallyEntry: class {
                start() {}
                create() {}
                openList() {}
                openAutoJoin() {}
                dispose() {}
            } };
            if (name === './BigMapLayoutLoader') return { loadBigMapLayout: async () => null };
            if (name.endsWith('/ProcedureManager')) return { ProcedureManager: { instance: { context: createControllerContext() } } };
            if (name.endsWith('/GameNet')) return { GameNet: { instance: {} } };
            if (name === './BigMapController') return { BigMapController: class { resources = createControllerResources(); start() {} refreshUnlockContext() {} initialize() { return Promise.resolve(); } get snapshot() { return {}; } dispose() {} } };
            if (name === './BigMapModel') return { BigMapModel: class {
                dispose() {}
                async initializeSlg() { return true; }
                refreshUnlockContext() {}
            } };
            if (name === './BigMapCampRepository') return { BigMapCampRepository: class {} };
            if (name === './GameNetBigMapCampGateway') return { GameNetBigMapCampGateway: class {} };
            if (name === './NpcBigMapRankProvider') return { NpcBigMapRankProvider: class {} };
            if (name === './RemoteBigMapRankProvider') return { RemoteBigMapRankProvider: class {} };
            if (name === './BigMapSaveKeys') return { BIGMAP_STATE_SLOT: 'state', createMemoryBigMapStorage: () => ({}) };
            if (name.endsWith('/MainRoleRow')) return { readRoleRow: () => null };
            // 世界页要按这个名字把根节点插到常驻 Popup 之前。
            if (name.endsWith('/PopupDef')) return { POPUP_ROOT_NAME: 'Popup' };
            if (name.endsWith('/ItemBag')) return { readItemCounts: () => new Map<string, number>() };
            // 开页读冒险章节集合（建筑解锁依据）；桩里给一份「服务端还没回包」的空快照。
            if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: {
                instance: { current: null, availableChapters: [1], refresh: async () => undefined } } };
            if (name === '../view/BigMapPage' || name === './BigMapPage') return { BigMapPage: Page };
            return {};
        },
    });
    const Entry = exports.BigMapEntry as new () => {
        root: FakeNode | null;
        open(configs: object, options: object): Promise<void>;
        close(): void;
    };
    const entry = new Entry();
    return {
        entry, navigation, tabHost, canvas, mainRoot, popupRoot, finishArt, UIOpacity,
        page: () => entry.root?.getComponent(Page) as InstanceType<typeof Page> | undefined,
    };
}

test('美术准备期间隐藏线框页、底栏保持原位，准备完成后一次显示成品页', async () => {
    const harness = createEntryHarness();
    const opening = harness.entry.open({}, { parent: harness.mainRoot, navigation: harness.tabHost });
    await new Promise((resolve) => setImmediate(resolve));
    try {
        assert.equal(harness.entry.root?.active, true);
        assert.equal(harness.entry.root?.getComponent(harness.UIOpacity).opacity, 0);
        assert.equal(harness.navigation.parent, harness.mainRoot, '准备期间底栏不能离开主界面');
        assert.equal(harness.navigation.active, true);
        const names = harness.mainRoot.children.map((child) => child.name);
        const pageIndex = names.indexOf('BigMapPage');
        const navIndex = names.indexOf('BottomNav');
        assert.ok(pageIndex >= 0 && pageIndex < navIndex, '世界页必须排在底栏之前、盖住主城页');
    } finally {
        harness.finishArt();
        await opening;
    }
    assert.equal(harness.entry.root?.active, true);
    assert.equal(harness.entry.root?.getComponent(harness.UIOpacity).opacity, 255);
    assert.equal(harness.navigation.parent, harness.mainRoot);
    assert.equal(harness.navigation.active, true);
});

test('世界页在 MainRoot 内、Popup 仍在 Canvas 顶层：服务端 CmdTips 不被盖', async () => {
    const harness = createEntryHarness();
    const opening = harness.entry.open({}, { parent: harness.mainRoot, navigation: harness.tabHost });
    await new Promise((resolve) => setImmediate(resolve));
    harness.finishArt();
    await opening;

    assert.equal(harness.entry.root?.parent, harness.mainRoot, '世界页应挂进 MainRoot');
    const names = harness.canvas.children.map((child) => child.name);
    const mainIndex = names.indexOf('MainRoot');
    const popupIndex = names.indexOf('Popup');
    assert.ok(mainIndex >= 0 && popupIndex >= 0, 'MainRoot 或 Popup 丢了');
    assert.ok(mainIndex < popupIndex, `MainRoot(#${mainIndex}) 必须排在 Popup(#${popupIndex}) 之前`);
    harness.entry.close();
});

test('建造面板盖住底栏时只收底栏显隐，关面板 / 关页恢复', async () => {
    const harness = createEntryHarness();
    const opening = harness.entry.open({}, { parent: harness.mainRoot, navigation: harness.tabHost });
    await new Promise((resolve) => setImmediate(resolve));
    harness.finishArt();
    await opening;

    const page = harness.page();
    assert.ok(page?.dockListener, '入口必须订阅建造面板显隐');
    page!.dockListener!(true);
    assert.equal(harness.navigation.active, false, '面板全屏时应收起底栏');
    assert.equal(harness.navigation.parent, harness.mainRoot, '只切显隐，不搬节点');
    page!.dockListener!(false);
    assert.equal(harness.navigation.active, true, '关面板恢复底栏');

    page!.dockListener!(true);
    harness.entry.close();
    assert.equal(harness.navigation.active, true, '关页必须恢复底栏，不能停留在隐藏态');
});

test('美术准备期间切走，迟到的准备完成不能激活旧页或改动底栏', async () => {
    const harness = createEntryHarness();
    const opening = harness.entry.open({}, { parent: harness.mainRoot, navigation: harness.tabHost });
    await new Promise((resolve) => setImmediate(resolve));
    const root = harness.entry.root;
    harness.entry.close();
    harness.finishArt();
    await opening;
    assert.equal(harness.entry.root, null);
    assert.equal(root?.isValid, false);
    assert.equal(harness.navigation.parent, harness.mainRoot);
    assert.equal(harness.navigation.active, true);
});

test('页面带作用域时忽略无 scope 与旧 scope 的渲染和命令', () => {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, { exports, require: (name: string) => {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value }, Component: class {} };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/BigMapTypes')) return bigMapTypes;
        if (name.endsWith('/BigMapViewState')) return bigMapViewState;
        if (name.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        return {};
    } });
    const page = new (exports.BigMapPage as new () => Record<string, any>)();
    page.ready = true;
    page.eventScope = 'scope-a';
    const rendered: unknown[] = [];
    page.render = (state: unknown) => { rendered.push(state); };
    let focused = 0;
    page.layout = { focusBase: (hexId: number) => { focused = hexId; } };
    page.worldView = { focusOn: () => {} };
    page.onRender({ state: { tag: 1 }, scope: 'other' });
    page.onRender({ state: { tag: 2 } });
    assert.equal(rendered.length, 0);
    page.onRender({ state: { tag: 3 }, scope: 'scope-a' });
    assert.equal(rendered.length, 1);
    page.onCommand({ command: { kind: 'focusBase', hexId: 7 }, scope: 'other' });
    page.onCommand({ command: { kind: 'focusBase', hexId: 7 } });
    assert.equal(focused, 0);
    page.onCommand({ command: { kind: 'focusBase', hexId: 9 }, scope: 'scope-a' });
    assert.equal(focused, 9);
});
