import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { EventMgr } from '../assets/script/framework/event/EventMgr';

const MAIN_ROOT_URL = 'ui/main/MainRoot';

function loadProcedure(overrides: { noCover?: boolean; loadError?: Error; beforeLoad?: () => Promise<void>; noTabHost?: boolean; retain?: boolean } = {}) {
    const events: Array<{ event: string; payload: unknown }> = [];
    const bus = new EventMgr();
    const emit = bus.emit.bind(bus);
    bus.emit = (event, payload) => { events.push({ event, payload }); emit(event, payload); };
    const loads: Array<{ path: string; type: string }> = [];
    const injections: string[] = [];
    const parents: unknown[] = [];
    let siblingIndex = -1;
    let coverReleased = false;
    let warmupActivated = 0;
    let instantiatedCount = 0;
    let destroyedCount = 0;
    let compositionDisposes = 0;
    let compositionStarts = 0;
    let resumes = 0;
    let retainedScope: ResourceScope | null = new ResourceScope('main-retained-test');
    let switchListener: ((entered: boolean, route?: string) => void) | null = null;
    let reopenedRankMatch = 0;
    let opacityAtMount = -1;
    const hostNode = { name: 'host' };
    const hostChildren: unknown[] = [{}, {}];
    const tabHosts: any[] = [];

    class Prefab {
        constructor(public readonly tag: string) {}
    }

    class UIOpacity { opacity = 255; }
    let mainOpacity: UIOpacity | null = null;

    let readyResolve!: () => void;
    let readyReject!: (error: Error) => void;
    const whenReady = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });

    class MockTabHost {
        activateBackgroundWarmup(): void { assert.ok(overrides.noCover || coverReleased, '先移除登录图'); warmupActivated++; }
        defaultTab = 3;



        get whenFirstScreenReady(): Promise<void> { return whenReady; }
    }

    const createMainNode = () => {
        instantiatedCount += 1;
        mainOpacity = null;
        let destroyed = false;
        return {
            get isValid() { return !destroyed; },
            getComponent: (type: unknown) => {
                if (type === UIOpacity) return mainOpacity;
                if (overrides.noTabHost) return null;
                const tabHost = new MockTabHost();
                tabHosts.push(tabHost);
                return tabHost;
            },
            addComponent: (type: new () => UIOpacity) => (mainOpacity = new type()),
            setParent(parent: unknown): void { opacityAtMount = mainOpacity?.opacity ?? 255; parents.push(parent); },
            setPosition(): void {},
            destroy(): void {
                if (destroyed) return;
                destroyed = true;
                destroyedCount += 1;
            },
        };
    };
    const cover = {
        node: { setSiblingIndex(index: number): void { siblingIndex = index; } },
        release(): void { coverReleased = true; },
    };

    const assets = {
        load: (path: string, type: unknown) => {
            loads.push({ path, type: (type as { name?: string }).name ?? '' });
            if (overrides.loadError) return Promise.reject(overrides.loadError);
            if (overrides.beforeLoad) return overrides.beforeLoad().then(() => new Prefab(path));
            return Promise.resolve(new Prefab(path));
        },
    };

    const context = {
        exports: {} as { ProcedureMain: new () => any },
        console: { warn() {}, log() {}, error() {} },
        Error,
        require(name: string) {
            if (name.endsWith('/GameRoute')) return require('../assets/script/core/runtime/GameRoute');
            if (name.endsWith('/AudioMgr')) return { AudioMgr: { instance: { playMusic() {}, stopMusic() {} } } };
            if (name.endsWith('/ResConst')) return { GAME_AUDIO: { chapterMusic: 'chapter' } };
            if (name.endsWith('/EventMgr')) return { EventMgr: { instance: bus } };
            if (name.endsWith('/MainLoadingEvents')) return require('../assets/script/app/main/MainLoadingEvents');
            if (name === 'cc') {
                return {
                    Prefab,
                    UIOpacity,
                    Node: class {},
                    Vec3: { ZERO: { x: 0, y: 0, z: 0 } },
                    instantiate: (prefab: Prefab) => {
                        assert.equal(prefab.tag, MAIN_ROOT_URL);
                        return createMainNode();
                    },
                };
            }
            if (name.endsWith('/ProcedureBase')) {
                return {
                    ProcedureBase: class {
                        protected get assets(): unknown { return assets; }
                        protected get configs(): unknown { return {}; }
                        protected get sessionAssets(): unknown { return {}; }
                        protected get host(): unknown { return hostNode; }
                        protected releaseResourceScope(): void {}
                        protected detachResourceScope() { const scope = retainedScope; retainedScope = null; return scope; }
                        protected get managerRef() { return { subscribeSwitchSettled(listener: (entered: boolean, route?: string) => void) { switchListener = listener; return () => { switchListener = null; }; } }; }
                        protected onDestroy(): void {}
                        log(): void {}
                        error(): void {}
                    },
                };
            }
            if (name.endsWith('/LaunchProgressUI')) {
                return { LaunchProgressUI: { ensure: () => (overrides.noCover ? null : cover) } };
            }
            if (name.endsWith('/MainTabsComposition')) return { MainTabsComposition: class {
                start() {
                    compositionStarts += 1;
                    assert.equal(parents.at(-1), hostNode, '挂载后才能启动主界面组合');
                }
                reopenRankMatch() { reopenedRankMatch += 1; }
                suspendForBattle() { return overrides.retain === true; }
                canResumeAfterBattle() { return overrides.retain === true; }
                resumeAfterBattle() { resumes += 1; }
                dispose() { compositionDisposes += 1; }
            } };
            if (name.endsWith('/MainTabHost')) {
                return { MainTab: { Territory: 3, World: 6 }, MainTabHost: MockTabHost };
            }
            throw new Error(`unexpected dependency: ${name}`);
        },
    };

    // host.children 用于置顶计算；通过 Object.defineProperty 模拟。
    Object.defineProperty(hostNode, 'children', { get: () => hostChildren });

    const code = ts.transpileModule(readFileSync('assets/script/app/procedure/ProcedureMain.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, context);

    const procedure = new context.exports.ProcedureMain();
    return {
        procedure,
        readyResolve,
        readyReject,
        events,
        loads,
        injections,
        parents,
        hostNode,
        get siblingIndex() { return siblingIndex; },
        get warmupActivated() { return warmupActivated; },
        get coverReleased() { return coverReleased; },
        get mainDestroyed() { return instantiatedCount > 0 && destroyedCount === instantiatedCount; },
        get instantiatedCount() { return instantiatedCount; },
        get destroyedCount() { return destroyedCount; },
        get compositionDisposes() { return compositionDisposes; },
        get compositionStarts() { return compositionStarts; },
        get resumes() { return resumes; },
        get retainedScope() { return retainedScope; },
        emitSwitch(entered: boolean, route?: string) { switchListener?.(entered, route); },
        get reopenedRankMatch() { return reopenedRankMatch; },
        get tabHosts() { return tabHosts; },
        get mainOpacity() { return mainOpacity?.opacity ?? 255; },
        get opacityAtMount() { return opacityAtMount; },
    };
}

test('onPreload 加载 MainRoot prefab（Prefab，英文路径）', async () => {
    const h = loadProcedure();
    const preload = h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h.readyResolve();
    await preload;
    assert.deepEqual(h.loads, [{ path: MAIN_ROOT_URL, type: 'Prefab' }]);
});

test('Main 路由参数只包含数据，不接收加载通知回调', () => {
    const source = readFileSync('assets/script/app/procedure/ProcedureMain.ts', 'utf8');
    assert.doesNotMatch(source, /readonly\s+on(?:Progress|Error)\??\s*:/);
    assert.doesNotMatch(source, /params\?\.on(?:Progress|Error)/);
});

test('预加载通过事件报告进度，路由无需提供回调', async () => {
    const h = loadProcedure();
    const preload = h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h.readyResolve();
    await preload;
    assert.deepEqual(h.events.map(({ event, payload }) => [event, (payload as { ratio: number }).ratio]), [
        ['main-loading:progress', 0], ['main-loading:progress', 0.3], ['main-loading:progress', 1],
    ]);
});

test('加载失败发布错误事件并保留 rejection 供流程管理器处理', async () => {
    const error = new Error('asset unavailable');
    const h = loadProcedure({ loadError: error });
    await assert.rejects(h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false }), error);
    assert.deepEqual(h.events.filter(({ event }) => event === 'main-loading:failed'), [
        { event: 'main-loading:failed', payload: '主界面加载失败：asset unavailable' },
    ]);
});

