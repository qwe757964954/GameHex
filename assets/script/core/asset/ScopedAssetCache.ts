import {
    AssetPriority, createAssetLoadBatch,
    type AssetLoadOptions, type AssetService, type AssetType,
    type IResourceLoadBatch, type IResourceLoadBatchOptions, type IResourceLoadRequest,
} from './AssetService';
import { ResourceScope } from './ResourceScope';
import { bundleForPath, RESOURCES_BUNDLE } from './BundleCatalog';
import { ResourceLoadCancelledError, ResourceLoadQueue } from './ResourceLoadQueue';

export interface IScopedAssetCacheOptions {
    readonly maxEntries: number;
    readonly idleMs: number;
    readonly maxConcurrentLoads?: number;
    readonly leaseWarnMs?: number;
}

interface IAssetCacheEntry {
    readonly key: string;
    readonly type: unknown;
    readonly scope: ResourceScope;
    readonly pinnedScopes: Set<ResourceScope>;
    task: Promise<unknown>;
    users: number;
    priority: number;
    lastUsed: number;
    leaseStartedAt: number;
    leaseOwner: string;
    leaseWarned: boolean;
    retired: boolean;
}

export class ScopedAssetCache implements AssetService {
    private readonly entries: IAssetCacheEntry[] = [];
    private readonly entriesByKey = new Map<string, Map<unknown, IAssetCacheEntry>>();
    private hits = 0;
    private misses = 0;
    private readonly loadQueue: ResourceLoadQueue | null;

    constructor(private readonly delegate: AssetService,
        private readonly options: IScopedAssetCacheOptions,
        private readonly now: () => number) {
        if (!Number.isSafeInteger(options.maxEntries) || options.maxEntries < 1 || options.idleMs < 0) {
            throw new Error('无效的资源缓存预算');
        }
        if (options.maxConcurrentLoads !== undefined
            && (!Number.isSafeInteger(options.maxConcurrentLoads) || options.maxConcurrentLoads < 1)) {
            throw new Error('无效的资源加载并发预算');
        }
        if (options.leaseWarnMs !== undefined && (!Number.isSafeInteger(options.leaseWarnMs) || options.leaseWarnMs < 1)) {
            throw new Error('无效的资源租约告警阈值');
        }
        this.loadQueue = options.maxConcurrentLoads === undefined ? null
            : new ResourceLoadQueue(options.maxConcurrentLoads, {
                reservedForegroundLoads: options.maxConcurrentLoads > 1 ? 1 : 0,
                foregroundPriority: AssetPriority.Foreground,
            });
    }

    get stats(): { readonly entries: number; readonly hits: number; readonly misses: number } {
        return { entries: this.entries.length, hits: this.hits, misses: this.misses };
    }

    load<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T> {
        return this.acquire('asset', path, type, options, (scope, priority) => this.delegate.load(path, type, Object.assign({}, options, { scope, priority })));
    }

    loadDir<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T[]> {
        return this.acquire('directory', path, type, options, (scope, priority) => this.delegate.loadDir(path, type, Object.assign({}, options, { scope, priority })));
    }

    loadBatch<T>(requests: readonly IResourceLoadRequest<T>[], options: IResourceLoadBatchOptions): IResourceLoadBatch<T> {
        return createAssetLoadBatch(requests, options,
            (request, scope) => this.load(request.path, request.type, Object.assign({}, request.options, { scope })));
    }

    async warm<T>(path: string, type: AssetType<T>, options: AssetLoadOptions): Promise<boolean> {
        if (!options.scope || options.scope.disposed) return false;
        this.prune();
        const key = this.cacheKey('asset', path, options);
        const cached = this.entriesByKey.get(key)?.has(type) ?? false;
        if (this.entries.length >= this.options.maxEntries && !cached) return false;
        await this.load(path, type, options);
        return true;
    }

