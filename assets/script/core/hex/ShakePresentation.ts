export const SPAWN_SHAKE_STRETCH = 0.1;

export const BUILDING_SHAKE_STRETCH = 0.2;

export const SPAWN_SHAKE_PHASE_SECONDS = 0.12;

export const SPAWN_SHAKE_TOTAL_SECONDS = SPAWN_SHAKE_PHASE_SECONDS * 2;

export function spawnShakePulse(t: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    const k = t < 0 ? 0 : t > 1 ? 1 : t;
    return 1 + stretch * Math.sin(Math.PI * k);
}

export function spawnShakeScaleY(elapsedSeconds: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    return spawnShakePulse(elapsedSeconds / SPAWN_SHAKE_PHASE_SECONDS, stretch);
}

export function spawnShakeScaleX(elapsedSeconds: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    return spawnShakePulse(
        (elapsedSeconds - SPAWN_SHAKE_PHASE_SECONDS) / SPAWN_SHAKE_PHASE_SECONDS, stretch);
}
