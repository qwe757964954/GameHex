import type { ZCOwner } from '../model/ZCGameModel';
import type { ZCHexView } from './ZCHexView';
import {
    buildVictorySweepPlan, victorySweepDuration, victorySweepLitStep,
    victorySweepRevertCursor, victorySweepRevertMix,
    victorySweepPulseCursor, victorySweepPulseLevel, victorySweepPulseMix,
    victorySweepShimmer, victorySweepShimmerTick,
} from './ZCGameViewUtil';

interface VictorySweepState {
    winner: ZCOwner;
    steps: ReadonlyMap<number, number>;
    stepCount: number;
    elapsed: number;
    litStep: number;

    revertCursor: number;
    shimmerTick: number;
    pulseCursor: number;
}

export class ZCVictorySweep {
    private state: VictorySweepState | null = null;

    constructor(
        private readonly hexViews: ReadonlyMap<number, ZCHexView>,
        private readonly entitiesByHex: ReadonlyMap<number, number>,
    ) {}

    start(map: Parameters<typeof buildVictorySweepPlan>[0], winner: ZCOwner): boolean {
        if (this.state) return true;
        const plan = buildVictorySweepPlan(map, winner);
        if (!plan.stepCount) return false;
        this.state = {
            winner,
            steps: plan.steps,
            stepCount: plan.stepCount,
            elapsed: 0,
            litStep: -1,
            revertCursor: -1,
            shimmerTick: 0,
            pulseCursor: -1,
        };

        this.applyViews();
        return true;
    }

    advance(dt: number): boolean {
        const sweep = this.state;
        if (!sweep) return false;
        sweep.elapsed += Math.max(0, dt);
        const lit = victorySweepLitStep(sweep.elapsed, sweep.stepCount);
        const cursor = victorySweepRevertCursor(sweep.elapsed, sweep.stepCount);
        const shimmerTick = cursor < sweep.stepCount ? victorySweepShimmerTick(sweep.elapsed) : -1;
        const pulseCursor = Math.min(sweep.stepCount, victorySweepPulseCursor(sweep.elapsed, sweep.stepCount));
        if (lit !== sweep.litStep || cursor !== sweep.revertCursor
            || shimmerTick !== sweep.shimmerTick || pulseCursor !== sweep.pulseCursor) {
            sweep.litStep = lit;
            sweep.revertCursor = cursor;
            sweep.shimmerTick = shimmerTick;
            sweep.pulseCursor = pulseCursor;
            this.applyViews();
            return true;
        }
        return false;
    }

    clear(): void {
        if (!this.state) return;
        this.state = null;

    }

    ownerForHex(hexId: number): ZCOwner | null {
        const sweep = this.state;
        if (!sweep) return null;
        const step = sweep.steps.get(hexId);
        if (step === undefined) return null;
        return step <= sweep.litStep ? sweep.winner : null;
    }

    pulseLevelOf(hexId: number): number {
        const sweep = this.state;
        if (!sweep) return 0;
        const step = sweep.steps.get(hexId);
        return step === undefined ? 0 : victorySweepPulseLevel(victorySweepPulseMix(sweep.pulseCursor, step));
    }

    get active(): boolean {
        return this.state !== null;
    }

    get isPlaying(): boolean {
        const sweep = this.state;
        return sweep !== null && sweep.elapsed < victorySweepDuration(sweep.stepCount);
    }

    get durationSeconds(): number {
        const sweep = this.state;
        return sweep ? victorySweepDuration(sweep.stepCount) : 0;
    }

    private applyViews(): void {
        const sweep = this.state;
        if (!sweep) return;
        for (const [hexId, step] of sweep.steps) {
            const entityId = this.entitiesByHex.get(hexId);

            if (entityId === undefined) continue;
            const painted = step <= sweep.litStep;
            const view = this.hexViews.get(entityId);
            if (view) {
                view.setSweepOwner(
                    painted ? sweep.winner : null,
                    painted ? victorySweepRevertMix(sweep.revertCursor, step) : 0,
                    painted ? victorySweepShimmer(sweep.elapsed, step) : 0,
                );
            }
        }
    }
}
