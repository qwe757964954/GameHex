/**
 * 庆典的图片预加载器：刷新时把要用的图一次性 load 好，渲染期只查表。
 *
 * 渲染期不能现 load：`resources.load` 是异步的，`renderItem` 一 await 就会在滚动 / 刷新时把
 * 回调打到已回收的行上，表现为图错位、闪烁。所以固定图经本类预加载，奖励图标按 `resId` 按需加，
 * 命中就同步赋 `spriteFrame`。
 *
 * 图片经页面注入的 `AssetService` 按分包路由加载，引用由本类私有 `ResourceScope` 统一持有，
 * `dispose()` 一次性释放；失败结果缓存为 `null`，同一路径只告警一次。
 */

import { SpriteFrame } from 'cc';
import type { AssetService } from '../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import { ResourceScope } from '../../core/asset/ResourceScope';
import {
    celebrationNeededArtPaths,
    OS_TAB_ART_KEYS,
    osArtPath,
    osQualityFramePath,
    osSharedPath,
} from './CelebrationArt';
import { rewardIconRefOf, rewardQualityOf, type ICelebrationSnapshot } from './CelebrationRepository';

/** 加载失败只警告一次，避免每趟刷新刷屏。 */
const warnedPaths = new Set<string>();

export class CelebrationFrames {
    private readonly scope = new ResourceScope('celebration-frames');
    private readonly _frames = new Map<string, SpriteFrame | null>();
    private readonly _pending = new Map<string, Promise<SpriteFrame | null>>();
    private _disposed = false;

    constructor(private readonly assets: AssetService) {}

    /** 页签图标 + 本次快照会用到的奖励图标 / 品质框，一次加载完。 */
    preload(snapshot: ICelebrationSnapshot, extraKeys: readonly string[] = OS_TAB_ART_KEYS): Promise<void> {
        const paths: string[] = [];
        for (const key of extraKeys) {
            const path = osArtPath(key);
            if (path) paths.push(path);
        }
        paths.push(...celebrationNeededArtPaths(snapshot));
        return Promise.all(paths.map((p) => this.loadFrame(p))).then(() => undefined);
    }

    /** 单图，按装配路径（已带 `/spriteFrame`）加；加载过（含失败）就直接给缓存结果。 */
    loadFrame(path: string): Promise<SpriteFrame | null> {
        if (!path || this._disposed) return Promise.resolve(null);
        if (this._frames.has(path)) return Promise.resolve(this._frames.get(path) ?? null);
        const pending = this._pending.get(path);
        if (pending) return pending;

        const task = this.assets.load(path, SpriteFrame, { scope: this.scope }).then((frame) => {
            this._pending.delete(path);
            if (this._disposed || this.scope.disposed) return null;
            this._frames.set(path, frame);
            return frame;
        }, (error: unknown) => {
            this._pending.delete(path);
            if (this._disposed || this.scope.disposed) return null;
            if (!isResourceLoadCancelled(error) && !warnedPaths.has(path)) {
                warnedPaths.add(path);
                console.warn(`[Celebration] 加载 SpriteFrame 失败：${path}`, error);
            }
            this._frames.set(path, null);
            return null;
        });
        this._pending.set(path, task);
        return task;
    }

    /** 同步取已加载的图；没加载好返回 `null`（调用方降级成只画品质框）。 */
    frameOf(path: string): SpriteFrame | null {
        return this._frames.get(path) ?? null;
    }

    /** 奖励图标（`resId` → `SpriteFrame`）；查不到 / 没加载好返回 `null`。 */
    iconOf(snapshot: ICelebrationSnapshot, resId: number): SpriteFrame | null {
        const ref = rewardIconRefOf(snapshot, resId);
        return ref ? this.frameOf(osSharedPath(ref)) : null;
    }

    /** 奖励品质框（`resId` → `SpriteFrame`）；查不到按 1 档。 */
    qualityOf(snapshot: ICelebrationSnapshot, resId: number): SpriteFrame | null {
        return this.frameOf(osQualityFramePath(rewardQualityOf(snapshot, resId)));
    }

    /** 释放本次预加载持有的资源；页面 `onClose` / 重刷替换时调；重复调用安全。 */
    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this.scope.dispose();
        this._frames.clear();
        this._pending.clear();
    }
}