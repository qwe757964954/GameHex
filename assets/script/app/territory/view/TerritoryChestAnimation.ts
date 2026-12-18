
import { easing } from 'cc';
import { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
import { hashNoise01 as chestNoise } from '../../../core/math/DeterministicNoise';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

export const TERRITORY_CHEST_OPEN_FRAMES = 6;

export interface ITerritoryChestArtMetrics {
    readonly canvasWidth: number;
    readonly canvasHeight: number;
    readonly closedLeft: number;
    readonly closedBottom: number;
    readonly closedWidth: number;
    readonly closedHeight: number;
}

export const TERRITORY_CHEST_ART_METRICS: ITerritoryChestArtMetrics = Object.freeze({
    canvasWidth: 212,
    canvasHeight: 212,
    closedLeft: 42,
    closedBottom: 32,
    closedWidth: 130,
    closedHeight: 115,
});

export interface ITerritoryChestPlacement {
    readonly scale: number;
    readonly offsetX: number;
    readonly offsetY: number;
}

export function territoryChestPlacement(
    metrics: ITerritoryChestArtMetrics,
    targetWidth: number,
    canvasWidth: number,
    canvasHeight: number,
): ITerritoryChestPlacement {
    const closedWidth = metrics.closedWidth > 0 ? metrics.closedWidth : Math.max(1, canvasWidth);
    const scale = Number.isFinite(targetWidth) && targetWidth > 0 ? targetWidth / closedWidth : 1;
    const centeredX = canvasWidth / 2 - (metrics.closedLeft + closedWidth / 2);
    const centeredY = canvasHeight / 2 - (metrics.closedBottom + metrics.closedHeight / 2);
    return {
        scale,
        offsetX: Number.isFinite(centeredX) ? centeredX * scale : 0,
        offsetY: Number.isFinite(centeredY) ? centeredY * scale : 0,
    };
}

export interface ITerritoryChestSpec {
    readonly tier: TERRITORY_CHEST_TIER;
    readonly totalSeconds: number;

    readonly popStart: number;
    readonly popSeconds: number;
    readonly chargeStart: number;
    readonly chargeSeconds: number;
    readonly chargeFloatPx: number;
    readonly chargeSquashY: number;
    readonly lidStart: number;
    readonly lidSeconds: number;
    readonly openFrames: number;

    readonly rayStart: number;
    readonly raySeconds: number;
    readonly rayCount: number;

    readonly beamStart: number;
    readonly beamDownSeconds: number;
    readonly beamHoldSeconds: number;
    readonly beamFadeSeconds: number;
    readonly rainbowStart: number;
    readonly rainbowEnd: number;
    readonly rainbowSpinDegPerSecond: number;
    readonly cameraZoom: number;
    readonly cameraInStart: number;
    readonly cameraInSeconds: number;
    readonly cameraOutStart: number;
    readonly cameraOutSeconds: number;
    readonly vignetteAlpha: number;
    readonly vignetteSeconds: number;

    readonly fountainStart: number;
    readonly fountainSeconds: number;
    readonly fountainCount: number;
    readonly starStart: number;
    readonly starSeconds: number;
    readonly starCount: number;

    readonly flyStart: number;
    readonly flySeconds: number;
    readonly flyCount: number;

    readonly fadeOutSeconds: number;

    readonly settleSeconds: number;
}

export const TERRITORY_CHEST_SPECS: Readonly<Record<TERRITORY_CHEST_TIER, ITerritoryChestSpec>> = Object.freeze({
    [TERRITORY_CHEST_TIER.Weak]: {
        tier: TERRITORY_CHEST_TIER.Weak,
        totalSeconds: 2.26,
        popStart: 0,
        popSeconds: 0.25,
        chargeStart: 0.25,
        chargeSeconds: 0.10,
        chargeFloatPx: 0,
        chargeSquashY: 0.96,
        lidStart: 0.35,
        lidSeconds: 0.42,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.35,
        raySeconds: 0.55,
        rayCount: 10,
        beamStart: 0,
        beamDownSeconds: 0,
        beamHoldSeconds: 0,
        beamFadeSeconds: 0,
        rainbowStart: 0,
        rainbowEnd: 0,
        rainbowSpinDegPerSecond: 0,
        cameraZoom: 2.3,
        cameraInStart: 0.35,
        cameraInSeconds: 0.42,
        cameraOutStart: 1.94,
        cameraOutSeconds: 0.32,
        vignetteAlpha: 0,
        vignetteSeconds: 0,
        fountainStart: 0,
        fountainSeconds: 0,
        fountainCount: 0,
        starStart: 0,
        starSeconds: 0,
        starCount: 0,
        flyStart: 0.80,
        flySeconds: 0.80,
        flyCount: 4,
        fadeOutSeconds: 0.32,
        settleSeconds: 0.16,
    },
    [TERRITORY_CHEST_TIER.Medium]: {
        tier: TERRITORY_CHEST_TIER.Medium,
        totalSeconds: 2.38,
        popStart: 0,
        popSeconds: 0.25,
        chargeStart: 0.25,
        chargeSeconds: 0.20,
        chargeFloatPx: 8,
        chargeSquashY: 1,
        lidStart: 0.45,
        lidSeconds: 0.42,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.45,
        raySeconds: 0.45,
        rayCount: 12,
        beamStart: 0.45,
        beamDownSeconds: 0.20,
        beamHoldSeconds: 0.50,
        beamFadeSeconds: 0.15,
        rainbowStart: 0,
        rainbowEnd: 0,
        rainbowSpinDegPerSecond: 0,
        cameraZoom: 2.3,
        cameraInStart: 0.45,
        cameraInSeconds: 0.42,
        cameraOutStart: 2.08,
        cameraOutSeconds: 0.30,
        vignetteAlpha: 0,
        vignetteSeconds: 0,
        fountainStart: 0.45,
        fountainSeconds: 1.30,
        fountainCount: 30,
        starStart: 0.45,
        starSeconds: 1.40,
        starCount: 40,
        flyStart: 1.05,
        flySeconds: 0.55,
        flyCount: 6,
        fadeOutSeconds: 0.30,
        settleSeconds: 0.18,
    },
    [TERRITORY_CHEST_TIER.Strong]: {
        tier: TERRITORY_CHEST_TIER.Strong,
        totalSeconds: 3.23,
        popStart: 0.30,
        popSeconds: 0.20,
        chargeStart: 0.50,
        chargeSeconds: 0.20,
        chargeFloatPx: 6,
        chargeSquashY: 1,
        lidStart: 0.70,
        lidSeconds: 0.48,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.70,
        raySeconds: 0.50,
        rayCount: 16,
        beamStart: 0,
        beamDownSeconds: 0,
        beamHoldSeconds: 0,
        beamFadeSeconds: 0,
        rainbowStart: 1.18,
        rainbowEnd: 2.89,
        rainbowSpinDegPerSecond: 30,
        cameraZoom: 2.3,
        cameraInStart: 0,
        cameraInSeconds: 0.30,
        cameraOutStart: 2.89,
        cameraOutSeconds: 0.34,
        vignetteAlpha: 0.55,
        vignetteSeconds: 0.25,
        fountainStart: 0.70,
        fountainSeconds: 1.50,
        fountainCount: 34,
        starStart: 0.70,
        starSeconds: 1.50,
        starCount: 48,
        flyStart: 1.35,
        flySeconds: 0.90,
        flyCount: 8,
        fadeOutSeconds: 0.34,
        settleSeconds: 0.22,
    },
});


export const TERRITORY_CHEST_FLY_STAGGER = 0.06;

export const TERRITORY_CHEST_FLY_SPREAD = 0.42;

export function territoryChestFlyStagger(flyCount: number): number {
    if (!(flyCount > 1)) return 0;
    return Math.min(TERRITORY_CHEST_FLY_STAGGER, TERRITORY_CHEST_FLY_SPREAD / (flyCount - 1));
}

export function territoryChestFlyCount(totalAmount: number): number {
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) return 0;
    if (totalAmount <= 50) return 5;
    if (totalAmount <= 500) return 15;
    return 30;
}

