import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';
import { territoryNodeMutedCells } from './TerritoryNodeUI';
export const TERRITORY_CONDITION_BUBBLE_CHECK_PATH = 'image/territory/icon_gou/spriteFrame';

export const TERRITORY_CONDITION_BUBBLE_WIDTH = 77;
export const TERRITORY_CONDITION_BUBBLE_HEIGHT = 87;

export const TERRITORY_CONDITION_BUBBLE_ICON_SIZE = 30;
export const TERRITORY_MODEL_BUBBLE_ANCHOR = 'bubbleAnchor';

export const TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX = 2;

export function territoryConditionBubbleLiftOf(modelTop: number | null | undefined): number {
    const top = Number.isFinite(modelTop as number) ? Math.max(0, modelTop as number) : 0;
    return top + TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX + TERRITORY_CONDITION_BUBBLE_HEIGHT / 2;
}

export interface ITerritoryConditionBubble {
    readonly cellId: number;
    readonly opened: number;
    readonly required: number;
    readonly remaining: number;
    readonly done: boolean;
    readonly value: number;
}

export function territoryConditionBubbleRemaining(opened: number, required: number): number {
    const openedCount = Math.max(0, Math.floor(Number(opened) || 0));
    const requiredCount = Math.max(0, Math.floor(Number(required) || 0));
    return Math.max(0, requiredCount - openedCount);
}

export function buildTerritoryConditionBubbles(
    map: Pick<TerritoryMapConfig, 'sites'> | null | undefined,
    progress: Pick<TerritoryProgress, 'isCellUnlocked' | 'isOwned'> | null | undefined,
    openedCellCount: number,
    revealedCells?: readonly number[] | null,
): ITerritoryConditionBubble[] {
    if (!map || !progress) return [];
    const opened = Math.max(0, Math.floor(Number(openedCellCount) || 0));
    const muted = territoryNodeMutedCells(map.sites);
    const out: ITerritoryConditionBubble[] = [];
    for (const site of map.sites) {
        const required = site.unlock.requiredOpenedCellCount;
        if (required === undefined || required <= 0) continue;
        if (muted.has(site.cellId)) continue;
        if (progress.isCellUnlocked(site.cellId) || progress.isOwned(site.cellId)) continue;
        if (revealedCells && !revealedCells.includes(site.cellId)) continue;
        const remaining = territoryConditionBubbleRemaining(opened, required);
        out.push(Object.freeze({
            cellId: site.cellId,
            opened,
            required,
            remaining,
            done: opened >= required,
            value: remaining,
        }));
    }
    out.sort((a, b) => a.cellId - b.cellId);
    return out;
}


export const TERRITORY_RESCUE_BUBBLE_SECONDS = 3;

export const TERRITORY_CONDITION_BUBBLE_SECONDS = 12;

export interface ITerritoryBubbleAlternation {
    readonly rescueSeconds: number;
    readonly conditionSeconds: number;
}

export const TERRITORY_BUBBLE_ALTERNATION_FALLBACK: ITerritoryBubbleAlternation = Object.freeze({
    rescueSeconds: TERRITORY_RESCUE_BUBBLE_SECONDS,
    conditionSeconds: TERRITORY_CONDITION_BUBBLE_SECONDS,
});

export function territoryBubbleAlternationOf(
    rescueSeconds: unknown,
    conditionSeconds: unknown,
): ITerritoryBubbleAlternation {
    const rescue = Number(rescueSeconds);
    const condition = Number(conditionSeconds);
    return Object.freeze({
        rescueSeconds: Number.isFinite(rescue) && rescue > 0 ? rescue : TERRITORY_RESCUE_BUBBLE_SECONDS,
        conditionSeconds: Number.isFinite(condition) && condition > 0 ? condition : TERRITORY_CONDITION_BUBBLE_SECONDS,
    });
}

export function territoryBubbleShowsRescue(elapsed: number, alternation: ITerritoryBubbleAlternation): boolean {
    const rescueSeconds = alternation.rescueSeconds > 0 ? alternation.rescueSeconds : TERRITORY_RESCUE_BUBBLE_SECONDS;
    const conditionSeconds = alternation.conditionSeconds > 0
        ? alternation.conditionSeconds : TERRITORY_CONDITION_BUBBLE_SECONDS;
    const cycle = rescueSeconds + conditionSeconds;
    const time = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    return time % cycle < rescueSeconds;
}



export const TERRITORY_CONDITION_FLIGHT_ICON_SIZE = 24;

export const TERRITORY_CONDITION_FLIGHT_SPEED_PX = 100;

