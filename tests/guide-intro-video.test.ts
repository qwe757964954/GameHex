import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { loadTsModule } from './helpers/cc-sandbox';
import * as guideIntroCore from '../assets/script/core/guide/GuideIntroVideo';
import {
    disabledGuideIntroVideoConfig,
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    GUIDE_INTRO_SKIP_BUTTON_HEIGHT,
    GUIDE_INTRO_SKIP_BUTTON_WIDTH,
    GUIDE_INTRO_SKIP_EDGE_MARGIN,
    GUIDE_INTRO_SKIP_LONG_SCREEN_INSET,
    GUIDE_INTRO_SKIP_NORMAL_RESOURCE,
    GUIDE_INTRO_SKIP_PRESSED_RESOURCE,
    isGuideIntroVideoEnabled,
    parseGuideIntroVideoConfig,
    resolveGuideIntroCoverRect,
    resolveGuideIntroPixelRect,
    resolveGuideIntroSkipLayout,
    resolveGuideIntroTimeoutMs,
    resolveGuideIntroVideoAsset,
    resolveGuideIntroVideoPlatform,
    resolveGuideIntroVideoUrl,
    shouldPlayGuideIntroVideo,
    type GuideIntroVideoConfig,
} from '../assets/script/core/guide/GuideIntroVideo';
import {
    GuideIntroPreparation,
    GuideIntroVideoCoordinator,
} from '../assets/script/app/guide/application/GuideIntroVideoCoordinator';
import {
    createMemoryGuideStorage,
    GuideSaveStore,
} from '../assets/script/app/guide/model/GuideSaveStore';
import {
    createGuideIntroNativePlayer,
    GUIDE_INTRO_NATIVE_EVENT,
    type NativeBridgeLike,
} from '../assets/script/platform/guide/GuideIntroNativePlayer';
import {
    GuideIntroDomVideoPlayer,
    type GuideIntroDomRuntime,
} from '../assets/script/platform/guide/GuideIntroDomPlayer';

function loadIntroTableRow(): Record<string, unknown> {
    const raw = JSON.parse(readFileSync('assets/remoteRef/guideIntro.json', 'utf8')) as { k: string[]; v: unknown[][] };
    const row: Record<string, unknown> = {};
    raw.k.forEach((key, index) => { row[key] = raw.v[0]?.[index]; });
    return row;
}

const config = parseGuideIntroVideoConfig([loadIntroTableRow()]);
const enabledConfig: GuideIntroVideoConfig = { ...config, enabled: true };

function makePlayerOptions(overrides: Partial<Parameters<typeof createGuideIntroNativePlayer>[0]> = {}) {
    const layout = resolveGuideIntroSkipLayout({ width: 720, height: 1280 }, 0);
    return {
        config: enabledConfig,
        platform: 'android' as const,
        url: 'assets/main-pages/native/guide_intro_v1.mp4',
        skipLayout: layout,
        skipFrames: {
            normalResource: GUIDE_INTRO_SKIP_NORMAL_RESOURCE,
            pressedResource: GUIDE_INTRO_SKIP_PRESSED_RESOURCE,
        },
        ...overrides,
    };
}

test('Bundle 视频源：按 main-pages 索引生成地址，不下载视频，也不依赖固定 CDN 路径', async () => {
    const uuid = '42c87aa0-819f-4c27-91f2-14379d4891b6';
    const calls: Array<{ uuid: string; options: Record<string, unknown> }> = [];
    const bundle = {
        name: 'main-pages',
        base: 'remote/main-pages/',
        getInfoWithPath: (path: string) => path === config.videoAsset ? { uuid } : null,
    };
    const mod = loadTsModule<{
        resolveGuideIntroVideoSource: (value: GuideIntroVideoConfig) => Promise<string>;
    }>('assets/script/platform/guide/GuideIntroVideoFactory.ts', {
        modules: {
            cc: {
                assetManager: { utils: { getUrlWithUuid: (id: string, options: Record<string, unknown>) => {
                    calls.push({ uuid: id, options });
                    return `${bundle.base}native/${id.slice(0, 2)}/${id}.mp4`;
                } } },
                native: {}, sys: {}, view: {}, VideoClip: class {},
            },
            '/BundleCatalog': { MAIN_PAGES_BUNDLE: 'main-pages' },
            '/GuideIntroVideo': guideIntroCore,
            '/GuideIntroDomPlayer': { createGuideIntroDomPlayer: () => null },
            '/GuideIntroDouyinPlayer': { createGuideIntroDouyinPlayer: () => null },
            '/GuideIntroNativePlayer': { createGuideIntroNativePlayer: () => null },
            '/GuideIntroWechatPlayer': { createGuideIntroWechatPlayer: () => null },
            '/AssetBundleLoader': { loadAssetBundle: async () => bundle },
        },
    });
    assert.deepEqual(mod.unresolved, []);
    assert.equal(await mod.exports.resolveGuideIntroVideoSource(config),
        `remote/main-pages/native/42/${uuid}.mp4`);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].uuid, uuid);
    assert.equal(calls[0].options.bundle, 'main-pages');
    assert.equal(calls[0].options.isNative, true);
    assert.equal(calls[0].options.nativeExt, '.mp4');
});

test('Bundle 视频源：仅旧配置没有 videoAsset 时才回退外部 URL', async () => {
    const mod = loadTsModule<{
        resolveGuideIntroVideoSource: (value: GuideIntroVideoConfig) => Promise<string>;
    }>('assets/script/platform/guide/GuideIntroVideoFactory.ts', {
        modules: {
            cc: { assetManager: { utils: {} }, native: {}, sys: {}, view: {}, VideoClip: class {} },
            '/BundleCatalog': { MAIN_PAGES_BUNDLE: 'main-pages' },
            '/GuideIntroVideo': guideIntroCore,
            '/GuideIntroDomPlayer': { createGuideIntroDomPlayer: () => null },
            '/GuideIntroDouyinPlayer': { createGuideIntroDouyinPlayer: () => null },
            '/GuideIntroNativePlayer': { createGuideIntroNativePlayer: () => null },
            '/GuideIntroWechatPlayer': { createGuideIntroWechatPlayer: () => null },
            '/AssetBundleLoader': { loadAssetBundle: async () => { throw new Error('不应加载 Bundle'); } },
        },
    });
    assert.deepEqual(mod.unresolved, []);
    assert.equal(await mod.exports.resolveGuideIntroVideoSource({
        ...config, videoAsset: '', videoUrl: 'https://cdn.example.com/intro.mp4',
    }), 'https://cdn.example.com/intro.mp4');
});

