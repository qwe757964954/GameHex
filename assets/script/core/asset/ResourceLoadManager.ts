import {
    AssetPriority, createAssetLoadBatch,
    type AssetLoadOptions, type AssetService, type AssetType,
    type IResourceLoadBatch, type IResourceLoadBatchOptions, type IResourceLoadRequest,
} from './AssetService';
import { ResourceLoadCancelledError, ResourceLoadQueue } from './ResourceLoadQueue';

export interface IResourceLoadManagerOptions {
    readonly maxConcurrentLoads: number;
}

export class ResourceLoadManager implements AssetService {
    private readonly queue: ResourceLoadQueue;
    private disposed = false;

    constructor(private readonly delegate: AssetService, options: IResourceLoadManagerOptions) {
        this.queue = new ResourceLoadQueue(options.maxConcurrentLoads, {
            reservedForegroundLoads: options.maxConcurrentLoads > 1 ? 1 : 0,
            foregroundPriority: AssetPriority.Foreground,
        });
    }

    load<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T> {
        return this.queue.run(() => this.delegate.load(path, type, options), options.scope, () => options.priority ?? AssetPriority.Foreground);
    }

    loadDir<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T[]> {
        return this.queue.run(() => this.delegate.loadDir(path, type, options), options.scope, () => options.priority ?? AssetPriority.Foreground);
    }

    preload(path: string, options: AssetLoadOptions = {}): Promise<void> {
        const resolved = Object.assign({}, options, { priority: options.priority ?? AssetPriority.Preload });
        return this.queue.run(() => this.delegate.preload?.(path, resolved) ?? Promise.resolve(),
            resolved.scope, () => resolved.priority);
    }

    async has<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<boolean> {
        if (this.disposed || options.scope?.disposed) throw new ResourceLoadCancelledError();
        const exists = await this.delegate.has(path, type, options);
        if (this.disposed || options.scope?.disposed) throw new ResourceLoadCancelledError();
        return exists;
    }

    loadBatch<T>(requests: readonly IResourceLoadRequest<T>[], options: IResourceLoadBatchOptions): IResourceLoadBatch<T> {
        return createAssetLoadBatch(requests, options,
            (request, scope) => this.load(request.path, request.type, Object.assign({}, request.options, { scope })),
            () => this.disposed);
    }

    dispose(): void {
        this.disposed = true;
        this.queue.dispose();
    }
}
