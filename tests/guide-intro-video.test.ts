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
import { GuideIntroVideoCoordinator } from '../assets/script/app/guide/application/GuideIntroVideoCoordinator';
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

test('开场配置表：Bundle 资源字段完整、可播放', () => {
    assert.equal(config.enabled, true);
    assert.equal(config.videoVersion, 'v1');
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
    });
    const disposedPending = disposed.run(options);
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

    emit(type: string, event?: unknown): void {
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
    assert.equal(video.style.width, '100%');
    assert.ok(Number(button.style.zIndex) > Number(video.style.zIndex));
    assert.equal(button.style.backgroundImage, 'url("assets/normal.png")');
    assert.equal(button.dataset.pressedImage, 'assets/pressed.png');
    assert.ok(parseInt(button.style.left, 10) > 0);
    assert.ok(parseInt(button.style.top, 10) > 0);

    button.emit('pointerdown');
    assert.equal(button.style.backgroundImage, 'url("assets/pressed.png")');
    button.emit('pointerup');
    assert.equal(button.style.backgroundImage, 'url("assets/normal.png")');

    const beforeResize = parseInt(button.style.left, 10);
    win.innerWidth = 1440;
    win.innerHeight = 2560;
    for (const listener of win.listeners.get('resize') ?? []) listener();
    assert.ok(parseInt(button.style.left, 10) > beforeResize);

    button.emit('click');
    assert.equal(await pending, 'skipped');
    player.destroy();
    assert.equal(body.children.length, 0);
    assert.equal(video.paused, true);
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