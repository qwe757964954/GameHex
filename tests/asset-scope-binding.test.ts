import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
    AssetPriority, scopeAssetService,
    type AssetService, type AssetLoadOptions, type IResourceLoadBatchOptions, type IResourceLoadRequest,
} from '../assets/script/core/asset/AssetService';
import { ResourceLoadManager } from '../assets/script/core/asset/ResourceLoadManager';
import { isResourceLoadCancelled } from '../assets/script/core/asset/ResourceLoadQueue';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';

class Frame { refs = 0; valid = true; }
function fixture() {
    const frame = new Frame(), options: AssetLoadOptions[] = [];
    const retain = (opts: AssetLoadOptions = {}) => {
        options.push(opts);
        if (opts.scope) { frame.refs++; opts.scope.defer(() => { frame.refs--; if (frame.refs === 0) frame.valid = false; }); }
        return frame;
    };
    const assets = { load: async (_path: string, _type: unknown, opts?: AssetLoadOptions) => retain(opts),
        loadDir: async (_path: string, _type: unknown, opts?: AssetLoadOptions) => [retain(opts)],
        has: async () => true, preload: async () => {},
    } as AssetService;
    return { frame, options, assets };
}

test('退出战斗只释放战斗引用，领地持有的共享帧继续有效，领地关闭后释放', async () => {
    const f = fixture(), page = new ResourceScope('territory'), battle = new ResourceScope('battle');
    const assets = scopeAssetService(f.assets, page);
    const frame = await assets.load('image/buildings/img_land_01/spriteFrame', Frame);
    await f.assets.loadDir('image/buildings', Frame, { scope: battle });
    assert.equal(frame.refs, 2); battle.dispose();
    assert.equal(frame.refs, 1); assert.equal(frame.valid, true);
    page.dispose(); assert.equal(frame.refs, 0); assert.equal(frame.valid, false);
});

test('独立战斗scope原样传递，领地销毁不释放已移交的战斗资源，保留bundle/cache', async () => {
    const f = fixture(), page = new ResourceScope('territory'), battle = new ResourceScope('battle');
    const assets = scopeAssetService(f.assets, page);
    await assets.load('unit', Frame, { scope: battle, bundle: 'battle', cache: false });
    assert.equal(f.options[0].scope, battle); assert.equal(f.options[0].bundle, 'battle'); assert.equal(f.options[0].cache, false);
    page.dispose(); assert.equal(f.frame.refs, 1); battle.dispose(); assert.equal(f.frame.refs, 0);
});

test('页面关闭后不派发默认请求，迟到完成释放且拒绝交给已关闭的视图', async () => {
    const f = fixture(), page = new ResourceScope('territory');
    let finish: () => void = () => {};
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const original = f.assets.load.bind(f.assets);
    f.assets.load = async (...args) => { await gate; return original(...args); };
    const assets = scopeAssetService(f.assets, page), pending = assets.load('late', Frame);
    page.dispose(); finish(); await assert.rejects(pending, /取消|释放|关闭/);
    assert.equal(f.frame.refs, 0);
    const count = f.options.length;
    await assert.rejects(assets.load('closed', Frame), /取消|释放|关闭/);
    await assert.rejects(assets.loadDir('closed-dir', Frame), /取消|释放|关闭/);
    await assert.rejects(assets.has('closed', Frame), /取消|释放|关闭/);
    assert.equal(f.options.length, count);
});

test('★★★页面关闭引起的取消带类型：调用方才能和「缺图 / 配表缺失」分开', async () => {
    const f = fixture(), page = new ResourceScope('territory');
    let finish: () => void = () => {};
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const original = f.assets.load.bind(f.assets);
    f.assets.load = async (...args) => { await gate; return original(...args); };
    const assets = scopeAssetService(f.assets, page), pending = assets.load('late', Frame);
    page.dispose(); finish();
    await assert.rejects(pending, (error: unknown) => isResourceLoadCancelled(error));
    await assert.rejects(assets.load('closed', Frame), (error: unknown) => isResourceLoadCancelled(error));
});