export const TERRITORY_CONDITION_FLIGHT_SECONDS = 0.36;

export const TERRITORY_CONDITION_FLIGHT_MIN_SECONDS = 0.16;
export const TERRITORY_CONDITION_FLIGHT_MAX_SECONDS = 1.6;

export const TERRITORY_CONDITION_FLIGHT_ARC_RATIO = 0.5;

export const TERRITORY_CONDITION_TRAIL_SEGMENTS = 3;

const TERRITORY_CONDITION_TRAIL_SPAN = 0.16;

export const TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH = 7;

export const TERRITORY_CONDITION_TRAIL_GAP_PX = 8;

export const TERRITORY_CONDITION_TRAIL_ALPHA = 0.9;

export const TERRITORY_CONDITION_HIT_SECONDS = 0.24;

export const TERRITORY_CONDITION_HIT_AMPLITUDE_PX = 3.5;

export const TERRITORY_CONDITION_TICK_SECONDS = 0.26;

export const TERRITORY_CONDITION_TICK_POP_SCALE = 0.22;

export const TERRITORY_UNLOCK_FLIGHT_WINDOW_MS = 800;

export interface ITerritoryConditionFlightFrame {
    readonly progress: number;
    readonly arcRatio: number;
    readonly scale: number;
    readonly opacity: number;
}

export interface ITerritoryConditionFlightFxSink {
    progress: number;
    arcRatio: number;
    scale: number;
    opacity: number;
}

export function writeTerritoryConditionFlightFx(
    elapsed: number,
    out: ITerritoryConditionFlightFxSink,
    seconds: number = TERRITORY_CONDITION_FLIGHT_SECONDS,
): boolean {
    const total = Number.isFinite(seconds) && seconds > 0 ? seconds : TERRITORY_CONDITION_FLIGHT_SECONDS;
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= total) return false;
    const k = elapsed / total;
    out.progress = 1 - (1 - k) * (1 - k);
    out.arcRatio = TERRITORY_CONDITION_FLIGHT_ARC_RATIO * (1 - k * 0.3);
    out.scale = 0.62 + 0.38 * Math.min(1, k / 0.16);
    out.opacity = k > 0.86 ? Math.max(0, (1 - k) / 0.14) : 1;
    return true;
}

export function territoryConditionFlightFx(elapsed: number): ITerritoryConditionFlightFrame | null {
    const frame: ITerritoryConditionFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    return writeTerritoryConditionFlightFx(elapsed, frame) ? frame : null;
}

export function territoryConditionTickValue(from: number, to: number, elapsed: number): number {
    const start = Math.max(0, Math.round(Number(from) || 0));
    const end = Math.max(0, Math.round(Number(to) || 0));
    if (!Number.isFinite(elapsed) || elapsed <= 0) return start;
    if (elapsed >= TERRITORY_CONDITION_TICK_SECONDS) return end;
    const k = elapsed / TERRITORY_CONDITION_TICK_SECONDS;
    const eased = 1 - (1 - k) * (1 - k);
    return Math.round(start + (end - start) * eased);
}

export function territoryConditionTickScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= TERRITORY_CONDITION_TICK_SECONDS) return 1;
    const k = elapsed / TERRITORY_CONDITION_TICK_SECONDS;
    return 1 + TERRITORY_CONDITION_TICK_POP_SCALE * Math.sin(Math.PI * k);
}

export function territoryConditionFlightSecondsOf(distance: number): number {
    const length = Number.isFinite(distance) ? Math.abs(distance as number) : 0;
    if (length <= 1e-3) return TERRITORY_CONDITION_FLIGHT_SECONDS;
    const seconds = length / TERRITORY_CONDITION_FLIGHT_SPEED_PX;
    return Math.max(TERRITORY_CONDITION_FLIGHT_MIN_SECONDS,
        Math.min(TERRITORY_CONDITION_FLIGHT_MAX_SECONDS, seconds));
}

export function territoryConditionFlightOriginIndex(bubbleIndex: number, originCount: number): number {
    const count = Math.floor(Number(originCount) || 0);
    if (count <= 0) return -1;
    const index = Math.floor(Number(bubbleIndex) || 0);
    const slot = ((index % count) + count) % count;
    return slot;
}

export interface ITerritoryConditionFlightPoint {
    x: number;
    y: number;
}

export interface ITerritoryConditionFlightPath {
    startX: number;
    startY: number;
    controlX: number;
    controlY: number;
    targetX: number;
    targetY: number;
}

