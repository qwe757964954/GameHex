
export const TERRITORY_LOCK_SHAKE_SECONDS = 0.55;

export const TERRITORY_LOCK_SHAKE_HOPS = 3;

export const TERRITORY_LOCK_SHAKE_AMPLITUDE = 0.18;

export function territoryLockShakeScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_LOCK_SHAKE_SECONDS) return 1;
    const t = elapsed / TERRITORY_LOCK_SHAKE_SECONDS;
    const envelope = 1 - t;
    const wave = Math.sin(2 * Math.PI * TERRITORY_LOCK_SHAKE_HOPS * t);
    return 1 + TERRITORY_LOCK_SHAKE_AMPLITUDE * envelope * wave;
}

export function territoryLockShakeActive(elapsed: number): boolean {
    return Number.isFinite(elapsed) && elapsed >= 0 && elapsed < TERRITORY_LOCK_SHAKE_SECONDS;
}

export const TERRITORY_LOCK_SHAKE_PEAK = 1 + TERRITORY_LOCK_SHAKE_AMPLITUDE;