test('批量加载传递页面默认优先级，页面关闭后直接落 false', async () => {
    const page = new ResourceScope('batch-page');
    const calls: Array<{ scope: ResourceScope; priority: number | undefined }> = [];
    const assets = {
        loadBatch: (requests: readonly IResourceLoadRequest<Frame>[], options: IResourceLoadBatchOptions) => {
            calls.push({ scope: options.scope, priority: requests[0]?.options?.priority });
            return { result: Promise.resolve([]), cancel: () => {} };
        },
    } as unknown as AssetService;
    const scoped = scopeAssetService(assets, page);
    await scoped.loadBatch!([{ path: 'a', type: Frame }], { scope: page }).result;
    assert.equal(calls[0].scope, page);
    assert.equal(calls[0].priority, AssetPriority.Foreground);
    page.dispose();
    assert.equal(await scoped.loadBatch!([{ path: 'a', type: Frame }], { scope: page }).result, false);
});

test('批量加载保留显式 scope 与请求优先级，仅补齐缺省优先级并透传进度回调', async () => {
    const page = new ResourceScope('batch-page');
    const battle = new ResourceScope('batch-battle');
    let seenScope: ResourceScope | undefined;
    let seenRequests: readonly IResourceLoadRequest<Frame>[] = [];
    let seenProgress: IResourceLoadBatchOptions['onProgress'];
    const assets = {
        loadBatch: (requests: readonly IResourceLoadRequest<Frame>[], options: IResourceLoadBatchOptions) => {
            seenRequests = requests;
            seenScope = options.scope;
            seenProgress = options.onProgress;
            return { result: Promise.resolve([]), cancel: () => {} };
        },
    } as unknown as AssetService;
    const scoped = scopeAssetService(assets, page, AssetPriority.Deferred);
    const progress: number[] = [];
    await scoped.loadBatch!([
        { path: 'explicit', type: Frame, options: { priority: AssetPriority.Idle, bundle: 'battle' } },
        { path: 'default', type: Frame },
    ], { scope: battle, onProgress: value => progress.push(value.ratio) }).result;
    assert.equal(seenScope, battle);
    assert.equal(seenRequests[0].options?.priority, AssetPriority.Idle);
    assert.equal(seenRequests[0].options?.bundle, 'battle');
    assert.equal(seenRequests[1].options?.priority, AssetPriority.Deferred);
    assert.equal(typeof seenProgress, 'function');
    seenProgress?.({ completed: 1, total: 2, ratio: 0.5 });
    assert.deepEqual(progress, [0.5]);
});

test('delegate 未声明 managesScope 时页面释放由包装层兜底取消', async () => {
    const page = new ResourceScope('batch-page');
    let resolveResult: (value: Frame[]) => void = () => {};
    let cancelCalls = 0;
    const assets = {
        loadBatch: () => ({
            result: new Promise<Frame[]>(resolve => { resolveResult = resolve; }),
            cancel: () => { cancelCalls += 1; },
        }),
    } as unknown as AssetService;
    const scoped = scopeAssetService(assets, page);
    const batch = scoped.loadBatch!([{ path: 'x', type: Frame }], { scope: page });
    page.dispose();
    assert.equal(await batch.result, false);
    assert.equal(cancelCalls, 1);
    batch.cancel();
    assert.equal(cancelCalls, 1, '批次已落定后取消不重复转发');
    resolveResult([new Frame()]);
    await Promise.resolve();
});

test('delegate 声明 managesScope 时页面释放不重复转发取消', async () => {
    const page = new ResourceScope('batch-page');
    let resolveResult: (value: Frame[]) => void = () => {};
    let cancelCalls = 0;
    const assets = {
        loadBatch: () => ({
            result: new Promise<Frame[]>(resolve => { resolveResult = resolve; }),
            cancel: () => { cancelCalls += 1; },
            managesScope: true,
        }),
    } as unknown as AssetService;
    const scoped = scopeAssetService(assets, page);
    const batch = scoped.loadBatch!([{ path: 'x', type: Frame }], { scope: page });
    assert.equal(batch.managesScope, true);
    page.dispose();
    assert.equal(await batch.result, false);
    assert.equal(cancelCalls, 0);
    resolveResult([new Frame()]);
    await Promise.resolve();
});

test('包装后的批次保留 managesScope，嵌套包装页面销毁只取消一次', async () => {
    const page = new ResourceScope('batch-page');
    let resolveResult: (value: Frame[]) => void = () => {};
    let cancelCalls = 0;
    const assets = {
        loadBatch: () => ({
            result: new Promise<Frame[]>(resolve => { resolveResult = resolve; }),
            cancel: () => { cancelCalls += 1; },
        }),
    } as unknown as AssetService;
    const inner = scopeAssetService(assets, page);
    const outer = scopeAssetService(inner, page);
    const batch = outer.loadBatch!([{ path: 'x', type: Frame }], { scope: page });
    assert.equal(batch.managesScope, true);
    page.dispose();
    assert.equal(await batch.result, false);
    assert.equal(cancelCalls, 1);
    assert.equal(inner.loadBatch!([{ path: 'x', type: Frame }], { scope: page }).managesScope, true);
    resolveResult([new Frame()]);
    await Promise.resolve();
});

