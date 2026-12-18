import { Prefab } from 'cc';
import type { ConfigService } from '../../core/config/ConfigService';
import { AssetPriority, type AssetService } from '../../core/asset/AssetService';
import type { ISessionWarmupPlan, ISessionWarmupPlanResult, ISessionWarmupProgress, SessionAssetService, SessionLoadProgress } from '../../core/asset/SessionAssetService';
import { ScopedAssetCache } from '../../core/asset/ScopedAssetCache';
import { ResourceScope } from '../../core/asset/ResourceScope';
import { bundleForPath } from '../../core/asset/BundleCatalog';

const WARMUP_CONCURRENCY = 2;
const WARM_PARSE_YIELD_MS = 16;
const BATTLE_CACHE_MAX_ENTRIES = 64;
const BATTLE_CACHE_IDLE_MS = 10 * 60 * 1000;
const BATTLE_LOAD_CONCURRENCY = 4;
const BATTLE_LEASE_WARN_MS = 30 * 60 * 1000;

export interface IRuntimePrecompilePort {
    ensureCompiled(): Promise<boolean>;
    reset(): void;
}

export interface IAppSessionAssetOptions {
    readonly runtimePrecompiler?: IRuntimePrecompilePort;
    readonly warmupPlan?: ISessionWarmupPlan;
    readonly bindSessionArt?: (assets: AssetService, scope: ResourceScope) => void;
    readonly releaseSessionArt?: () => void;
}

export class AppSessionAssetService implements SessionAssetService {
    readonly reusableAssets: ScopedAssetCache;
    private warmupPlanTask: Promise<ISessionWarmupPlanResult> | null = null;
    private warmParseTail: Promise<void> = Promise.resolve();
    private warmParseScope: ResourceScope | null = null;
    private warmupTotal = 0;
    private readonly pinnedPaths = new Set<string>();
    private readonly parsedPaths = new Set<string>();
    private readonly pendingWarmPaths = new Map<string, Promise<void>>();
    private cachePruneTimer: ReturnType<typeof setTimeout> | null = null;
    private scope: ResourceScope | null = null;
    private preparing: Promise<void> | null = null;
    private _ready = false;
    private warmTask: Promise<void> | null = null;
    private warmRevision = 0;
    private readonly warmedPaths = new Set<string>();

    constructor(
        private readonly assets: AssetService,
        private readonly configs: ConfigService,
        private readonly options: IAppSessionAssetOptions = {},
    ) {
        this.reusableAssets = new ScopedAssetCache(assets, {
            maxEntries: BATTLE_CACHE_MAX_ENTRIES,
            idleMs: BATTLE_CACHE_IDLE_MS,
            maxConcurrentLoads: BATTLE_LOAD_CONCURRENCY,
            leaseWarnMs: BATTLE_LEASE_WARN_MS,
        }, () => Date.now());
    }

    get ready(): boolean {
        return this._ready;
    }

    get warmupProgress(): ISessionWarmupProgress {
        return { completed: this.warmedPaths.size, total: this.warmupTotal,
            parsed: this.parsedPaths.size, cached: this.reusableAssets.stats.entries, pinned: this.pinnedPaths.size };
    }

    prepare(onProgress?: (progress: SessionLoadProgress) => void): Promise<void> {
        if (this._ready) {
            onProgress?.({ completed: 1, total: 1, ratio: 1, message: '基础资源已就绪' });
            return Promise.resolve();
        }
        if (this.preparing) return this.preparing;

        const scope = new ResourceScope('login-session');
        this.options.bindSessionArt?.(this.assets, scope);
        if (this.options.releaseSessionArt) scope.defer(this.options.releaseSessionArt);
        this.scope = scope;

        const task = this.prepareConfig(onProgress)
            .then(() => {
                if (this.scope !== scope || scope.disposed) throw new Error('会话资源加载已取消');
                this._ready = true;
                onProgress?.({ completed: 1, total: 1, ratio: 1, message: '基础资源已就绪' });
                this.ensureCachePruning();
            })
            .catch((error) => {
                if (this.scope === scope) {
                    this.pauseWarmup();
                    scope.dispose();
                    this.scope = null;
                    this._ready = false;
                }
                throw error;
            })
            .finally(() => {
                if (this.preparing === task) this.preparing = null;
            });
        this.preparing = task;
        return task;
    }

    clear(): void {
        this.pauseWarmup();
        this.options.runtimePrecompiler?.reset();
        this.warmedPaths.clear();
        this.parsedPaths.clear();
        this.pinnedPaths.clear();
        this.warmupTotal = 0;
        this.pendingWarmPaths.clear();
        this.warmupPlanTask = null;
        this.warmParseTail = Promise.resolve();
        this.reusableAssets.clear();
        if (this.cachePruneTimer !== null) clearTimeout(this.cachePruneTimer);
        this.cachePruneTimer = null;
        this.scope?.dispose();
        this.scope = null;
        this.preparing = null;
        this._ready = false;
    }

