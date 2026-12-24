import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_MAP_CONTENT_PADDING,
    TERRITORY_MAP_CONTENT_PADDING_TOP,
    TERRITORY_MAP_VIEW_LIFT,
    territoryMapContentShiftY,
    territoryMapContentSize,
    type ITerritoryMapLayout,
} from './TerritoryMapLayout';

export const TERRITORY_EXPLORED_MARGIN_X = HEX_GRID_FACE_WIDTH * 1;

export const TERRITORY_EXPLORED_MARGIN_Y = HEX_GRID_FACE_HEIGHT * 1;

export const TERRITORY_SAFE_VIEWPORT_MARGIN_X = HEX_GRID_FACE_WIDTH * 0.6;

export const TERRITORY_SAFE_VIEWPORT_MARGIN_Y = HEX_GRID_FACE_HEIGHT * 0.6;

export interface ITerritoryCameraOffsetBounds {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
}

export interface ITerritoryExploredBoundsInput {
    readonly layout: Pick<ITerritoryMapLayout, 'width' | 'height' | 'points'>;
    readonly revealedCells: readonly number[] | null | undefined;
    readonly fallbackCellId?: number;
    readonly chapterCleared?: boolean;
    readonly viewport: Readonly<{ width: number; height: number }>;
    readonly paddingBottom?: number;
    readonly paddingTop?: number;
    readonly zoom?: number;
    readonly marginX?: number;
    readonly marginY?: number;
}

function clampFinite(value: number, min: number, max: number): number {
    const safe = Number.isFinite(value) ? value : min;
    if (safe < min) return min;
    if (safe > max) return max;
    return safe;
}

/**
 * 计算领地相机在 `ScrollView` 偏移口径（向右 / 向下为正）下的动态可活动边界。
 *
 * - 未通关时按已揭示地块（`revealedCells`，空时退 `fallbackCellId`）的包围盒 + 适量边缘留白
 *   反算合法偏移区间，避免镜头漂移或拖入大面积未探索云海与顶部空白海面；
 * - 章节已通关（全图散雾）或缺少有效格点时退回全图边界 `[0, maxX] × [0, maxY]`。
 */
