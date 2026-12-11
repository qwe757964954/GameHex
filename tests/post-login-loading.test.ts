import { ScopedAssetCache } from '../assets/script/core/asset/ScopedAssetCache';
import * as resourcePlan from '../assets/script/app/zcds/model/ZCGameResourcePlan';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import type { AudioMgr } from '../assets/script/framework/audio/AudioMgr';
import * as audioSettings from '../assets/script/framework/audio/AudioSettingTable';
import { GAME_AUDIO } from '../assets/script/app/ResConst';
import { PostLoginController } from '../assets/script/app/loading/PostLoginController';
import { PostLoginEvent, PostLoginOutput } from '../assets/script/app/loading/PostLoginEvents';
import { resolvePostLoginIdentity } from '../assets/script/app/loading/PostLoginContract';
import type { PostLoginIdentity } from '../assets/script/app/loading/PostLoginContract';
import { createControllerContext } from './helpers/controller-context';
import { assetPath } from './helpers/asset-paths';

function loadPostLogin(options: { startRatio?: number; saved?: string; load?: () => Promise<object>; missingUI?: boolean; controllerError?: Error; audio?: AudioMgr } = {}) {
    const bus = EventMgr.instance;
    const ratios: number[] = [], statuses: string[] = [];
    const navigations: Array<{ route: string; params: unknown }> = [];
    const owners: string[][] = [];
    const heroSessions: Array<{ session: object; owner: PostLoginIdentity | null }> = [];
    let releases = 0, oldReleases = 0, audio = 0, reads = 0;
    const ui = {
        show() {}, release() { releases++; },
        setStatus(message: string) { statuses.push(message); },
        setProgress(ratio: number) { ratios.push(ratio); },
    };
    const services = createControllerContext();
    services.assets.load = async (_path, Type) => { if (options.load) await options.load(); return new Type(); };
    services.sessionAssets.prepare = async report => { report?.({ ratio: 1, completed: 1, total: 1, message: 'unused' }); };
    const modules: Record<string, any> = {};
    function load(path: string) {
        const exports = {};
        const context = { exports, console: { warn() {}, error() {} }, require(name: string) {
            if (name === 'cc') return { Prefab: class {}, sys: { localStorage: { getItem() { reads++; return options.saved ?? null; } } } };
            if (name.endsWith('/ControllerBase')) return { ControllerBase };
            if (name.endsWith('/PostLoginEvents')) return { PostLoginEvent, PostLoginOutput };
            if (name.endsWith('/PostLoginController')) return options.controllerError
                ? { PostLoginController: class { constructor() { throw options.controllerError; } } } : { PostLoginController };
            if (name.endsWith('/CardRepository')) return { cardRepository: { bindHeroSession: (session, owner) => heroSessions.push({ session, owner }) } };
            if (name.endsWith('/PvpHeroService')) return { PvpHeroService: class {} };
            if (name.endsWith('/GameNet')) return { GameNet: { instance: {} } };
            if (name.endsWith('/PostLoginContract')) return { resolvePostLoginIdentity };
            if (name.endsWith('/PostLoginComposition')) return modules.composition;
            if (name.endsWith('/ProcedureManager')) return { ProcedureManager: { navigate: (route: string, params?: unknown) => navigations.push({ route, params }) } };
            if (name.endsWith('/AudioMgr')) return { AudioMgr: { instance: options.audio ?? { refreshAccountSettings() { audio++; } } } };
            if (name.endsWith('/ResConst')) return { GAME_AUDIO };
            if (name.endsWith('/EventMgr')) return { EventMgr };
            if (name.endsWith('/MainLoadingEvents')) return require('../assets/script/app/main/MainLoadingEvents');
            if (name.endsWith('/MainTabHost') || name.endsWith('/MainTabsComposition')) return {};
            if (name.endsWith('/TerritoryChapterInfoRepository')) return { TerritoryChapterInfoRepository: { instance: {
                bindOwner: (...values: string[]) => owners.push(values), refresh: async () => {},
            } } };
            if (name.endsWith('/LaunchProgressUI')) return {
                LAUNCH_UPDATE_WEIGHT: 0.6,
                LaunchProgressUI: {
                    ensure: () => options.startRatio === undefined ? null : { currentRatio: options.startRatio, release() { oldReleases++; } },
                    createFromPrefab: () => options.missingUI ? null : ui,
                },
            };
            if (name.endsWith('/ProcedureBase')) return { ProcedureBase: class {
                protected host = {};
                protected assets = services.assets;
                protected configs = services.configs;
                protected sessionAssets = services.sessionAssets;
                protected releaseResourceScope() {}
                protected onDestroy() {}
                log() {}
            } };
            throw new Error(`unexpected dependency: ${name}`);
        } };
        const code = ts.transpileModule(readFileSync(path, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText;
        runInNewContext(code, context);
        return exports as any;
    }
    modules.composition = load('assets/script/app/bootstrap/login/PostLoginComposition.ts');
    const module = load('assets/script/app/procedure/ProcedurePostLogin.ts');
    const procedure = new module.ProcedurePostLogin();
    const preload = new ResourceScope('post-login-test');
    return { procedure, bus, ratios, statuses, navigations, owners,
        heroSessions,
        enterMain: () => new (load('assets/script/app/procedure/ProcedureMain.ts').ProcedureMain)().onEnter(),
        preload: (context = { resources: preload, cancelled: false }) => procedure.onPreload(undefined, context),
        get releases() { return releases; }, get oldReleases() { return oldReleases; }, get audio() { return audio; }, get reads() { return reads; } };
}

test('PostLogin 导航 Main 只传入口数据，加载事件继续推进同一条进度', async () => {
    const h = loadPostLogin();
    await h.preload();
    h.procedure.onEnter();
    assert.throws(() => h.procedure.onEnter(), /LaunchProgress 没有可挂载的预加载资源/);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(h.navigations, [{ route: 'main', params: undefined }]);
    assert.equal(h.heroSessions.length, 1, '登录后创建独立英雄会话');
    for (const ratio of [0, 0.3, 1]) h.bus.emit('main-loading:progress', { ratio, message: 'loading' });
    const expected = [0.6, 0.88, 0.88, 0.916, 1];
    assert.equal(h.ratios.length, expected.length);
    h.ratios.forEach((ratio, index) => assert.ok(Math.abs(ratio - expected[index]) < 1e-10));
    h.procedure.onLeave();
    assert.equal(h.releases, 0, "Main 首屏完成后按原契约交接遮罩");
});

test('PostLogin 订阅 Main 失败事件显示错误，离开后不再接收加载通知', async () => {
    const h = loadPostLogin();
    await h.preload();
    h.procedure.onEnter();
    h.bus.emit('main-loading:failed', 'asset failure');
    assert.equal(h.statuses.at(-1), '加载失败，请重新进入游戏');
    h.procedure.onLeave();
    const counts = [h.ratios.length, h.statuses.length];
    h.bus.emit('main-loading:progress', { ratio: 1, message: 'late progress' });
    h.bus.emit('main-loading:failed', 'late failure');
    assert.deepEqual([h.ratios.length, h.statuses.length], counts);
});

test('销毁 PostLogin 会解除事件订阅并取消未完成的会话准备', async () => {
    const h = loadPostLogin();
    await h.preload();
    h.procedure.onEnter();
    h.procedure.onDestroy();
    const counts = [h.ratios.length, h.statuses.length];
    h.bus.emit('main-loading:progress', { ratio: 1, message: 'late progress' });
    h.bus.emit('main-loading:failed', 'late failure');
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual([h.ratios.length, h.statuses.length], counts);
    assert.deepEqual(h.navigations, []);
});

test('LaunchProgress 是首包 prefab：启动图 + 进度条，全 UI_2D 且组件引用齐全', () => {
    // 2026-12-01：加载页按蓝湖「登录加载图1」还原（720×1610 底图 + 白描边轨道 + 黄条填充）。
    // prefab 放 assets/resources（首包内置，不进远程热更 bundle），热更阶段（ProcedureUpdate）可直接 load；
    // 结构沿用旧 PostLoginRoot：ProgressTrack(轨道) 下挂 Bar(黄色 FILLED 填充)，StatusLabel/ProgressLabel 平行。
    const prefab = JSON.parse(readFileSync(assetPath('ui/loading/LaunchProgress.prefab'), 'utf8')) as any[];
    const nodes = prefab.filter((item) => item.__type__ === 'cc.Node');
    const byName = new Map(nodes.map((node) => [node._name, node]));
    assert.deepEqual(Array.from(byName.keys()), [
        'LaunchProgress',
        'SplashBg',
        'StatusLabel',
        'ProgressTrack',
        'Bar',
        'ProgressLabel',
    ]);
    assert.ok(nodes.every((node) => node._layer === 33554432), '所有节点必须位于 UI_2D 层');
    const sprites = prefab.filter((item) => item.__type__ === 'cc.Sprite');
    const spriteOf = (name: string) =>
        sprites.find((s) => s.node?.__id__ === prefab.indexOf(byName.get(name)));
    // Bar = 填充条：蓝湖切图 progress_01（黄底斜纹）+ FILLED 横向裁剪。
    const bar = spriteOf('Bar');
    assert.ok(bar, 'Bar 必须包含 Sprite');
    assert.equal(bar._type, 3, 'Bar 必须使用 FILLED 类型（横向裁剪驱动进度）');
    assert.equal(bar._spriteFrame.__uuid__, 'c5d4e6e5-3d82-41e2-a7f9-66bbf3f15cc2@f9941', 'Bar 使用 progress_01 切图');
    assert.equal(bar._fillStart, 0);
    assert.deepEqual([bar._color.r, bar._color.g, bar._color.b], [255, 255, 255]);
    // ProgressTrack = 轨道：蓝湖切图 progress_02，自带白描边与圆角，SIMPLE 平铺。
    const track = spriteOf('ProgressTrack');
    assert.ok(track);
    assert.equal(track._type, 0, 'Track 使用 SIMPLE（描边与圆角已烘进切图）');
    assert.equal(track._spriteFrame.__uuid__, '40fce6f7-bcf8-4557-bef2-13a462f624e9@f9941', 'Track 使用 progress_02 切图');
    assert.deepEqual([track._color.r, track._color.g, track._color.b], [255, 255, 255]);
    // 登录启动图：SplashBg 使用新的 720×1610 登录底图。
    assert.equal(spriteOf('SplashBg')?._spriteFrame.__uuid__, '570dd118-339e-4314-bbae-eb20d367d33d@f9941');
    // LaunchProgressPage 绑定五个引用：底图 + 轨道 + 填充条 + 百分比 + 状态文字，且都指向真实组件。
    const page = prefab.find((item) => item.splashBg && item.progressTrack && item.progressFill && item.progressLabel && item.statusLabel);
    assert.ok(page, 'LaunchProgressPage 必须绑定底图/轨道/填充条/百分比/状态五个引用');
    for (const field of ['splashBg', 'progressTrack', 'progressFill', 'progressLabel', 'statusLabel']) {
        const target = prefab[page[field].__id__];
        assert.ok(target.node && target.node.__id__ !== undefined, `${field} 必须指向挂在节点上的真实组件`);
    }
});

test('LaunchProgressUI 是 prefab 封装：ensure 复用 / createFromPrefab 实例化，不再动态画几何', () => {
    const source = readFileSync('assets/script/app/loading/LaunchProgressUI.ts', 'utf8');
    // 资源化后不再手写 Graphics 几何；节点/组件全部来自 prefab。
    assert.doesNotMatch(source, /roundRect|addComponent\(Graphics\)|fillColor/);
    // 跨流程复用：挂在常驻 host 下的固定节点名，ensure 幂等；组件缺失视为不可用。
    assert.match(source, /static ensure\(host: Node\): LaunchProgressUI \| null/);
    assert.match(source, /host\.getChildByName\(NODE_NAME\)/);
    assert.match(source, /static createFromPrefab\(prefab: Prefab, host: Node\)/);
    assert.match(source, /node\.getComponent\(LaunchProgressPage\)/);
    // 生命周期：登录页期间 hide、进入 Main 后 release 销毁。
    assert.match(source, /hide\(\): void/);
    assert.match(source, /release\(\): void/);
    // 跨流程存活：节点比加载它的流程作用域活得久（onLeave 只 hide），prefab 必须自己持引用，
    // 否则 `releaseResourceScope()` 会把它连同底图/进度条切图一起 decRef 到 0 ⇒ 节点 active 但挂着死帧。
    assert.match(source, /prefab\.addRef\(\)/, '实例化时没接管 prefab 引用');
    assert.match(source, /prefab\.decRef\(\)/, '销毁节点时没还回 prefab 引用');
    // 热更段权重导出，供两个流程分段映射。
    assert.match(source, /export const LAUNCH_UPDATE_WEIGHT = 0\.6/);
});

test('会话登录准备只等待配置索引，合并并发 prepare 并释放会话缓存', async () => {
    const code = ts.transpileModule(readFileSync('assets/script/app/session/AppSessionAssetService.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    let configCalls = 0;
    let releaseCalls = 0;
    let redDotReleaseCalls = 0;
    let rewardItemReleaseCalls = 0;
    const loaded: string[] = [];
    const context = {
        // 构造函数真实签名是 `(assets, configs, runtimePrecompiler?)`（见
        // `AppSessionAssetService.ts`），这里曾按旧的单参 `(configs)` 写死 ⇒ 下面 `new` 传两个实参
        // 被 tsc 判 TS2554「Expected 1 arguments, but got 2」。运行期是 `as` 断言、不受影响，
        // 但类型漂移会让全量 `tsc` 一直挂着一条红，顺手对齐。
        exports: {} as { AppSessionAssetService: new (assets: any, configs: any, runtimePrecompiler?: any) => any },
        require: (name: string) => {
            if (name === 'cc') return { Prefab: class {} };
            if (name.endsWith('/TableNames')) return { PVP_CARD_TABLE: 'pvpCard', PVP_SKILL_TABLE: 'pvpSkill' };
            if (name.endsWith('/ScopedAssetCache')) return { ScopedAssetCache };
            if (name.endsWith('/ZCGameResourcePlan')) return resourcePlan;
            if (name === '../../core/asset/ResourceScope') return { ResourceScope };
            if (name === '../../core/asset/BundleCatalog') return { BATTLE_BUNDLE: 'battle' };
            if (name === '../card/CardLineupIcons') return {
                loadCommonArt: async (asset: string) => { loaded.push(asset); return { asset }; },
                releaseArtCache: () => { releaseCalls += 1; },
            };
            if (name === '../common/RedDotArt') return {
                releaseRedDotFrames: () => { redDotReleaseCalls += 1; },
            };
            if (name === '../common/RewardItemArt') return {
                releaseRewardItemArt: () => { rewardItemReleaseCalls += 1; },
            };
            throw new Error(`unexpected dependency: ${name}`);
        },
        console, setTimeout, clearTimeout,
    };
    runInNewContext(code, context);

    let completeConfig: () => void;
    const configReady = new Promise<void>(resolve => { completeConfig = resolve; });
    const service = new context.exports.AppSessionAssetService({
        load: async (path: string) => { loaded.push(path); },
    }, {
        initialize: () => { configCalls += 1; return configReady; },
    });
    const progress: number[][] = [];
    const preparation = service.prepare(({ completed, total, ratio }) => progress.push([completed, total, ratio]));
    assert.equal(service.prepare(), preparation);
    assert.equal(configCalls, 1);
    assert.deepEqual(progress, [[0, 1, 0]]);
    assert.equal(service.ready, false);
    completeConfig();
    await preparation;

    assert.deepEqual(loaded, [], '登录准备不主动加载通用按钮和关闭图');
    assert.deepEqual(progress, [[0, 1, 0], [1, 1, 1]]);
    assert.equal(service.ready, true);
    assert.equal('takeBattlePreload' in service, false);
    service.clear();
    service.clear();
    assert.equal(service.ready, false);
    assert.equal(releaseCalls, 1);
    assert.equal(redDotReleaseCalls, 1);
    assert.equal(rewardItemReleaseCalls, 1);
});

test('换号后的首次主城播放使用本账号音乐音量，静音音效不加载', async () => {
    const values = new Map([
        [audioSettings.ACCOUNT_STORAGE_KEY, 'previous'],
        [audioSettings.musicStorageKey('previous'), '80'],
        [audioSettings.soundStorageKey('previous'), '60'],
        [audioSettings.musicStorageKey('current'), '25'],
        [audioSettings.soundStorageKey('current'), '0'],
    ]);
    const roots: object[] = [];
    const clipPaths: string[] = [];
    let volumeAtPlay: number | undefined;
    let markPlayed: () => void;
    const played = new Promise<void>(resolve => { markPlayed = resolve; });
    class AudioSource {
        readonly isValid = true;
        volume = 1;
        stop() {}
        play() {
            volumeAtPlay = this.volume;
            markPlayed();
        }
    }
    const exports = {} as { AudioMgr: { instance: AudioMgr } };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/framework/audio/AudioMgr.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, require(name: string) {
        if (name === 'cc') return {
            AudioClip: class {}, AudioSource, Layers: { Enum: { UI_2D: 1 } },
            Node: class { readonly isValid = true; addComponent(Type: typeof AudioSource) { return new Type(); } },
            director: { getScene: () => ({ addChild: node => roots.push(node) }) },
            sys: { localStorage: { getItem: (key: string) => values.get(key) ?? null } },
        };
        if (name.endsWith('/AudioSettingTable')) return audioSettings;
        if (name.endsWith('/ResourceMgr')) return { ResourceMgr: { load: async (path: string) => {
            clipPaths.push(path);
            return { isValid: true };
        } } };
        if (name.endsWith('/RefUtil')) return {};
        throw new Error(`unexpected dependency: ${name}`);
    } });
    const audio = exports.AudioMgr.instance;
    audio.init();
    assert.equal(audio.getMusicVolume(), 80);
    assert.equal(audio.getSoundVolume(), 60);
    const h = loadPostLogin({ audio });
    try {
        values.set(audioSettings.ACCOUNT_STORAGE_KEY, 'current');
        await h.preload();
        h.procedure.onEnter();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(h.navigations.map(({ route }) => route), ['main']);
        assert.equal(audio.account, 'current');
        assert.equal(await audio.playSound(GAME_AUDIO.randomTile), false);
        assert.deepEqual(clipPaths, []);

        h.enterMain();
        await played;
        assert.equal(volumeAtPlay, 0.25);
        assert.deepEqual(clipPaths, [audioSettings.clipPathOf(GAME_AUDIO.chapterMusic)]);
        assert.equal(roots.length, 1);
    } finally {
        h.procedure.onDestroy();
    }
});

test('PostLogin 流程只转发生命周期，外部组合层拥有加载与身份适配器', () => {
    const login = readFileSync('assets/script/app/login/LoginController.ts', 'utf8');
    const procedure = readFileSync('assets/script/app/procedure/ProcedurePostLogin.ts', 'utf8');
    const composition = readFileSync('assets/script/app/bootstrap/login/PostLoginComposition.ts', 'utf8');
    const controller = readFileSync('assets/script/app/loading/PostLoginController.ts', 'utf8');
    assert.match(login, /navigate\(GameRoute\.PostLogin/);
    assert.match(procedure, /PostLoginComposition/);
    assert.doesNotMatch(procedure, /sys|localStorage|AudioMgr|EventMgr|TerritoryChapterInfoRepository|sessionAssets.prepare|LaunchProgressUI/);
    assert.match(composition, /sessionAssets.prepare/);
    assert.match(composition, /existed.currentRatio/);
    assert.match(composition, /load\('ui\/loading\/LaunchProgress', Prefab/);
    assert.match(controller, /navigate\(GameRoute.Main\)/);
    assert.doesNotMatch(controller, /from 'cc'|progress.message/);
});

test('PostLogin 取消预加载后迟到 prefab 不得挂载，再次进入使用独立会话', async () => {
    let resolve: (value: object) => void = () => {};
    const h = loadPostLogin({ load: () => new Promise(yes => { resolve = yes; }) });
    const context = { resources: new ResourceScope('cancelled-preload'), cancelled: false };
    const ready = h.preload(context);
    context.cancelled = true;
    context.resources.dispose();
    h.procedure.onPreloadCancelled();
    resolve({});
    await assert.rejects(ready, /资源作用域已释放/);
    assert.throws(() => h.procedure.onEnter(), /登录后加载流程尚未预加载/);
    assert.equal(h.audio, 0); assert.deepEqual(h.ratios, []);
    h.procedure.onDestroy();
});

test('PostLogin 复用热更实际进度、入口身份优先；失败退出释放 UI，重进不复用旧控制器', async () => {
    const h = loadPostLogin({ startRatio: 0, saved: JSON.stringify({ roleId: 8, selectServerId: 9 }) });
    await h.preload(); h.procedure.onEnter({ session: { roleId: 1, selectServerId: 2 } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.ratios[0], 0); assert.equal(h.oldReleases, 1);
    assert.deepEqual(h.owners, [['1', '2']]); assert.equal(h.reads, 0);
    h.procedure.onLeave(); assert.equal(h.releases, 1);
    await h.preload(); h.procedure.onEnter(); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.owners, [['1', '2'], ['8', '9']]); assert.equal(h.audio, 2);
    assert.equal(h.heroSessions.length, 2);
    assert.notEqual(h.heroSessions[0].session, h.heroSessions[1].session, '再次登录创建新英雄会话');
    assert.deepEqual(h.heroSessions.map(({ owner }) => owner), [
        { roleId: '1', serverId: '2' }, { roleId: '8', serverId: '9' },
    ]);
    h.procedure.onDestroy(); assert.equal(h.releases, 2);
});

test('PostLogin 缺少 UI 时明确失败且不启动资源和导航', async () => {
    const h = loadPostLogin({ missingUI: true });
    await h.preload(); assert.throws(() => h.procedure.onEnter(), /LaunchProgress/);
    h.procedure.onDestroy(); assert.equal(h.audio, 0); assert.deepEqual(h.navigations, []);
});

test('PostLogin 控制器装配失败释放已创建遮罩，保留原始错误且离开幂等', async () => {
    const failure = new Error('post-login assembly failed');
    const h = loadPostLogin({ controllerError: failure });
    await h.preload();
    assert.throws(() => h.procedure.onEnter(), error => error === failure);
    assert.equal(h.releases, 1);
    h.procedure.onLeave();
    assert.equal(h.releases, 1);
    assert.equal(h.navigations.length, 0);
});

test('启动图与登录底图共用 login_bg，不保留重复的启动图副本', () => {
    const builder = JSON.parse(readFileSync('settings/v2/packages/builder.json', 'utf8'));
    const splash = builder['splash-setting'];
    assert.equal(splash.background.image, 'project://assets/resources/image/login_bg.jpg');
    assert.equal(splash.logo.image, 'project://assets/resources/image/login_bg.jpg');
    assert.equal(existsSync('assets/resources/image/login_bg.jpg'), true);
    assert.equal(existsSync('assets/resources/image/login_bg.png'), false);
    assert.equal(existsSync('assets/resources/image/登录启动图.jpg'), false);
    assert.equal(existsSync('settings/splash_login.jpg'), false);
    assert.equal(existsSync('settings/登录启动图.jpg'), false);
    assert.equal(existsSync('settings/login_bg.jpg'), false);
});
