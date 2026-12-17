import { easing } from 'cc';
import { hashNoise01 as burstNoise } from '../../../core/math/DeterministicNoise';
import { clamp01 } from '../../../core/math/Scalar';

export const ZC_NEUTRAL_BURST_COUNT = 12;

export const ZC_NEUTRAL_BURST_HALF_ANGLE_DEG = 26;

const ZC_NEUTRAL_BURST_SPEED = 650;

const ZC_NEUTRAL_BURST_SPEED_JITTER = 0.12;

export const ZC_NEUTRAL_BURST_GRAVITY = 1500;

const ZC_NEUTRAL_BURST_STAGGER_SECONDS = 0.025;

const ZC_NEUTRAL_BURST_LIFE_SECONDS = 1.1;

const ZC_NEUTRAL_BURST_LIFE_JITTER = 0.15;

const ZC_NEUTRAL_BURST_FADE_SECONDS = 0.25;

export const ZC_NEUTRAL_BURST_SURFACE_FADE_SECONDS = 0.12;

const ZC_NEUTRAL_BURST_BASE_SCALE = 1;
const ZC_NEUTRAL_BURST_SCALE_JITTER = 0.2;

const ZC_NEUTRAL_BURST_FLIP_MIN_HZ = 2;
const ZC_NEUTRAL_BURST_FLIP_MAX_HZ = 4;

const ZC_NEUTRAL_BURST_LABEL_LIFT_PX = 40;

const ZC_NEUTRAL_BURST_LABEL_RISE_PX = 96;

export const ZC_NEUTRAL_BURST_LABEL_SECONDS = 1.15;

const ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO = 0.32;
const ZC_NEUTRAL_BURST_LABEL_POP_SCALE = 1.18;
const ZC_NEUTRAL_BURST_LABEL_FROM_SCALE = 0.6;

export interface IZCNeutralBurstLaunch {

    readonly phi: number;

    readonly speed: number;

    readonly vx: number;

    readonly vy: number;

    readonly baseScale: number;

    readonly flipHz: number;

    readonly phase: number;

    readonly life: number;
}

export function zcNeutralBurstLaunch(
    seed: number,
    index: number,
    count: number = ZC_NEUTRAL_BURST_COUNT,
): IZCNeutralBurstLaunch | null {
    if (!Number.isInteger(index) || index < 0 || index >= count) return null;
    const halfAngle = (ZC_NEUTRAL_BURST_HALF_ANGLE_DEG * Math.PI) / 180;

    const phi = (burstNoise(seed, index, 0) * 2 - 1) * halfAngle;
    const speed = ZC_NEUTRAL_BURST_SPEED
        * (1 + (burstNoise(seed, index, 1) * 2 - 1) * ZC_NEUTRAL_BURST_SPEED_JITTER);
    return {
        phi,
        speed,
        vx: speed * Math.sin(phi),
        vy: speed * Math.cos(phi),
        baseScale: ZC_NEUTRAL_BURST_BASE_SCALE
            * (1 + (burstNoise(seed, index, 2) * 2 - 1) * ZC_NEUTRAL_BURST_SCALE_JITTER),
        flipHz: ZC_NEUTRAL_BURST_FLIP_MIN_HZ
            + burstNoise(seed, index, 3) * (ZC_NEUTRAL_BURST_FLIP_MAX_HZ - ZC_NEUTRAL_BURST_FLIP_MIN_HZ),
        phase: burstNoise(seed, index, 4) * Math.PI * 2,
        life: ZC_NEUTRAL_BURST_LIFE_SECONDS
            * (1 + (burstNoise(seed, index, 5) * 2 - 1) * ZC_NEUTRAL_BURST_LIFE_JITTER),
    };
}

export interface IZCNeutralBurstParticle {

    readonly offsetX: number;

    readonly offsetY: number;

    readonly scaleX: number;

    readonly scaleY: number;

    readonly opacity: number;
}

export function zcNeutralBurstParticle(
    seed: number,
    index: number,
    elapsed: number,
    count: number = ZC_NEUTRAL_BURST_COUNT,
): IZCNeutralBurstParticle | null {
    if (!Number.isFinite(elapsed) || elapsed < 0) return null;
    const launch = zcNeutralBurstLaunch(seed, index, count);
    if (!launch) return null;

    const local = elapsed - index * ZC_NEUTRAL_BURST_STAGGER_SECONDS;
    if (local < 0) return null;

    const gravity = ZC_NEUTRAL_BURST_GRAVITY;
    const surfaceTime = (2 * launch.vy) / gravity;
    const reachesSurface = surfaceTime < launch.life;
    const fadeStart = reachesSurface ? surfaceTime : launch.life - ZC_NEUTRAL_BURST_FADE_SECONDS;
    const endTime = reachesSurface ? surfaceTime + ZC_NEUTRAL_BURST_SURFACE_FADE_SECONDS : launch.life;
    if (local >= endTime) return null;

    const flightTime = Math.min(local, surfaceTime);
    const rawY = launch.vy * flightTime - 0.5 * gravity * flightTime * flightTime;
    const span = Math.max(1e-6, endTime - fadeStart);
    const opacity = local <= fadeStart ? 1 : 1 - (local - fadeStart) / span;

    const flip = launch.flipHz * Math.PI * 2 * local + launch.phase;
    return {
        offsetX: launch.vx * flightTime,
        offsetY: Math.max(0, rawY),
        scaleX: launch.baseScale,
        scaleY: launch.baseScale * Math.cos(flip),
        opacity: Math.max(0, Math.min(1, opacity)),
    };
}

export interface IZCNeutralBurstLabel {

    readonly offsetY: number;
    readonly scale: number;

    readonly opacity: number;
}

export function zcNeutralBurstLabelFrame(elapsed: number): IZCNeutralBurstLabel | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ZC_NEUTRAL_BURST_LABEL_SECONDS) return null;
    const progress = elapsed / ZC_NEUTRAL_BURST_LABEL_SECONDS;
    const offsetY = ZC_NEUTRAL_BURST_LABEL_RISE_PX * easing.cubicOut(clamp01(progress));
    if (progress < ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO) {
        const entrance = easing.cubicOut(clamp01(progress / ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO));
        const scale = ZC_NEUTRAL_BURST_LABEL_FROM_SCALE
            + (ZC_NEUTRAL_BURST_LABEL_POP_SCALE - ZC_NEUTRAL_BURST_LABEL_FROM_SCALE) * entrance;
        return { offsetY, scale, opacity: 1 };
    }
    const fade = (progress - ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO) / (1 - ZC_NEUTRAL_BURST_LABEL_ENTRANCE_RATIO);
    const scale = ZC_NEUTRAL_BURST_LABEL_POP_SCALE
        + (1 - ZC_NEUTRAL_BURST_LABEL_POP_SCALE) * easing.cubicOut(clamp01(fade));
    return { offsetY, scale, opacity: 1 - easing.quadIn(fade) };
}