test('Bundle 视频源：原生本地 Bundle 保持相对地址，并兼容 file 地址', async () => {
    let returned = '';
    const bundle = {
        name: 'main-pages',
        base: 'assets/main-pages/',
        getInfoWithPath: () => ({ uuid: '42c87aa0-819f-4c27-91f2-14379d4891b6' }),
    };
    const mod = loadTsModule<{
        resolveGuideIntroVideoSource: (value: GuideIntroVideoConfig) => Promise<string>;
    }>('assets/script/platform/guide/GuideIntroVideoFactory.ts', {
        modules: {
            cc: {
                assetManager: { utils: { getUrlWithUuid: () => returned } },
                native: {},
                sys: { isNative: true },
                view: {},
                VideoClip: class {},
            },
            '/BundleCatalog': { MAIN_PAGES_BUNDLE: 'main-pages' },
            '/GuideIntroVideo': guideIntroCore,
            '/GuideIntroDomPlayer': { createGuideIntroDomPlayer: () => null },
            '/GuideIntroDouyinPlayer': { createGuideIntroDouyinPlayer: () => null },
            '/GuideIntroNativePlayer': { createGuideIntroNativePlayer: () => null },
            '/GuideIntroWechatPlayer': { createGuideIntroWechatPlayer: () => null },
            '/AssetBundleLoader': { loadAssetBundle: async () => bundle },
        },
    });
    assert.deepEqual(mod.unresolved, []);
    returned = 'assets/main-pages/native/42/42c87aa0-819f-4c27-91f2-14379d4891b6.mp4';
    assert.equal(await mod.exports.resolveGuideIntroVideoSource(config), returned);
    returned = 'file:///data/user/0/game/files/guide_intro.mp4';
    assert.equal(await mod.exports.resolveGuideIntroVideoSource(config), returned);
    for (returned of ['/data/user/0/game/files/guide.mp4', 'remote/main-pages/native/42/demo.ab12.mp4',
        'https://cdn.example.com/v2/intro.mp4?token=abc']) {
        assert.equal(await mod.exports.resolveGuideIntroVideoSource(config), returned);
    }
    bundle.base = 'https://cdn.example.com/v2/remote/main-pages/';
    returned = 'remote/main-pages/native/42/demo.ab12.mp4';
    assert.equal(await mod.exports.resolveGuideIntroVideoSource(config), bundle.base + 'native/42/demo.ab12.mp4');
    for (returned of ['remote/main-pages/native/../intro.mp4', 'assets/main-pages/native/%2e%2e/intro.mp4',
        'remote/another/native/demo.mp4', '//other/intro.mp4', 'file://other/video.mp4', '/tmp/../video.mp4',
        'file:///data/user/0/game/files/config.json', 'content://video/demo.mp4']) {
        assert.equal(await mod.exports.resolveGuideIntroVideoSource(config), '', returned);
    }
});

test('开场配置表：Bundle 资源字段完整、可播放', () => {
    assert.equal(config.enabled, true);
    assert.equal(config.videoVersion, 'v2');
    assert.equal(config.videoAsset, 'video/guide/guide_intro_v1');
    assert.equal(resolveGuideIntroVideoAsset(config), 'video/guide/guide_intro_v1');
    assert.equal(config.videoUrl, '');
    assert.equal(resolveGuideIntroVideoUrl(config), '');
    assert.equal(isGuideIntroVideoEnabled(config), true);
    assert.ok(Math.abs(config.aspectRatio - 9 / 16) < 1e-9);
    assert.equal(config.durationMs, 29420);
    assert.equal(config.timeoutMs, 36000);
    assert.equal(config.prefetchEnabled, true);
    assert.equal(config.skipEnabled, true);
    assert.equal(resolveGuideIntroTimeoutMs(config), 36000);
    assert.equal(resolveGuideIntroTimeoutMs({ ...config, timeoutMs: 100, durationMs: 0 }), 5000);
    assert.equal(isGuideIntroVideoEnabled(disabledGuideIntroVideoConfig()), false);
    assert.equal(resolveGuideIntroVideoUrl({ ...config, videoUrl: 'ftp://bad' }), '');
    assert.equal(isGuideIntroVideoEnabled({ ...config, videoAsset: '', videoUrl: '' }), false);
    assert.equal(isGuideIntroVideoEnabled({ ...config, enabled: false }), false);
});

test('平台识别优先级：微信 > 抖音 > 原生系统 > Web', () => {
    assert.equal(resolveGuideIntroVideoPlatform({
        hasWechatApi: true, hasDouyinApi: true, isNative: true, nativeOs: 'ios', isBrowser: true,
    }), 'wechatgame');
    assert.equal(resolveGuideIntroVideoPlatform({
        hasWechatApi: false, hasDouyinApi: true, isNative: true, nativeOs: 'android', isBrowser: false,
    }), 'bytedance');
    assert.equal(resolveGuideIntroVideoPlatform({
        hasWechatApi: false, hasDouyinApi: false, isNative: true, nativeOs: 'ios', isBrowser: false,
    }), 'ios');
    assert.equal(resolveGuideIntroVideoPlatform({
        hasWechatApi: false, hasDouyinApi: false, isNative: true, nativeOs: 'other', isBrowser: false,
    }), 'web');
    assert.equal(resolveGuideIntroVideoPlatform({
        hasWechatApi: false, hasDouyinApi: false, isNative: false, nativeOs: '', isBrowser: true,
    }), 'web');
});

test('开场资格：仅首次进入 1-1 主链时播放', () => {
    const steps = [{ stepId: '1-1' }, { stepId: '1-2' }];
    assert.equal(shouldPlayGuideIntroVideo({ config: enabledConfig, saved: null, steps }), true);
    assert.equal(shouldPlayGuideIntroVideo({ config: enabledConfig, saved: null, steps: [{ stepId: '1-2' }] }), false);
    assert.equal(shouldPlayGuideIntroVideo({
        config: enabledConfig,
        saved: {
            currentStepId: '1-1', completedSteps: [], skipped: false,
            playedEventSteps: [], pendingEventStepId: '', dialogProgress: [],
        },
        steps,
    }), true);
    assert.equal(shouldPlayGuideIntroVideo({
        config: enabledConfig,
        saved: {
            currentStepId: '1-1', completedSteps: [], skipped: false,
            playedEventSteps: [], pendingEventStepId: '', dialogProgress: [], introVideoSeen: true,
        },
        steps,
    }), false);
    assert.equal(shouldPlayGuideIntroVideo({
        config: enabledConfig,
        saved: {
            currentStepId: '1-1', completedSteps: [], skipped: true,
            playedEventSteps: [], pendingEventStepId: '', dialogProgress: [],
        },
        steps,
    }), false);
    assert.equal(shouldPlayGuideIntroVideo({
        config: enabledConfig,
        saved: {
            currentStepId: '1-1', completedSteps: ['1-1'], skipped: false,
            playedEventSteps: [], pendingEventStepId: '', dialogProgress: [],
        },
        steps,
    }), false);
    assert.equal(shouldPlayGuideIntroVideo({
        config: enabledConfig, saved: null, steps, remoteProgressed: true,
    }), false);
    assert.equal(shouldPlayGuideIntroVideo({ config: disabledGuideIntroVideoConfig(), saved: null, steps }), false);
});