test('取消后首屏 ready 不发布完成事件，迟到 rejection 不发布错误事件', async () => {
    for (const reject of [false, true]) {
        const h = loadProcedure();
        const context = { resources: new ResourceScope('test'), cancelled: false };
        const preload = h.procedure.onPreload({}, context);
        await new Promise<void>((resolve) => setImmediate(resolve));
        context.cancelled = true;
        const eventCount = h.events.length;
        if (reject) h.readyReject(new Error('late failure')); else h.readyResolve();
        if (reject) await assert.rejects(preload, /late failure/); else await preload;
        assert.equal(h.events.length, eventCount);
        assert.equal(h.mainDestroyed, true);
    }

    let rejectOldLoad!: (error: Error) => void;
    const oldLoad = new Promise<void>((_resolve, reject) => { rejectOldLoad = reject; });
    let loadCount = 0;
    const h = loadProcedure({ beforeLoad: () => ++loadCount === 1 ? oldLoad : Promise.resolve() });
    const oldContext = { resources: new ResourceScope('old-main'), cancelled: false };
    const previous = h.procedure.onPreload({}, oldContext);
    const failure = assert.rejects(previous, /old load failed/);
    oldContext.cancelled = true;
    oldContext.resources.dispose();
    h.procedure.onPreloadCancelled();
    const newContext = { resources: new ResourceScope('new-main'), cancelled: false };
    const next = h.procedure.onPreload({}, newContext);
    try {
        await new Promise<void>(resolve => setImmediate(resolve));
        assert.deepEqual(h.parents, [h.hostNode], '新 MainRoot 已挂载');
        rejectOldLoad(new Error('old load failed'));
        await failure;
        assert.equal(h.mainDestroyed, false, '旧预加载迟到的失败不能拆除新 MainRoot');
        assert.equal(h.events.some(({ event }) => event === 'main-loading:failed'), false);
        h.readyResolve();
        await next;
    } finally {
        h.procedure.onDestroy();
        newContext.resources.dispose();
    }
});