export const TERRITORY_CHEST_CAMERA_ZOOM_WEAK = 1.08;
export const TERRITORY_CHEST_CAMERA_ZOOM_MEDIUM = 1.35;
export const TERRITORY_CHEST_CAMERA_ZOOM_STRONG = 2.3;

export function territoryChestCameraZoomOf(totalAmount: number): number {
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) return TERRITORY_CHEST_CAMERA_ZOOM_WEAK;
    if (totalAmount <= 50) return TERRITORY_CHEST_CAMERA_ZOOM_WEAK;
    if (totalAmount <= 500) return TERRITORY_CHEST_CAMERA_ZOOM_MEDIUM;
    return TERRITORY_CHEST_CAMERA_ZOOM_STRONG;
}

export function territoryChestLastRewardAt(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(flyCount > 0) || !(spec.flySeconds > 0)) {
        return Math.max(0, spec.totalSeconds - spec.fadeOutSeconds - spec.settleSeconds);
    }
    return spec.flyStart + territoryChestFlyStagger(flyCount) * (flyCount - 1) + spec.flySeconds;
}

export function territoryChestFadeStart(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(spec.fadeOutSeconds > 0)) return spec.totalSeconds;
    const want = territoryChestLastRewardAt(spec, flyCount) + Math.max(0, spec.settleSeconds);
    const cap = spec.totalSeconds - spec.fadeOutSeconds;
    const start = flyCount > spec.flyCount ? want : Math.min(want, cap);
    return Number.isFinite(start) ? Math.max(0, start) : 0;
}

