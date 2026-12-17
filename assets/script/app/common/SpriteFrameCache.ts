import { SpriteFrame } from 'cc';
import { AssetPriority, type AssetService } from '../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import type { ResourceScope } from '../../core/asset/ResourceScope';
import { bundleForPath } from '../../core/asset/BundleCatalog';
import { spriteFramePathOf } from '../ArtPaths';

export type ISpriteFrameSource = (path: string) => Promise<SpriteFrame | null>;
export type IIconLoader = (name: string, root: string) => Promise<SpriteFrame | null>;

/** 每个宿主独立持有缓存；传入 scope 或由外部作用域托管的缓存不重复持有帧引用。 */
export class SpriteFrameCache {
    private readonly frames = new Map<string, SpriteFrame>();
    private readonly pending = new Map<string, Promise<SpriteFrame | null>>();
    private revision = 0;

    constructor(
        private readonly source: ISpriteFrameSource,
        private readonly label = 'SpriteFrameCache',
        private readonly scope?: ResourceScope,
        private readonly ownsFrames = true,
    ) {
        scope?.defer(() => this.clear());
    }

    private get retainsOwnFrames(): boolean {
        return !this.scope && this.ownsFrames;
    }

    /** 裸图路径与已带 /spriteFrame 的路径共用缓存；失败不缓存。 */
    load(artPath: string): Promise<SpriteFrame | null> {
        if (!artPath || this.scope?.disposed) return Promise.resolve(null);
        const path = spriteFramePathOf(artPath);
        const cached = this.peek(path);
        if (cached) return Promise.resolve(cached);
        const pending = this.pending.get(path);
        if (pending) return pending;
        const revision = this.revision;
        const isCurrent = () => revision === this.revision && !this.scope?.disposed;
        const task = Promise.resolve()
            .then(() => isCurrent() ? this.source(path) : null)
            .then((frame) => {
                if (!isCurrent() || !frame?.isValid) return null;
                // JS Map 不参与 Cocos 引用计数；仅自管理缓存需要额外持有一份引用。
                if (this.retainsOwnFrames) frame.addRef();
                this.frames.set(path, frame);
                return frame;
            })
            .catch((error: unknown) => {
                if (isCurrent() && !isResourceLoadCancelled(error)) {
                    console.warn(`[${this.label}] 加载失败：${path}`, error);
                }
                return null;
            });
        this.pending.set(path, task);
        void task.then(() => {
            if (this.pending.get(path) === task) this.pending.delete(path);
        });
        return task;
    }

    loadNamed(name: string, root: string): Promise<SpriteFrame | null> {
        return name && root ? this.load(`${root}/${name}`) : Promise.resolve(null);
    }

    peek(artPath: string): SpriteFrame | null {
        if (!artPath || this.scope?.disposed) return null;
        const path = spriteFramePathOf(artPath);
        const frame = this.frames.get(path);
        if (frame?.isValid) return frame;
        this.frames.delete(path);
        return null;
    }

    /** 清理后可重新加载；旧请求不得回填或删除新请求。 */
    clear(): void {
        this.revision++;
        this.pending.clear();
        if (this.retainsOwnFrames) {
            for (const frame of this.frames.values()) {
                if (frame.isValid) frame.decRef();
            }
        }
        this.frames.clear();
    }
}

/** 流程/页面使用注入的资源服务，缓存与资源归同一个作用域。 */
export function createIconLoader(assets: AssetService, scope: ResourceScope): IIconLoader {
    const cache = new SpriteFrameCache(
        (path) => assets.load(path, SpriteFrame, {
            scope,
            bundle: bundleForPath(path),
            priority: AssetPriority.Foreground,
        }),
        'IconLoader', scope,
    );
    return (name, root) => cache.loadNamed(name, root);
}

interface ISessionSpriteFrameSource {
    readonly assets: AssetService;
    readonly scope: ResourceScope;
}

let sessionSource: ISessionSpriteFrameSource | null = null;
const sessionCaches = new Set<SpriteFrameCache>();

function clearSessionCaches(): void {
    for (const cache of sessionCaches) cache.clear();
}

/** 清空所有会话美术缓存映射；帧引用由各自绑定的会话作用域统一释放。 */
export function releaseAllSessionSpriteFrameCaches(): void {
    clearSessionCaches();
}

/**
 * 组合根把登录会话（或本地预览作用域）绑定为静态美术入口的加载通道。
 * 所有经 {@link createSessionSpriteFrameCache} 创建的缓存都走 AssetService + 该作用域；
 * 作用域释放时自动解绑并清空缓存，避免跨会话残留失效帧。
 */
export function bindSessionSpriteFrameSource(assets: AssetService, scope: ResourceScope): () => void {
    const source: ISessionSpriteFrameSource = { assets, scope };
    sessionSource = source;
    clearSessionCaches();
    let released = false;
    const release = (): void => {
        if (released) return;
        released = true;
        if (sessionSource !== source) return;
        sessionSource = null;
        clearSessionCaches();
    };
    if (scope.disposed) release();
    else scope.defer(release);
    return release;
}

/** 模块级美术缓存入口：帧经会话绑定的 AssetService/ResourceScope 加载并持有，退出登录随作用域释放。 */
export function createSessionSpriteFrameCache(label: string): SpriteFrameCache {
    const cache = new SpriteFrameCache((path) => {
        const source = sessionSource;
        if (!source || source.scope.disposed) {
            return Promise.reject(new Error(`[${label}] 会话美术资源未绑定`));
        }
        return source.assets.load(path, SpriteFrame, {
            scope: source.scope,
            bundle: bundleForPath(path),
            priority: AssetPriority.Foreground,
        });
    }, label, undefined, false);
    sessionCaches.add(cache);
    return cache;
}