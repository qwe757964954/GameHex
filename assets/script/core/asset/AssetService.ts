import { ResourceLoadCancelledError, isResourceLoadCancelled } from './ResourceLoadQueue';
import { ResourceScope } from './ResourceScope';

export interface AssetType<T> {
    new (...args: any[]): T;
}

export const AssetPriority: Readonly<{
    Foreground: number;
    Deferred: number;
    Normal: number;
    Preload: number;
    Idle: number;
}> = Object.freeze({
    Foreground: 100,
    Deferred: 10,
    Normal: 0,
    Preload: -1,
    Idle: -10,
});

export interface AssetLoadOptions {
    readonly priority?: number;
    bundle?: string;
    scope?: ResourceScope;
    cache?: boolean;
}

export interface IResourceLoadRequest<T> {
    readonly path: string;
    readonly type: AssetType<T>;
    readonly options?: Omit<AssetLoadOptions, 'scope'>;
}

export interface IResourceLoadProgress {
    readonly completed: number;
    readonly total: number;
    readonly ratio: number;
}

export interface IResourceLoadBatchOptions {
    readonly scope: ResourceScope;
    readonly onProgress?: (progress: IResourceLoadProgress) => void;
}

export interface IResourceLoadBatch<T> {
    readonly result: Promise<T[] | false>;
    cancel(): void;
    readonly managesScope?: boolean;
}

export function createAssetLoadBatch<T>(
    requests: readonly IResourceLoadRequest<T>[],
    options: IResourceLoadBatchOptions,
    load: (request: IResourceLoadRequest<T>, scope: ResourceScope) => Promise<T>,
    isCancelled: () => boolean = () => false,
): IResourceLoadBatch<T> {
    let settleCancelled: () => void = () => {};
    const cancelSignal = new Promise<false>(resolve => { settleCancelled = () => resolve(false); });
    const scope = new ResourceScope('resource-load-batch');
    const detach = options.scope.defer(() => {
        settleCancelled();
        scope.dispose();
    });
    const total = requests.length;
    let completed = 0;
    let finished = false;
    const notify = (): void => options.onProgress?.({ completed, total, ratio: total ? completed / total : 1 });
    const operation = (async (): Promise<T[] | false> => {
        try {
            if (isCancelled() || scope.disposed) {
                scope.dispose();
                return false;
            }
            notify();
            const values = await Promise.all(requests.map(request => load(request, scope).then(value => {
                if (scope.disposed) throw new ResourceLoadCancelledError();
                completed++;
                try { notify(); }
                catch (error) { scope.dispose(); throw error; }
                return value;
            }, error => { scope.dispose(); throw error; })));
            if (scope.disposed) return false;
            return values;
        } catch (error) {
            scope.dispose();
            if (error instanceof ResourceLoadCancelledError || isResourceLoadCancelled(error)) return false;
            throw error;
        } finally {
            finished = true;
            if (scope.disposed || total === 0) detach();
        }
    })();
    return { result: Promise.race([operation, cancelSignal]), cancel: () => {
        if (finished) return;
        settleCancelled();
        scope.dispose();
        detach();
    }, managesScope: true };
}

export interface AssetService {
    loadBatch?<T>(requests: readonly IResourceLoadRequest<T>[], options: IResourceLoadBatchOptions): IResourceLoadBatch<T>;
    preload?(path: string, options?: AssetLoadOptions): Promise<void>;
    load<T>(path: string, type: AssetType<T>, options?: AssetLoadOptions): Promise<T>;
    loadDir<T>(path: string, type: AssetType<T>, options?: AssetLoadOptions): Promise<T[]>;
    has<T>(path: string, type: AssetType<T>, options?: AssetLoadOptions): Promise<boolean>;
}

export function scopeAssetService(assets: AssetService, scope: ResourceScope, defaultPriority: number = AssetPriority.Foreground): AssetService {
    const resolveOptions = (options: AssetLoadOptions = {}, injectPriority = true): AssetLoadOptions & { scope: ResourceScope } => {
        if (!injectPriority) return Object.assign({}, options, { scope: options.scope ?? scope });
        return Object.assign({}, options, {
            scope: options.scope ?? scope,
            priority: options.priority ?? defaultPriority,
        });
    };
    const checkActive = (owner: ResourceScope): void => {
        if (owner.disposed) throw new ResourceLoadCancelledError('资源作用域已释放，加载已取消');
    };
    const delegateBatch = assets.loadBatch;
    const loadBatch = delegateBatch
        ? <T>(requests: readonly IResourceLoadRequest<T>[], options: IResourceLoadBatchOptions): IResourceLoadBatch<T> => {
            const owner = options.scope ?? scope;
            if (owner.disposed) return { result: Promise.resolve(false), cancel: () => {}, managesScope: true };
            const resolvedRequests = requests.map(request => request.options?.priority === undefined
                ? Object.assign({}, request, { options: Object.assign({}, request.options, { priority: defaultPriority }) })
                : request);
            const delegate = delegateBatch.call(
                assets, resolvedRequests, Object.assign({}, options, { scope: owner }),
            ) as IResourceLoadBatch<T>;
            let settled = false;
            let settleCancelled: () => void = () => {};
            const cancelSignal = new Promise<false>(resolve => { settleCancelled = () => resolve(false); });
            let detach: () => void = () => {};
            const finish = (): void => {
                if (settled) return;
                settled = true;
                detach();
            };
            const cancel = (): void => {
                if (settled) return;
                finish();
                settleCancelled();
                delegate.cancel();
            };
            const forwarded: Promise<T[] | false> = delegate.result.then(
                value => (owner.disposed ? false : value),
                error => {
                    if (owner.disposed) return false;
                    throw error;
                },
            );
            const result = Promise.race<T[] | false>([forwarded, cancelSignal]);
            const settleOwnerDisposed = (): void => {
                if (settled) return;
                finish();
                settleCancelled();
                if (delegate.managesScope !== true) delegate.cancel();
            };
            detach = owner.defer(settleOwnerDisposed);
            void result.then(finish, finish);
            return { result, cancel, managesScope: true };
        }
        : undefined;
    const service: AssetService = {
        async load(path, type, options) {
            const resolved = resolveOptions(options);
            checkActive(resolved.scope);
            const value = await assets.load(path, type, resolved);
            checkActive(resolved.scope);
            return value;
        },
        async loadDir(path, type, options) {
            const resolved = resolveOptions(options);
            checkActive(resolved.scope);
            const values = await assets.loadDir(path, type, resolved);
            checkActive(resolved.scope);
            return values;
        },
        async has(path, type, options) {
            const resolved = resolveOptions(options);
            checkActive(resolved.scope);
            const exists = await assets.has(path, type, resolved);
            checkActive(resolved.scope);
            return exists;
        },
        async preload(path, options) {
            const resolved = resolveOptions(options, false);
            if (!resolved.scope.disposed) await assets.preload?.(path, resolved);
        },
    };
    if (loadBatch) service.loadBatch = loadBatch;
    return service;
}