export function territoryChestEndSeconds(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(spec.fadeOutSeconds > 0)) return spec.totalSeconds;
    const end = territoryChestFadeStart(spec, flyCount) + spec.fadeOutSeconds;
    if (!Number.isFinite(end)) return spec.totalSeconds;
    return flyCount > spec.flyCount ? end : Math.min(spec.totalSeconds, end);
}


const PHASE_EPSILON = 1e-9;

function phase(t: number, start: number, seconds: number): number | null {
    if (!(seconds > 0)) return null;
    if (t < start) return null;
    const local = (t - start) / seconds;
    if (local >= 1 - PHASE_EPSILON) return 1;
    return local < 0 ? 0 : local;
}

function springPop(p: number, overshoot: number): number {
    const x = clamp01(p);
    const rise = 0.65;
    if (x < rise) return overshoot * easing.cubicOut(x / rise);
    return overshoot + (1 - overshoot) * easing.cubicOut((x - rise) / (1 - rise));
}


export interface ITerritoryChestBodyFx {
    readonly scale: number;
    readonly scaleY: number;
    readonly offsetY: number;
    readonly visible: boolean;
}

export const TERRITORY_CHEST_POP_OVERSHOOT = 1.15;

export function territoryChestBodyFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestBodyFx {
    if (!Number.isFinite(t) || t < spec.popStart) {
        return { scale: 0, scaleY: 1, offsetY: 0, visible: false };
    }
    const pop = phase(t, spec.popStart, spec.popSeconds);
    const popScale = pop === null ? 0 : springPop(pop, TERRITORY_CHEST_POP_OVERSHOOT);
    let scaleY = 1;
    let offsetY = 0;
    const charge = phase(t, spec.chargeStart, spec.chargeSeconds);
    if (charge !== null && charge < 1) {
        const swing = easing.sineOut(2 * charge);
        offsetY = spec.chargeFloatPx * swing;
        scaleY = 1 + (spec.chargeSquashY - 1) * swing;
    }
    return { scale: Math.max(0, popScale), scaleY, offsetY, visible: true };
}

export function territoryChestOpenFrame(spec: ITerritoryChestSpec, t: number): number {
    const total = Math.max(1, Math.floor(spec.openFrames) || 1);
    if (!Number.isFinite(t) || t < spec.lidStart) return 0;
    const p = phase(t, spec.lidStart, spec.lidSeconds);
    if (p === null) return 0;
    const index = Math.floor(p * total);
    return index < 0 ? 0 : index > total - 1 ? total - 1 : index;
}

export function territoryChestTailFade(spec: ITerritoryChestSpec, t: number): number {
    const seconds = spec.fadeOutSeconds;
    if (!(seconds > 0)) return 1;
    if (!Number.isFinite(t)) return 0;
    const start = territoryChestFadeStart(spec);
    const end = start + seconds;
    if (t <= start) return 1;
    if (t >= end) return 0;
    const p = (t - start) / seconds;
    return 1 - easing.cubicIn(p);
}



export interface ITerritoryChestRayFx {
    readonly scale: number;
    readonly alpha: number;
}

export function territoryChestRayFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestRayFx | null {
    const local = phase(t, spec.rayStart, spec.raySeconds);
    if (local === null) return null;
    const eased = easing.cubicOut(local);
    return { scale: 0.5 + 0.9 * eased, alpha: 0.9 * (1 - eased) };
}

