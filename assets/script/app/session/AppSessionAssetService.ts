import { Prefab } from 'cc';
import type { ConfigService } from '../../core/config/ConfigService';
import { AssetPriority, type AssetService } from '../../core/asset/AssetService';
import type { ISessionWarmupPlan, ISessionWarmupPlanResult, SessionAssetService, SessionLoadProgress } from '../../core/asset/SessionAssetService';
import { ScopedAssetCache } from '../../core/asset/ScopedAssetCache';
import { ResourceScope } from '../../core/asset/ResourceScope';
import { bundleForPath } from '../../core/asset/BundleCatalog';

const WARMUP_CONCURRENCY = 2;
const WARM_PARSE_YIELD_MS = 16;
const BATTLE_CACHE_MAX_ENTRIES = 64;
const BATTLE_CACHE_IDLE_MS = 10 * 60 * 1000;
const BATTLE_LOAD_CONCURRENCY = 4;
const BATTLE_LEASE_WARN_MS = 30 * 60 * 1000;

/**
 * 对局运行时预编译端口：由组合根注入，避免会话层静态依赖战斗模块（见公共预热守卫）。
 * ensureCompiled 返回 false 表示会话已失效；reset 清除目录并使在途编译失效。
 */
export interface IRuntimePrecompilePort {
    ensureCompiled(): Promise<boolean>;
    reset(): void;
}

/** 会话服务的可选端口，全部由组合根注入，会话层不静态依赖具体玩法或业务缓存模块。 */
export interface IAppSessionAssetOptions {
    readonly runtimePrecompiler?: IRuntimePrecompilePort;
    /** 空闲预热的下载/解析清单来源；省略时预热为空操作。 */
    readonly warmupPlan?: ISessionWarmupPlan;
    /** 把会话资产与作用域绑定给全局美术缓存入口（组合根注入）。 */
    readonly bindSessionArt?: (assets: AssetService, scope: ResourceScope) => void;
    /** 退出登录或重新准备会话时释放业务静态美术缓存（组合根组装各模块释放函数）。 */
    readonly releaseSessionArt?: () => void;
}

/** 应用登录会话内常驻的配置和首屏动态美术。 */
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

    get warmupProgress(): { completed: number; total: number; parsed: number; cached: number; pinned: number } {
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
            // 空闲期先完成 PVP 运行时预编译（CPU 密集）；失败只告警，进对局时仍会兜底重编译。
            const compiled = await this.options.runtimePrecompiler?.ensureCompiled().catch((error) => {
                console.warn('[SessionAssets] PVP 运行时预编译失败', error);
            });
            // false = 会话已 reset、在途编译作废，预热清单不必再拉；失败与无端口仍按原路径兜底。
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
                    if (isCurrent() && this.warmedPaths.has(path) && plan.parsePaths.has(path)) {
                        // 解析由单通道串行推进；下载名额不等它，避免慢 Prefab 堵住预下载。
                        parseTasks.push(this.queueWarmParse(path, parseScope, isCurrent));
                    }
                    // 每项让出事件循环，前台导航有机会暂停后续派发。
                    if (isCurrent()) await new Promise<void>(resolve => setTimeout(resolve, 0));
                }
            };
            await Promise.all(Array.from({ length: WARMUP_CONCURRENCY }, worker));
            // 下载结束并不代表解析结束，释放作用域前必须同时收拢两条通道。
            await Promise.all(parseTasks);
        })().finally(() => {
            parseScope.dispose();
            if (this.warmParseScope === parseScope) this.warmParseScope = null;
            if (this.warmTask === task) this.warmTask = null;
        });
        this.warmTask = task;
        return task;
    }

    /** 兼容旧入口；由主界面绘制后统一触发，详情页不直接调用。 */
    warmupBattle(): Promise<void> {
        return this.warmup();
    }

    private loadWarmupPlan(): Promise<ISessionWarmupPlanResult> {
        if (!this.warmupPlanTask) {
            const emptyPlan = (): ISessionWarmupPlanResult => ({ downloads: [], parsePaths: new Set<string>() });
            const plan = this.options.warmupPlan;
            this.warmupPlanTask = plan ? plan.resolve().catch((error) => {
                console.warn('[SessionAssets] 预下载清单读取失败', error);
                return emptyPlan();
            }) : Promise.resolve(emptyPlan());
        }
        return this.warmupPlanTask;
    }

    private async downloadWarmPath(path: string, scope: ResourceScope, isCurrent: () => boolean): Promise<void> {
        const preload = this.assets.preload;
        if (!preload) return;
        try {
            // 暂停只停派发，引擎中已开始的下载仍占用两个后台名额。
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
                // 暂停不丢弃已下载文件；退出登录的迟到结果不属于新会话。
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
                        // 同一缓存项多一份会话租约，不增加缓存条目或额外加载。
                        const pinned = await this.reusableAssets.warm(path, Prefab, { scope: session, bundle: bundleForPath(path), priority: AssetPriority.Idle });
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
        onProgress?.({ completed: 1, total: 1, ratio: 1, message: '正在初始化基础配置' });
    }
}
