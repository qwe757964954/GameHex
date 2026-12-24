import { HEX_GRID_FACE_HEIGHT, buildHexGridLayout, type HexGridPoint, type IHexGridLayout } from '../../../core/hex/HexGridLayout';
import type { TerritoryMapConfig } from './TerritoryMapConfig';

export type ITerritoryMapPoint = HexGridPoint;

export type ITerritoryMapLayout = IHexGridLayout;

export function buildTerritoryMapLayout(map: TerritoryMapConfig): ITerritoryMapLayout {
    return buildHexGridLayout(map.rows, map.columns);
}

export const TERRITORY_MAP_VIEW_LIFT = 100;

export const TERRITORY_MAP_SCROLL_SECONDS = 0.45;

export const TERRITORY_MAP_CONTENT_PADDING = 300;

export const TERRITORY_MAP_HUD_GAP = 15;

export const TERRITORY_MAP_BOTTOM_GAP = 50;

export const TERRITORY_MAP_BOTTOM_INSET = 300;

export function territoryMapContentPaddingBottom(
    viewportHeight: number,
    bottomInset = TERRITORY_MAP_BOTTOM_INSET,
): number {
    const height = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
    const inset = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : TERRITORY_MAP_BOTTOM_INSET;
    const pad = inset + TERRITORY_MAP_BOTTOM_GAP;
    return height > 0 ? Math.min(height, pad) : pad;
}

export const TERRITORY_MAP_CONTENT_PADDING_TOP = 0;

export const TERRITORY_MAP_TOP_FACE_RISE = HEX_GRID_FACE_HEIGHT / 2;

export const TERRITORY_MAP_TOP_BREATH = 60;

export function territoryMapContentPaddingTop(hudBottom: number): number {
    const bottom = Number.isFinite(hudBottom) ? Math.max(0, hudBottom) : 0;
    return bottom + TERRITORY_MAP_HUD_GAP + TERRITORY_MAP_TOP_FACE_RISE + TERRITORY_MAP_TOP_BREATH;
}

export function territoryMapContentShiftY(
    paddingBottom = TERRITORY_MAP_CONTENT_PADDING,
    paddingTop = TERRITORY_MAP_CONTENT_PADDING_TOP,
): number {
    const bottom = Number.isFinite(paddingBottom) ? Math.max(0, paddingBottom) : TERRITORY_MAP_CONTENT_PADDING;
    const top = Number.isFinite(paddingTop) ? Math.max(0, paddingTop) : TERRITORY_MAP_CONTENT_PADDING_TOP;
    return (bottom - top) / 2;
}

export function territoryMapContentSize(
    layout: ITerritoryMapLayout,
    paddingBottom = TERRITORY_MAP_CONTENT_PADDING,
    paddingTop = TERRITORY_MAP_CONTENT_PADDING_TOP,
): { readonly width: number; readonly height: number } {
    const bottom = Number.isFinite(paddingBottom) ? Math.max(0, paddingBottom) : TERRITORY_MAP_CONTENT_PADDING;
    const top = Number.isFinite(paddingTop) ? Math.max(0, paddingTop) : TERRITORY_MAP_CONTENT_PADDING_TOP;
    return {
        width: layout.width,
        height: layout.height > 0 ? layout.height + bottom + top : 0,
    };
}

