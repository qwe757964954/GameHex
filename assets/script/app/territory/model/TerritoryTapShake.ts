
export const TERRITORY_TAP_SHAKE_SECONDS = 0.3;

export const TERRITORY_TAP_SHAKE_AMPLITUDE_PX = 4;

const TERRITORY_TAP_SHAKE_HALF_CYCLES = 5;

export function territoryTapShakeOffsetX(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= TERRITORY_TAP_SHAKE_SECONDS) return 0;
    const t = elapsed / TERRITORY_TAP_SHAKE_SECONDS;
    return TERRITORY_TAP_SHAKE_AMPLITUDE_PX * Math.sin(Math.PI * TERRITORY_TAP_SHAKE_HALF_CYCLES * t) * (1 - t);
}
