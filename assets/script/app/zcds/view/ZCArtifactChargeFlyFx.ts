import { Color, Graphics } from 'cc';
import { clamp01 } from '../../../core/hex/HexFlipPresentation';
import { hashNoise01 } from '../../../core/math/DeterministicNoise';
import { ZC_ARTIFACT_FLY_FX_COLORS, zcCachedAlphaColor } from './ZCTheme';

export const ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND = 300;

export const ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT = 1;

export const ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS = 0.05;

export const ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS = 0.3;

export const ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE = 3;

const SPAWN_JITTER_PX = 10;

const BEND_RATIO = 0.22;
const BEND_MIN_PX = 28;
const BEND_MAX_PX = 110;

const ARC_SAMPLES = 16;

const TRAIL_DOTS = 3;
const TRAIL_SPACING_PX = 8 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;

const FADE_IN_SECONDS = 0.08;

const HALO_RADIUS = 10.5 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
const INNER_RADIUS = 6.2 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
const CORE_RADIUS = 3.2 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;

export interface ZCArtifactFlyPoint {
    readonly x: number;
    readonly y: number;
}

export interface ZCArtifactFlyPath {
    readonly start: ZCArtifactFlyPoint;
    readonly control: ZCArtifactFlyPoint;
    readonly end: ZCArtifactFlyPoint;

    readonly lengths: readonly number[];

    readonly length: number;
}

export interface IZCArtifactFlyParticleFrame {
    readonly x: number;
    readonly y: number;

    readonly distance: number;
    readonly opacity: number;
    readonly arrived: boolean;

    readonly arrivalFlash: number;
    readonly visible: boolean;
}

export function zcArtifactFlyQuadraticPoint(
    start: ZCArtifactFlyPoint,
    control: ZCArtifactFlyPoint,
    end: ZCArtifactFlyPoint,
    t: number,
): ZCArtifactFlyPoint {
    const u = 1 - t;
    return {
        x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    };
}

export function zcArtifactFlyPathLengths(
    start: ZCArtifactFlyPoint,
    control: ZCArtifactFlyPoint,
    end: ZCArtifactFlyPoint,
): number[] {
    const lengths: number[] = [0];
    let previous = start;
    let total = 0;
    for (let index = 1; index <= ARC_SAMPLES; index += 1) {
        const point = zcArtifactFlyQuadraticPoint(start, control, end, index / ARC_SAMPLES);
        total += Math.hypot(point.x - previous.x, point.y - previous.y);
        lengths.push(total);
        previous = point;
    }
    return lengths;
}

export function zcArtifactFlyBuildPath(
    origin: ZCArtifactFlyPoint,
    target: ZCArtifactFlyPoint,
    seed: number,
    index: number,
): ZCArtifactFlyPath {
    const jitterX = (hashNoise01(seed, index, 1) - 0.5) * 2 * SPAWN_JITTER_PX;
    const jitterY = (hashNoise01(seed, index, 2) - 0.5) * 2 * SPAWN_JITTER_PX;
    const start: ZCArtifactFlyPoint = { x: origin.x + jitterX, y: origin.y + jitterY };
    const end: ZCArtifactFlyPoint = { x: target.x, y: target.y };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const chord = Math.hypot(dx, dy);
    let nx = 0;
    let ny = 1;
    if (chord > 1e-6) {
        nx = -dy / chord;
        ny = dx / chord;

        if (ny < 0) {
            nx = -nx;
            ny = -ny;
        }
    }
    const bendLimit = Math.max(0, chord * 0.5);
    const baseBend = Math.min(
        bendLimit,
        Math.max(BEND_MIN_PX, Math.min(BEND_MAX_PX, chord * BEND_RATIO)),
    );
    const bend = baseBend * (0.72 + 0.56 * hashNoise01(seed, index, 3));
    const slide = (hashNoise01(seed, index, 4) - 0.5) * 0.24;
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const control: ZCArtifactFlyPoint = {
        x: midX + nx * bend + dx * slide,
        y: midY + ny * bend + dy * slide,
    };
    const lengths = zcArtifactFlyPathLengths(start, control, end);
    return { start, control, end, lengths, length: lengths[lengths.length - 1] };
}

export function zcArtifactFlyPointAtDistance(path: ZCArtifactFlyPath, distance: number): ZCArtifactFlyPoint {
    if (!(distance > 0) || path.length <= 0) return path.start;
    if (distance >= path.length) return path.end;
    const lengths = path.lengths;
    let low = 0;
    let high = lengths.length - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (lengths[middle] <= distance) low = middle;
        else high = middle;
    }
    const span = lengths[high] - lengths[low];
    const ratio = span > 0 ? (distance - lengths[low]) / span : 0;
    const t = (low + ratio) / ARC_SAMPLES;
    return zcArtifactFlyQuadraticPoint(path.start, path.control, path.end, t);
}