export function territoryExploredOffsetBounds(
    input: ITerritoryExploredBoundsInput,
): ITerritoryCameraOffsetBounds {
    const paddingBottom = Number.isFinite(input.paddingBottom)
        ? Math.max(0, input.paddingBottom as number)
        : TERRITORY_MAP_CONTENT_PADDING;
    const paddingTop = Number.isFinite(input.paddingTop)
        ? Math.max(0, input.paddingTop as number)
        : TERRITORY_MAP_CONTENT_PADDING_TOP;
    const zoom = Number.isFinite(input.zoom) && (input.zoom as number) > 0
        ? (input.zoom as number)
        : 1;
    const viewWidth = Number.isFinite(input.viewport.width) ? Math.max(0, input.viewport.width) : 0;
    const viewHeight = Number.isFinite(input.viewport.height) ? Math.max(0, input.viewport.height) : 0;
    const content = territoryMapContentSize(input.layout as ITerritoryMapLayout, paddingBottom, paddingTop);
    const contentWidth = content.width * zoom;
    const contentHeight = content.height * zoom;
    const fullMaxX = Math.max(0, contentWidth - viewWidth);
    const fullMaxY = Math.max(0, contentHeight - viewHeight);

    if (input.chapterCleared === true || !input.layout?.points) {
        return { minX: 0, maxX: fullMaxX, minY: 0, maxY: fullMaxY };
    }

    let minPx = Number.POSITIVE_INFINITY;
    let maxPx = Number.NEGATIVE_INFINITY;
    let minPy = Number.POSITIVE_INFINITY;
    let maxPy = Number.NEGATIVE_INFINITY;
    let count = 0;
    const include = (cellId: number | undefined): void => {
        if (cellId === undefined || !Number.isInteger(cellId) || cellId < 0) return;
        const point = input.layout.points.get(cellId);
        if (!point) return;
        if (point.x < minPx) minPx = point.x;
        if (point.x > maxPx) maxPx = point.x;
        if (point.y < minPy) minPy = point.y;
        if (point.y > maxPy) maxPy = point.y;
        count += 1;
    };

    const revealed = input.revealedCells;
    if (revealed && revealed.length > 0) {
        for (let i = 0; i < revealed.length; i++) include(revealed[i]);
    }
    if (count === 0) include(input.fallbackCellId);
    if (count === 0) {
        return { minX: 0, maxX: fullMaxX, minY: 0, maxY: fullMaxY };
    }

    const marginX = Number.isFinite(input.marginX) ? Math.max(0, input.marginX as number) : TERRITORY_EXPLORED_MARGIN_X;
    const marginY = Number.isFinite(input.marginY) ? Math.max(0, input.marginY as number) : TERRITORY_EXPLORED_MARGIN_Y;

    const shift = territoryMapContentShiftY(paddingBottom, paddingTop) * zoom;
    // 横向保证任意已揭示格都可水平居中，且视口中心最多外探 marginX（避免整屏滑入纯云海）。
    const rawMinX = (minPx - marginX) * zoom + contentWidth / 2 - viewWidth / 2;
    const rawMaxX = (maxPx + marginX) * zoom + contentWidth / 2 - viewWidth / 2;
    const minX = clampFinite(Math.min(rawMinX, rawMaxX), 0, fullMaxX);
    const maxX = clampFinite(Math.max(rawMinX, rawMaxX), minX, fullMaxX);

    // 纵向同时满足两件事：① 任意已揭示格都可落到默认居中高度（TERRITORY_MAP_VIEW_LIFT）；
    // ② 最顶/最底已揭示格可被拖离顶部 HUD 与底部挂件，但不允许继续滑入大面积未探索云海。
    const topByCenter = contentHeight / 2 - shift - viewHeight / 2 - maxPy * zoom + TERRITORY_MAP_VIEW_LIFT;
    const topByHud = contentHeight / 2 - shift - (maxPy + HEX_GRID_FACE_HEIGHT / 2 + marginY) * zoom - paddingTop * zoom;
    const bottomByCenter = contentHeight / 2 - shift - viewHeight / 2 - minPy * zoom + TERRITORY_MAP_VIEW_LIFT;
    const bottomByHud = contentHeight / 2 - shift - viewHeight
        - (minPy - HEX_GRID_FACE_HEIGHT / 2 - marginY) * zoom + paddingBottom * zoom;
    const rawMinY = Math.min(topByCenter, topByHud);
    const rawMaxY = Math.max(bottomByCenter, bottomByHud);
    const minY = clampFinite(Math.min(rawMinY, rawMaxY), 0, fullMaxY);
    const maxY = clampFinite(Math.max(rawMinY, rawMaxY), minY, fullMaxY);

    return { minX, maxX, minY, maxY };
}

export function clampTerritoryCameraOffset(
    offset: Readonly<{ x: number; y: number }>,
    bounds: ITerritoryCameraOffsetBounds,
): { readonly x: number; readonly y: number } {
    return {
        x: clampFinite(offset.x, bounds.minX, bounds.maxX),
        y: clampFinite(offset.y, bounds.minY, bounds.maxY),
    };
}

export function isTerritoryOffsetWithinBounds(
    offset: Readonly<{ x: number; y: number }>,
    bounds: ITerritoryCameraOffsetBounds,
    epsilon = 0.5,
): boolean {
    if (!Number.isFinite(offset.x) || !Number.isFinite(offset.y)) return false;
    const tol = Number.isFinite(epsilon) && epsilon >= 0 ? epsilon : 0.5;
    return offset.x >= bounds.minX - tol
        && offset.x <= bounds.maxX + tol
        && offset.y >= bounds.minY - tol
        && offset.y <= bounds.maxY + tol;
}

/**
 * `territoryMapScrollOffsetOf` 的精确反解：把 `ScrollView` 左上角口径的偏移（向右 / 向下为正）
 * 转回 `MapLayer` 内容层节点在视口中心坐标系下的 `position`。
 */
