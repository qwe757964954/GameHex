/**
 * UIResources — UI prefab 加载工具
 * ------------------------------------------------------------------
 * 统一把业务给的“相对 resources/ui 的路径”解析为完整路径，并通过调用方注入的
 * `AssetService` 加载；Prefab 的引用归调用方 `ResourceScope`（页面/组件控制器）管理，
 * 不再维护跨会话静态缓存，也不直接访问 `resources.load`。
 * ------------------------------------------------------------------
 */
import { Prefab } from 'cc';
import type { AssetService } from '../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';

/** UI prefab 在 resources/ 下的统一根目录。 */
const UI_RESOURCE_ROOT = 'ui';

export class UIResources {

    /** 给相对路径加上 'ui/' 前缀（已经带前缀的就不再加）。 */
    public static resolveUrl(path: string): string {
        if (!path) return '';
        if (path.startsWith(`${UI_RESOURCE_ROOT}/`)) return path;
        return `${UI_RESOURCE_ROOT}/${path}`;
    }

    /**
     * Promise 版加载：资源经调用方控制的 `AssetService`（带作用域）加载。
     * 失败只返回 null（错误已打日志），调用方判空即可。
     */
    public static async loadAsync(assets: AssetService, path: string): Promise<Prefab | null> {
        const url = this.resolveUrl(path);
        if (!url) return null;
        try {
            return await assets.load(url, Prefab);
        } catch (error) {
            if (!isResourceLoadCancelled(error)) console.error(`[UIResources] 加载 ${path} 失败:`, error);
            return null;
        }
    }
}