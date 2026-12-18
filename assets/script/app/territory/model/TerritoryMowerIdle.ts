
export const TERRITORY_IDLE_MOWER_BUILDING_IDS: readonly number[] = Object.freeze([69023]);

export function isTerritoryIdleMowerBuilding(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_IDLE_MOWER_BUILDING_IDS.includes(buildId);
}

export const TERRITORY_MOWER_IDLE_PLAY_SECONDS = 3;
export const TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS = 12;
export const TERRITORY_MOWER_IDLE_PERIOD_SECONDS = TERRITORY_MOWER_IDLE_PLAY_SECONDS + TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS;

export const TERRITORY_MOWER_RUMBLE_HZ = 9;
const TERRITORY_MOWER_RUMBLE_STRETCH = 0.06;
const TERRITORY_MOWER_RUMBLE_SETTLE_SECONDS = 0.8;
const TERRITORY_MOWER_RUMBLE_SUSTAIN = 0.45;

export const TERRITORY_MOWER_SMOKE_FPS = 10;
export const TERRITORY_MOWER_SMOKE_FRAME_COUNT = 8;

export function territoryMowerIdlePlayElapsed(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return -1;
    const phase = elapsed % TERRITORY_MOWER_IDLE_PERIOD_SECONDS;
    return phase < TERRITORY_MOWER_IDLE_PLAY_SECONDS ? phase : -1;
}

export function territoryMowerRumbleStretch(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    const settle = Math.min(1, elapsed / TERRITORY_MOWER_RUMBLE_SETTLE_SECONDS);
    const amplitude = TERRITORY_MOWER_RUMBLE_STRETCH
        * (TERRITORY_MOWER_RUMBLE_SUSTAIN + (1 - TERRITORY_MOWER_RUMBLE_SUSTAIN) * (1 - settle));
    return amplitude * Math.sin(elapsed * Math.PI * 2 * TERRITORY_MOWER_RUMBLE_HZ);
}

export function territoryMowerSmokeFrameIndex(elapsed: number, frameCount = TERRITORY_MOWER_SMOKE_FRAME_COUNT): number {
    const count = Math.floor(frameCount);
    if (!(count > 0)) return 0;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return Math.floor(elapsed * TERRITORY_MOWER_SMOKE_FPS) % count;
}