export function territoryMapOffsetForCell(
    layout: ITerritoryMapLayout,
    cellId: number,
    viewport: Readonly<{ width: number; height: number }>,
    options?: Readonly<{ lift?: number; paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    return territoryMapOffsetForPoint(layout, layout.points.get(cellId), viewport, options);
}

export function territoryMapOffsetForPoint(
    layout: ITerritoryMapLayout,
    point: Readonly<{ x: number; y: number }> | undefined | null,
    viewport: Readonly<{ width: number; height: number }>,
    options?: Readonly<{ lift?: number; paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    if (!point) return { x: 0, y: 0 };
    return territoryMapOffsetForPointAt(layout, point, viewport, {
        x: 0,
        y: options?.lift ?? TERRITORY_MAP_VIEW_LIFT,
    }, options);
}

/**
 * 把某一格摆到视口局部坐标 `target`（`x` 向右 / `y` 向上，原点 = 视口中心）时的滚动偏移。
 * 越界时与 {@link territoryMapOffsetForCell} 一样夹到 `[0, 内容尺寸 - 视口]`。
 */
export function territoryMapOffsetForCellAt(
    layout: ITerritoryMapLayout,
    cellId: number,
    viewport: Readonly<{ width: number; height: number }>,
    target: Readonly<{ x: number; y: number }>,
    options?: Readonly<{ paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    return territoryMapOffsetForPointAt(layout, layout.points.get(cellId), viewport, target, options);
}

export function territoryMapOffsetForPointAt(
    layout: ITerritoryMapLayout,
    point: Readonly<{ x: number; y: number }> | undefined | null,
    viewport: Readonly<{ width: number; height: number }>,
    target: Readonly<{ x: number; y: number }>,
    options?: Readonly<{ paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    if (!point) return { x: 0, y: 0 };

    const paddingBottom = options?.paddingBottom ?? TERRITORY_MAP_CONTENT_PADDING;
    const paddingTop = options?.paddingTop ?? TERRITORY_MAP_CONTENT_PADDING_TOP;
    const zoom = Number.isFinite(options?.zoom) && (options?.zoom as number) > 0 ? options?.zoom as number : 1;
    const width = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0;
    const height = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const targetX = Number.isFinite(target?.x) ? target.x : 0;
    const targetY = Number.isFinite(target?.y) ? target.y : 0;
    const content = territoryMapContentSize(layout, paddingBottom, paddingTop);
    const contentWidth = content.width * zoom;
    const contentHeight = content.height * zoom;
    const maxX = Math.max(0, contentWidth - width);
    const maxY = Math.max(0, contentHeight - height);
    const shift = territoryMapContentShiftY(paddingBottom, paddingTop) * zoom;
    return {
        x: Math.min(maxX, Math.max(0, point.x * zoom + contentWidth / 2 - width / 2 - targetX)),
        y: Math.min(maxY, Math.max(0, contentHeight / 2 - shift - height / 2 - point.y * zoom + targetY)),
    };
}

export function territoryMapOffsetForPaddingChange(input: Readonly<{
    layout: ITerritoryMapLayout;
    viewport: Readonly<{ width: number; height: number }>;
    offset: Readonly<{ x: number; y: number }>;
    fromPaddingBottom: number;
    fromPaddingTop: number;
    toPaddingBottom: number;
    toPaddingTop: number;
    zoom?: number;
}>): ITerritoryMapPoint {
    const fromTop = Number.isFinite(input.fromPaddingTop)
        ? Math.max(0, input.fromPaddingTop)
        : TERRITORY_MAP_CONTENT_PADDING_TOP;
    const toBottom = Number.isFinite(input.toPaddingBottom)
        ? Math.max(0, input.toPaddingBottom)
        : TERRITORY_MAP_CONTENT_PADDING;
    const toTop = Number.isFinite(input.toPaddingTop)
        ? Math.max(0, input.toPaddingTop)
        : TERRITORY_MAP_CONTENT_PADDING_TOP;
    const zoom = Number.isFinite(input.zoom) && (input.zoom as number) > 0 ? input.zoom as number : 1;
    const width = Number.isFinite(input.viewport.width) ? Math.max(0, input.viewport.width) : 0;
    const height = Number.isFinite(input.viewport.height) ? Math.max(0, input.viewport.height) : 0;
    const offsetX = Number.isFinite(input.offset.x) ? input.offset.x : 0;
    const offsetY = Number.isFinite(input.offset.y) ? input.offset.y : 0;
    const content = territoryMapContentSize(input.layout, toBottom, toTop);
    const maxX = Math.max(0, content.width * zoom - width);
    const maxY = Math.max(0, content.height * zoom - height);
    const deltaTop = toTop - fromTop;
    return {
        x: Math.min(maxX, Math.max(0, offsetX)),
        y: Math.min(maxY, Math.max(0, offsetY + deltaTop * zoom)),
    };
}