test('onPreload 实例化 MainRoot、注入依赖并挂到 host，登录图置顶盖住', async () => {
    const h = loadProcedure();
    const preload = h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h.readyResolve();
    await preload;
    assert.deepEqual(h.injections, []);
    assert.deepEqual(h.parents, [h.hostNode]);
    assert.equal(h.siblingIndex, 1, '登录图应置顶到 host.children 最后');
});

test('onPreload 等待首屏 ready 完成才结束', async () => {
    const h = loadProcedure();
    let done = false;
    const preload = h.procedure
        .onPreload({}, { resources: new ResourceScope('test'), cancelled: false })
        .then(() => { done = true; });
    await Promise.resolve();
    assert.equal(done, false, '首屏 ready 前 onPreload 不应结束');
    h.readyResolve();
    await preload;
    assert.equal(done, true);
});

test('onEnter 移除登录图（release），无登录图时不报错', async () => {
    const h = loadProcedure();
    const preload = h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h.readyResolve();
    await preload;
    assert.equal(h.warmupActivated, 0, '预加载阶段不预热');
    h.procedure.onEnter();
    assert.equal(h.warmupActivated, 1);
    assert.equal(h.coverReleased, true, 'onEnter 应销毁登录图');

    const h2 = loadProcedure({ noCover: true });
    const preload2 = h2.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h2.readyResolve();
    await preload2;
    assert.doesNotThrow(() => h2.procedure.onEnter());
});