    isCached<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): boolean {
        return this.entriesByKey.get(this.cacheKey('asset', path, options))?.has(type) ?? false;
    }

    async pin<T>(path: string, type: AssetType<T>, options: AssetLoadOptions): Promise<boolean> {
        const scope = options.scope;
        if (!scope || scope.disposed) return false;
        const entry = this.entriesByKey.get(this.cacheKey('asset', path, options))?.get(type);
        if (!entry) return false;
        if (entry.pinnedScopes.has(scope)) return true;
        entry.pinnedScopes.add(scope);
        scope.defer(() => {
            if (!entry.pinnedScopes.delete(scope)) return;
            entry.lastUsed = this.now();
        });
        return true;
    }

    has<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<boolean> {
        if (options.scope?.disposed) return Promise.reject(new ResourceLoadCancelledError());
        return this.delegate.has(path, type, options);
    }

    preload(path: string, options: AssetLoadOptions = {}): Promise<void> {
        if (options.scope?.disposed) return Promise.resolve();
        return this.delegate.preload?.(path, options) ?? Promise.resolve();
    }

    prune(): void {
        const now = this.now();
        for (let index = this.entries.length - 1; index >= 0; index -= 1) {
            const entry = this.entries[index];
            if (entry.users === 0 && entry.pinnedScopes.size === 0 && now - entry.lastUsed >= this.options.idleMs) {
                this.retire(entry);
                continue;
            }
            this.warnLongLease(entry, now);
        }
    }

    private warnLongLease(entry: IAssetCacheEntry, now: number): void {
        const limit = this.options.leaseWarnMs;
        if (limit === undefined || entry.users === 0 || entry.leaseWarned || now - entry.leaseStartedAt < limit) return;
        entry.leaseWarned = true;
        console.warn(`[ScopedAssetCache] 资源租约持有超过 ${limit}ms 未释放：${entry.key.replace(/\u0000/g, ' | ')}（持有方 ${entry.leaseOwner}）`);
    }

    clear(): void {
        for (let index = this.entries.length - 1; index >= 0; index -= 1) this.retire(this.entries[index]);
    }

    private acquire<T>(kind: string, path: string, type: unknown, options: AssetLoadOptions,
        load: (scope: ResourceScope | undefined, priority: number) => Promise<T>): Promise<T> {
        const caller = options.scope;
        if (caller?.disposed) return Promise.reject(new ResourceLoadCancelledError());
        if (options.cache === false) return Promise.resolve().then(() => this.dispatch(caller, load, () => options.priority ?? AssetPriority.Foreground));
        if (!caller) return this.dispatch(undefined, load, () => options.priority ?? AssetPriority.Foreground);
        this.prune();
        const key = this.cacheKey(kind, path, options);
        let entry = this.entriesByKey.get(key)?.get(type);
        if (entry) { this.hits++; entry.priority = Math.max(entry.priority, options.priority ?? AssetPriority.Foreground); }
        else {
            this.misses++;
            if (this.entries.length >= this.options.maxEntries) {
                let idle: IAssetCacheEntry | null = null;
                for (const item of this.entries) {
                    if (item.users > 0 || item.pinnedScopes.size > 0) continue;
                    if (!idle || item.lastUsed < idle.lastUsed) idle = item;
                }
                if (idle) this.retire(idle);
                else return Promise.resolve().then(() => this.dispatch(caller, load, () => options.priority ?? AssetPriority.Foreground));
            }
            const scope = new ResourceScope(`asset-cache:${path}`);
            const created: IAssetCacheEntry = {
                key, type, scope, pinnedScopes: new Set<ResourceScope>(), task: Promise.resolve(), users: 0,
                priority: options.priority ?? AssetPriority.Foreground, lastUsed: this.now(),
                leaseStartedAt: 0, leaseOwner: '', leaseWarned: false, retired: false,
            };
            this.entries.push(created);
            this.indexEntry(created);
            created.task = Promise.resolve().then(() => this.dispatch(scope, load, () => created.priority, () => created.users > 0)).catch(error => {
                this.retire(created);
                scope.dispose();
                throw error;
            });
            entry = created;
        }
        const leased = entry;
        const wasIdle = leased.users === 0;
        leased.users++;
        if (wasIdle) {
            leased.leaseStartedAt = this.now();
            leased.leaseOwner = caller.name;
            leased.leaseWarned = false;
        }
        caller.defer(() => {
            leased.users--;
            leased.lastUsed = this.now();
            if (leased.users === 0) {
                leased.leaseStartedAt = 0;
                leased.leaseWarned = false;
            }
            if (leased.retired && leased.users === 0) leased.scope.dispose();
        });
        return leased.task.then(value => {
            if (caller.disposed) throw new ResourceLoadCancelledError();
            return value as T;
        });
    }

    private cacheKey(kind: string, path: string, options: AssetLoadOptions): string {
        return `${kind}\u0000${options.bundle ?? bundleForPath(path) ?? RESOURCES_BUNDLE}\u0000${path}`;
    }

    private indexEntry(entry: IAssetCacheEntry): void {
        let bucket = this.entriesByKey.get(entry.key);
        if (!bucket) {
            bucket = new Map<unknown, IAssetCacheEntry>();
            this.entriesByKey.set(entry.key, bucket);
        }
        bucket.set(entry.type, entry);
    }

    private retire(entry: IAssetCacheEntry): void {
        entry.retired = true;
        const index = this.entries.indexOf(entry);
        if (index >= 0) this.entries.splice(index, 1);
        const bucket = this.entriesByKey.get(entry.key);
        if (bucket?.get(entry.type) === entry) {
            bucket.delete(entry.type);
            if (bucket.size === 0) this.entriesByKey.delete(entry.key);
        }
        if (entry.users === 0) entry.scope.dispose();
    }

    private dispatch<T>(scope: ResourceScope | undefined, load: (scope: ResourceScope | undefined, priority: number) => Promise<T>,
        priority: () => number, hasUsers?: () => boolean): Promise<T> {
        if (scope?.disposed || (hasUsers && !hasUsers())) return Promise.reject(new ResourceLoadCancelledError());
        if (!this.loadQueue) return load(scope, priority());
        return this.loadQueue.run(() => load(scope, priority()), scope, priority, hasUsers);
    }
}