export function zcArtifactFlyParticleFrame(
    path: ZCArtifactFlyPath,
    index: number,
    startedAt: number,
    now: number,
): IZCArtifactFlyParticleFrame {
    const local = now - startedAt - index * ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS;
    if (!Number.isFinite(local) || local < 0) {
        return { x: path.start.x, y: path.start.y, distance: 0, opacity: 0, arrived: false, arrivalFlash: -1, visible: false };
    }
    const duration = path.length / ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
    if (local * ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND < path.length) {
        const distance = local * ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
        const point = zcArtifactFlyPointAtDistance(path, distance);
        return {
            x: point.x,
            y: point.y,
            distance,
            opacity: clamp01(local / FADE_IN_SECONDS),
            arrived: false,
            arrivalFlash: -1,
            visible: true,
        };
    }
    const flash = (local - duration) / ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS;
    if (!Number.isFinite(flash) || flash < 0 || flash >= 1) {
        return { x: path.end.x, y: path.end.y, distance: path.length, opacity: 0, arrived: true, arrivalFlash: -1, visible: false };
    }
    return {
        x: path.end.x,
        y: path.end.y,
        distance: path.length,
        opacity: 1,
        arrived: true,
        arrivalFlash: clamp01(flash),
        visible: true,
    };
}

export function zcArtifactFlyTotalSeconds(paths: readonly ZCArtifactFlyPath[]): number {
    let total = 0;
    for (let index = 0; index < paths.length; index += 1) {
        const duration = paths[index].length / ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
        total = Math.max(
            total,
            index * ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS + duration + ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS,
        );
    }
    return total;
}

function fillDisc(
    graphics: Graphics,
    cx: number,
    cy: number,
    radius: number,
    color: Color,
    alpha: number,
): void {
    if (alpha <= 0.003 || radius <= 0.3) return;
    graphics.fillColor = zcCachedAlphaColor(color, Math.round(255 * clamp01(alpha)));
    graphics.circle(cx, cy, radius);
    graphics.fill();
}

function strokeRing(
    graphics: Graphics,
    cx: number,
    cy: number,
    radius: number,
    lineWidth: number,
    color: Color,
    alpha: number,
): void {
    if (alpha <= 0.003 || radius <= 0.5) return;
    graphics.lineWidth = lineWidth;
    graphics.strokeColor = zcCachedAlphaColor(color, Math.round(255 * clamp01(alpha)));
    graphics.circle(cx, cy, radius);
    graphics.stroke();
}

function drawWarmParticle(graphics: Graphics, x: number, y: number, opacity: number): void {
    const palette = ZC_ARTIFACT_FLY_FX_COLORS;
    fillDisc(graphics, x, y, HALO_RADIUS, palette.halo, opacity * 0.20);
    fillDisc(graphics, x, y, INNER_RADIUS, palette.inner, opacity * 0.48);
    fillDisc(graphics, x, y, CORE_RADIUS, palette.core, opacity * 0.95);
}

function drawArrivalFlash(graphics: Graphics, path: ZCArtifactFlyPath, progress: number): void {
    const palette = ZC_ARTIFACT_FLY_FX_COLORS;
    const scale = ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
    const fade = (1 - progress) ** 1.5;
    const radius = (10 + 24 * (1 - (1 - progress) ** 3)) * scale;
    strokeRing(graphics, path.end.x, path.end.y, radius, 3.2 * (1 - 0.5 * progress) * scale, palette.ring, fade);
    fillDisc(graphics, path.end.x, path.end.y, (16 - 6 * progress) * scale, palette.inner, fade * 0.5);
    fillDisc(graphics, path.end.x, path.end.y, (7 - 3 * progress) * scale, palette.core, fade * 0.9);
}

export function drawArtifactChargeFly(
    graphics: Graphics,
    paths: readonly ZCArtifactFlyPath[],
    startedAt: number,
    now: number,
): boolean {
    let visible = false;
    for (let index = 0; index < paths.length; index += 1) {
        const path = paths[index];
        const frame = zcArtifactFlyParticleFrame(path, index, startedAt, now);
        if (!frame.visible) continue;
        visible = true;
        if (frame.arrived) {
            drawArrivalFlash(graphics, path, frame.arrivalFlash);
            continue;
        }

        for (let dot = 1; dot <= TRAIL_DOTS; dot += 1) {
            const distance = frame.distance - dot * TRAIL_SPACING_PX;
            if (distance <= 0) break;
            const point = zcArtifactFlyPointAtDistance(path, distance);
            const fade = frame.opacity * (1 - dot / (TRAIL_DOTS + 1));
            fillDisc(graphics, point.x, point.y, HALO_RADIUS * 0.55, ZC_ARTIFACT_FLY_FX_COLORS.halo, fade * 0.16);
            fillDisc(graphics, point.x, point.y, INNER_RADIUS * 0.42, ZC_ARTIFACT_FLY_FX_COLORS.inner, fade * 0.36);
        }
        drawWarmParticle(graphics, frame.x, frame.y, frame.opacity);
    }
    return visible;
}