test('onLeave 销毁 MainRoot 节点', async () => {
    const h = loadProcedure();
    const preload = h.procedure.onPreload({}, { resources: new ResourceScope('test'), cancelled: false });
    h.readyResolve();
    await preload;
    h.procedure.onLeave();
    assert.equal(h.mainDestroyed, true);
});

test('章节战斗返回：MainRoot 挂载和等待首屏期间不可见，正式进入才完整显示', async () => {
    const h = loadProcedure({ noCover: true });
    const preload = h.procedure.onPreload({ initialTab: 'territory' }, { resources: new ResourceScope('return'), cancelled: false });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(h.opacityAtMount, 0, '挂载前必须隐藏外壳，避免先闪出底栏和背景');
    assert.equal(h.mainOpacity, 0, '地图异步准备期间继续保留战斗画面');
    h.readyResolve();
    await preload;
    assert.equal(h.mainOpacity, 0, 'ready 只完成准备，不能提前盖住旧流程');
    h.procedure.onEnter();
    assert.equal(h.mainOpacity, 255, '流程切换时一次显示完整首屏');
});

test('战斗返回预加载取消或失败后，不会露出未就绪的 MainRoot', async () => {
    for (const reject of [false, true]) {
        const h = loadProcedure({ noCover: true });
        const context = { resources: new ResourceScope('return-cancel'), cancelled: false };
        const preload = h.procedure.onPreload({ initialTab: 'territory' }, context);
        await new Promise<void>((resolve) => setImmediate(resolve));
        assert.equal(h.mainOpacity, 0);
        if (reject) {
            h.readyReject(new Error('首屏失败'));
            await assert.rejects(preload, /首屏失败/);
        } else {
            context.cancelled = true;
            h.procedure.onPreloadCancelled();
            h.readyResolve();
            await preload;
        }
        assert.equal(h.mainDestroyed, true);
        assert.equal(h.mainOpacity, 0);
        assert.equal(h.warmupActivated, 0);
    }
});

test('管理器销毁主流程时释放组合，首屏尚未落定也不会留下页面', async () => {
    const h = loadProcedure();
    const context = { resources: new ResourceScope('destroy-main'), cancelled: false };
    const preparing = h.procedure.onPreload({}, context);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.parents, [h.hostNode]);
    h.procedure.onDestroy();
    assert.equal(h.compositionDisposes, 1);
    assert.equal(h.mainDestroyed, true);
    h.readyResolve();
    await preparing;
    assert.equal(h.compositionDisposes, 1);
    assert.deepEqual(h.events.map(({ payload }) => (payload as { ratio: number }).ratio), [0, 0.3]);
    context.resources.dispose();
});

test('主界面预加载缺少 ProcedurePreloadContext 直接拒绝且不加载资源', async () => {
    const h = loadProcedure();
    await assert.rejects(h.procedure.onPreload(), /缺少 ProcedurePreloadContext/);
    assert.deepEqual(h.loads, []);
    assert.equal(h.instantiatedCount, 0);
    assert.deepEqual(h.events, []);
});

test('MainRoot 缺少 MainTabHost 时预加载失败、销毁节点并发布错误事件', async () => {
    const h = loadProcedure({ noTabHost: true });
    const context = { resources: new ResourceScope('main-missing-tab-host'), cancelled: false };
    await assert.rejects(h.procedure.onPreload({}, context), /MainRoot 缺少 MainTabHost 组件/);
    assert.equal(h.instantiatedCount, 1);
    assert.equal(h.destroyedCount, 1);
    assert.equal(h.compositionStarts, 0);
    assert.deepEqual(h.events.filter(({ event }) => event === 'main-loading:failed').map(({ payload }) => payload), [
        '主界面加载失败：MainRoot 缺少 MainTabHost 组件',
    ]);
    context.resources.dispose();
});

