import type { ZCHexView } from './ZCHexView';
import {
    buildClaimWavePlan,
    claimWaveProgress,
    type ZCClaimWaveCallbacks,
    type ZCClaimWaveEntry,
    type ZCClaimWavePlan,
} from './ZCGameViewUtil';

export interface ZCClaimWaveDeps {

    hexViews: ReadonlyMap<number, ZCHexView>;

    hexEntityBySource: ReadonlyMap<number, number>;
}

interface ZCClaimWaveState {
    plan: ZCClaimWavePlan;

    startedAt: number;

    written: Map<number, number>;

    released: Set<number>;
}

export class ZCClaimWave {
    private state: ZCClaimWaveState | null = null;

    constructor(private readonly deps: ZCClaimWaveDeps) {}

    get active(): boolean {
        return this.state !== null;
    }

    start(
        map: ReadonlyArray<Readonly<{
            id: number; x: number; y: number; neighbors: readonly number[]; playable?: boolean;
        }>>,
        homes: readonly number[],
        callbacks: ZCClaimWaveCallbacks,
        startedAt: number,
    ): boolean {
        if (this.state) return true;
        const plan = buildClaimWavePlan(map, homes, callbacks);
        if (!plan.entries.size) return false;
        this.state = { plan, startedAt, written: new Map(), released: new Set() };
        for (const [hexId, entry] of plan.entries) this.write(hexId, entry, 0);
        return true;
    }

    advance(now: number): boolean {
        const state = this.state;
        if (!state) return false;
        let pending = false;
        for (const [hexId, entry] of state.plan.entries) {
            const progress = claimWaveProgress(now, entry.startSeconds, state.startedAt);
            if (progress < 1) pending = true;
            if (this.write(hexId, entry, progress) && progress >= 1) this.release(hexId);
        }
        if (pending) return true;
        this.clear();
        return false;
    }

    clear(): void {
        const state = this.state;
        if (!state) return;
        this.state = null;
        for (const hexId of state.plan.entries.keys()) {
            if (state.released.has(hexId)) continue;
            const view = this.viewOf(hexId);
            if (view) view.setClaimWave(null);
        }
        state.written.clear();
        state.released.clear();
    }

    private write(hexId: number, entry: ZCClaimWaveEntry, progress: number): boolean {
        const state = this.state;
        if (!state) return false;
        const previous = state.written.get(hexId);
        if (previous !== undefined && previous === progress) return true;
        const view = this.viewOf(hexId);
        if (!view) return false;
        view.setClaimWave({
            from: entry.fromOwner, to: entry.toOwner, progress,
        });
        state.written.set(hexId, progress);
        return true;
    }

    private release(hexId: number): void {
        const state = this.state;
        if (!state || state.released.has(hexId)) return;
        const view = this.viewOf(hexId);
        if (!view) return;
        view.setClaimWave(null);
        state.released.add(hexId);
    }

    private viewOf(hexId: number): ZCHexView | undefined {
        const entityId = this.deps.hexEntityBySource.get(hexId);
        return entityId === undefined ? undefined : this.deps.hexViews.get(entityId);
    }
}
