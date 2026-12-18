import { FW } from '../../framework/FW';
import { normalizeRdCount } from './RdTypes';
import { RdVarBase } from './RdVarBase';

export abstract class RdClientVar extends RdVarBase {
    static __cname: string = 'RdClientVar';

    protected GetWatchCacheNames(): readonly string[] {
        return [];
    }

    protected OnEnter(): void {
        for (const cacheName of this.GetWatchCacheNames()) {
            this.listenCache(cacheName);
        }
        this.MarkDirty();
    }
}

export abstract class RdSetVar extends RdVarBase {
    static __cname: string = 'RdSetVar';

    abstract GetScript(): string;

    private onScriptChanged(): void {
        this.MarkDirty();
    }

    protected OnEnter(): void {
        const script = this.GetScript();
        if (script) {
            this.toolSet.AddScriptListener(script, this.onScriptChanged, this);
        } else {
            this.MarkDirty();
        }
    }

    protected OnComputeResult(): number {
        const script = this.GetScript();
        if (!script) return 0;
        return normalizeRdCount(FW.ExprMgr.GetResult(script));
    }
}

export abstract class RdStubVar extends RdVarBase {
    static __cname: string = 'RdStubVar';

    protected OnEnter(): void {
        this.MarkDirty();
    }

    protected OnComputeResult(): number {
        return 0;
    }
}

export abstract class RdAsyncClientVar extends RdClientVar {
    static __cname: string = 'RdAsyncClientVar';

    protected hasRedDot = false;

    private snapshotReady = false;
    private loading = false;
    private reloadPending = false;
    private loadVersion = 0;

    protected OnEnter(): void {
        for (const cacheName of this.GetWatchCacheNames()) {
            this.listenCache(cacheName);
        }
        this.MarkDirty();
        void this.ensureSnapshot();
    }

    protected onCacheChanged(): void {
        this.invalidateSnapshot();
        void this.ensureSnapshot();
    }

    protected OnExit(): void {
        this.reloadPending = false;
        this.snapshotReady = false;
        this.loadVersion += 1;
        this.clearSnapshotValue();
        super.OnExit();
    }

    protected abstract loadSnapshot(): Promise<boolean>;

    protected OnComputeResult(): number {
        return this.hasRedDot ? 1 : 0;
    }

    protected invalidateSnapshot(): void {
        this.snapshotReady = false;
        this.loadVersion += 1;
        if (this.loading) this.reloadPending = true;
    }

    protected clearSnapshotValue(): void {
        this.hasRedDot = false;
    }

    private async ensureSnapshot(): Promise<void> {
        if (this.loading) {
            this.reloadPending = true;
            return;
        }
        if (this.snapshotReady) return;
        this.loading = true;
        let shouldReload = false;
        const version = this.loadVersion;
        try {
            const ok = await this.loadSnapshot();
            if (this.destroyed) return;
            if (version === this.loadVersion) {
                this.snapshotReady = ok;
                if (!ok) this.clearSnapshotValue();
                this.MarkDirty();
            } else {
                this.snapshotReady = false;
            }
        } catch (error) {
            if (!this.destroyed && version === this.loadVersion) {
                this.snapshotReady = false;
                this.clearSnapshotValue();
                this.MarkDirty();
            }
            console.warn(`[RdVar] ${this.constructor.name} 装载快照失败`, error);
        } finally {
            this.loading = false;
            shouldReload = this.reloadPending && !this.destroyed;
            this.reloadPending = false;
        }
        if (shouldReload) {
            void this.ensureSnapshot();
        }
    }
}

export function makeStubVarClass(varName: string): new () => RdStubVar {
    const cname = `RdStubVar_${varName}`;
    class GeneratedRdStubVar extends RdStubVar {
        static __cname: string = cname;
    }
    Object.defineProperty(GeneratedRdStubVar, 'name', { value: cname });
    return GeneratedRdStubVar;
}