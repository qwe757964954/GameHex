import { ExprVarBase } from '../../framework/expr/ExprVarBase';
import { CacheMgr } from '../cache/CacheMgr';

export abstract class RdVarBase extends ExprVarBase {
    static __cname: string = 'RdVarBase';

    private readonly watchedCaches = new Set<string>();

    protected listenCache(cacheName: string): void {
        if (this.watchedCaches.has(cacheName)) return;
        this.watchedCaches.add(cacheName);
        CacheMgr.instance.setEventUpdate(cacheName, this, this.onCacheChanged);
    }

    protected onCacheChanged(): void {
        this.MarkDirty();
    }

    protected OnExit(): void {
        this.clearCacheListeners();
    }

    protected onDestroy(): void {
        this.clearCacheListeners();
        super.onDestroy();
    }

    private clearCacheListeners(): void {
        if (this.watchedCaches.size === 0) return;
        for (const cacheName of this.watchedCaches) {
            CacheMgr.instance.removeEventCaller(cacheName, this);
        }
        this.watchedCaches.clear();
    }
}