
import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../../core/hex/HexGridLayout';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';
import type { TerritoryMapConfig } from '../model/TerritoryMapConfig';

export const TERRITORY_CLOUD_DISSOLVE_SECONDS = 0.75;

const TERRITORY_CLOUD_DISSOLVE_HOLD = 0.06;

const TERRITORY_CLOUD_DISSOLVE_BODY_SCALE = 0.42;

const TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE = 0.3;

const TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE = 0.7;

const TERRITORY_CLOUD_DISSOLVE_BURST_START = 0.6;

const TERRITORY_CLOUD_DISSOLVE_BURST_END = 1.42;

const TERRITORY_CLOUD_DISSOLVE_BURST_HOLD = 0.36;

export const TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y = 60;

export const TERRITORY_CLOUD_SCALE = 1;

export const TERRITORY_CLOUD_FILL_FADE_SECONDS = TERRITORY_CLOUD_DISSOLVE_SECONDS;

export const TERRITORY_CLOUD_DOLLY_OUT_SECONDS = 1.1;
export const TERRITORY_CLOUD_DOLLY_FADE_SECONDS = 2;
export const TERRITORY_CLOUD_DOLLY_IN_SECONDS = 0.7;

export const TERRITORY_CLOUD_DOLLY_FIT_MARGIN = 0.94;

export function territoryCloudDollyTotalSeconds(): number {
    return TERRITORY_CLOUD_DOLLY_OUT_SECONDS
        + TERRITORY_CLOUD_DOLLY_FADE_SECONDS
        + TERRITORY_CLOUD_DOLLY_IN_SECONDS;
}

export function territoryCloudDollyZoom(seconds: number): number {
    const total = territoryCloudDollyTotalSeconds();
    if (!(seconds > 0) || !(seconds < total)) return 0;
    if (seconds < TERRITORY_CLOUD_DOLLY_OUT_SECONDS) {
        return easeOut(seconds / TERRITORY_CLOUD_DOLLY_OUT_SECONDS);
    }
    const backAt = TERRITORY_CLOUD_DOLLY_OUT_SECONDS + TERRITORY_CLOUD_DOLLY_FADE_SECONDS;
    if (seconds < backAt) return 1;
    return 1 - easeOut((seconds - backAt) / TERRITORY_CLOUD_DOLLY_IN_SECONDS);
}

export function territoryCloudDollyFadeDue(seconds: number): boolean {
    return seconds >= TERRITORY_CLOUD_DOLLY_OUT_SECONDS;
}

export function territoryCloudDollyFitScale(
    mapWidth: number,
    mapHeight: number,
    viewportWidth: number,
    viewportHeight: number,
): number {
    if (!Number.isFinite(mapWidth) || !Number.isFinite(mapHeight)) return 1;
    if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)) return 1;
    if (!(mapWidth > 0) || !(mapHeight > 0)) return 1;
    if (!(viewportWidth > 0) || !(viewportHeight > 0)) return 1;
    const width = mapWidth + HEX_GRID_FACE_WIDTH;
    const height = mapHeight + HEX_GRID_FACE_HEIGHT;
    const fit = Math.min(viewportWidth / width, viewportHeight / height) * TERRITORY_CLOUD_DOLLY_FIT_MARGIN;
    if (!Number.isFinite(fit) || !(fit > 0)) return 1;
    return Math.min(1, fit);
}

export enum TerritoryCloudClearAction {
    None = 'none',
    Animate = 'animate',
    Instant = 'instant',
}

export function territoryCloudClearAction(
    cleared: boolean,
    animate: boolean,
    resolved: boolean,
): TerritoryCloudClearAction {
    if (!cleared) return TerritoryCloudClearAction.None;
    if (resolved) return TerritoryCloudClearAction.None;
    return animate ? TerritoryCloudClearAction.Animate : TerritoryCloudClearAction.Instant;
}

export interface ITerritoryCloudPoint {
    readonly x: number;
    readonly y: number;
}

export interface ITerritoryCloudDissolveFrame {
    readonly scale: number;
    readonly opacity: number;
    readonly shadowScale: number;
    readonly shadowOpacity: number;
    readonly burstIndex: number;
    readonly burstScale: number;
    readonly burstOpacity: number;
}

export function territoryCloudDissolveFrame(
    seconds: number,
    frameCount: number,
    totalSeconds: number = TERRITORY_CLOUD_DISSOLVE_SECONDS,
): ITerritoryCloudDissolveFrame | null {
    if (!(frameCount > 0)) return null;
    const total = totalSeconds > 0 ? totalSeconds : 0;
    const hold = TERRITORY_CLOUD_DISSOLVE_HOLD;
    const bodyEnd = TERRITORY_CLOUD_DISSOLVE_BODY_SCALE;
    const shadowEnd = TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE;
    const shadowGone = TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE;
    const burstStart = TERRITORY_CLOUD_DISSOLVE_BURST_START;
    const burstEnd = TERRITORY_CLOUD_DISSOLVE_BURST_END;
    const burstHold = TERRITORY_CLOUD_DISSOLVE_BURST_HOLD;
    if (!(seconds > 0)) {
        return {
            scale: 1,
            opacity: 1,
            shadowScale: 1,
            shadowOpacity: 1,
            burstIndex: 0,
            burstScale: burstStart,
            burstOpacity: 1,
        };
    }
    if (!(seconds < total)) return null;
    const t = seconds / total;
    const shrink = t <= hold ? 0 : clamp01((t - hold) / (1 - hold));
    const eased = easeOut(shrink);
    const scale = 1 + (bodyEnd - 1) * eased;
    const opacity = 1 - eased;
    const shadowProgress = shadowGone > hold ? clamp01((t - hold) / (shadowGone - hold)) : shrink;
    const shadowEased = easeOut(shadowProgress);
    const shadowScale = 1 + (shadowEnd - 1) * shadowEased;
    const shadowFade = 1 - shadowEased;
    const burstScale = burstStart + (burstEnd - burstStart) * easeOut(t);
    const burstOpacity = t <= burstHold ? 1 : 1 - clamp01((t - burstHold) / (1 - burstHold));
    const burstIndex = Math.min(frameCount - 1, Math.floor(t * frameCount));
    return {
        scale,
        opacity,
        shadowScale,
        shadowOpacity: shadowFade,
        burstIndex,
        burstScale,
        burstOpacity,
    };
}

export interface ITerritoryCloudCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

export function territoryCloudCells(
    map: Pick<TerritoryMapConfig, 'sites' | 'randomSites' | 'startCellId'>,
    points: ReadonlyMap<number, ITerritoryCloudPoint>,
): ITerritoryCloudCell[] {
    const out: ITerritoryCloudCell[] = [];
    const seen = new Set<number>();
    const add = (cellId: number): void => {
        if (seen.has(cellId)) return;
        const point = points.get(cellId);
        if (!point) return;
        seen.add(cellId);
        out.push({ cellId, x: point.x, y: point.y });
    };
    for (const site of map.sites) add(site.cellId);
    for (const cellId of map.randomSites?.candidateCells ?? []) add(cellId);
    add(map.startCellId);
    out.sort((a, b) => a.cellId - b.cellId);
    return out;
}

function easeOut(x: number): number {
    const t = clamp01(x);
    const inverse = 1 - t;
    return 1 - inverse * inverse * inverse * inverse;
}