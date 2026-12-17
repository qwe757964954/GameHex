import { Color, Graphics } from 'cc';
import { clamp01 } from '../../../core/hex/HexFlipPresentation';
import { HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import type { ZCHexActivation } from '../model/ZCGameTypes';
import { ZC_OUTLINE_HEX_POINTS } from './ZCOutlineLayer';
import { ZC_HEX_CLICK_FX_COLORS, zcCachedAlphaColor } from './ZCTheme';

export const ZC_HEX_CLICK_FX_SECONDS = 0.6;

const RIM_FADE_IN_SECONDS = 0.06;
const RIM_HOLD_END_SECONDS = 0.16;
const RIM_END_SECONDS = 0.48;

const CORE_SECONDS = 0.16;
const CORE_RADIUS_MIN = 18;
const CORE_RADIUS_MAX = 40;

const MAIN_RING_DELAY_SECONDS = 0.02;
const MAIN_RING_SECONDS = 0.46;
const MAIN_RING_RADIUS_MIN = 12;
const MAIN_RING_RADIUS_MAX = 112;
const MAIN_RING_LINE_WIDTH = 3.2;

const GLOW_RING_DELAY_SECONDS = 0.07;
const GLOW_RING_SECONDS = 0.52;
const GLOW_RING_RADIUS_MIN = 14;
const GLOW_RING_RADIUS_MAX = 126;
const GLOW_RING_LINE_WIDTH = 9;

const TRAIL_RING_DELAY_SECONDS = 0.12;
const TRAIL_RING_SECONDS = 0.46;
const TRAIL_RING_RADIUS_MIN = 9;
const TRAIL_RING_RADIUS_MAX = 74;
const TRAIL_RING_LINE_WIDTH = 2;

const SPARK_DELAY_SECONDS = 0.10;
const SPARK_SECONDS = 0.46;
const SPARK_COUNT = 9;

export function zcIsPlayerClickActivation(activation: Readonly<Pick<ZCHexActivation, 'owner'>> | null | undefined): boolean {
    return activation?.owner === 'player';
}

export function zcHexClickFxRimAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    if (elapsed < RIM_FADE_IN_SECONDS) return elapsed / RIM_FADE_IN_SECONDS;
    if (elapsed < RIM_HOLD_END_SECONDS) return 1;
    if (elapsed < RIM_END_SECONDS) return 1 - (elapsed - RIM_HOLD_END_SECONDS) / (RIM_END_SECONDS - RIM_HOLD_END_SECONDS);
    return 0;
}

function easeOutCubic(progress: number): number {
    const p = clamp01(progress);
    const inverse = 1 - p;
    return 1 - inverse * inverse * inverse;
}

function windowProgress(elapsed: number, delay: number, duration: number): number {
    if (!(duration > 0) || elapsed < delay) return -1;
    return clamp01((elapsed - delay) / duration);
}