test('显式 cancel 立即落定 false 并转发 delegate.cancel', async () => {
    const page = new ResourceScope('batch-page');
    let resolveResult: (value: Frame[]) => void = () => {};
    let cancelCalls = 0;
    const assets = {
        loadBatch: () => ({
            result: new Promise<Frame[]>(resolve => { resolveResult = resolve; }),
            cancel: () => { cancelCalls += 1; },
        }),
    } as unknown as AssetService;
    const batch = scopeAssetService(assets, page).loadBatch!([{ path: 'x', type: Frame }], { scope: page });
    batch.cancel();
    assert.equal(await batch.result, false);
    assert.equal(cancelCalls, 1);
    resolveResult([new Frame()]);
    await Promise.resolve();
});

test('页面存活时 delegate 批量失败保持原始 reject', async () => {
    const page = new ResourceScope('batch-page');
    const assets = {
        loadBatch: () => ({
            result: Promise.reject(new Error('batch boom')),
            cancel: () => {},
        }),
    } as unknown as AssetService;
    const scoped = scopeAssetService(assets, page);
    await assert.rejects(scoped.loadBatch!([{ path: 'x', type: Frame }], { scope: page }).result, /batch boom/);
});

test('delegate 不支持 loadBatch 时不伪造该能力属性', () => {
    const page = new ResourceScope('batch-page');
    const scoped = scopeAssetService(fixture().assets, page);
    assert.equal('loadBatch' in scoped, false);
    assert.equal(scoped.loadBatch, undefined);
});

test('批量加载进行中页面销毁会取消整批并释放已加载引用', async () => {
    const page = new ResourceScope('batch-page');
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let resolveBothStarted: () => void = () => {};
    const bothStarted = new Promise<void>(resolve => { resolveBothStarted = resolve; });
    let started = 0;
    const frames: Frame[] = [];
    const pending: Promise<Frame>[] = [];
    const raw = {
        load: (_path: string, _type: unknown, options?: AssetLoadOptions) => {
            const frame = new Frame();
            frames.push(frame);
            if (options?.scope) {
                frame.refs += 1;
                options.scope.defer(() => { frame.refs -= 1; });
            }
            started += 1;
            if (started === 2) resolveBothStarted();
            const task = gate.then(() => frame);
            pending.push(task);
            return task;
        },
        loadDir: async () => [],
        has: async () => true,
    } as AssetService;
    const manager = new ResourceLoadManager(raw, { maxConcurrentLoads: 4 });
    const scoped = scopeAssetService(manager, page);
    const batch = scoped.loadBatch!([
        { path: 'a', type: Frame },
        { path: 'b', type: Frame },
    ], { scope: page });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            bothStarted,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error('并发批量加载未按预期启动')), 2000);
            }),
        ]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
    page.dispose();
    assert.equal(await batch.result, false);
    assert.ok(frames.every(frame => frame.refs === 0), '页面销毁时立即归还已加载引用');
    assert.equal(frames.length, 2);
    release();
    await Promise.all(pending);
    manager.dispose();
});

test('领地章节美术、翻格、云、宝箱统一使用页面作用域，销毁时归还', () => {
    const source = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    assert.match(source, /this.controllerResources = resources/);
    const composition = readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8');
    assert.match(composition, /new TerritoryEntry\(this\.context,/);
    assert.match(composition, /territory\.initialize\(entry\.resources, entry\.saveOwner\)/);
    const entry = readFileSync('assets/script/app/territory/application/TerritoryEntry.ts', 'utf8');
    assert.match(entry, /createScopedResources\(context, this\.scope\)/);
    assert.match(entry, /new TerritoryChapterLoader\(resources.assets\)/);
    for (const method of ['loadHexFlipEffect', 'loadResourceGainIcons', 'loadChestArt', 'loadCloudArt']) {
        assert.ok(source.includes(`this.${method}()`));
    }
    const controller = readFileSync('assets/script/app/territory/application/TerritoryController.ts', 'utf8');
    assert.match(controller, /extends ControllerBase/);
    assert.match(controller, /super.dispose\(\)/);
    assert.doesNotMatch(source, /AssetService \| null|if \(!assets\)/);
});
