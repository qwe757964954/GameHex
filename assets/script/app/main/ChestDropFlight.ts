import { easing } from 'cc';

import {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../core/hex/ShakePresentation';

export interface IChestDropPoint {
    readonly x: number;
    readonly y: number;
}

export interface IChestDropFrame {
    readonly x: number;
    readonly y: number;
    readonly progress: number;
    readonly scale: number;
    readonly opacity: number;
    readonly dirX: number;
    readonly dirY: number;
}

export interface IChestDropTrailQuad {
    readonly ax: number;
    readonly ay: number;
    readonly bx: number;
    readonly by: number;
    readonly cx: number;
    readonly cy: number;
    readonly dx: number;
    readonly dy: number;
    readonly alpha: number;
}

export const CHEST_DROP_FLIGHT_SECONDS = 0.9;

export const CHEST_DROP_ARC_RATIO = 0.55;

export const CHEST_DROP_CONTROL_X_RATIO = 0.3;

export const CHEST_DROP_ICON_SIZE = 64;

export const CHEST_DROP_TRAIL_SEGMENTS = 6;

export const CHEST_DROP_TRAIL_LENGTH = 78;

export const CHEST_DROP_TRAIL_GAP = 12;

export const CHEST_DROP_TRAIL_ROOT_HALF_WIDTH = 17;

export const CHEST_DROP_TRAIL_ALPHA = 0.8;

export const CHEST_DROP_HIT_SECONDS = SPAWN_SHAKE_TOTAL_SECONDS;

const CHEST_DROP_GROW_PORTION = 0.18;
const CHEST_DROP_ENTER_PORTION = 0.85;
const CHEST_DROP_ENTER_SHRINK = 0.72;

function clamp01Finite(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

function chestDropBezier(
    origin: IChestDropPoint,
    target: IChestDropPoint,
    k: number,
): { x: number; y: number; controlX: number; controlY: number } {
    const controlX = origin.x + (target.x - origin.x) * CHEST_DROP_CONTROL_X_RATIO;
    const controlY = origin.y + Math.abs(target.y - origin.y) * CHEST_DROP_ARC_RATIO;
    const inv = 1 - k;
    return {
        x: inv * inv * origin.x + 2 * inv * k * controlX + k * k * target.x,
        y: inv * inv * origin.y + 2 * inv * k * controlY + k * k * target.y,
        controlX,
        controlY,
    };
}

export function chestDropFlightFrame(
    elapsed: number,
    origin: IChestDropPoint,
    target: IChestDropPoint,
): IChestDropFrame | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= CHEST_DROP_FLIGHT_SECONDS) return null;
    if (!origin || !target || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)
        || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return null;

    const k = clamp01Finite(elapsed / CHEST_DROP_FLIGHT_SECONDS);
    const progress = easing.smooth(k);
    const bezier = chestDropBezier(origin, target, progress);
    const inv = 1 - progress;
    const vx = 2 * inv * (bezier.controlX - origin.x) + 2 * progress * (target.x - bezier.controlX);
    const vy = 2 * inv * (bezier.controlY - origin.y) + 2 * progress * (target.y - bezier.controlY);
    const length = Math.hypot(vx, vy);

    const enter = k > CHEST_DROP_ENTER_PORTION
        ? clamp01Finite((k - CHEST_DROP_ENTER_PORTION) / (1 - CHEST_DROP_ENTER_PORTION)) : 0;
    const scale = (0.62 + 0.53 * clamp01Finite(k / CHEST_DROP_GROW_PORTION))
        * (1 - CHEST_DROP_ENTER_SHRINK * enter);
    const opacity = 1 - enter;

    return {
        x: bezier.x,
        y: bezier.y,
        progress,
        scale,
        opacity,
        dirX: length > 1e-6 ? vx / length : 1,
        dirY: length > 1e-6 ? vy / length : 0,
    };
}

export function chestDropTrailQuads(frame: IChestDropFrame): IChestDropTrailQuad[] {
    const quads: IChestDropTrailQuad[] = [];
    if (!frame || frame.opacity <= 0) return quads;
    const normalX = -frame.dirY;
    const normalY = frame.dirX;
    const rootX = frame.x - frame.dirX * CHEST_DROP_TRAIL_GAP;
    const rootY = frame.y - frame.dirY * CHEST_DROP_TRAIL_GAP;

    for (let index = 0; index < CHEST_DROP_TRAIL_SEGMENTS; index += 1) {
        const t0 = index / CHEST_DROP_TRAIL_SEGMENTS;
        const t1 = (index + 1) / CHEST_DROP_TRAIL_SEGMENTS;
        const x0 = rootX - frame.dirX * CHEST_DROP_TRAIL_LENGTH * t0;
        const y0 = rootY - frame.dirY * CHEST_DROP_TRAIL_LENGTH * t0;
        const x1 = rootX - frame.dirX * CHEST_DROP_TRAIL_LENGTH * t1;
        const y1 = rootY - frame.dirY * CHEST_DROP_TRAIL_LENGTH * t1;
        const w0 = CHEST_DROP_TRAIL_ROOT_HALF_WIDTH * (1 - t0);
        const w1 = CHEST_DROP_TRAIL_ROOT_HALF_WIDTH * (1 - t1);
        quads.push({
            ax: x0 + normalX * w0,
            ay: y0 + normalY * w0,
            bx: x1 + normalX * w1,
            by: y1 + normalY * w1,
            cx: x1 - normalX * w1,
            cy: y1 - normalY * w1,
            dx: x0 - normalX * w0,
            dy: y0 - normalY * w0,
            alpha: CHEST_DROP_TRAIL_ALPHA * (1 - (t0 + t1) / 2) * frame.opacity,
        });
    }
    return quads;
}

export function chestDropHitScale(elapsed: number): { x: number; y: number } | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= CHEST_DROP_HIT_SECONDS) return null;
    return {
        x: spawnShakeScaleX(elapsed, BUILDING_SHAKE_STRETCH),
        y: spawnShakeScaleY(elapsed, BUILDING_SHAKE_STRETCH),
    };
}