export function territoryChestBeamAlpha(spec: ITerritoryChestSpec, t: number): number | null {
    if (!(spec.beamDownSeconds > 0)) return null;
    if (t < spec.beamStart) return 0;
    const down = phase(t, spec.beamStart, spec.beamDownSeconds);
    const holdStart = spec.beamStart + spec.beamDownSeconds;
    if (down !== null && down < 1) return 0.9 * easing.quadIn(down);
    const holdEnd = holdStart + spec.beamHoldSeconds;
    if (t < holdEnd) {
        const breathe = easing.sineOut(4 * (t - holdStart) / 0.25);
        return Math.min(1, 0.9 * (1 + 0.15 * breathe));
    }
    const fade = phase(t, holdEnd, spec.beamFadeSeconds);
    if (fade === null) return 0;
    return 0.9 * (1 - easing.cubicOut(fade));
}

export interface ITerritoryChestRainbowFx {
    readonly alpha: number;
    readonly spinDeg: number;
}

export function territoryChestRainbowFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestRainbowFx | null {
    if (!(spec.rainbowEnd > spec.rainbowStart)) return null;
    if (t < spec.rainbowStart || t > spec.rainbowEnd + 0.3) return null;
    const fadeIn = phase(t, spec.rainbowStart, 0.15) ?? 0;
    const fadeOut = phase(t, spec.rainbowEnd, 0.30);
    const alpha = fadeIn < 1 ? fadeIn : fadeOut === null ? 1 : 1 - fadeOut;
    return {
        alpha: Math.max(0, Math.min(1, alpha)),
        spinDeg: (t - spec.rainbowStart) * spec.rainbowSpinDegPerSecond,
    };
}


export interface ITerritoryChestCameraFx {
    readonly scale: number;
    readonly vignette: number;
    readonly focus: number;
}

export function territoryChestCameraFx(
    spec: ITerritoryChestSpec,
    t: number,
    cameraZoom = spec.cameraZoom,
): ITerritoryChestCameraFx {
    const zoom = Number.isFinite(cameraZoom) && cameraZoom > 0 ? cameraZoom : spec.cameraZoom;
    const idle: ITerritoryChestCameraFx = { scale: 1, vignette: 0, focus: 0 };
    if (zoom === 1 && spec.vignetteAlpha === 0) return idle;
    if (!Number.isFinite(t) || t < 0) return idle;

    let scale = 1;
    if (zoom !== 1 && spec.cameraInSeconds > 0) {
        const zoomIn = phase(t, spec.cameraInStart, spec.cameraInSeconds);
        if (zoomIn !== null && t < spec.cameraOutStart) {
            scale = 1 + (zoom - 1) * easing.cubicOut(zoomIn);
        } else {
            const zoomOut = phase(t, spec.cameraOutStart, spec.cameraOutSeconds);
            scale = zoomOut === null
                ? 1
                : zoom + (1 - zoom) * easing.quadIn(zoomOut);
        }
    }

    const span = zoom - 1;
    const focus = span > 1e-6 ? clamp01((scale - 1) / span) : 0;

    let vignette = 0;
    if (spec.vignetteAlpha > 0) {
        const fadeIn = phase(t, spec.cameraInStart, spec.vignetteSeconds) ?? 0;
        const fadeOut = phase(t, spec.cameraOutStart, spec.vignetteSeconds);
        vignette = fadeOut === null
            ? spec.vignetteAlpha * (fadeIn < 1 ? fadeIn : 1)
            : spec.vignetteAlpha * (1 - fadeOut);
    }
    return { scale, vignette: Math.max(0, Math.min(1, vignette)), focus };
}



const TERRITORY_CHEST_FOUNTAIN_GRAVITY = 1400;
const TERRITORY_CHEST_FOUNTAIN_SPEED_MIN = 600;
const TERRITORY_CHEST_FOUNTAIN_SPEED_MAX = 900;

const TERRITORY_CHEST_STAR_SPEED_MIN = 200;
const TERRITORY_CHEST_STAR_SPEED_MAX = 500;
const TERRITORY_CHEST_STAR_LIFE_MIN = 1.5;
const TERRITORY_CHEST_STAR_LIFE_MAX = 2.5;

export interface ITerritoryChestParticle {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly rotationDeg: number;
    readonly opacity: number;
}

