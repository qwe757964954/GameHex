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

const warnedPaths = new Set<string>();

export class CelebrationFrames {
    private readonly scope = new ResourceScope('celebration-frames');
    private readonly _frames = new Map<string, SpriteFrame | null>();
    private readonly _pending = new Map<string, Promise<SpriteFrame | null>>();
    private _disposed = false;

    constructor(private readonly assets: AssetService) {}

    preload(snapshot: ICelebrationSnapshot, extraKeys: readonly string[] = OS_TAB_ART_KEYS): Promise<void> {
        const paths: string[] = [];
        for (const key of extraKeys) {
            const path = osArtPath(key);
            if (path) paths.push(path);
        }
        paths.push(...celebrationNeededArtPaths(snapshot));
        return Promise.all(paths.map((p) => this.loadFrame(p))).then(() => undefined);
    }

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

    frameOf(path: string): SpriteFrame | null {
        return this._frames.get(path) ?? null;
    }

    iconOf(snapshot: ICelebrationSnapshot, resId: number): SpriteFrame | null {
        const ref = rewardIconRefOf(snapshot, resId);
        return ref ? this.frameOf(osSharedPath(ref)) : null;
    }

    qualityOf(snapshot: ICelebrationSnapshot, resId: number): SpriteFrame | null {
        return this.frameOf(osQualityFramePath(rewardQualityOf(snapshot, resId)));
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this.scope.dispose();
        this._frames.clear();
        this._pending.clear();
    }
}
