import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { AssetPriority } from '../assets/script/core/asset/AssetService';
import { ScopedAssetCache } from '../assets/script/core/asset/ScopedAssetCache';

interface IWarmupPlanOverride {
    resolve(): Promise<{ downloads: readonly string[]; parsePaths: ReadonlySet<string> }>;
    isPinned(path: string): boolean;
}

interface IFixtureOverrides {
    readonly compileThrows?: boolean;
    readonly warmupPlan?: IWarmupPlanOverride;
    readonly initializeConfigs?: () => Promise<void>;
    readonly releaseSessionArt?: () => void;
}

function fixture(compileResult?: boolean, overrides: IFixtureOverrides = {}) {
    class Prefab {}
    const paths = ['ui/ZCGameHUD', 'units/own/model', 'units/projectiles/effect'];
    const downloads: string[] = [];
    const requests: string[] = [], completions: (() => void)[] = [];
    let active = 0, peak = 0;
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/session/AppSessionAssetService.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, Date, setTimeout, clearTimeout, require(name: string) {
        if (name === 'cc') return { Prefab };
        if (name.endsWith('/AssetService')) return { AssetPriority };
        if (name.endsWith('/ScopedAssetCache')) return { ScopedAssetCache };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/BundleCatalog')) return { bundleForPath: () => 'battle' };
        throw new Error(`静默解析不能构筑地图或战斗: ${name}`);
    } });
    const Service = exports.AppSessionAssetService as new (...args: unknown[]) => any;
    const warmupPlan: IWarmupPlanOverride = {
        resolve: async () => ({ downloads: paths, parsePaths: new Set(paths.slice(0, 2)) }),
        isPinned: (path: string) => path === paths[0],
    };
    const service = new Service({ preload: async (path: string) => { downloads.push(path); }, load: async (path: string) => {
        requests.push(path); active++; peak = Math.max(active, peak);
        await new Promise<void>(resolve => completions.push(resolve)); active--; return { path };
    } }, { initialize: overrides.initializeConfigs ?? (async () => {}), getTable: async () => [] }, {
        runtimePrecompiler: compileResult === undefined && !overrides.compileThrows ? undefined : {
            ensureCompiled: () => {
                if (overrides.compileThrows) throw new Error('precompile failed');
                return Promise.resolve(compileResult === true);
            },
            reset() {},
        },
        warmupPlan: overrides.warmupPlan ?? warmupPlan,
        releaseSessionArt: overrides.releaseSessionArt,
    });
    return { Prefab, service, requests, downloads, complete() { for (const done of completions.splice(0)) done(); }, get peak() { return peak; } };
}
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 35)); };

test('登录无战斗解析，显示主界面后单通道解析外壳/模型，暂停保留已完成资产', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare(); assert.equal(f.requests.length, 0);
    const task = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1));
    try {
        assert.deepEqual(f.requests, ['ui/ZCGameHUD']);
        f.complete(); await t.waitFor(() => assert.equal(f.requests.length, 2));
        assert.deepEqual(f.requests, ['ui/ZCGameHUD', 'units/own/model']);
        assert.equal(f.peak, 1);
    } finally { f.service.pauseWarmup(); f.complete(); await task; f.service.clear(); }
});

test('暂停后不派发排队解析，退出登录迟到结果不污染新会话', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare(); const old = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1));
    try { assert.equal(f.requests.length, 1); }
    finally {
        f.service.clear(); await f.service.prepare(); f.complete(); await old;
        assert.equal(f.requests.length, 1); assert.equal(f.service.reusableAssets.stats.entries, 0);
        f.service.clear();
    }
});


test('跨暂停恢复仍只一项解析在途，完成项直接给正式战斗复用', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare();
    const old = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1)); f.service.pauseWarmup();
    const resumed = f.service.warmup(); await flush();
    assert.equal(f.requests.length, 1, '旧下载解析未完成时新一轮不能另开解析');
    f.complete(); await t.waitFor(() => assert.equal(f.requests.length, 2));
    assert.equal(f.peak, 1);
    f.service.pauseWarmup(); f.complete(); await Promise.all([old, resumed]);
    const scope = new ResourceScope('formal-battle');
    const count = f.requests.length;
    await f.service.reusableAssets.load('ui/ZCGameHUD', f.Prefab, { scope, bundle: 'battle' });
    assert.equal(f.requests.length, count, '正式开战复用已解析资源');
    scope.dispose();
});


test('核心外壳在现有缓存内由会话持有，暂停和 TTL 后仍可复用，clear 后重新加载', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare();
    const task = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1)); f.complete(); await t.waitFor(() => assert.equal(f.requests.length, 2));
    f.service.pauseWarmup(); f.complete(); await task;
    assert.equal(f.service.warmupProgress.pinned, 1);
    const previousNow = Date.now;
    try { Date.now = () => previousNow() + 11 * 60 * 1000; f.service.reusableAssets.prune(); }
    finally { Date.now = previousNow; }
    assert.equal(f.service.reusableAssets.stats.entries, 1, '仅核心会话租约保留');
    const scope = new ResourceScope('battle');
    const count = f.requests.length;
    await f.service.reusableAssets.load('ui/ZCGameHUD', f.Prefab, { scope, bundle: 'battle' });
    assert.equal(f.requests.length, count); scope.dispose();
    f.service.clear(); assert.equal(f.service.reusableAssets.stats.entries, 0);
});


