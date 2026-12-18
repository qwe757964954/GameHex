import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { NativeHotUpdatePhase, NativeHotUpdateStatus } from '../assets/script/core/update/HotUpdateTypes';

interface Handler {
    readonly type: string;
    readonly callback: (...args: unknown[]) => void;
    readonly target: unknown;
}

interface HarnessOptions {
    loadError?: Error;
    config?: Record<string, unknown>;
    platform?: string;
    runtimeFactory?: () => unknown;
}

function createHarness(options: HarnessOptions = {}) {
    const loads: Array<{ path: string; type: unknown; options: unknown }> = [];
    const navigations: Array<{ route: string; params: unknown }> = [];
    const warnings: unknown[][] = [];
    const errors: unknown[][] = [];
    const logs: unknown[][] = [];
    const handlers: Handler[] = [];
    const uiStatuses: string[] = [];
    const uiProgressValues: Array<number | null> = [];
    const uiState = { shown: 0, hidden: 0, released: 0, bound: 0, unbound: 0 };
    let releasedScopes = 0;
    let baseDestroyed = 0;

    const config: Record<string, unknown> = {
        enabled: true,
        enabledPlatforms: ['android', 'ios'],
        channel: 'test',
        clientVersion: '1.0.0',
        latestUrlTemplate: '',
        startupBundles: [],
        requestTimeoutMs: 100,
        allowHttpForLocalDebug: false,
        allowUnsignedManifests: false,
        requireRemoteOnFirstInstall: true,
        platformOverride: 'android',
        ...options.config,
    };

    const ui = {
        node: {},
        currentRatio: 0,
        show(): void { uiState.shown += 1; },
        hide(): void { uiState.hidden += 1; },
        release(): void { uiState.released += 1; },
        bindRetry(callback: (...args: unknown[]) => void, target: unknown): void {
            uiState.bound += 1;
            handlers.push({ type: 'click', callback, target });
        },
        unbindRetry(callback: (...args: unknown[]) => void, target: unknown): void {
            uiState.unbound += 1;
            const index = handlers.findIndex((item) => item.type === 'click' && item.callback === callback && item.target === target);
            if (index >= 0) handlers.splice(index, 1);
        },
        setStatus(message: string): void { uiStatuses.push(message); },
        setProgress(value: number | null): void { uiProgressValues.push(value); },
    };

    const assets = {
        load: async (path: string, type: unknown, loadOptions?: unknown) => {
            loads.push({ path, type, options: loadOptions });
            if (options.loadError) throw options.loadError;
            return { tag: path };
        },
    };

    class ProcedureBase {
        assets = assets;
        configs = {};
        sessionAssets = {};
        network = {};
        host = { name: 'host' };

        navigate(route: string, params?: unknown): void {
            navigations.push({ route, params });
        }

        releaseResourceScope(): void {
            releasedScopes += 1;
        }

        protected onDestroy(): void {
            baseDestroyed += 1;
            this.releaseResourceScope();
        }
    }

    const context = {
        exports: {} as { ProcedureUpdate: new () => any },
        Error,
        console: {
            log: (...args: unknown[]) => logs.push(args),
            warn: (...args: unknown[]) => warnings.push(args),
            error: (...args: unknown[]) => errors.push(args),
        },
        require(name: string) {
            if (name === 'cc') return { Prefab: class Prefab {} };
            if (name.endsWith('/DevLog')) return { devLog: (...args: unknown[]) => logs.push(args) };
            if (name.endsWith('/GameRoute')) return { GameRoute: { Login: 'login' } };
            if (name.endsWith('/HotUpdateNativePlan')) {
                return { isNativeHotUpdatePlatform: (platform: string) => platform === 'android' || platform === 'ios' };
            }
            if (name.endsWith('/HotUpdateTypes')) return { NativeHotUpdatePhase, NativeHotUpdateStatus };
            if (name.endsWith('/ProcedureBase')) return { ProcedureBase };
            if (name.endsWith('/CocosHotUpdateFactory')) {
                return {
                    createCocosHotUpdateDependencies: () => ({}),
                    createNativeHotUpdateRuntime: () => {
                        if (!options.runtimeFactory) throw new Error('runtimeFactory 未配置');
                        return options.runtimeFactory();
                    },
                    detectHotUpdatePlatform: () => options.platform ?? 'web',
                };
            }
            if (name.endsWith('/HotUpdateConfigLoader')) return { loadHotUpdateConfig: async () => config };
            if (name.endsWith('/LaunchProgressUI')) {
                return {
                    LAUNCH_UPDATE_WEIGHT: 0.6,
                    LaunchProgressUI: {
                        ensure: () => null,
                        createFromPrefab: () => ui,
                    },
                };
            }
            if (name.endsWith('/HotUpdateManager')) {
                return { HotUpdateManager: class { async run() { return { status: 'disabled', canContinue: true, message: 'skip' }; } } };
            }
            throw new Error(`unexpected dependency: ${name}`);
        },
    };

    const code = ts.transpileModule(readFileSync('assets/script/app/procedure/ProcedureUpdate.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, context);

    return {
        procedure: new context.exports.ProcedureUpdate(),
        loads,
        navigations,
        warnings,
        errors,
        uiStatuses,
        uiProgressValues,
        uiState,
        handlers,
        get releasedScopes() { return releasedScopes; },
        get baseDestroyed() { return baseDestroyed; },
    };
}

async function flush(): Promise<void> {
    for (let i = 0; i < 4; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
}

test('启动 UI 预加载失败不阻塞更新流程，仍进入更新并导航登录', async () => {
    const h = createHarness({ loadError: new Error('prefab missing'), config: { enabled: false, platformOverride: 'web' } });
    const context = { resources: new ResourceScope('update-preload-fail'), cancelled: false };
    await h.procedure.onPreload({}, context);
    h.procedure.onEnter();
    await flush();

    assert.equal(h.loads.length, 1);
    assert.ok(h.warnings.some((args) => String(args[0]).includes('启动进度 UI 预加载失败')));
    assert.ok(h.errors.some((args) => String(args[0]).includes('启动进度 UI 不可用')));
    assert.deepEqual(h.navigations.map((item) => item.route), ['login']);

    h.procedure.onLeave();
    assert.equal(h.releasedScopes, 1);
    context.resources.dispose();
});

test('预加载取消会释放待用 Prefab，再次进入重新加载；已取消作用域直接跳过', async () => {
    const h = createHarness({ config: { enabled: false, platformOverride: 'web' } });
    await assert.rejects(h.procedure.onPreload(), /缺少 ProcedurePreloadContext/);
    const cancelled = { resources: new ResourceScope('update-pre-cancelled'), cancelled: true };
    await h.procedure.onPreload({}, cancelled);
    assert.equal(h.loads.length, 0);

    const first = { resources: new ResourceScope('update-cancel-a'), cancelled: false };
    await h.procedure.onPreload({}, first);
    assert.equal(h.loads.length, 1);
    h.procedure.onPreloadCancelled();
    const second = { resources: new ResourceScope('update-cancel-b'), cancelled: false };
    await h.procedure.onPreload({}, second);
    assert.equal(h.loads.length, 2);
    assert.equal((h.loads[1].options as { scope: unknown }).scope, second.resources);

    h.procedure.onLeave();
    first.resources.dispose();
    cancelled.resources.dispose();
    second.resources.dispose();
});

test('原生热更不可续传且不可继续时点击重试走 Button CLICK 重新运行', async () => {
    let runCalls = 0;
    const runtime = {
        canRetryFailedAssets: false,
        run: async () => {
            runCalls += 1;
            if (runCalls === 1) {
                return { status: NativeHotUpdateStatus.Failed, canContinue: false, message: '首次资源准备失败，请检查网络后重试' };
            }
            return { status: NativeHotUpdateStatus.UpToDate, canContinue: true, message: '资源已经是最新版本' };
        },
        retryFailedAssets: async () => { throw new Error('不应走续传'); },
    };
    const h = createHarness({ platform: 'android', runtimeFactory: () => runtime });
    const context = { resources: new ResourceScope('update-native-retry'), cancelled: false };
    await h.procedure.onPreload({}, context);
    h.procedure.onEnter();
    await flush();

    assert.equal(runCalls, 1);
    assert.match(h.uiStatuses.at(-1) ?? '', /点击重试/);
    assert.equal(h.uiState.bound, 1, '重试交互必须通过 LaunchProgressUI 绑定');
    assert.deepEqual(h.handlers.map((item) => item.type), ['click']);

    h.handlers[0].callback.call(h.handlers[0].target);
    await flush();
    assert.equal(runCalls, 2);
    assert.deepEqual(h.navigations.map((item) => item.route), ['login']);
    assert.equal(h.uiProgressValues.at(-1), 0.6);

    h.procedure.onLeave();
    assert.deepEqual(h.handlers, []);
    assert.equal(h.uiState.unbound, 1);
    assert.equal(h.uiState.hidden, 1);
    assert.equal(h.uiState.released, 0);
    context.resources.dispose();
});

test('原生更新失败但允许继续时降级进入登录', async () => {
    let runCalls = 0;
    const runtime = {
        canRetryFailedAssets: false,
        run: async () => {
            runCalls += 1;
            return { status: NativeHotUpdateStatus.Failed, canContinue: true, message: '部分资源准备失败，使用现有资源继续' };
        },
        retryFailedAssets: async () => { throw new Error('不应走续传'); },
    };
    const h = createHarness({ platform: 'android', runtimeFactory: () => runtime });
    const context = { resources: new ResourceScope('update-native-degrade'), cancelled: false };
    await h.procedure.onPreload({}, context);
    h.procedure.onEnter();
    await flush();

    assert.equal(runCalls, 1);
    assert.equal(h.uiStatuses.at(-1), '部分资源准备失败，使用现有资源继续');
    assert.deepEqual(h.navigations.map((item) => item.route), ['login']);
    assert.equal(h.uiProgressValues.at(-1), 0.6);
    h.handlers[0].callback.call(h.handlers[0].target);
    await flush();
    assert.equal(runCalls, 1, '降级成功后重试入口不应再次触发更新');

    h.procedure.onLeave();
    context.resources.dispose();
});

test('强制更新与完整性错误提示点击重试检查更新，并重新运行', async () => {
    for (const status of [NativeHotUpdateStatus.MandatoryClientUpdate, NativeHotUpdateStatus.IntegrityError]) {
        let runCalls = 0;
        const runtime = {
            canRetryFailedAssets: false,
            run: async () => {
                runCalls += 1;
                if (runCalls === 1) return { status, canContinue: false, message: '需要重新检查更新' };
                return { status: NativeHotUpdateStatus.UpToDate, canContinue: true, message: '资源已经是最新版本' };
            },
            retryFailedAssets: async () => { throw new Error('不应走续传'); },
        };
        const h = createHarness({ platform: 'android', runtimeFactory: () => runtime });
        const context = { resources: new ResourceScope(`update-native-${status}`), cancelled: false };
        await h.procedure.onPreload({}, context);
        h.procedure.onEnter();
        await flush();

        assert.equal(runCalls, 1);
        assert.equal(h.uiStatuses.at(-1), '需要重新检查更新\n点击重试检查更新');
        assert.equal(h.handlers.length, 1);
        h.handlers[0].callback.call(h.handlers[0].target);
        await flush();
        assert.equal(runCalls, 2);
        assert.deepEqual(h.navigations.map((item) => item.route), ['login']);
        assert.equal(h.uiProgressValues.at(-1), 0.6);

        h.procedure.onLeave();
        context.resources.dispose();
    }
});

test('原生下载缺少 percent 时文案与进度条统一使用 percentByFile', async () => {
    const runtime = {
        canRetryFailedAssets: false,
        run: async (_config: unknown, onProgress: (progress: unknown) => void) => {
            onProgress({
                phase: NativeHotUpdatePhase.Downloading,
                message: 'downloading',
                percent: undefined,
                percentByFile: 50,
                downloadedFiles: 1,
                totalFiles: 2,
                downloadedBytes: 0,
                totalBytes: 0,
            });
            return { status: NativeHotUpdateStatus.UpToDate, canContinue: true, message: '资源已经是最新版本' };
        },
        retryFailedAssets: async () => { throw new Error('unused'); },
    };
    const h = createHarness({ platform: 'android', runtimeFactory: () => runtime });
    const context = { resources: new ResourceScope('update-percent'), cancelled: false };
    await h.procedure.onPreload({}, context);
    h.procedure.onEnter();
    await flush();

    assert.ok(h.uiStatuses.some((status) => status.includes('正在下载资源更新 50%') && status.includes('1/2 文件')));
    assert.ok(h.uiProgressValues.some((value) => typeof value === 'number' && Math.abs(value - 0.3) < 1e-9));
    assert.deepEqual(h.navigations.map((item) => item.route), ['login']);

    h.procedure.onLeave();
    context.resources.dispose();
});

test('原生续传抛错保持可重试状态，再次点击续传成功进入登录', async () => {
    let resumeCalls = 0;
    const runtime = {
        canRetryFailedAssets: true,
        run: async () => ({ status: NativeHotUpdateStatus.Failed, canContinue: false, message: '资源下载中断' }),
        retryFailedAssets: async () => {
            resumeCalls += 1;
            if (resumeCalls === 1) throw new Error('网络断开');
            return { status: NativeHotUpdateStatus.UpToDate, canContinue: true, message: '资源已经是最新版本' };
        },
    };
    const h = createHarness({ platform: 'android', runtimeFactory: () => runtime });
    const context = { resources: new ResourceScope('update-resume-catch'), cancelled: false };
    await h.procedure.onPreload({}, context);
    h.procedure.onEnter();
    await flush();

    assert.match(h.uiStatuses.at(-1) ?? '', /点击重试/);
    h.handlers[0].callback.call(h.handlers[0].target);
    await flush();
    assert.equal(resumeCalls, 1);
    assert.match(h.uiStatuses.at(-1) ?? '', /资源续传异常：网络断开/);
    assert.match(h.uiStatuses.at(-1) ?? '', /点击重试/);
    assert.equal(h.handlers.length, 1, '续传失败后重试点击仍有效');

    h.handlers[0].callback.call(h.handlers[0].target);
    await flush();
    assert.equal(resumeCalls, 2);
    assert.deepEqual(h.navigations.map((item) => item.route), ['login']);
    assert.equal(h.uiProgressValues.at(-1), 0.6);

    h.procedure.onDestroy();
    assert.equal(h.baseDestroyed, 1);
    assert.equal(h.releasedScopes, 1);
    context.resources.dispose();
});