    warmup(): Promise<void> {
        if (this.warmTask) return this.warmTask;
        const scope = this.scope;
        const preload = this.assets.preload;
        if (!this._ready || !scope || scope.disposed || !preload) return Promise.resolve();
        const revision = ++this.warmRevision;
        const parseScope = new ResourceScope('battle-idle-parse');
        this.warmParseScope = parseScope;
        const isCurrent = (): boolean => this.scope === scope && !scope.disposed && revision === this.warmRevision;
        const task = (async () => {
            let compiled: boolean | undefined;
            try {
                compiled = await this.options.runtimePrecompiler?.ensureCompiled();
            } catch (error) {
                console.warn('[SessionAssets] PVP 运行时预编译失败', error);
            }
            if (compiled === false || !isCurrent()) return;
            const plan = await this.loadWarmupPlan();
            if (!isCurrent()) return;
            const paths = plan.downloads;
            this.warmupTotal = paths.length;
            const parseTasks: Promise<void>[] = [];
            let cursor = 0;
            const worker = async (): Promise<void> => {
                while (isCurrent() && cursor < paths.length) {
                    const path = paths[cursor++];
                    if (!this.warmedPaths.has(path)) await this.downloadWarmPath(path, scope, isCurrent);
                    if (isCurrent() && this.warmedPaths.has(path) && plan.parsePaths.has(path)
                        && (!this.isWarmCached(path) || (this.options.warmupPlan?.isPinned(path) === true && !this.pinnedPaths.has(path)))) {
                        parseTasks.push(this.queueWarmParse(path, parseScope, isCurrent));
                    }
                    if (isCurrent()) await new Promise<void>(resolve => setTimeout(resolve, 0));
                }
            };
            await Promise.all(Array.from({ length: WARMUP_CONCURRENCY }, worker));
            await Promise.all(parseTasks);
        })().finally(() => {
            parseScope.dispose();
            if (this.warmParseScope === parseScope) this.warmParseScope = null;
            if (this.warmTask === task) this.warmTask = null;
        });
        this.warmTask = task;
        return task;
    }

    private isWarmCached(path: string): boolean {
        if (!this.parsedPaths.has(path)) return false;
        return this.reusableAssets.isCached(path, Prefab, { bundle: bundleForPath(path) });
    }

    private loadWarmupPlan(): Promise<ISessionWarmupPlanResult> {
        if (this.warmupPlanTask) return this.warmupPlanTask;
        const emptyPlan = (): ISessionWarmupPlanResult => ({ downloads: [], parsePaths: new Set<string>() });
        const plan = this.options.warmupPlan;
        const task = plan ? Promise.resolve().then(() => plan.resolve()).catch((error) => {
            console.warn('[SessionAssets] 预下载清单读取失败', error);
            if (this.warmupPlanTask === task) this.warmupPlanTask = null;
            return emptyPlan();
        }) : Promise.resolve(emptyPlan());
        this.warmupPlanTask = task;
        return task;
    }

    private async downloadWarmPath(path: string, scope: ResourceScope, isCurrent: () => boolean): Promise<void> {
        const preload = this.assets.preload;
        if (!preload) return;
        try {
            while (!this.pendingWarmPaths.has(path) && this.pendingWarmPaths.size >= WARMUP_CONCURRENCY) {
                await Promise.race(this.pendingWarmPaths.values()).catch(() => {});
                if (!isCurrent()) return;
            }
            if (!isCurrent() || this.warmedPaths.has(path)) return;
            let pending = this.pendingWarmPaths.get(path);
            if (!pending) {
                pending = preload.call(this.assets, path, { scope, bundle: bundleForPath(path), priority: AssetPriority.Idle });
                this.pendingWarmPaths.set(path, pending);
            }
            try {
                await pending;
                if (this.scope === scope && !scope.disposed) this.warmedPaths.add(path);
            } finally {
                if (this.pendingWarmPaths.get(path) === pending) this.pendingWarmPaths.delete(path);
            }
        } catch (error) {
            if (isCurrent()) console.warn(`[SessionAssets] 战斗资源预下载失败：${path}`, error);
        }
    }

    private queueWarmParse(path: string, scope: ResourceScope, isCurrent: () => boolean): Promise<void> {
        const task = this.warmParseTail.then(async () => {
            if (!isCurrent() || scope.disposed) return;
            await new Promise<void>(resolve => setTimeout(resolve, WARM_PARSE_YIELD_MS));
            if (!isCurrent() || scope.disposed) return;
            try {
                const retained = await this.reusableAssets.warm(path, Prefab, { scope, bundle: bundleForPath(path), priority: AssetPriority.Idle });
                if (retained && isCurrent()) {
                    this.parsedPaths.add(path);
                    const session = this.scope;
                    if (session && !session.disposed && this.options.warmupPlan?.isPinned(path) && !this.pinnedPaths.has(path)) {
                        const pinned = await this.reusableAssets.pin(path, Prefab, { scope: session, bundle: bundleForPath(path), priority: AssetPriority.Idle });
                        if (pinned && this.scope === session && !session.disposed) this.pinnedPaths.add(path);
                    }
                }
            } catch (error) {
                if (isCurrent()) console.warn(`[SessionAssets] 静默解析失败：${path}`, error);
            }
        });
        this.warmParseTail = task;
        return task;
    }

    private ensureCachePruning(): void {
        if (this.cachePruneTimer !== null) return;
        const timer = setTimeout(() => {
            if (this.cachePruneTimer !== timer) return;
            this.cachePruneTimer = null;
            this.reusableAssets.prune();
            if (this._ready) this.ensureCachePruning();
        }, 30000);
        this.cachePruneTimer = timer;
    }

    pauseWarmup(): void {
        this.warmParseScope?.dispose();
        this.warmParseScope = null;
        this.warmRevision += 1;
        this.warmTask = null;
    }

    private async prepareConfig(onProgress?: (progress: SessionLoadProgress) => void): Promise<void> {
        onProgress?.({ completed: 0, total: 1, ratio: 0, message: '正在准备登录后基础资源' });
        await this.configs.initialize();
    }
}