test('跳过按钮布局：标准屏 / 长屏 / 安全区与归一化坐标', () => {
    const standard = resolveGuideIntroSkipLayout({ width: 720, height: 1280 }, 0);
    assert.equal(standard.width, GUIDE_INTRO_SKIP_BUTTON_WIDTH);
    assert.equal(standard.height, GUIDE_INTRO_SKIP_BUTTON_HEIGHT);
    assert.equal(standard.right, GUIDE_INTRO_SKIP_EDGE_MARGIN);
    assert.equal(standard.top, GUIDE_INTRO_SKIP_EDGE_MARGIN);
    assert.ok(Math.abs(standard.normalized.left - (720 - 16 - 132) / 720) < 1e-9);
    assert.ok(Math.abs(standard.normalized.top - 16 / 1280) < 1e-9);
    assert.ok(Math.abs(standard.normalized.width - 132 / 720) < 1e-9);
    assert.ok(Math.abs(standard.normalized.height - 56 / 1280) < 1e-9);

    const longScreen = resolveGuideIntroSkipLayout({ width: 720, height: 1600 }, 0);
    assert.equal(longScreen.top, GUIDE_INTRO_SKIP_EDGE_MARGIN + GUIDE_INTRO_SKIP_LONG_SCREEN_INSET);

    const safeArea = resolveGuideIntroSkipLayout({ width: 720, height: 1600 }, 200);
    assert.equal(safeArea.top, 216);

    const pixel = resolveGuideIntroPixelRect(standard.normalized, 1080, 2400);
    assert.equal(pixel.width > 0 && pixel.height > 0, true);
    const cover = resolveGuideIntroCoverRect({ width: 720, height: 1600 }, 9 / 16);
    assert.equal(cover.width, 900);
    assert.equal(cover.height, 1600);
    assert.equal(cover.left, -90);
    assert.equal(cover.top, 0);
});

test('开场准备：并发等待互不覆盖，超时与取消都能落定', async () => {
    const timers: Array<{ handler: () => void }> = [];
    const prep = new GuideIntroPreparation(
        handler => {
            timers.push({ handler });
            return timers.length as unknown as ReturnType<typeof setTimeout>;
        },
        () => {},
    );
    const first = prep.wait(new Promise(() => {}), 100);
    const second = prep.wait(new Promise(() => {}), 100);
    assert.equal(timers.length, 2);
    timers[0].handler();
    assert.equal(await first, undefined, '先超时的等待必须落定');
    assert.equal(await Promise.race([second, Promise.resolve('pending')]), 'pending');
    prep.cancel();
    assert.equal(await second, undefined, '取消必须解除所有在途等待');
    assert.equal(await prep.wait(Promise.resolve('late'), 100), undefined);
    assert.equal(timers.length, 2, '取消后不再注册计时器');
});

test('开场准备：默认计时器调用不依赖 setTimeout 接收者', async () => {
    const original = globalThis.setTimeout;
    let used = 0;
    globalThis.setTimeout = function (this: unknown, handler: () => void, ms?: number) {
        if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
        used += 1;
        return original(handler, ms);
    } as typeof setTimeout;
    try {
        const prep = new GuideIntroPreparation();
        assert.equal(await prep.wait(new Promise(() => {}), 5), undefined);
        assert.equal(used, 1);
    } finally {
        globalThis.setTimeout = original;
    }
});

test('开场准备：请求拒绝按超时处理', async () => {
    const prep = new GuideIntroPreparation(() => 1 as unknown as ReturnType<typeof setTimeout>, () => {});
    assert.equal(await prep.wait(Promise.reject(new Error('load failed')), 50), undefined);
});

test('协调器：Cocos 表面挂载跳过层、跳过立即结算并先销毁跳过层', async () => {
    let resolvePlayer!: (value: 'ended' | 'skipped' | 'error') => void;
    const events: string[] = [];
    const options = makePlayerOptions();
    const coordinator = new GuideIntroVideoCoordinator({
        createPlayer: () => ({
            surface: 'cocos',
            player: {
                play: () => new Promise(resolve => { resolvePlayer = resolve; }),
                destroy: () => events.push('player.destroy'),
            },
        }),
        mountSkipLayer: () => ({ destroy: () => events.push('layer.destroy') }),
    });
    const pending = coordinator.run(options);
    await Promise.resolve();
    assert.equal(coordinator.isRunning, true);
    coordinator.skip();
    assert.equal(await pending, 'skipped');
    assert.deepEqual(events, ['layer.destroy', 'player.destroy']);
    assert.equal(coordinator.isRunning, false);
});

test('协调器：DOM 表面不自建 Cocos 跳过层；超时与异常回错误', async () => {
    let mounted = 0;
    let timerHandler: (() => void) | null = null;
    let timeoutMs = 0;
    const options = makePlayerOptions();
    const coordinator = new GuideIntroVideoCoordinator({
        createPlayer: () => ({
            surface: 'dom',
            player: { play: () => new Promise(() => {}), destroy: () => {} },
        }),
        mountSkipLayer: () => { mounted += 1; return null; },
        setTimeoutFn: (handler, ms) => { timerHandler = handler; timeoutMs = ms; return 1 as unknown as ReturnType<typeof setTimeout>; },
        clearTimeoutFn: () => {},
    });
    const pending = coordinator.run(options);
    assert.equal(mounted, 0);
    assert.equal(timeoutMs, options.config.timeoutMs);
    timerHandler?.();
    assert.equal(await pending, 'error');

    const failed = new GuideIntroVideoCoordinator({ createPlayer: () => null });
    assert.equal(await failed.run(options), 'error');

    const disposed = new GuideIntroVideoCoordinator({
        createPlayer: () => ({
            surface: 'cocos',
            player: { play: () => new Promise(() => {}), destroy: () => {} },
        }),
        mountSkipLayer: () => ({ destroy() {} }),
    });
    const disposedPending = disposed.run(options);
    assert.equal(disposed.isRunning, true);
    disposed.dispose();
    assert.equal(await disposedPending, 'error');
});

