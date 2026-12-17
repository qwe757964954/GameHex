/**
 * 领地地图相机缩放（第 126 批）。
 *
 * 用户：「领地界面增加一个和战斗内机制一样的相机缩放功能，最大高度和最小值暂定一致」。
 *
 * 「和战斗内一样」= 同一套输入与口径（战斗侧在 `zcds/view/ZCGameHUDView` 的
 * `stepPinch` / `onMapMouseWheel` / `applyMapZoom`）：
 *
 * · **双指捏合**：`倍率 = 落指那一刻的倍率 × (当前指间距 / 落指指间距)`，锚点取两指中点；
 * · **滚轮**（桌面预览 / PC）：一格 `×(1 ± {@link TERRITORY_MAP_ZOOM_WHEEL_STEP})`，锚点取鼠标位置；
 * · **锚点钉住**：缩放前后让同一个地图点停在同一个屏幕位置 —— 不钉住就会读成
 *   "缩放 + 平移"（捏合时地图整体被推一下），这是战斗内已经踩过的那条。
 *
 * 区间「暂定一致」= 直接沿用战斗内的缺省档（战斗 `ZC_MAP_ZOOM_MIN/MAX_DEFAULT` = 0.6 / 1.2）。
 * 领地与战斗棋盘同源（20×20 六边格），0.6 倍时内容层仍有 1129×1424，盖得住 720×1112 的视口，
 * 所以这个区间不需要按章调整。将来真要按章配，就把这两个数换成地图 JSON 的字段，
 * 别在页面 / 视图里再写一遍 —— 真源只能有一处。
 */

/** 1 = 设计尺寸（进页面 / 换章都落回这一档）。 */
export const TERRITORY_MAP_ZOOM_DEFAULT = 1;

/** 最远档（镜头最高、看得最多）。与战斗内缺省 `ZC_MAP_ZOOM_MIN_DEFAULT` 一致。 */
export const TERRITORY_MAP_ZOOM_MIN = 0.6;

/** 最近档。与战斗内缺省 `ZC_MAP_ZOOM_MAX_DEFAULT` 一致。 */
export const TERRITORY_MAP_ZOOM_MAX = 1.2;

/** 滚轮一格踩下去的倍率增量（新倍率 = 当前倍率 × (1 ± STEP)），与战斗内同一档。 */
export const TERRITORY_MAP_ZOOM_WHEEL_STEP = 0.12;

/**
 * 把倍率夹进区间。
 *
 * 非有限数（NaN / ±Infinity，只可能来自外部注入或脏的指间距）一律退回 1：
 * 倍率是乘法链，一个 NaN 会把 `MapLayer` 的 scale 与内容层尺寸一起污染成 NaN，
 * 整块地图消失且零报错（同战斗侧 `clampMapZoom` 的理由）。
 */
export function territoryMapClampZoom(scale: number): number {
    if (!Number.isFinite(scale)) return TERRITORY_MAP_ZOOM_DEFAULT;
    return Math.min(TERRITORY_MAP_ZOOM_MAX, Math.max(TERRITORY_MAP_ZOOM_MIN, scale));
}

/** 滚轮一格的目标倍率；`scrollDelta` 是引擎的 `getScrollY()`（正 = 向前滚 = 推近）。 */
export function territoryMapWheelZoom(current: number, scrollDelta: number): number {
    if (!Number.isFinite(scrollDelta) || scrollDelta === 0) return current;
    const step = scrollDelta > 0 ? TERRITORY_MAP_ZOOM_WHEEL_STEP : -TERRITORY_MAP_ZOOM_WHEEL_STEP;
    return current * (1 + step);
}

/** 视口 / 内容层的宽高（都是 px）。 */
export interface ITerritoryMapZoomSize {
    readonly width: number;
    readonly height: number;
}

/** 滚动偏移：`ScrollView` 左上角口径，向右 / 向下为正。 */
export interface ITerritoryMapZoomOffset {
    readonly x: number;
    readonly y: number;
}

/**
 * 领地地图相机快照（章节 + 倍率 + 滚动偏移）。
 *
 * 2026-12-16 用户：「点击任意【关卡】【据点】【巡逻野怪】进入战斗，从战斗场景返回领地时，
 * 要保留进入战斗前的相机位置，不要直接返回初始的相机位置」。
 *
 * 战斗往返会销毁并重建主界面（页面、视图、ScrollView 全部重建），所以这份快照必须随
 * 战斗入口参数带进对局、再由回城参数带回主界面（不落 localStorage、不建模块级暂存）。
 */
export interface ITerritoryMapCamera {
    readonly chapterId: number;
    readonly zoom: number;
    readonly offsetX: number;
    readonly offsetY: number;
}

/** 把相机快照的偏移夹进当前内容层 / 视口的可滚区间，脏值按 0 处理。 */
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
 * 锚点钉住：算出"缩放之后应该是多少滚动偏移"。
 *
 * 坐标系约定（`MapLayer` 是 `cc.ScrollView` 的 content，锚点居中）：
 *
 * · 内容层局部点 `p`（未缩放坐标）在视口里的位置：
 *   `x = -vw/2 - offset.x + W·z/2 + p·z`、`y = vh/2 + offset.y - H·z/2 + p·z`
 *   （`W/H` = **未缩放**的内容层尺寸，`z` = 倍率）；
 *   注意 `offset` 的方向：`offset` 变大 = 内容往左上走（`x` 变小、`y` 变大），
 *   这正是 `scrollToOffset` 的口径（0 = 内容左上角贴住视口左上角）。
 * · 先按缩放前的 `(offset, fromZoom)` 反解出锚点底下那个局部点 `p`，
 *   再让 `p` 在 `toZoom` 下仍落在同一个 `anchor` 上 ⇒ 解出新的 `offset`；
 * · 最后夹进 `[0, 内容层尺寸 × 新倍率 − 视口]`（`ScrollView` 自己的可滚区间）。
 *
 * 与 `territoryMapOffsetForCell` 是同一套推导：把 `p = 格心`、`anchor = (0, lift)`
 * 代进来，解出的 `offset` 与那条公式逐项相同（`lift` 是"停在中心偏上 100px"，
 * y 向上为正 ⇒ 锚点 y 取正数）。
 *
 * @param input 缩放输入（`anchor` 为视口局部坐标，**原点在视口中心、y 向上**，与 `convertToNodeSpaceAR` 同向）。
 */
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

    // 锚点底下的内容层局部点（缩放前）。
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