test('解析慢项不阻塞后续预下载，warmup 等解析链收尾后再释放作用域', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare();
    let settled = false;
    const task = f.service.warmup().then(() => { settled = true; });
    try {
        await t.waitFor(() => assert.equal(f.requests.length, 1));
        assert.ok(f.downloads.includes('units/projectiles/effect'), '第一项解析尚未完成，第三项仍应下载');
        assert.equal(settled, false, '下载完不能提前释放正在解析的作用域');
        assert.equal(f.requests.length, 1); assert.equal(f.peak, 1);
        f.complete(); await t.waitFor(() => assert.equal(f.requests.length, 2));
        assert.equal(f.requests.length, 2, '解析队列仍保持单通道推进');
    } finally { f.service.pauseWarmup(); f.complete(); await task; }
});

test('预编译确认会话失效后预热立即作废', async (t) => {
    const f = fixture(false); t.after(() => f.service.clear()); await f.service.prepare();
    const task = f.service.warmup();
    try {
        await task;
        assert.deepEqual(f.downloads, [], '会话已失效不该再拉预热清单');
        assert.deepEqual(f.requests, [], '会话已失效不该再解析资源');
    } finally {
        f.service.pauseWarmup(); f.complete();
        await Promise.race([task, new Promise<void>(resolve => { setTimeout(resolve, 50); })]);
    }
});

test('预热完成后重复触发复用缓存跳过，缓存过期回收后重新解析', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare();
    const first = f.service.warmup();
    await t.waitFor(() => assert.equal(f.requests.length, 1)); f.complete();
    await t.waitFor(() => assert.equal(f.requests.length, 2)); f.complete();
    await first;
    assert.deepEqual(f.requests, ['ui/ZCGameHUD', 'units/own/model']);
    const hits = f.service.reusableAssets.stats.hits;
    f.service.pauseWarmup();
    await f.service.warmup();
    assert.deepEqual(f.requests, ['ui/ZCGameHUD', 'units/own/model'], '缓存仍命中时不重复进入解析队列');
    assert.equal(f.service.reusableAssets.stats.hits, hits, '不重复申请缓存租约');
    const previousNow = Date.now;
    try {
        Date.now = () => previousNow() + 11 * 60 * 1000;
        f.service.reusableAssets.prune();
        assert.equal(f.service.reusableAssets.stats.entries, 1, '仅 pinned 外壳保留');
        const again = f.service.warmup();
        await t.waitFor(() => assert.equal(f.requests.length, 3));
        assert.deepEqual(f.requests, ['ui/ZCGameHUD', 'units/own/model', 'units/own/model'], '被回收的非核心模型需要重新解析');
        f.complete();
        await again;
    } finally { Date.now = previousNow; }
});

test('退出登录后在途解析不阻塞新会话解析队列', async (t) => {
    const f = fixture(); t.after(() => f.service.clear()); await f.service.prepare();
    const old = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1));
    assert.deepEqual(f.requests, ['ui/ZCGameHUD']);
    f.service.clear(); await f.service.prepare();
    const fresh = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 2));
    assert.deepEqual(f.requests, ['ui/ZCGameHUD', 'ui/ZCGameHUD'], '新会话不等待旧会话在途解析');
    f.service.pauseWarmup();
    f.complete(); await Promise.all([old, fresh]);
});

test('预编译同步抛错只告警且不阻断预热', async (t) => {
    const f = fixture(undefined, { compileThrows: true }); t.after(() => f.service.clear()); await f.service.prepare();
    const task = f.service.warmup(); await t.waitFor(() => assert.equal(f.requests.length, 1));
    try {
        assert.ok(f.downloads.includes('ui/ZCGameHUD'), '预编译同步异常后仍继续预下载');
        assert.equal(f.requests.length, 1);
    } finally {
        f.service.pauseWarmup(); f.complete(); await task;
    }
});

test('预热清单临时读取失败后下次预热重试', async (t) => {
    let attempts = 0;
    const plan: IWarmupPlanOverride = {
        resolve: async () => {
            attempts += 1;
            if (attempts === 1) throw new Error('offline');
            return { downloads: ['ui/ZCGameHUD'], parsePaths: new Set<string>() };
        },
        isPinned: () => false,
    };
    const f = fixture(undefined, { warmupPlan: plan }); t.after(() => f.service.clear()); await f.service.prepare();
    await f.service.warmup();
    assert.equal(attempts, 1); assert.deepEqual(f.downloads, []);
    await f.service.warmup();
    assert.equal(attempts, 2); assert.deepEqual(f.downloads, ['ui/ZCGameHUD']);
});

test('登录准备失败释放作用域并允许重试', async () => {
    let failures = 1;
    let releases = 0;
    const f = fixture(undefined, {
        initializeConfigs: async () => {
            if (failures === 0) return;
            failures -= 1;
            throw new Error('config offline');
        },
        releaseSessionArt: () => { releases += 1; },
    });
    try {
        await assert.rejects(f.service.prepare(), /config offline/);
        assert.equal(f.service.ready, false);
        assert.equal(releases, 1);
        await f.service.prepare();
        assert.equal(f.service.ready, true);
        assert.equal(releases, 1);
        f.service.clear();
        assert.equal(releases, 2);
    } finally { f.service.clear(); }
});

test('准备在途时退出登录会取消旧准备且不污染新会话', async () => {
    let resolveInit: () => void = () => {};
    let initCalls = 0;
    let releases = 0;
    const f = fixture(undefined, {
        initializeConfigs: () => {
            initCalls += 1;
            if (initCalls > 1) return Promise.resolve();
            return new Promise<void>(resolve => { resolveInit = resolve; });
        },
        releaseSessionArt: () => { releases += 1; },
    });
    try {
        const first = f.service.prepare();
        assert.equal(f.service.ready, false);
        f.service.clear();
        resolveInit();
        await assert.rejects(first, /会话资源加载已取消/);
        assert.equal(f.service.ready, false);
        assert.equal(releases, 1);
        await f.service.prepare();
        assert.equal(f.service.ready, true);
        f.service.clear();
        assert.equal(releases, 2);
    } finally { f.service.clear(); }
});