test('原生桥接播放器：下发跳过位置与切图资源名、按 requestId 接收结果', async () => {
    const sent: Array<{ event: string; data: string }> = [];
    let previousRestored = false;
    const previous = () => { previousRestored = true; };
    const bridge: NativeBridgeLike = {
        sendToNative(event, data) {
            sent.push({ event, data: data ?? '' });
        },
        onNative: previous,
    };
    const handle = createGuideIntroNativePlayer(makePlayerOptions(), bridge);
    assert.equal(handle.surface, 'native');
    const pending = handle.player.play();
    await Promise.resolve();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].event, GUIDE_INTRO_NATIVE_EVENT);
    const payload = JSON.parse(sent[0].data) as Record<string, any>;
    assert.equal(payload.action, 'play');
    assert.equal(payload.url, 'assets/main-pages/native/guide_intro_v1.mp4');
    assert.equal(payload.skipEnabled, true);
    assert.equal(payload.skipFrames.normalResource, 'guide_skip_normal');
    assert.equal(payload.skipFrames.pressedResource, 'guide_skip_pressed');
    assert.ok(payload.skipRect.left > 0);
    assert.ok(payload.skipRect.width > 0);
    assert.ok(typeof bridge.onNative === 'function');
    const callback = bridge.onNative!;
    callback(GUIDE_INTRO_NATIVE_EVENT, JSON.stringify({ requestId: 'other', result: 'ended' }));
    callback(GUIDE_INTRO_NATIVE_EVENT, JSON.stringify({ requestId: payload.requestId, result: 'skipped' }));
    assert.equal(await pending, 'skipped');
    handle.player.destroy();
    assert.equal(bridge.onNative, previous);
    assert.equal(previousRestored, false);
    const destroyPayload = JSON.parse(sent.at(-1)!.data) as Record<string, unknown>;
    assert.equal(destroyPayload.action, 'destroy');

    const missing = createGuideIntroNativePlayer(makePlayerOptions(), null);
    assert.equal(await missing.player.play(), 'error');
});

test('原生桥接播放器：error 结果与超时兜底', async () => {
    const bridge: NativeBridgeLike = {
        sendToNative() {},
        onNative: () => {},
    };
    const handle = createGuideIntroNativePlayer(makePlayerOptions(), bridge);
    const pending = handle.player.play();
    await Promise.resolve();
    const payload = { requestId: '' };
    const callback = bridge.onNative!;
    callback(GUIDE_INTRO_NATIVE_EVENT, JSON.stringify({ requestId: 'guide_intro_', result: 'error' }));
    callback(GUIDE_INTRO_NATIVE_EVENT, 'not json');
    handle.player.destroy();
    assert.equal(await pending, 'error');
    assert.equal(typeof payload.requestId, 'string');
});

test('存档：introVideoSeen 标记、幂等、不与后续保存/远端进度互相覆盖', () => {
    const store = new GuideSaveStore({ roleId: 'intro-seen-test', serverId: 's1' }, createMemoryGuideStorage());
    assert.equal(store.load(), null);
    assert.equal(store.markIntroVideoSeen(1000), true);
    const seen = store.load();
    assert.ok(seen);
    assert.equal(seen.introVideoSeen, true);
    assert.equal(seen.currentStepId, '');
    assert.equal(store.markIntroVideoSeen(2000), false);
    assert.equal(store.load()?.introVideoSeen, true);

    store.save({
        currentStepId: '1-1',
        completedSteps: [],
        grantedSteps: [],
        skipped: false,
    }, 3000);
    assert.equal(store.load()?.introVideoSeen, true, '后续推进保存必须保留已看标记');
    assert.equal(store.load()?.currentStepId, '1-1');

    store.applyRemoteCursor({ funcId: 1, step1: 1, step2: 1 }, [
        { stepId: '1-1', nextStep: '1-2', triggerType: '', completeCond: '' } as never,
        { stepId: '1-2', nextStep: '', triggerType: '', completeCond: '' } as never,
    ], 4000);
    assert.equal(store.load()?.introVideoSeen, true, '远端校正不得清掉已看标记');

    const oldStorage = createMemoryGuideStorage({
        'guide.progress.v1.server:s1:role:old-save': JSON.stringify({
            version: 1, currentStepId: '1-1', completedSteps: [], grantedSteps: [],
            skipped: false, playedEventSteps: [], dialogProgress: [], pendingEventStepId: '',
            startedAt: 1, updatedAt: 1,
        }),
    });
    const oldStore = new GuideSaveStore({ roleId: 'old-save', serverId: 's1' }, oldStorage);
    assert.equal(oldStore.load()?.introVideoSeen, false);
});

