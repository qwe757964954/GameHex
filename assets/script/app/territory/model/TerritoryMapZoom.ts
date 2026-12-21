
export const TERRITORY_MAP_ZOOM_DEFAULT = 1;

export const TERRITORY_MAP_ZOOM_MIN = 0.6;

export const TERRITORY_MAP_ZOOM_MAX = 1.2;

export const TERRITORY_MAP_ZOOM_WHEEL_STEP = 0.12;

export function territoryMapClampZoom(scale: number): number {
    if (!Number.isFinite(scale)) return TERRITORY_MAP_ZOOM_DEFAULT;
    return Math.min(TERRITORY_MAP_ZOOM_MAX, Math.max(TERRITORY_MAP_ZOOM_MIN, scale));
}

export function territoryMapWheelZoom(current: number, scrollDelta: number): number {
    if (!Number.isFinite(scrollDelta) || scrollDelta === 0) return current;
    const step = scrollDelta > 0 ? TERRITORY_MAP_ZOOM_WHEEL_STEP : -TERRITORY_MAP_ZOOM_WHEEL_STEP;
    return current * (1 + step);
}

export interface ITerritoryMapZoomSize {
    readonly width: number;
    readonly height: number;
}

export interface ITerritoryMapZoomOffset {
    readonly x: number;
    readonly y: number;
}

export interface ITerritoryMapCamera {
    readonly chapterId: number;
    readonly zoom: number;
    readonly offsetX: number;
    readonly offsetY: number;
}

export function territoryMapCameraOffset(
    camera: Pick<ITerritoryMapCamera, 'zoom' | 'offsetX' | 'offsetY'>,
    content: ITerritoryMapZoomSize,
    viewport: ITerritoryMapZoomSize,
): ITerritoryMapZoomOffset {
    const zoom = territoryMapClampZoom(camera.zoom);
    const contentWidth = Math.max(0, Number.isFinite(content.width) ? content.width : 0) * zoom;
    const contentHeight = Math.max(0, Number.isFinite(content.height) ? content.height : 0) * zoom;
    const viewWidth = Math.max(0, Number.isFinite(viewport.width) ? viewport.width : 0);
    const viewHeight = Math.max(0, Number.isFinite(viewport.height) ? viewport.height : 0);
    const x = Number.isFinite(camera.offsetX) ? camera.offsetX : 0;
    const y = Number.isFinite(camera.offsetY) ? camera.offsetY : 0;
    return {
        x: Math.min(Math.max(0, contentWidth - viewWidth), Math.max(0, x)),
        y: Math.min(Math.max(0, contentHeight - viewHeight), Math.max(0, y)),
    };
}

/**
 * 由内容层节点位置反解 `cc.ScrollView.scrollToOffset` 口径的滚动偏移（向右 / 向下为正）。
 *
 * 运行期 `MapLayer.position` 是相对视口（`MapViewport` 锚点居中）的坐标；引擎 3.8.8
 * `scroll-view.ts` 的定向口径：视口左边界 `-vw/2`，`scrollToOffset(offset, 0)` 后
 * 内容左边 = `-vw/2 - offset.x`（内容锚点居中 ⇒ 内容左边 = `position.x - content.width/2`），
 * 移项得 `offset.x = (content.width - vw) / 2 - position.x`。纵向相反：
 * 内容顶边 = `vh/2 + offset.y` = `position.y + content.height/2`
 * ⇒ `offset.y = position.y + content.height/2 - vh/2`。
 *
 * 不能用「`vw/2 - 内容左边`」：那会多出一个 `vw`（视口 720 时横滚永远偏右 720，
 * 缩放钉锚 / 留白补偿 / 战斗回城恢复相机都跟着偏）。也不用引擎 `getScrollOffset()`：
 * 它的 x 符号与 `scrollToOffset` 相反（实测 offset=(100,200) 时返 (-100,200)），混用一次横滚反号。
 */
export function territoryMapScrollOffsetOf(
    position: ITerritoryMapZoomOffset,
    content: ITerritoryMapZoomSize,
    viewport: ITerritoryMapZoomSize,
): ITerritoryMapZoomOffset {
    const cW = Number.isFinite(content.width) ? Math.max(0, content.width) : 0;
    const cH = Number.isFinite(content.height) ? Math.max(0, content.height) : 0;
    const vW = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0;
    const vH = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const px = Number.isFinite(position.x) ? position.x : 0;
    const py = Number.isFinite(position.y) ? position.y : 0;
    return {
        x: (cW - vW) / 2 - px,
        y: py + cH / 2 - vH / 2,
    };
}

export function territoryMapZoomPinnedOffset(input: Readonly<{
    content: ITerritoryMapZoomSize;
    viewport: ITerritoryMapZoomSize;
    offset: ITerritoryMapZoomOffset;
    anchor: Readonly<{ x: number; y: number }>;
    fromZoom: number;
    toZoom: number;
}>): ITerritoryMapZoomOffset {
    const from = Number.isFinite(input.fromZoom) && input.fromZoom > 0 ? input.fromZoom : TERRITORY_MAP_ZOOM_DEFAULT;
    const to = Number.isFinite(input.toZoom) && input.toZoom > 0 ? input.toZoom : TERRITORY_MAP_ZOOM_DEFAULT;
    const width = Math.max(0, Number.isFinite(input.content.width) ? input.content.width : 0);
    const height = Math.max(0, Number.isFinite(input.content.height) ? input.content.height : 0);
    const viewWidth = Math.max(0, Number.isFinite(input.viewport.width) ? input.viewport.width : 0);
    const viewHeight = Math.max(0, Number.isFinite(input.viewport.height) ? input.viewport.height : 0);
    const offsetX = Number.isFinite(input.offset.x) ? input.offset.x : 0;
    const offsetY = Number.isFinite(input.offset.y) ? input.offset.y : 0;
    const anchorX = Number.isFinite(input.anchor.x) ? input.anchor.x : 0;
    const anchorY = Number.isFinite(input.anchor.y) ? input.anchor.y : 0;

    const localX = (anchorX + viewWidth / 2 + offsetX - width * from / 2) / from;
    const localY = (anchorY - viewHeight / 2 - offsetY + height * from / 2) / from;

    const maxX = Math.max(0, width * to - viewWidth);
    const maxY = Math.max(0, height * to - viewHeight);
    const x = -viewWidth / 2 + width * to / 2 + localX * to - anchorX;
    const y = anchorY - viewHeight / 2 + height * to / 2 - localY * to;
    return {
        x: Math.min(maxX, Math.max(0, x)),
        y: Math.min(maxY, Math.max(0, y)),
    };
}
