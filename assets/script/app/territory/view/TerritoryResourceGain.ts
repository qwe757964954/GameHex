import { easing } from 'cc';
import { TERRITORY_SILVER_RES_ID, TERRITORY_STAMINA_RES_ID } from '../model/TerritoryIdleReward';
import { clamp01 } from '../../../core/math/Scalar';

export const TERRITORY_WALLET_RES_IDS: readonly number[] = Object.freeze([
    TERRITORY_SILVER_RES_ID,
    TERRITORY_STAMINA_RES_ID,
]);

export { TERRITORY_SILVER_RES_ID, TERRITORY_STAMINA_RES_ID };

export interface ITerritoryRewardEntry {
    readonly resId: number;
    readonly amount: number;
}

export interface ITerritoryRewardSplit<T> {
    readonly gains: readonly T[];
    readonly popup: readonly T[];
}

export function isTerritoryWalletResId(resId: unknown): boolean {
    const id = Number(resId);
    if (!Number.isFinite(id)) return false;
    return TERRITORY_WALLET_RES_IDS.includes(id);
}

export const TERRITORY_WALLET_RES_KEY: Readonly<Record<number, string>> = Object.freeze({
    [TERRITORY_SILVER_RES_ID]: 'gold',
    [TERRITORY_STAMINA_RES_ID]: 'end',
});

export function territoryWalletResKeyOf(resId: unknown): string | null {
    const id = Number(resId);
    if (!Number.isFinite(id)) return null;
    return TERRITORY_WALLET_RES_KEY[id] ?? null;
}

export function splitTerritoryRewards<T extends ITerritoryRewardEntry>(
    rewards: readonly T[],
): ITerritoryRewardSplit<T> {
    const gains: T[] = [];
    const popup: T[] = [];
    for (const reward of rewards ?? []) {
        if (reward && isTerritoryWalletResId(reward.resId)) gains.push(reward);
        else popup.push(reward);
    }
    return { gains, popup };
}


export const TERRITORY_GAIN_SECONDS = 1.15;
export const TERRITORY_GAIN_RISE_PX = 96;
export const TERRITORY_GAIN_ENTRANCE_RATIO = 0.32;
export const TERRITORY_GAIN_POP_SCALE = 1.18;
export const TERRITORY_GAIN_FROM_SCALE = 0.6;
export const TERRITORY_GAIN_STACK_GAP_PX = 40;
export const TERRITORY_GAIN_START_LIFT_PX = 40;

export const TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX = 30;

export const TERRITORY_GAIN_READOUT_LIFT_PX =
    TERRITORY_GAIN_START_LIFT_PX + TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX;

export const TERRITORY_GAIN_ICON_TEXT_GAP_PX = 6;

export interface ITerritoryGainContentX {
    readonly iconX: number;
    readonly textX: number;
}

export function territoryGainContentX(
    iconWidth: number,
    textWidth: number,
    iconAnchorX = 0.5,
    textAnchorX = 0,
): ITerritoryGainContentX | null {
    if (!(Number.isFinite(iconWidth) && iconWidth > 0)) return null;
    if (!(Number.isFinite(textWidth) && textWidth > 0)) return null;
    const left = -(iconWidth + TERRITORY_GAIN_ICON_TEXT_GAP_PX + textWidth) / 2;
    return {
        iconX: left + iconWidth * iconAnchorX,
        textX: left + iconWidth + TERRITORY_GAIN_ICON_TEXT_GAP_PX + textWidth * textAnchorX,
    };
}

export interface ITerritoryGainFx {
    readonly offsetY: number;
    readonly scale: number;
    readonly opacity: number;
}

function easeOutCubicClamped(t: number): number {
    return easing.cubicOut(clamp01(t));
}

