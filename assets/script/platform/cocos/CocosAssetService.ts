import { Asset, assetManager, Director, director } from 'cc';
import { AssetPriority, type AssetLoadOptions, type AssetService, type AssetType } from '../../core/asset/AssetService';
import { bundleForPath } from '../../core/asset/BundleCatalog';
import { ResourceLoadCancelledError } from '../../core/asset/ResourceLoadQueue';
import { loadAssetBundle } from './AssetBundleLoader';

const RESOURCES_BUNDLE = 'resources';
/** 单次加载/预下载超过该毫秒数时留一条告警，供线上定位卡顿来源。 */
const SLOW_LOAD_WARN_MS = 3000;

/** 未显式指定 bundle 时按路径前缀路由，命中分包表走对应 bundle，否则走首包。 */
const resolveBundle = (path: string, options: AssetLoadOptions): string | undefined =>
    options.bundle ?? bundleForPath(path);

/** Creator 3.8 AssetManager 的业务适配入口。 */
export class CocosAssetService implements AssetService {
    private pendingReleases: Asset[] = [];
    private releaseScheduled = false;

    async preload(path: string, options: AssetLoadOptions = {}): Promise<void> {
        if (options.scope?.disposed) return;
        const startedAt = Date.now();
        const bundle = await loadAssetBundle(resolveBundle(path, options));
        if (options.scope?.disposed) return;
        await new Promise<void>((resolve, reject) => {
            // default 预设只下载不解析，绕开 preload 预设每帧 2 项的低速调度；并发由调用方限制。
            assetManager.preloadAny({ path, bundle: bundle.name, priority: options.priority ?? AssetPriority.Preload },
                { preset: 'default' }, (error: Error | null) => error ? reject(error) : resolve());
        });
        this.warnSlowLoad('preload', path, bundle.name, startedAt);
    }
    async load<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T> {
        this.ensureActive(options.scope);
        const startedAt = Date.now();
        const bundle = await loadAssetBundle(resolveBundle(path, options));
        this.ensureActive(options.scope);
        const asset = await new Promise<T>((resolve, reject) => {
            const callback = (error: Error | null, value: Asset) => {
                if (error || !value) {
                    reject(error || new Error(`资源加载失败：${resolveBundle(path, options) ?? RESOURCES_BUNDLE}://${path}`));
                    return;
                }
                resolve(value as unknown as T);
            };
            const assetType = type as unknown as typeof Asset;
            if (options.priority === undefined) bundle.load(path, assetType, callback);
            else assetManager.loadAny({ path, type: assetType, bundle: bundle.name, priority: options.priority }, callback);
        });
        this.retainInScope(asset, options);
        this.warnSlowLoad('load', path, bundle.name, startedAt);
        return asset;
    }

    async has<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<boolean> {
        this.ensureActive(options.scope);
        const bundle = await loadAssetBundle(resolveBundle(path, options));
        this.ensureActive(options.scope);
        // 只查 bundle 构建索引，不触发下载或反序列化。
        const assetType = type as unknown as typeof Asset;
        return bundle.getInfoWithPath(path, assetType) != null;
    }

    async loadDir<T>(path: string, type: AssetType<T>, options: AssetLoadOptions = {}): Promise<T[]> {
        this.ensureActive(options.scope);
        const startedAt = Date.now();
        const bundle = await loadAssetBundle(resolveBundle(path, options));
        this.ensureActive(options.scope);
        const assets = await new Promise<T[]>((resolve, reject) => {
            const callback = (error: Error | null, values: Asset[]) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve(values as unknown as T[]);
            };
            const assetType = type as unknown as typeof Asset;
            if (options.priority === undefined) bundle.loadDir(path, assetType, callback);
            else assetManager.loadAny({ dir: path, type: assetType, bundle: bundle.name, priority: options.priority }, { __outputAsArray__: true }, callback);
        });
        for (const asset of assets) this.retainInScope(asset, options);
        this.warnSlowLoad('loadDir', path, bundle.name, startedAt);
        return assets;
    }

    private ensureActive(scope: AssetLoadOptions['scope']): void {
        if (scope?.disposed) throw new ResourceLoadCancelledError();
    }

    private warnSlowLoad(operation: string, path: string, bundle: string, startedAt: number): void {
        const elapsed = Date.now() - startedAt;
        if (elapsed < SLOW_LOAD_WARN_MS) return;
        console.warn(`[CocosAssetService] ${operation} 耗时 ${elapsed}ms：${bundle}://${path}`);
    }

    private retainInScope<T>(value: T, options: AssetLoadOptions): void {
        const asset = value as unknown as Asset;
        if (!options.scope || !(asset instanceof Asset)) return;
        asset.addRef();
        options.scope.defer(() => this.releaseAfterDraw(asset));
    }

    private releaseAfterDraw(asset: Asset): void {
        // Node/Component.destroy 在逻辑更新结束后才真正销毁，当前帧先保留贴图引用。
        this.pendingReleases.push(asset);
        if (this.releaseScheduled) return;
        this.releaseScheduled = true;
        director.once(Director.EVENT_AFTER_DRAW, () => {
            const releases = this.pendingReleases;
            this.pendingReleases = [];
            this.releaseScheduled = false;
            for (const retained of releases) retained.decRef();
        });
    }
}