export function territoryMapPositionOfOffset(
    offset: Readonly<{ x: number; y: number }>,
    content: Readonly<{ width: number; height: number }>,
    viewport: Readonly<{ width: number; height: number }>,
): { readonly x: number; readonly y: number } {
    const cW = Number.isFinite(content.width) ? Math.max(0, content.width) : 0;
    const cH = Number.isFinite(content.height) ? Math.max(0, content.height) : 0;
    const vW = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0;
    const vH = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const ox = Number.isFinite(offset.x) ? offset.x : 0;
    const oy = Number.isFinite(offset.y) ? offset.y : 0;
    return {
        x: (cW - vW) / 2 - ox,
        y: oy - (cH - vH) / 2,
    };
}

export interface ITerritoryCellSafeViewportInput {
    readonly layout: Pick<ITerritoryMapLayout, 'width' | 'height' | 'points'>;
    readonly cellId: number;
    readonly offset: Readonly<{ x: number; y: number }>;
    readonly viewport: Readonly<{ width: number; height: number }>;
    readonly paddingBottom?: number;
    readonly paddingTop?: number;
    readonly zoom?: number;
    readonly safeTopInset?: number;
    readonly safeBottomInset?: number;
    readonly marginX?: number;
    readonly marginY?: number;
}

/**
 * 判断某一格当前是否已经落在视口的安全可见区（避开顶部 HUD、底部挂件与左右边缘）。
 *
 * 自动推进镜头前先问这一句：目标已经在玩家眼前时只挂抖动提示、不强行拉镜头。
 */
export function isTerritoryCellInSafeViewport(input: ITerritoryCellSafeViewportInput): boolean {
    const point = input.layout?.points?.get(input.cellId);
    if (!point) return false;
    const viewWidth = Number.isFinite(input.viewport.width) ? input.viewport.width : 0;
    const viewHeight = Number.isFinite(input.viewport.height) ? input.viewport.height : 0;
    if (!(viewWidth > 0) || !(viewHeight > 0)) return false;

    const paddingBottom = Number.isFinite(input.paddingBottom)
        ? Math.max(0, input.paddingBottom as number)
        : TERRITORY_MAP_CONTENT_PADDING;
    const paddingTop = Number.isFinite(input.paddingTop)
        ? Math.max(0, input.paddingTop as number)
        : TERRITORY_MAP_CONTENT_PADDING_TOP;
    const zoom = Number.isFinite(input.zoom) && (input.zoom as number) > 0
        ? (input.zoom as number)
        : 1;
    const content = territoryMapContentSize(input.layout as ITerritoryMapLayout, paddingBottom, paddingTop);
    const contentWidth = content.width * zoom;
    const contentHeight = content.height * zoom;
    const shift = territoryMapContentShiftY(paddingBottom, paddingTop) * zoom;
    const offsetX = Number.isFinite(input.offset.x) ? input.offset.x : 0;
    const offsetY = Number.isFinite(input.offset.y) ? input.offset.y : 0;

    // 视口局部坐标：原点在视口中心，x 向右为正，y 向上为正（与 TerritoryMapLayout 同口径）。
    const screenX = point.x * zoom + contentWidth / 2 - viewWidth / 2 - offsetX;
    const screenY = offsetY + point.y * zoom + shift - contentHeight / 2 + viewHeight / 2;

    const marginX = (Number.isFinite(input.marginX) ? Math.max(0, input.marginX as number) : TERRITORY_SAFE_VIEWPORT_MARGIN_X) * zoom;
    const marginY = (Number.isFinite(input.marginY) ? Math.max(0, input.marginY as number) : TERRITORY_SAFE_VIEWPORT_MARGIN_Y) * zoom;
    const topInset = Number.isFinite(input.safeTopInset) ? Math.max(0, input.safeTopInset as number) : paddingTop;
    const bottomInset = Number.isFinite(input.safeBottomInset) ? Math.max(0, input.safeBottomInset as number) : paddingBottom;

    const minScreenX = -viewWidth / 2 + marginX;
    const maxScreenX = viewWidth / 2 - marginX;
    const minScreenY = -viewHeight / 2 + bottomInset + marginY;
    const maxScreenY = viewHeight / 2 - topInset - marginY;

    if (minScreenX > maxScreenX || minScreenY > maxScreenY) return false;
    return screenX >= minScreenX
        && screenX <= maxScreenX
        && screenY >= minScreenY
        && screenY <= maxScreenY;
}
