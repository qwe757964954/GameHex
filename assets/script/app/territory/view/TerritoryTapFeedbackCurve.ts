
import { easing } from 'cc';

export const TERRITORY_TAP_PRESS_SECONDS = 0.18;
export const TERRITORY_TAP_PRESS_DOWN = 0.94;
export const TERRITORY_TAP_PRESS_UP = 1.02;

export const TERRITORY_TAP_RING_SECONDS = 0.3;

export const TERRITORY_TAP_GLOW_FROM = 10;
export const TERRITORY_TAP_GLOW_TO = 62;

export const TERRITORY_TAP_RING_FROM = 0.4;
export const TERRITORY_TAP_RING_TO = 1.4;
export const TERRITORY_TAP_RING_RADIUS = 26;

const GLOW_BAND_COUNT = 10;
const GLOW_PEAK_ALPHA = 0.85;
const GLOW_FALLOFF = 1.35;

export function territoryTapPressScale(elapsed: number): number | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_PRESS_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_PRESS_SECONDS;
    if (p < 0.35) return 1 + (TERRITORY_TAP_PRESS_DOWN - 1) * easing.cubicOut(p / 0.35);
    if (p < 0.7) {
        return TERRITORY_TAP_PRESS_DOWN
            + (TERRITORY_TAP_PRESS_UP - TERRITORY_TAP_PRESS_DOWN) * easing.cubicOut((p - 0.35) / 0.35);
    }
    return TERRITORY_TAP_PRESS_UP + (1 - TERRITORY_TAP_PRESS_UP) * easing.cubicOut((p - 0.7) / 0.3);
}

export interface ITerritoryTapGlowFx {
    radius: number;
    alpha: number;
}

export interface ITerritoryTapGlowBand {
    readonly radius: number;
    readonly alpha: number;
}

export function territoryTapGlowBands(): readonly ITerritoryTapGlowBand[] {
    const bands: ITerritoryTapGlowBand[] = [];
    let innerCoverage = 0;
    for (let index = 0; index < GLOW_BAND_COUNT; index += 1) {
        const radius = TERRITORY_TAP_GLOW_TO * (GLOW_BAND_COUNT - index) / GLOW_BAND_COUNT;
        const middle = (GLOW_BAND_COUNT - index - 0.5) / GLOW_BAND_COUNT;
        const target = GLOW_PEAK_ALPHA * Math.pow(1 - middle, GLOW_FALLOFF);
        const alpha = index === 0 ? target : (target - innerCoverage) / (1 - innerCoverage);
        bands.push({
            radius,
            alpha: Math.max(0, Math.min(1, alpha)),
        });
        innerCoverage = target;
    }
    return Object.freeze(bands);
}

export function territoryTapGlowFx(
    elapsed: number,
    out: ITerritoryTapGlowFx = { radius: 0, alpha: 0 },
): ITerritoryTapGlowFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_RING_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_RING_SECONDS;
    out.radius = TERRITORY_TAP_GLOW_FROM + (TERRITORY_TAP_GLOW_TO - TERRITORY_TAP_GLOW_FROM) * easing.cubicOut(p);
    out.alpha = 1 - p * p;
    return out;
}

export interface ITerritoryTapRingFx {
    scale: number;
    alpha: number;
}

export function territoryTapRingFx(
    elapsed: number,
    out: ITerritoryTapRingFx = { scale: 0, alpha: 0 },
): ITerritoryTapRingFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_RING_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_RING_SECONDS;
    out.scale = TERRITORY_TAP_RING_FROM + (TERRITORY_TAP_RING_TO - TERRITORY_TAP_RING_FROM) * easing.cubicOut(p);
    out.alpha = 1 - p;
    return out;
}