function strokeHexOutline(
    graphics: Graphics,
    originX: number,
    originY: number,
    scale: number,
    color: Color,
    alpha: number,
    lineWidth: number,
): void {
    if (alpha <= 0.003) return;
    graphics.lineWidth = lineWidth;
    graphics.strokeColor = zcCachedAlphaColor(color, Math.round(255 * clamp01(alpha)));
    const points = ZC_OUTLINE_HEX_POINTS;
    const centerY = HEX_GRID_CONTENT_LIFT;
    for (let index = 0; index < points.length; index += 1) {
        const point = points[index];
        const x = originX + point[0] * scale;

        const y = originY + centerY + (point[1] - centerY) * scale;
        if (index === 0) graphics.moveTo(x, y);
        else graphics.lineTo(x, y);
    }
    graphics.close();
    graphics.stroke();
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

export function drawHexClickFx(graphics: Graphics, originX: number, originY: number, elapsed: number): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ZC_HEX_CLICK_FX_SECONDS) return false;
    const palette = ZC_HEX_CLICK_FX_COLORS;

    const cx = originX;
    const cy = originY + HEX_GRID_CONTENT_LIFT;

    const rim = zcHexClickFxRimAlpha(elapsed);
    if (rim > 0.003) {
        graphics.lineCap = Graphics.LineCap.ROUND;
        strokeHexOutline(graphics, originX, originY, 1.10, palette.edgeGlow, rim * 0.30, 9);
        strokeHexOutline(graphics, originX, originY, 1.035, palette.edgeGlow, rim * 0.55, 5);
        strokeHexOutline(graphics, originX, originY, 0.995, palette.edgeCore, rim, 3.4);
    }

    if (elapsed < CORE_SECONDS) {
        const p = clamp01(elapsed / 0.14);
        const alpha = (1 - p) ** 1.5;
        const radius = CORE_RADIUS_MIN + (CORE_RADIUS_MAX - CORE_RADIUS_MIN) * easeOutCubic(p);
        fillDisc(graphics, cx, cy, radius * 2.2, palette.core, alpha * 0.10);
        fillDisc(graphics, cx, cy, radius * 1.4, palette.core, alpha * 0.22);
        fillDisc(graphics, cx, cy, radius * 0.72, palette.core, alpha * 0.80);
    }

    const glow = windowProgress(elapsed, GLOW_RING_DELAY_SECONDS, GLOW_RING_SECONDS);
    if (glow >= 0 && glow < 1) {
        const radius = GLOW_RING_RADIUS_MIN + (GLOW_RING_RADIUS_MAX - GLOW_RING_RADIUS_MIN) * easeOutCubic(glow);
        strokeRing(graphics, cx, cy, radius, GLOW_RING_LINE_WIDTH * (1 - 0.6 * glow),
            palette.ringGlow, 0.36 * (1 - glow) ** 1.4);
    }
    const main = windowProgress(elapsed, MAIN_RING_DELAY_SECONDS, MAIN_RING_SECONDS);
    if (main >= 0 && main < 1) {
        const radius = MAIN_RING_RADIUS_MIN + (MAIN_RING_RADIUS_MAX - MAIN_RING_RADIUS_MIN) * easeOutCubic(main);
        const alpha = (1 - main) ** 1.7;
        strokeRing(graphics, cx, cy, radius, MAIN_RING_LINE_WIDTH, palette.ringMain, alpha);
        strokeRing(graphics, cx, cy, radius * 0.985, 1.7, palette.ringInner, alpha * 0.95);
    }
    const trail = windowProgress(elapsed, TRAIL_RING_DELAY_SECONDS, TRAIL_RING_SECONDS);
    if (trail >= 0 && trail < 1) {
        const radius = TRAIL_RING_RADIUS_MIN + (TRAIL_RING_RADIUS_MAX - TRAIL_RING_RADIUS_MIN) * easeOutCubic(trail);
        strokeRing(graphics, cx, cy, radius, TRAIL_RING_LINE_WIDTH, palette.ringTrail, 0.55 * (1 - trail) ** 2);
    }
    const spark = windowProgress(elapsed, SPARK_DELAY_SECONDS, SPARK_SECONDS);
    if (spark >= 0 && spark < 1) {
        const spread = easeOutCubic(spark);
        for (let index = 0; index < SPARK_COUNT; index += 1) {
            const angle = (index / SPARK_COUNT) * Math.PI * 2 + 0.3;
            const distance = (24 + 62 * spread) * (0.82 + 0.25 * ((index * 37) % 10) / 10);
            const x = cx + Math.cos(angle) * distance;
            const y = cy + Math.sin(angle) * distance * 0.72 - 16 * spark * spark;
            const radius = Math.max(0.8, 2.6 * (1 - spark) * (0.7 + 0.5 * ((index * 13) % 7) / 7));
            fillDisc(graphics, x, y, radius, palette.spark, (1 - spark) ** 1.6 * 0.95);
        }
    }
    return true;
}
