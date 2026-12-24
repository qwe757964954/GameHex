import {
    TERRITORY_CHEST_HINT_SECONDS,
    territoryChestHintBounceOffset,
} from './TerritoryChestHint';
import {
    TERRITORY_HOME_FOCUS_TIER,
    isTerritoryActivatableChestCell,
    territoryHomeFocusCell,
    territoryHomeFocusTierOf,
    type ITerritoryHomeFocusInput,
} from './TerritoryHomeFocus';


export const TERRITORY_GUIDE_SHAKE_SECONDS = TERRITORY_CHEST_HINT_SECONDS;

export const TERRITORY_GUIDE_SHAKE_GAP_SECONDS = 4;

export const TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS =
    TERRITORY_GUIDE_SHAKE_SECONDS + TERRITORY_GUIDE_SHAKE_GAP_SECONDS;

export enum TERRITORY_GUIDE_SHAKE_MODE {
    LevelBubble = 1,
    RandomTile = 2,
    Chest = 3,
    ActivatableTile = 4,
    ActivatableChest = 5,
}

export function territoryGuideShakeElapsed(clock: number): number {
    if (!Number.isFinite(clock) || clock < 0) return -1;
    const phase = clock % TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS;
    return phase < TERRITORY_GUIDE_SHAKE_SECONDS ? phase : -1;
}

export const TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE = 0.12;

export const TERRITORY_GUIDE_BUBBLE_HOPS = 5;

export function territoryGuideBubbleScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS) return 1;
    const t = elapsed / TERRITORY_GUIDE_SHAKE_SECONDS;
    const envelope = 1 - t;
    const wave = Math.sin(2 * Math.PI * TERRITORY_GUIDE_BUBBLE_HOPS * t);
    return 1 + TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE * envelope * wave;
}

export const TERRITORY_GUIDE_TILE_OFFSET_PX = 4;

const TERRITORY_GUIDE_TILE_HALF_CYCLES = 20;

export function territoryGuideTileOffsetX(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS) return 0;
    const t = elapsed / TERRITORY_GUIDE_SHAKE_SECONDS;
    const wave = Math.sin(Math.PI * TERRITORY_GUIDE_TILE_HALF_CYCLES * t);
    return TERRITORY_GUIDE_TILE_OFFSET_PX * wave * (1 - t);
}

export function territoryGuideOffsetY(elapsed: number): number {
    return territoryChestHintBounceOffset(elapsed);
}

export const TERRITORY_GUIDE_OFFSET_Y_PEAK = territoryChestHintBounceOffset(
    TERRITORY_GUIDE_SHAKE_SECONDS / 6,
);

export function territoryGuideShakeModeOf(
    input: ITerritoryHomeFocusInput,
    cellId: number,
): TERRITORY_GUIDE_SHAKE_MODE | null {
    const tier = territoryHomeFocusTierOf(input, cellId);
    switch (tier) {
        case TERRITORY_HOME_FOCUS_TIER.ActivatableStage:
            return TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile;
        case TERRITORY_HOME_FOCUS_TIER.Stage:
            return TERRITORY_GUIDE_SHAKE_MODE.LevelBubble;
        case TERRITORY_HOME_FOCUS_TIER.RandomCell:
            return TERRITORY_GUIDE_SHAKE_MODE.RandomTile;
        case TERRITORY_HOME_FOCUS_TIER.FixedChest:
            return TERRITORY_GUIDE_SHAKE_MODE.Chest;
        default:
            break;
    }
    return isTerritoryActivatableChestCell(input, cellId)
        ? TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest
        : null;
}

export interface ITerritoryGuideAdvance {
    readonly keepShaking: boolean;
    readonly nextCellId: number | null;
    readonly mode: TERRITORY_GUIDE_SHAKE_MODE | null;
}

export const TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS = 1.2;

export function territoryGuideAdvance(
    input: ITerritoryHomeFocusInput,
    currentCellId: number | null,
): ITerritoryGuideAdvance {
    const current = typeof currentCellId === 'number' && Number.isFinite(currentCellId)
        ? currentCellId
        : null;
    if (current === null) return { keepShaking: false, nextCellId: null, mode: null };
    const mode = territoryGuideShakeModeOf(input, current);
    if (mode !== null) {
        return { keepShaking: true, nextCellId: null, mode };
    }
    const next = territoryHomeFocusCell(input);
    if (next.tier === TERRITORY_HOME_FOCUS_TIER.StartCell) {
        return { keepShaking: false, nextCellId: null, mode: null };
    }
    if (territoryGuideShakeModeOf(input, next.cellId) === null) {
        return { keepShaking: false, nextCellId: null, mode: null };
    }
    return { keepShaking: false, nextCellId: next.cellId === current ? null : next.cellId, mode: null };
}