export function writeTerritoryConditionFlightPoint(
    progress: number,
    path: ITerritoryConditionFlightPath,
    out: ITerritoryConditionFlightPoint,
): void {
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress as number)) : 0;
    const a = 1 - p;
    const aa = a * a;
    const ap2 = 2 * a * p;
    const pp = p * p;
    out.x = aa * path.startX + ap2 * path.controlX + pp * path.targetX;
    out.y = aa * path.startY + ap2 * path.controlY + pp * path.targetY;
}

export interface ITerritoryConditionTrailQuad {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    cx: number;
    cy: number;
    dx: number;
    dy: number;
    alpha: number;
}

const TRAIL_SAMPLE_X = new Float32Array(TERRITORY_CONDITION_TRAIL_SEGMENTS + 1);
const TRAIL_SAMPLE_Y = new Float32Array(TERRITORY_CONDITION_TRAIL_SEGMENTS + 1);
const TRAIL_SAMPLE_POINT: ITerritoryConditionFlightPoint = { x: 0, y: 0 };

export function writeTerritoryConditionTrailQuads(
    path: ITerritoryConditionFlightPath,
    progress: number,
    opacity: number,
    out: ITerritoryConditionTrailQuad[],
): number {
    const segments = TERRITORY_CONDITION_TRAIL_SEGMENTS;
    if (out.length < segments) return 0;
    const alphaBase = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    if (alphaBase <= 0.004) return 0;
    const span = Math.min(TERRITORY_CONDITION_TRAIL_SPAN, p);
    if (span <= 1e-4) return 0;
    for (let i = 0; i <= segments; i += 1) {
        writeTerritoryConditionFlightPoint(p - span * (i / segments), path, TRAIL_SAMPLE_POINT);
        TRAIL_SAMPLE_X[i] = TRAIL_SAMPLE_POINT.x;
        TRAIL_SAMPLE_Y[i] = TRAIL_SAMPLE_POINT.y;
    }
    let dx = TRAIL_SAMPLE_X[0] - TRAIL_SAMPLE_X[1];
    let dy = TRAIL_SAMPLE_Y[0] - TRAIL_SAMPLE_Y[1];
    const headLength = Math.hypot(dx, dy);
    if (!(headLength > 1e-4)) return 0;
    const gap = Math.min(TERRITORY_CONDITION_TRAIL_GAP_PX, headLength * 0.9);
    TRAIL_SAMPLE_X[0] -= (dx / headLength) * gap;
    TRAIL_SAMPLE_Y[0] -= (dy / headLength) * gap;

    let count = 0;
    for (let i = 0; i < segments; i += 1) {
        const x0 = TRAIL_SAMPLE_X[i];
        const y0 = TRAIL_SAMPLE_Y[i];
        const x1 = TRAIL_SAMPLE_X[i + 1];
        const y1 = TRAIL_SAMPLE_Y[i + 1];
        let tx = x0 - x1;
        let ty = y0 - y1;
        const length = Math.hypot(tx, ty);
        if (!(length > 1e-4)) continue;
        tx /= length;
        ty /= length;
        const nx = -ty;
        const ny = tx;
        const w0 = TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH * (1 - i / segments);
        const w1 = TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH * (1 - (i + 1) / segments);
        const alpha = TERRITORY_CONDITION_TRAIL_ALPHA * (1 - (i + 0.5) / segments) * alphaBase;
        const quad = out[i] ?? (out[i] = { ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
        quad.ax = x0 + nx * w0;
        quad.ay = y0 + ny * w0;
        quad.bx = x1 + nx * w1;
        quad.by = y1 + ny * w1;
        quad.cx = x1 - nx * w1;
        quad.cy = y1 - ny * w1;
        quad.dx = x0 - nx * w0;
        quad.dy = y0 - ny * w0;
        quad.alpha = Math.max(0, Math.min(1, alpha));
        count = i + 1;
    }
    return count;
}

export interface ITerritoryConditionHitOffset {
    x: number;
    y: number;
}

const TERRITORY_CONDITION_HIT_WAVES = 2;

export function writeTerritoryConditionHitOffset(
    elapsed: number,
    out: ITerritoryConditionHitOffset,
): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_CONDITION_HIT_SECONDS) return false;
    const k = elapsed / TERRITORY_CONDITION_HIT_SECONDS;
    const decay = (1 - k) * (1 - k);
    const phase = k * Math.PI * 2 * TERRITORY_CONDITION_HIT_WAVES;
    out.x = Math.sin(phase) * TERRITORY_CONDITION_HIT_AMPLITUDE_PX * decay;
    out.y = Math.sin(phase * 1.5) * TERRITORY_CONDITION_HIT_AMPLITUDE_PX * 0.5 * decay;
    return true;
}