export function territoryGainFx(elapsed: number): ITerritoryGainFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GAIN_SECONDS) return null;
    const progress = elapsed / TERRITORY_GAIN_SECONDS;
    const offsetY = TERRITORY_GAIN_RISE_PX * easeOutCubicClamped(progress);
    if (progress < TERRITORY_GAIN_ENTRANCE_RATIO) {
        const entrance = easeOutCubicClamped(progress / TERRITORY_GAIN_ENTRANCE_RATIO);
        const scale = TERRITORY_GAIN_FROM_SCALE
            + (TERRITORY_GAIN_POP_SCALE - TERRITORY_GAIN_FROM_SCALE) * entrance;
        return { offsetY, scale, opacity: 1 };
    }
    const fade = (progress - TERRITORY_GAIN_ENTRANCE_RATIO) / (1 - TERRITORY_GAIN_ENTRANCE_RATIO);
    const scale = TERRITORY_GAIN_POP_SCALE
        + (1 - TERRITORY_GAIN_POP_SCALE) * easeOutCubicClamped(fade);
    return { offsetY, scale, opacity: 1 - easing.quadIn(fade) };
}


export const TERRITORY_GAIN_BURST_COUNT = 12;

export const TERRITORY_GAIN_BURST_COUNT_SPARSE = 5;
export const TERRITORY_GAIN_BURST_COUNT_MEDIUM = 9;
export const TERRITORY_GAIN_BURST_SPARSE_BELOW = 50;
export const TERRITORY_GAIN_BURST_DENSE_ABOVE = 200;

export function territoryBurstCountForTotal(total: number): number {
    if (!Number.isFinite(total) || total < TERRITORY_GAIN_BURST_SPARSE_BELOW) {
        return TERRITORY_GAIN_BURST_COUNT_SPARSE;
    }
    if (total <= TERRITORY_GAIN_BURST_DENSE_ABOVE) return TERRITORY_GAIN_BURST_COUNT_MEDIUM;
    return TERRITORY_GAIN_BURST_COUNT;
}

export const TERRITORY_GAIN_BURST_HALF_ANGLE_DEG = 26;

export const TERRITORY_GAIN_BURST_SPEED = 650;

export const TERRITORY_GAIN_BURST_SPEED_JITTER = 0.12;

export const TERRITORY_GAIN_BURST_GRAVITY = 1500;

export const TERRITORY_GAIN_BURST_STAGGER_SECONDS = 0.025;

export const TERRITORY_GAIN_BURST_LIFE_SECONDS = 1.1;

export const TERRITORY_GAIN_BURST_LIFE_JITTER = 0.15;

export const TERRITORY_GAIN_BURST_FADE_SECONDS = 0.25;

export const TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS = 0.12;

const TERRITORY_GAIN_BURST_BASE_SCALE = 1;
export const TERRITORY_GAIN_BURST_SCALE_JITTER = 0.2;

export const TERRITORY_GAIN_BURST_GROW_SECONDS = 0.18;

export const TERRITORY_GAIN_BURST_GROW_START_SCALE = 0.15;

export const TERRITORY_GAIN_BURST_SPIN_MIN_HZ = 0.6;
export const TERRITORY_GAIN_BURST_SPIN_MAX_HZ = 1.1;

export const TERRITORY_GAIN_BURST_TOTAL_SECONDS = (TERRITORY_GAIN_BURST_COUNT - 1) * TERRITORY_GAIN_BURST_STAGGER_SECONDS
    + TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER);

export function territoryBurstTotalSeconds(count: number = TERRITORY_GAIN_BURST_COUNT): number {
    const safe = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : TERRITORY_GAIN_BURST_COUNT;
    return (safe - 1) * TERRITORY_GAIN_BURST_STAGGER_SECONDS
        + TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER);
}

function burstNoise(seed: number, index: number, salt: number): number {
    let h = Math.imul(seed | 0, 0x27d4eb2d)
        ^ Math.imul(index + 1, 0x9e3779b1)
        ^ Math.imul(salt + 1, 0x85ebca6b);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 0x2545f491);
    h = (h ^ (h >>> 13)) | 0;
    return (h >>> 0) / 4294967296;
}