export function territoryChestFountainFx(
    spec: ITerritoryChestSpec,
    seed: number,
    index: number,
    t: number,
): ITerritoryChestParticle | null {
    if (!(spec.fountainCount > 0) || !(spec.fountainSeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= spec.fountainCount) return null;
    if (!Number.isFinite(t) || t < 0) return null;
    const launchAt = spec.fountainStart + (index % 4) * 0.08 + index * (spec.fountainSeconds * 0.35 / spec.fountainCount);
    const local = t - launchAt;
    if (local < 0) return null;

    const spread = chestNoise(seed, index, 0);
    const angle = ((60 + spread * 40) * Math.PI) / 180;
    const speed = TERRITORY_CHEST_FOUNTAIN_SPEED_MIN
        + chestNoise(seed, index, 1) * (TERRITORY_CHEST_FOUNTAIN_SPEED_MAX - TERRITORY_CHEST_FOUNTAIN_SPEED_MIN);
    const vx = Math.cos(angle) * speed * (chestNoise(seed, index, 2) < 0.5 ? -1 : 1);
    const vy = Math.sin(angle) * speed;
    const gravity = TERRITORY_CHEST_FOUNTAIN_GRAVITY;
    const surface = (2 * vy) / gravity;
    const life = Math.min(spec.fountainSeconds, surface + 0.25);
    if (local >= life) return null;

    const flight = Math.min(local, surface);
    const y = vy * flight - 0.5 * gravity * flight * flight;
    const fadeSpan = 0.25;
    const opacity = local > life - fadeSpan ? Math.max(0, 1 - (local - (life - fadeSpan)) / fadeSpan) : 1;
    return {
        x: vx * flight,
        y: Math.max(0, y),
        scale: 0.85 + chestNoise(seed, index, 3) * 0.4,
        rotationDeg: local * (540 + chestNoise(seed, index, 4) * 360),
        opacity,
    };
}

export function territoryChestStarFx(
    spec: ITerritoryChestSpec,
    seed: number,
    index: number,
    t: number,
): ITerritoryChestParticle | null {
    if (!(spec.starCount > 0) || !(spec.starSeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= spec.starCount) return null;
    if (!Number.isFinite(t) || t < 0) return null;
    const launchAt = spec.starStart + chestNoise(seed, index, 5) * 0.15;
    const life = TERRITORY_CHEST_STAR_LIFE_MIN
        + chestNoise(seed, index, 6) * (TERRITORY_CHEST_STAR_LIFE_MAX - TERRITORY_CHEST_STAR_LIFE_MIN);
    const local = t - launchAt;
    if (local < 0 || local >= life) return null;

    const theta = chestNoise(seed, index, 7) * Math.PI * 2;
    const speed = TERRITORY_CHEST_STAR_SPEED_MIN
        + chestNoise(seed, index, 8) * (TERRITORY_CHEST_STAR_SPEED_MAX - TERRITORY_CHEST_STAR_SPEED_MIN);
    const distance = speed * easing.linear(local);
    const fadeStart = life - 0.6;
    return {
        x: Math.cos(theta) * distance,
        y: Math.sin(theta) * distance,
        scale: 0.6 + chestNoise(seed, index, 9) * 0.8,
        rotationDeg: local * (180 + chestNoise(seed, index, 10) * 360),
        opacity: local > fadeStart ? Math.max(0, 1 - (local - fadeStart) / 0.6) : 1,
    };
}


export interface ITerritoryChestFlyFx {
    readonly progress: number;
    readonly scale: number;
    readonly opacity: number;
    readonly arcRatio: number;
}

const TERRITORY_CHEST_FLY_ARC_RATIO = 0.55;

export function territoryChestFlyFx(
    spec: ITerritoryChestSpec,
    index: number,
    t: number,
    flyCount = spec.flyCount,
): ITerritoryChestFlyFx | null {
    if (!(flyCount > 0) || !(spec.flySeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= flyCount) return null;
    const local = t - (spec.flyStart + index * territoryChestFlyStagger(flyCount));
    const progress = local / spec.flySeconds;
    if (local < 0 || progress >= 1 - PHASE_EPSILON) return null;
    const scale = progress < 0.88 ? 1 : 1 + (0.3 - 1) * easing.cubicOut((progress - 0.88) / 0.12);
    return {
        progress: easing.cubicOut(progress),
        scale,
        opacity: progress < 0.92 ? 1 : Math.max(0, 1 - (progress - 0.92) / 0.08),
        arcRatio: TERRITORY_CHEST_FLY_ARC_RATIO,
    };
}

export function territoryChestFlyArriveAt(
    spec: ITerritoryChestSpec,
    index: number,
    flyCount = spec.flyCount,
): number {
    if (!Number.isInteger(index) || index < 0) return Number.POSITIVE_INFINITY;
    return spec.flyStart + index * territoryChestFlyStagger(flyCount) + spec.flySeconds;
}
