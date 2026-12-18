
import { easing } from 'cc';
import { territoryHexStaggerDelays, type IHexStaggerCell } from '../model/TerritoryHexStagger';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

export interface ITerritoryHexSpawnTiming {
    readonly seconds: number;
    readonly fromScale: number;
    readonly opacityPortion: number;
    readonly stagger: number;
    readonly staggerMax: number;
    readonly peakScale: number;
    readonly peakPortion: number;
}

export const TERRITORY_HEX_SPAWN_TIMING: ITerritoryHexSpawnTiming = Object.freeze({
    seconds: 0.4,
    fromScale: 0.55,
    opacityPortion: 0.7,
    stagger: 0.055,
    staggerMax: 0.3,
    peakScale: 1,
    peakPortion: 1,
});

export const TERRITORY_HEX_SPAWN_SECONDS = TERRITORY_HEX_SPAWN_TIMING.seconds;

export const TERRITORY_HEX_SPAWN_STAGGER_SECONDS = TERRITORY_HEX_SPAWN_TIMING.stagger;

export const TERRITORY_HEX_SPAWN_STAGGER_MAX_SECONDS = TERRITORY_HEX_SPAWN_TIMING.staggerMax;

export const TERRITORY_HEX_SPAWN_FROM_SCALE = TERRITORY_HEX_SPAWN_TIMING.fromScale;

export const TERRITORY_HEX_SPAWN_OPACITY_PORTION = TERRITORY_HEX_SPAWN_TIMING.opacityPortion;


export const TERRITORY_HEX_SPAWN_VICTORY_TIMING: ITerritoryHexSpawnTiming = Object.freeze({
    seconds: 0.62,
    fromScale: 0.28,
    opacityPortion: 0.5,
    stagger: 0.14,
    staggerMax: 0.62,
    peakScale: 1.14,
    peakPortion: 0.72,
});

export const TERRITORY_HEX_SPAWN_VICTORY_SECONDS = TERRITORY_HEX_SPAWN_VICTORY_TIMING.seconds;

export const TERRITORY_HEX_SPAWN_VICTORY_STAGGER_MAX_SECONDS = TERRITORY_HEX_SPAWN_VICTORY_TIMING.staggerMax;

export interface ITerritoryHexSpawnFrame {
    readonly scale: number;
    readonly opacity: number;
}

export type ITerritoryHexSpawnCell = IHexStaggerCell;

export function territoryHexSpawnFrame(
    seconds: number,
    timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
): ITerritoryHexSpawnFrame {
    if (!(seconds > 0)) {
        return { scale: timing.fromScale, opacity: 0 };
    }
    if (seconds >= timing.seconds) return { scale: 1, opacity: 1 };
    const t = seconds / timing.seconds;
    const fade = easing.cubicOut(clamp01(t / timing.opacityPortion));
    const peakPortion = timing.peakScale > 1 ? clamp01(timing.peakPortion) : 1;
    if (peakPortion >= 1) {
        return {
            scale: timing.fromScale + (1 - timing.fromScale) * easing.cubicOut(t),
            opacity: fade,
        };
    }
    if (t < peakPortion) {
        return {
            scale: timing.fromScale + (timing.peakScale - timing.fromScale) * easing.cubicOut(t / peakPortion),
            opacity: fade,
        };
    }
    const settle = easing.cubicOut((t - peakPortion) / (1 - peakPortion));
    return {
        scale: timing.peakScale + (1 - timing.peakScale) * settle,
        opacity: fade,
    };
}

export function territoryHexSpawnDelays(
    cells: readonly ITerritoryHexSpawnCell[],
    stagger: number = TERRITORY_HEX_SPAWN_STAGGER_SECONDS,
    staggerMax: number = TERRITORY_HEX_SPAWN_STAGGER_MAX_SECONDS,
): ReadonlyMap<number, number> {
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    const cap = Number.isFinite(staggerMax) && staggerMax > 0 ? staggerMax : 0;
    return territoryHexStaggerDelays(cells, gap, cap);
}

export function territoryHexSpawnBatchSeconds(
    cellCount: number,
    timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
): number {
    if (!(cellCount > 0)) return 0;
    const gap = Number.isFinite(timing.stagger) && timing.stagger > 0 ? timing.stagger : 0;
    const cap = Number.isFinite(timing.staggerMax) && timing.staggerMax > 0 ? timing.staggerMax : 0;
    const delay = Math.min(cap, (cellCount - 1) * gap);
    return delay + timing.seconds;
}
