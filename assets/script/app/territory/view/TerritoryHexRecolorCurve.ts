
import { easing } from 'cc';
import { territoryHexStaggerDelays } from '../model/TerritoryHexStagger';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

export const TERRITORY_HEX_RECOLOR_SECONDS = 0.36;

export const TERRITORY_HEX_RECOLOR_STAGGER_SECONDS = 0.07;

export const TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS = 0.3;

export const TERRITORY_HEX_RECOLOR_OUT_SCALE = 0.55;

export const TERRITORY_HEX_RECOLOR_IN_FROM_SCALE = 0.6;

export const TERRITORY_HEX_RECOLOR_OUT_END = 0.55;

export const TERRITORY_HEX_RECOLOR_IN_START = 0.3;

export const TERRITORY_HEX_RECOLOR_IN_OPACITY_PORTION = 0.7;

export interface ITerritoryHexRecolorFrame {
    readonly outScale: number;
    readonly outOpacity: number;
    readonly inScale: number;
    readonly inOpacity: number;
}

export interface ITerritoryHexRecolorCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

export function territoryHexRecolorFrame(seconds: number): ITerritoryHexRecolorFrame {
    if (!(seconds > 0)) {
        return { outScale: 1, outOpacity: 1, inScale: TERRITORY_HEX_RECOLOR_IN_FROM_SCALE, inOpacity: 0 };
    }
    if (seconds >= TERRITORY_HEX_RECOLOR_SECONDS) {
        return { outScale: TERRITORY_HEX_RECOLOR_OUT_SCALE, outOpacity: 0, inScale: 1, inOpacity: 1 };
    }
    const t = seconds / TERRITORY_HEX_RECOLOR_SECONDS;
    const outT = clamp01(t / TERRITORY_HEX_RECOLOR_OUT_END);
    const inT = clamp01((t - TERRITORY_HEX_RECOLOR_IN_START) / (1 - TERRITORY_HEX_RECOLOR_IN_START));
    return {
        outScale: 1 - (1 - TERRITORY_HEX_RECOLOR_OUT_SCALE) * easing.cubicOut(outT),
        outOpacity: 1 - easing.quadIn(outT),
        inScale: TERRITORY_HEX_RECOLOR_IN_FROM_SCALE
            + (1 - TERRITORY_HEX_RECOLOR_IN_FROM_SCALE) * easing.cubicOut(inT),
        inOpacity: easing.cubicOut(clamp01(inT / TERRITORY_HEX_RECOLOR_IN_OPACITY_PORTION)),
    };
}

export function territoryHexRecolorDelays(
    cells: readonly ITerritoryHexRecolorCell[],
    stagger: number = TERRITORY_HEX_RECOLOR_STAGGER_SECONDS,
): ReadonlyMap<number, number> {
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    return territoryHexStaggerDelays(cells, gap, TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS);
}

export function territoryHexRecolorBatchSeconds(
    cellCount: number,
    stagger: number = TERRITORY_HEX_RECOLOR_STAGGER_SECONDS,
): number {
    if (!(cellCount > 0)) return 0;
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    const delay = Math.min(TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS, (cellCount - 1) * gap);
    return delay + TERRITORY_HEX_RECOLOR_SECONDS;
}