test('重复预加载先释放旧主界面与组合，再按新参数重建并恢复排位赛', async () => {
    const h = loadProcedure();
    h.readyResolve();
    const contextA = { resources: new ResourceScope('main-reload-a'), cancelled: false };
    await h.procedure.onPreload({ initialTab: 'territory', focusCellId: 12, focusChapterId: 3 }, contextA);
    h.procedure.onEnter();
    assert.equal(h.instantiatedCount, 1);
    assert.equal(h.compositionStarts, 1);
    assert.equal(h.tabHosts[0].defaultTab, 3);
    assert.equal(h.tabHosts[0].focusCellId.chapterId, 3);
    assert.equal(h.tabHosts[0].focusCellId.cellId, 12);

    const contextB = { resources: new ResourceScope('main-reload-b'), cancelled: false };
    await h.procedure.onPreload({ initialTab: 'world', reopenRankMatch: true }, contextB);
    assert.equal(h.instantiatedCount, 2);
    assert.equal(h.destroyedCount, 1);
    assert.equal(h.compositionDisposes, 1);
    assert.equal(h.compositionStarts, 2);
    assert.deepEqual(h.parents, [h.hostNode, h.hostNode]);
    assert.equal(h.tabHosts.at(-1).defaultTab, 6, '新入口参数应用到新 MainRoot');
    assert.equal(h.tabHosts.at(-1).focusCellId, undefined, '旧入口的焦点格不带到新 MainRoot');

    h.procedure.onEnter();
    assert.equal(h.reopenedRankMatch, 1);
    assert.equal(h.compositionDisposes, 1);
    h.procedure.onLeave();
    assert.equal(h.compositionDisposes, 2);
    assert.equal(h.destroyedCount, 2);
    contextA.resources.dispose();
    contextB.resources.dispose();
});

test('恢复排位赛时缺少主界面组合显式抛错，不静默跳过', () => {
    const h = loadProcedure();
    h.procedure.reopenRankMatch = true;
    assert.throws(() => h.procedure.onEnter(), /主界面组合尚未创建，无法恢复排位赛/);
});


test('领地与世界连续 20 次返回复用 MainRoot，离开账号时释放节点、组合与原始资源域', async () => {
    for (const initialTab of ['territory', 'world']) {
        const h = loadProcedure({ noCover: true, retain: true });
        const original = h.retainedScope;
        const first = h.procedure.onPreload({ initialTab }, { resources: new ResourceScope('initial'), cancelled: false });
        h.readyResolve();
        await first;
        h.procedure.onEnter();
        for (let i = 0; i < 20; i++) {
            h.procedure.onLeave('battle');
            assert.equal(h.destroyedCount, 0);
            assert.equal(h.parents.at(-1), null, '挂起页面移出战斗共用宿主');
            assert.equal(original?.disposed, false);
            await h.procedure.onPreload({ initialTab }, { resources: new ResourceScope(`return-${i}`), cancelled: false });
            h.procedure.onEnter();
            assert.equal(h.parents.at(-1), h.hostNode, '复用页面重新挂回真实宿主');
        }
        assert.equal(h.loads.length, 1);
        assert.equal(h.instantiatedCount, 1);
        assert.equal(h.compositionStarts, 1);
        assert.equal(h.resumes, 20);
        h.procedure.onLeave('battle');
        h.emitSwitch(true, 'login');
        assert.equal(h.mainDestroyed, true);
        assert.equal(h.compositionDisposes, 1);
        assert.equal(original?.disposed, true);
    }
});