test('跳过按钮 PNG 三端逐字节一致，且开场视频已迁入 main-pages Bundle', () => {
    const copies = [
        'assets/bundles/main-pages/image/guide',
        'native/engine/android/res/drawable-nodpi',
        'native/engine/common/Resources',
    ];
    for (const name of ['guide_skip_normal.png', 'guide_skip_pressed.png']) {
        const bytes = copies.map(dir => readFileSync(`${dir}/${name}`));
        assert.ok(bytes[0].length > 1000);
        assert.deepEqual(bytes[0].subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        assert.equal(Buffer.compare(bytes[0], bytes[1]), 0, `${name} Cocos/Android 必须一致`);
        assert.equal(Buffer.compare(bytes[0], bytes[2]), 0, `${name} Cocos/iOS 必须一致`);
    }
    const videoPath = 'outputs/guide_video/guide_intro_v1.mp4';
    const bundleVideoPath = 'assets/bundles/main-pages/video/guide/guide_intro_v1.mp4';
    assert.equal(existsSync(videoPath), true);
    assert.equal(existsSync(bundleVideoPath), true);
    assert.ok(statSync(videoPath).size > 100000);
    assert.equal(Buffer.compare(readFileSync(videoPath), readFileSync(bundleVideoPath)), 0, 'Bundle 视频与输出视频必须一致');
    assert.equal(existsSync(`${bundleVideoPath}.meta`), true);
    assert.equal(config.videoAsset, 'video/guide/guide_intro_v1');
    assert.equal(GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS, 4500);
});

function makeFakeEvent() {
    return {
        cancelable: true,
        propagationStopped: false,
        defaultPrevented: false,
        stopPropagation() { this.propagationStopped = true; },
        preventDefault() { this.defaultPrevented = true; },
    };
}

class FakeDomElement {
    readonly style: Record<string, string> = {};
    readonly dataset: Record<string, string> = {};
    readonly attributes = new Map<string, string>();
    readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    readonly children: FakeDomElement[] = [];
    parent: FakeDomElement | null = null;
    textContent = '';
    muted = false;
    paused = true;
    src = '';
    playCalls = 0;

    constructor(readonly tagName: string) {
    }

    setAttribute(name: string, value: string): void {
        this.attributes.set(name, value);
    }

    addEventListener(type: string, listener: (...args: unknown[]) => void): void {
        const list = this.listeners.get(type) ?? [];
        list.push(listener);
        this.listeners.set(type, list);
    }

    removeEventListener(type: string, listener: (...args: unknown[]) => void): void {
        const list = this.listeners.get(type) ?? [];
        this.listeners.set(type, list.filter(item => item !== listener));
    }

    emit(type: string, event: unknown = makeFakeEvent()): void {
        for (const listener of this.listeners.get(type) ?? []) listener(event);
    }

    appendChild(child: FakeDomElement): void {
        child.parent = this;
        this.children.push(child);
    }

    remove(): void {
        if (!this.parent) return;
        this.parent.children.splice(this.parent.children.indexOf(this), 1);
        this.parent = null;
    }

    play(): Promise<void> {
        this.playCalls += 1;
        this.paused = false;
        return Promise.resolve();
    }

    pause(): void {
        this.paused = true;
    }

    load(): void {}
    removeAttribute(name: string): void { this.attributes.delete(name); }
}

function makeDomRuntime(
    initialWidth = 720,
    initialHeight = 1280,
    videoFactory?: (video: FakeDomElement) => void,
) {
    const body = new FakeDomElement('body');
    const win: {
        innerWidth: number;
        innerHeight: number;
        listeners: Map<string, Array<() => void>>;
        addEventListener: (type: string, listener: () => void) => void;
        removeEventListener: (type: string, listener: () => void) => void;
    } = {
        innerWidth: initialWidth,
        innerHeight: initialHeight,
        listeners: new Map(),
        addEventListener(type, listener) {
            const list = this.listeners.get(type) ?? [];
            list.push(listener);
            this.listeners.set(type, list);
        },
        removeEventListener(type, listener) {
            const list = this.listeners.get(type) ?? [];
            this.listeners.set(type, list.filter(item => item !== listener));
        },
    };
    const doc = {
        body,
        createElement(tag: string) {
            const element = tag === 'video' ? new FakeDomElement('video') : new FakeDomElement('button');
            if (tag === 'video' && videoFactory) videoFactory(element);
            return element;
        },
    };
    return { runtime: { document: doc, window: win } as unknown as GuideIntroDomRuntime, body, win };
}

test('DOM 适配器：全屏 video 在底层、跳过按钮使用同源 PNG 并在上层', async () => {
    const { runtime, body, win } = makeDomRuntime();
    const player = new GuideIntroDomVideoPlayer(makePlayerOptions({
        platform: 'web',
        skipImageUrls: { normal: 'assets/normal.png', pressed: 'assets/pressed.png' },
    }), runtime);
    const pending = player.play();
    assert.equal(body.children.length, 2);
    const video = body.children[0];
    const button = body.children[1];
    assert.equal(video.tagName, 'video');
    assert.equal(button.tagName, 'button');
    assert.equal(video.style.objectFit, 'cover');
    assert.equal(video.style.pointerEvents, 'auto');
    assert.equal(video.style.touchAction, 'none');
    assert.equal(video.style.width, '100%');
    assert.ok(Number(button.style.zIndex) > Number(video.style.zIndex));
    const videoEvent = makeFakeEvent();
    video.emit('pointerdown', videoEvent);
    assert.equal(videoEvent.propagationStopped, true, '视频区域必须拦截事件冒泡');
    assert.equal(videoEvent.defaultPrevented, true, '视频区域必须阻断默认手势');
    const skipPointerEvent = makeFakeEvent();
    button.emit('pointerdown', skipPointerEvent);
    assert.equal(skipPointerEvent.propagationStopped, true, '跳过按钮不得把事件冒泡给游戏画布');
    assert.equal(button.dataset.pressedImage, 'assets/pressed.png');
    assert.equal(button.style.backgroundImage, 'url("assets/pressed.png")');
    button.emit('pointerup');
    assert.equal(button.style.backgroundImage, 'url("assets/normal.png")');
    assert.ok(parseInt(button.style.left, 10) > 0);
    assert.ok(parseInt(button.style.top, 10) > 0);

    const beforeResize = parseInt(button.style.left, 10);
    win.innerWidth = 1440;
    win.innerHeight = 2560;
    for (const listener of win.listeners.get('resize') ?? []) listener();
    assert.ok(parseInt(button.style.left, 10) > beforeResize);

    const clickEvent = makeFakeEvent();
    button.emit('click', clickEvent);
    assert.equal(clickEvent.propagationStopped, true);
    assert.equal(await pending, 'skipped');
    player.destroy();
    assert.equal(body.children.length, 0);
    assert.equal(video.paused, true);
    assert.equal(video.listeners.get('pointerdown')?.length ?? 0, 0);
    assert.equal(button.listeners.get('click')?.length ?? 0, 0);
});

test('DOM 适配器：自动播放被拒时静音重试', async () => {
    let playCalls = 0;
    const { runtime, body } = makeDomRuntime(720, 1280, (video) => {
        video.play = () => {
            playCalls += 1;
            return playCalls === 1 ? Promise.reject(new Error('blocked')) : Promise.resolve();
        };
    });
    const player = new GuideIntroDomVideoPlayer(makePlayerOptions({ platform: 'web' }), runtime);
    const pending = player.play();
    await new Promise(resolve => setImmediate(resolve));
    const video = body.children[0];
    const button = body.children[1];
    assert.equal(playCalls, 2);
    assert.equal(video.muted, true);
    button.emit('click');
    assert.equal(await pending, 'skipped');
    player.destroy();
    assert.equal(body.children.length, 0);
});

test('DOM 适配器：销毁后挂起的自动播放失败不再重试播放', async () => {
    let rejectPlay!: (error: unknown) => void;
    let playCalls = 0;
    const { runtime, body } = makeDomRuntime(720, 1280, (video) => {
        video.play = () => {
            playCalls += 1;
            return new Promise<void>((_resolve, reject) => { rejectPlay = reject; });
        };
    });
    const player = new GuideIntroDomVideoPlayer(makePlayerOptions({ platform: 'web' }), runtime);
    const pending = player.play();
    assert.equal(playCalls, 1);
    const video = body.children[0];
    player.destroy();
    assert.equal(await pending, 'error');
    rejectPlay(new Error('aborted'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(playCalls, 1, '销毁后不得再次调用 video.play');
    assert.equal(video.paused, true);
    assert.equal(body.children.length, 0);
});

test('微信播放器：使用 position 识别首帧，错误时立即释放视频并恢复摄像机', async () => {
    const timers = new Map<number, () => void>();
    let nextTimer = 0;
    const sandboxSetTimeout = (handler: () => void, _ms: number) => {
        nextTimer += 1;
        timers.set(nextTimer, handler);
        return nextTimer as unknown as ReturnType<typeof setTimeout>;
    };
    const sandboxClearTimeout = (handle: ReturnType<typeof setTimeout>) => {
        timers.delete(handle as unknown as number);
    };
    const video = {
        currentTime: 0,
        callbacks: new Map<string, (...args: unknown[]) => void>(),
        destroyed: 0,
        playCalls: 0,
        onTimeUpdate(cb: (...args: unknown[]) => void) { this.callbacks.set('time', cb); },
        offTimeUpdate(cb: (...args: unknown[]) => void) { if (this.callbacks.get('time') === cb) this.callbacks.delete('time'); },
        onEnded(cb: (...args: unknown[]) => void) { this.callbacks.set('ended', cb); },
        offEnded(cb: (...args: unknown[]) => void) { if (this.callbacks.get('ended') === cb) this.callbacks.delete('ended'); },
        onError(cb: (...args: unknown[]) => void) { this.callbacks.set('error', cb); },
        offError(cb: (...args: unknown[]) => void) { if (this.callbacks.get('error') === cb) this.callbacks.delete('error'); },
        play() { this.playCalls += 1; return Promise.resolve(); },
        pause() { return Promise.resolve(); },
        stop() { return Promise.resolve(); },
        destroy() { this.destroyed += 1; },
    };
    const wx = {
        createVideo: () => video,
        getWindowInfo: () => ({ windowWidth: 720, windowHeight: 1280 }),
    };
    const mod = loadTsModule<{
        createGuideIntroWechatPlayer: (options: ReturnType<typeof makePlayerOptions>) => {
            player: { play(): Promise<string>; destroy(): void };
        };
    }>('assets/script/platform/guide/GuideIntroWechatPlayer.ts', {
        modules: {
            cc: {
                Camera: class {},
                Canvas: class {},
                Color: class { constructor(public r = 0, public g = 0, public b = 0, public a = 0) {} },
                director: { getScene: () => null },
                Layers: { Enum: { UI_3D: 0 } },
            },
            '/GuideIntroVideo': guideIntroCore,
        },
        globals: {
            wx,
            console,
            setTimeout: sandboxSetTimeout,
            clearTimeout: sandboxClearTimeout,
        },
    });
    assert.deepEqual(mod.unresolved, []);
    const handle = mod.exports.createGuideIntroWechatPlayer(makePlayerOptions({ platform: 'wechatgame' }));
    const pending = handle.player.play();
    assert.equal(video.playCalls, 1);
    assert.equal(timers.size, 1);
    video.callbacks.get('time')?.({ position: 0 });
    assert.equal(timers.size, 1, '零进度不能提前解除首帧超时');
    video.callbacks.get('time')?.({ position: 0.25 });
    assert.equal(timers.size, 0, '收到 position 进度后应清掉首帧超时');
    video.callbacks.get('ended')?.();
    assert.equal(await pending, 'ended');
    assert.equal(video.destroyed, 1);
    assert.equal(video.callbacks.size, 0, '结束时必须解绑全部微信视频回调');
    handle.player.destroy();
    assert.equal(video.destroyed, 1, '释放必须幂等');
});

test('微信播放器：播放 Promise 拒绝时立即释放并解绑回调', async () => {
    const video = {
        currentTime: 0,
        callbacks: new Map<string, (...args: unknown[]) => void>(),
        destroyed: 0,
        onTimeUpdate(cb: (...args: unknown[]) => void) { this.callbacks.set('time', cb); },
        offTimeUpdate(cb: (...args: unknown[]) => void) { if (this.callbacks.get('time') === cb) this.callbacks.delete('time'); },
        onEnded(cb: (...args: unknown[]) => void) { this.callbacks.set('ended', cb); },
        offEnded(cb: (...args: unknown[]) => void) { if (this.callbacks.get('ended') === cb) this.callbacks.delete('ended'); },
        onError(cb: (...args: unknown[]) => void) { this.callbacks.set('error', cb); },
        offError(cb: (...args: unknown[]) => void) { if (this.callbacks.get('error') === cb) this.callbacks.delete('error'); },
        play() { return Promise.reject(new Error('decode failed')); },
        pause() { return Promise.resolve(); },
        stop() { return Promise.resolve(); },
        destroy() { this.destroyed += 1; },
    };
    const mod = loadTsModule<{
        createGuideIntroWechatPlayer: (options: ReturnType<typeof makePlayerOptions>) => {
            player: { play(): Promise<string>; destroy(): void };
        };
    }>('assets/script/platform/guide/GuideIntroWechatPlayer.ts', {
        modules: {
            cc: {
                Camera: class {},
                Canvas: class {},
                Color: class { constructor(public r = 0, public g = 0, public b = 0, public a = 0) {} },
                director: { getScene: () => null },
                Layers: { Enum: { UI_3D: 0 } },
            },
            '/GuideIntroVideo': guideIntroCore,
        },
        globals: {
            wx: { createVideo: () => video },
            console,
            setTimeout: (handler: () => void, ms: number) => setTimeout(handler, ms),
            clearTimeout: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
        },
    });
    assert.deepEqual(mod.unresolved, []);
    const handle = mod.exports.createGuideIntroWechatPlayer(makePlayerOptions({ platform: 'wechatgame' }));
    assert.equal(await handle.player.play(), 'error');
    assert.equal(video.destroyed, 1);
    assert.equal(video.callbacks.size, 0);
});

test('抖音播放器：连续纹理上传失败后收口并清除停滞画面', async () => {
    const callbacks = new Map<string, (...args: unknown[]) => void>();
    const frames: Array<() => void> = [];
    const sprites: Array<{ spriteFrame: unknown }> = [];
    let videoDestroyed = 0;
    let failUploads = false;
    const video = {
        src: '',
        onCanplay(cb: (...args: unknown[]) => void) { callbacks.set('canplay', cb); },
        onCandraw(cb: (...args: unknown[]) => void) { callbacks.set('candraw', cb); },
        onPlay(cb: (...args: unknown[]) => void) { callbacks.set('play', cb); },
        onTimeUpdate(cb: (...args: unknown[]) => void) { callbacks.set('time', cb); },
        onEnded(cb: (...args: unknown[]) => void) { callbacks.set('ended', cb); },
        onError(cb: (...args: unknown[]) => void) { callbacks.set('error', cb); },
        play() { return Promise.resolve(); },
        pause() {},
        destroy() { videoDestroyed += 1; },
    };
    class FakeSprite {
        static SizeMode = { CUSTOM: 0 };
        static Type = { SIMPLE: 0 };
        spriteFrame: unknown = null;
    }
    class FakeNode {
        layer = 0;
        isValid = true;
        children: unknown[] = [];
        addComponent(ctor: new () => unknown): unknown {
            const component = new ctor();
            if (component instanceof FakeSprite) sprites.push(component);
            return component;
        }
        addChild() {}
        getChildByName() { return null; }
        destroy() { this.isValid = false; }
    }
    const cc = {
        ImageAsset: class { reset() {} destroy() {} },
        Layers: { Enum: { UI_2D: 1 } },
        Node: FakeNode,
        Sprite: FakeSprite,
        SpriteFrame: class { texture: unknown = null; destroy() {} },
        Texture2D: class {
            image: unknown = null;
            uploadData() { if (failUploads) throw new Error('upload failed'); }
            updateImage() { if (failUploads) throw new Error('update failed'); }
            destroy() {}
        },
        UITransform: class { setContentSize() {} },
        Widget: class { static AlignMode = { ON_WINDOW_RESIZE: 0 }; updateAlignment() {} },
        view: { getVisibleSize: () => ({ width: 720, height: 1280 }) },
    };
    const mod = loadTsModule<{
        createGuideIntroDouyinPlayer: (options: ReturnType<typeof makePlayerOptions>) => {
            player: { play(): Promise<string>; destroy(): void };
        };
    }>('assets/script/platform/guide/GuideIntroDouyinPlayer.ts', {
        modules: {
            cc,
            '/GuideIntroVideo': guideIntroCore,
        },
        globals: {
            tt: { createOffscreenVideo: () => video },
            requestAnimationFrame: (handler: () => void) => {
                frames.push(handler);
                return frames.length;
            },
            cancelAnimationFrame: () => {},
            setTimeout,
            clearTimeout,
            console,
        },
    });
    assert.deepEqual(mod.unresolved, []);
    const handle = mod.exports.createGuideIntroDouyinPlayer(makePlayerOptions({
        platform: 'bytedance',
        canvasHost: new FakeNode(),
    }));
    const pending = handle.player.play();
    callbacks.get('canplay')?.();
    assert.equal(sprites[0].spriteFrame !== null, true);
    callbacks.get('play')?.();
    assert.equal(frames.length, 1);
    frames.shift()?.();
    assert.equal(frames.length, 1, '首帧上传成功后继续逐帧上传');
    failUploads = true;
    frames.shift()?.();
    frames.shift()?.();
    failUploads = false;
    frames.shift()?.();
    assert.ok(sprites[0].spriteFrame, '短暂失败后恢复上传应继续显示');
    failUploads = true;
    frames.shift()?.();
    frames.shift()?.();
    assert.equal(frames.length, 1, '恢复后连续失败次数必须清零');
    frames.shift()?.();
    assert.equal(await pending, 'error');
    assert.equal(sprites[0].spriteFrame, null, '上传失败收口时必须清掉停滞画面');
    handle.player.destroy();
    assert.equal(videoDestroyed, 1);
    assert.equal(frames.length, 0);
});

test('开场视频 UI 整棵在 GuideIntroVideo.prefab 里：根 / Blocker / 跳过按钮及组件绑定齐全', () => {
    const path = 'assets/bundles/main-pages/ui/Guide/GuideIntroVideo.prefab';
    assert.ok(existsSync(path), 'GuideIntroVideo.prefab 缺失');
    const meta = JSON.parse(readFileSync(`${path}.meta`, 'utf8')) as { uuid: string; importer: string };
    assert.equal(meta.importer, 'prefab');
    const d = JSON.parse(readFileSync(path, 'utf8')) as any[];
    const node = (name: string) => d.find((o) => o.__type__ === 'cc.Node' && o._name === name);
    const comps = (n: any) => n._components.map((c: any) => d[c.__id__]);
    const root = node('GuideIntroVideo');
    const blocker = node('Blocker');
    const skip = node('GuideSkipButton');
    assert.ok(root && blocker && skip, '缺少根 / Blocker / GuideSkipButton 节点');
    assert.equal(blocker._parent.__id__, d.indexOf(root));
    assert.equal(skip._parent.__id__, d.indexOf(root));
    assert.equal(skip._active, false, '跳过按钮默认隐藏，按 skipEnabled 再亮');
    for (const n of d.filter((o) => o.__type__ === 'cc.Node')) {
        assert.ok(comps(n).some((c: any) => c.__type__ === 'cc.UITransform'), `${n._name} 缺少 UITransform`);
        assert.equal(n._layer, 33554432, `${n._name} 的 layer 不是 UI_2D`);
    }
    for (const n of [root, blocker]) {
        const widget = comps(n).find((c: any) => c.__type__ === 'cc.Widget');
        assert.ok(widget, `${n._name} 缺少全屏 Widget`);
        assert.equal(widget._alignFlags, 45, `${n._name} 要四边拉满`);
    }
    assert.ok(comps(blocker).some((c: any) => c.__type__ === 'cc.BlockInputEvents'), 'Blocker 缺 BlockInputEvents');
    const skipComps = comps(skip);
    const skipWidget = skipComps.find((c: any) => c.__type__ === 'cc.Widget');
    assert.equal(skipWidget._alignFlags, 12, '跳过按钮对齐右上角');
    const skipSprite = skipComps.find((c: any) => c.__type__ === 'cc.Sprite');
    assert.equal(skipSprite._sizeMode, 0);
    assert.equal(skipSprite._isTrimmedMode, false);
    const skipButton = skipComps.find((c: any) => c.__type__ === 'cc.Button');
    assert.equal(skipButton._transition, 0, 'Button 必须是 NONE transition');
    assert.equal(skipButton._target, null);
    const labelNode = node('SkipLabel');
    assert.equal(labelNode._parent.__id__, d.indexOf(skip));
    assert.deepEqual(skip._children, [{ __id__: d.indexOf(labelNode) }]);
    assert.ok(!skipComps.some((c: any) => c.__type__ === 'cc.Label'), 'Sprite 和 Label 不能占用同一个 uiComp');
    const skipLabel = comps(labelNode).find((c: any) => c.__type__ === 'cc.Label');
    assert.equal(skipLabel.node.__id__, d.indexOf(labelNode));
    assert.equal(skipSprite.node.__id__, d.indexOf(skip));
    assert.equal(skipLabel._enabled, false, '无切图回退 Label 默认关闭');
    assert.equal(skipLabel._string, '跳过');

    const view = comps(root).find((c: any) => 'skipButtonNode' in c);
    assert.ok(view, '根节点缺少 GuideIntroVideoView 组件');
    assert.equal(comps(root).some((c: any) => c.__type__ === 'cc.UITransform'), true);
    assert.equal(d[view.rootTransform.__id__], comps(root).find((c: any) => c.__type__ === 'cc.UITransform'));
    assert.equal(d[view.blockerNode.__id__], blocker);
    assert.equal(d[view.blockerTransform.__id__], comps(blocker).find((c: any) => c.__type__ === 'cc.UITransform'));
    assert.equal(d[view.skipButtonNode.__id__], skip);
    assert.equal(d[view.skipButtonTransform.__id__], skipComps.find((c: any) => c.__type__ === 'cc.UITransform'));
    assert.equal(d[view.skipButtonWidget.__id__], skipWidget);
    assert.equal(d[view.skipButtonSprite.__id__], skipSprite);
    assert.equal(d[view.skipButtonLabel.__id__], skipLabel);
});

test('开场视频视图/加载/启动链路走 prefab，不再运行时 new Node / addComponent', () => {
    const viewSource = readFileSync('assets/script/app/guide/ui/GuideIntroVideoView.ts', 'utf8');
    assert.match(viewSource, /static mount\(prefab: Prefab, canvas: Node/);
    assert.match(viewSource, /instantiate\(prefab\)/);
    assert.doesNotMatch(viewSource, /new Node\(|addComponent\(/, 'UI 节点与组件都应在 prefab 里');
    assert.doesNotMatch(viewSource, /getComponent\(UITransform\)|getComponent\(Widget\)|getComponent\(Sprite\)|getComponent\(Label\)/);
    const loaderSource = readFileSync('assets/script/app/guide/application/GuideLoader.ts', 'utf8');
    assert.match(loaderSource, /ui\/Guide\/GuideIntroVideo/);
    assert.match(loaderSource, /loadGuideIntroVideoPrefab/);
    const launcherSource = readFileSync('assets/script/app/bootstrap/guide/GuideIntroVideoLauncher.ts', 'utf8');
    assert.match(launcherSource, /GuideIntroVideoView\.mount\(prefab, canvas/);
    const compositionSource = readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8');
    assert.match(compositionSource, /loadGuideIntroVideoPrefab\(this\.resources, this\.resources\.scope\)/);
    assert.match(compositionSource, /new GuideIntroVideoLauncher\(\{ config, canvas, skipFrames, prefab \}/);
});
test('开场准备：并行素材和 Bundle 共用时限，播放预算扣除准备耗时', async () => {
    let now = 1000;
    const budgets: number[] = [];
    const prep = new GuideIntroPreparation((_, ms) => {
        budgets.push(ms);
        return budgets.length as unknown as ReturnType<typeof setTimeout>;
    }, () => {}, () => now);
    assert.equal(await prep.wait(Promise.resolve(config), 2000), config);
    now += 1000;
    await Promise.all([prep.wait(Promise.resolve(1)), prep.wait(Promise.resolve(2))]);
    now += 3000;
    assert.equal(await prep.wait(Promise.resolve('url')), 'url');
    assert.deepEqual(budgets, [2000, 3500, 3500, 500]);
    assert.equal(prep.remaining(config.timeoutMs), config.timeoutMs - 4000);
    now += 500;
    assert.equal(await prep.wait(Promise.resolve('late')), undefined);
    prep.cancel();
    assert.equal(await prep.wait(Promise.reject(new Error('late rejection'))), undefined);
});

test('启动器：Bundle 不回调时超时或取消立即落定，迟到地址不创建播放器', async () => {
    for (const exit of ['cancel', 'timeout']) {
        let release!: (url: string) => void;
        const request = new Promise<string>(resolve => { release = resolve; });
        let entered = 0;
        let clears = 0;
        let fire!: () => void;
        const prep = new GuideIntroPreparation(handler => {
            fire = handler;
            return 1 as unknown as ReturnType<typeof setTimeout>;
        }, () => { clears++; });
        const mod = loadTsModule<{
            GuideIntroVideoLauncher: new (input: object, prep: GuideIntroPreparation) => {
                launch(): Promise<string>; cancel(): void;
            };
        }>('assets/script/app/bootstrap/guide/GuideIntroVideoLauncher.ts', {
            modules: {
                cc: {},
                '/GuideIntroVideo': guideIntroCore,
                '/GuideIntroVideoCoordinator': { GuideIntroPreparation, GuideIntroVideoCoordinator },
                '/GuideIntroVideoView': {},
                '/GuideIntroVideoFactory': {
                    resolveGuideIntroVideoSource: () => request,
                    resolveGuideIntroPlatform: () => { entered++; return 'web'; },
                },
            },
        });
        assert.deepEqual(mod.unresolved, []);
        const launcher = new mod.exports.GuideIntroVideoLauncher({ config, canvas: { isValid: true } }, prep);
        const pending = launcher.launch();
        if (exit === 'cancel') launcher.cancel();
        else fire();
        assert.equal(await pending, 'error');
        release('assets/main-pages/native/42/demo.mp4');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(entered, 0);
        assert.equal(clears, 1);
    }
});

test('Cocos 缺输入层时禁止起播并释放播放器，跳过开关不影响输入保护', async () => {
    for (const skipEnabled of [true, false]) {
        const calls: string[] = [];
        const coordinator = new GuideIntroVideoCoordinator({
            createPlayer: () => ({
                surface: 'cocos',
                player: {
                    play: async () => { calls.push('play'); return 'ended'; },
                    destroy: () => { calls.push('destroy'); },
                },
            }),
            mountSkipLayer: () => null,
        });
        assert.equal(await coordinator.run(makePlayerOptions({ config: { ...config, skipEnabled } })), 'error');
        assert.deepEqual(calls, ['destroy']);
    }
});

test('切图加载：按下态拒绝时保留正常图，正常图缺失时允许文字回退', async () => {
    const mod = loadTsModule<{
        loadGuideIntroSkipFrames(resources: object): Promise<{ normal: object; pressed: object } | null>;
    }>('assets/script/app/guide/application/GuideLoader.ts', {
        modules: {
            cc: { SpriteFrame: class {} },
            '/RefUtil': {},
            '/ArtPaths': { spriteFramePathOf: (path: string) => path },
            '/GuideIntroVideo': guideIntroCore,
            '/GuideIntroVideoConfig': { GUIDE_INTRO_SKIP_NORMAL_FRAME: 'normal', GUIDE_INTRO_SKIP_PRESSED_FRAME: 'pressed' },
            '/GuideDialogConfig': {},
            '/GuideStepConfig': {},
        },
    });
    assert.deepEqual(mod.unresolved, []);
    const normal = {};
    const frames = await mod.exports.loadGuideIntroSkipFrames({ assets: { load: async (name: string) => {
        if (name === 'pressed') throw new Error('missing');
        return normal;
    } } });
    assert.equal(frames?.normal, normal);
    assert.equal(frames?.pressed, normal);
    assert.equal(await mod.exports.loadGuideIntroSkipFrames({ assets: { load: async () => null } }), null);
});

test('抖音离屏视频动态 Sprite 关闭 trim，避免 CUSTOM 尺寸下裁边偏移', () => {
    const source = readFileSync('assets/script/platform/guide/GuideIntroDouyinPlayer.ts', 'utf8');
    assert.match(source, /sprite\.sizeMode = Sprite\.SizeMode\.CUSTOM;\r?\n\s*sprite\.trim = false;/);
});
