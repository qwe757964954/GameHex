
import { easing } from 'cc';

export const TERRITORY_PREVIEW_CINEMA = {
    panSeconds: 0.55,
    revealSeconds: 0.6,
    holdSeconds: 1.0,
    backSeconds: 0.55,
} as const;

export enum TerritoryPreviewCinemaPhase {
    Wait = 'wait',
    Pan = 'pan',
    Reveal = 'reveal',
    Hold = 'hold',
    Back = 'back',
    Done = 'done',
}

export interface ITerritoryPreviewCinemaState {
    readonly phase: TerritoryPreviewCinemaPhase;
    readonly elapsed: number;
    readonly waitSeconds: number;
}

export interface ITerritoryPreviewCinemaStep {
    readonly state: ITerritoryPreviewCinemaState;
    readonly focus: number;
    readonly revealed: boolean;
    readonly done: boolean;
}

const PHASE_ORDER: readonly TerritoryPreviewCinemaPhase[] = [TerritoryPreviewCinemaPhase.Wait, TerritoryPreviewCinemaPhase.Pan, TerritoryPreviewCinemaPhase.Reveal, TerritoryPreviewCinemaPhase.Hold, TerritoryPreviewCinemaPhase.Back, TerritoryPreviewCinemaPhase.Done];

export function territoryPreviewCinema(waitSeconds = 0): ITerritoryPreviewCinemaState {
    const wait = Number.isFinite(waitSeconds) && waitSeconds > 0 ? waitSeconds : 0;
    return { phase: TerritoryPreviewCinemaPhase.Wait, elapsed: 0, waitSeconds: wait };
}

function phaseSeconds(state: ITerritoryPreviewCinemaState, phase: TerritoryPreviewCinemaPhase): number {
    switch (phase) {
        case TerritoryPreviewCinemaPhase.Wait: return state.waitSeconds;
        case TerritoryPreviewCinemaPhase.Pan: return TERRITORY_PREVIEW_CINEMA.panSeconds;
        case TerritoryPreviewCinemaPhase.Reveal: return TERRITORY_PREVIEW_CINEMA.revealSeconds;
        case TerritoryPreviewCinemaPhase.Hold: return TERRITORY_PREVIEW_CINEMA.holdSeconds;
        case TerritoryPreviewCinemaPhase.Back: return TERRITORY_PREVIEW_CINEMA.backSeconds;
        default: return 0;
    }
}

export function stepTerritoryPreviewCinema(
    state: ITerritoryPreviewCinemaState,
    dt: number,
): ITerritoryPreviewCinemaStep {
    let phase = state.phase;
    let elapsed = state.elapsed + (Number.isFinite(dt) && dt > 0 ? dt : 0);
    for (;;) {
        if (phase === TerritoryPreviewCinemaPhase.Done) {
            elapsed = 0;
            break;
        }
        const limit = phaseSeconds(state, phase);
        if (elapsed < limit) break;
        elapsed -= limit;
        phase = PHASE_ORDER[PHASE_ORDER.indexOf(phase) + 1] ?? TerritoryPreviewCinemaPhase.Done;
    }

    let focus = 0;
    if (phase === TerritoryPreviewCinemaPhase.Pan) {
        focus = easing.smooth(elapsed / TERRITORY_PREVIEW_CINEMA.panSeconds);
    } else if (phase === TerritoryPreviewCinemaPhase.Reveal || phase === TerritoryPreviewCinemaPhase.Hold) {
        focus = 1;
    } else if (phase === TerritoryPreviewCinemaPhase.Back) {
        focus = 1 - easing.smooth(elapsed / TERRITORY_PREVIEW_CINEMA.backSeconds);
    }
    return {
        state: { phase, elapsed, waitSeconds: state.waitSeconds },
        focus,
        revealed: phase !== TerritoryPreviewCinemaPhase.Wait && phase !== TerritoryPreviewCinemaPhase.Pan,
        done: phase === TerritoryPreviewCinemaPhase.Done,
    };
}