export interface ITerritoryBurstLaunch {
    readonly phi: number;
    readonly speed: number;
    readonly vx: number;
    readonly vy: number;
    readonly baseScale: number;
    readonly spinHz: number;
    readonly phase: number;
    readonly life: number;
}

export function territoryBurstLaunch(
    seed: number,
    index: number,
    count: number = TERRITORY_GAIN_BURST_COUNT,
): ITerritoryBurstLaunch | null {
    if (!Number.isInteger(index) || index < 0 || index >= count) return null;
    const halfAngle = (TERRITORY_GAIN_BURST_HALF_ANGLE_DEG * Math.PI) / 180;
    const phi = (burstNoise(seed, index, 0) * 2 - 1) * halfAngle;
    const speed = TERRITORY_GAIN_BURST_SPEED
        * (1 + (burstNoise(seed, index, 1) * 2 - 1) * TERRITORY_GAIN_BURST_SPEED_JITTER);
    return {
        phi,
        speed,
        vx: speed * Math.sin(phi),
        vy: speed * Math.cos(phi),
        baseScale: TERRITORY_GAIN_BURST_BASE_SCALE
            * (1 + (burstNoise(seed, index, 2) * 2 - 1) * TERRITORY_GAIN_BURST_SCALE_JITTER),
        spinHz: TERRITORY_GAIN_BURST_SPIN_MIN_HZ
            + burstNoise(seed, index, 3) * (TERRITORY_GAIN_BURST_SPIN_MAX_HZ - TERRITORY_GAIN_BURST_SPIN_MIN_HZ),
        phase: burstNoise(seed, index, 4) * Math.PI * 2,
        life: TERRITORY_GAIN_BURST_LIFE_SECONDS
            * (1 + (burstNoise(seed, index, 5) * 2 - 1) * TERRITORY_GAIN_BURST_LIFE_JITTER),
    };
}

export interface ITerritoryBurstParticle {
    readonly offsetX: number;
    readonly offsetY: number;
    readonly scale: number;
    readonly rotation: number;
    readonly opacity: number;
}

export function territoryBurstParticle(
    seed: number,
    index: number,
    elapsed: number,
    count: number = TERRITORY_GAIN_BURST_COUNT,
): ITerritoryBurstParticle | null {
    if (!Number.isFinite(elapsed) || elapsed < 0) return null;
    const launch = territoryBurstLaunch(seed, index, count);
    if (!launch) return null;

    const local = elapsed - index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;
    if (local < 0) return null;

    const gravity = TERRITORY_GAIN_BURST_GRAVITY;
    const surfaceTime = (2 * launch.vy) / gravity;
    const reachesSurface = surfaceTime < launch.life;
    const fadeStart = reachesSurface ? surfaceTime : launch.life - TERRITORY_GAIN_BURST_FADE_SECONDS;
    const endTime = reachesSurface ? surfaceTime + TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS : launch.life;
    if (local >= endTime) return null;

    const flightTime = Math.min(local, surfaceTime);
    const rawY = launch.vy * flightTime - 0.5 * gravity * flightTime * flightTime;
    const span = Math.max(1e-6, endTime - fadeStart);
    const opacity = local <= fadeStart ? 1 : 1 - (local - fadeStart) / span;
    const growProgress = Math.min(1, local / TERRITORY_GAIN_BURST_GROW_SECONDS);
    const growEased = easing.cubicOut(growProgress);
    const grow = TERRITORY_GAIN_BURST_GROW_START_SCALE
        + (1 - TERRITORY_GAIN_BURST_GROW_START_SCALE) * growEased;
    return {
        offsetX: launch.vx * flightTime,
        offsetY: Math.max(0, rawY),
        scale: launch.baseScale * grow,
        rotation: launch.spinHz * 360 * local + (launch.phase * 180) / Math.PI,
        opacity: Math.max(0, Math.min(1, opacity)),
    };
}
