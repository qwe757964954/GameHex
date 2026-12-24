import {
    buildHexGridLayout,
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
    HEX_GRID_IMAGE_HEIGHT,
    HEX_GRID_IMAGE_WIDTH,
} from '../../../core/hex/HexGridLayout';

export const BIGMAP_BASE_TILE_IMAGE_WIDTH = HEX_GRID_IMAGE_WIDTH;
export const BIGMAP_BASE_TILE_IMAGE_HEIGHT = HEX_GRID_IMAGE_HEIGHT;

export const BIGMAP_BASE_FACE_WIDTH = HEX_GRID_FACE_WIDTH;
export const BIGMAP_BASE_FACE_HEIGHT = HEX_GRID_FACE_HEIGHT;

export const BIGMAP_BASE_CONTENT_LIFT = HEX_GRID_CONTENT_LIFT;

const BIGMAP_BASE_MAP_SIZE = 1280;

export interface IBigMapPlotPosition {
    readonly hexId: number;
    readonly row: number;
    readonly column: number;
}

export interface IBigMapBaseLayout {
    readonly points: ReadonlyMap<number, { readonly x: number; readonly y: number }>;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly scale: number;
    readonly paintOrder: readonly number[];
    readonly mapSize: number;
}

export function buildBigMapBaseLayout(
    cells: readonly IBigMapPlotPosition[],
): IBigMapBaseLayout {
    const rows = cells.reduce((max, cell) => Math.max(max, cell.row + 1), 0);
    const columns = cells.reduce((max, cell) => Math.max(max, cell.column + 1), 0);
    const source = buildHexGridLayout(rows, columns);
    const points = new Map<number, { readonly x: number; readonly y: number }>();
    for (const cell of cells) {
        const point = source.points.get(cell.row * columns + cell.column);
        if (point) points.set(cell.hexId, { x: point.x, y: point.y });
    }
    const paintOrder = Array.from(points.entries()).sort(([, first], [, second]) => (
        second.y - first.y || first.x - second.x
    )).map(([hexId]) => hexId);

    const mapSize = Math.max(BIGMAP_BASE_MAP_SIZE, source.width / 0.54, source.height / 0.45);
    return {
        points, tileWidth: BIGMAP_BASE_FACE_WIDTH, tileHeight: BIGMAP_BASE_FACE_HEIGHT,
        scale: 1, paintOrder, mapSize,
    };
}

export interface IBigMapPlotFootprintBox {
    readonly centerX: number;
    readonly centerY: number;
    readonly width: number;
    readonly height: number;
}

export interface IBigMapBaseCamera {
    readonly zoom: number;
    readonly x: number;
    readonly y: number;
}

export function clampBigMapBaseCamera(
    layout: IBigMapBaseLayout, width: number, height: number, camera: IBigMapBaseCamera,
): IBigMapBaseCamera {
    const minZoom = Math.max(width, height) / layout.mapSize;
    const zoom = Math.max(minZoom, Math.min(Math.max(1.5, minZoom), camera.zoom));
    const limitX = Math.max(0, (layout.mapSize * zoom - width) / 2);
    const limitY = Math.max(0, (layout.mapSize * zoom - height) / 2);
    return { zoom, x: Math.max(-limitX, Math.min(limitX, camera.x)), y: Math.max(-limitY, Math.min(limitY, camera.y)) };
}

export function zoomBigMapBaseCamera(
    layout: IBigMapBaseLayout, width: number, height: number, camera: IBigMapBaseCamera,
    factor: number, anchor: { readonly x: number; readonly y: number },
): IBigMapBaseCamera {
    const { zoom } = clampBigMapBaseCamera(layout, width, height, { ...camera, zoom: camera.zoom * factor });
    const ratio = zoom / camera.zoom;
    return clampBigMapBaseCamera(layout, width, height, {
        zoom, x: anchor.x - (anchor.x - camera.x) * ratio, y: anchor.y - (anchor.y - camera.y) * ratio,
    });
}

export function bigMapNearestPlot(layout: IBigMapBaseLayout, x: number, y: number, tolerance: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(tolerance > 0)) return -1;
    let best = -1;
    let bestDistance = tolerance;
    for (const [hexId, point] of layout.points) {
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = hexId;
        }
    }
    return best;
}

export function pickBigMapBasePlot(layout: IBigMapBaseLayout, x: number, y: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
    for (const [hexId, point] of layout.points) {
        const dx = Math.abs(x - point.x);
        const dy = Math.abs(y - point.y);
        if (dy <= layout.tileHeight / 2
            && dx <= layout.tileWidth / 2 - dy * layout.tileWidth / (2 * layout.tileHeight)) return hexId;
    }
    return -1;
}
