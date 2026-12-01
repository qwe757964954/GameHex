/**
 * 页面级地形底图：`MapViewport` 底边以下那一截该铺什么（纯函数，**不 import `cc`**，可单测）。
 *
 * ## 为什么会有这一套
 *
 * `MapViewport` 是 `MapViewport.bottom = 168` 的 rect `Mask`，底栏一收起（新手引导）就露出
 * 视口底边到屏幕底的那一条 —— 以前往那儿铺一条**云**（`CloudBottomStrip`），云换新表达后
 * 那条云和视口里的云田之间会横着一道硬边，看着像两块不相干的东西叠在一起。
 *
 * 现在改成「**直接露出地图**」：在页面里挂一份与 `MapBackground` **同图、同缩放、同位置**的底图，
 * 每帧镜像它的世界变换 ⇒ 视口里外是同一块地面的延续，没有接缝。
 *
 * ## 为什么要铺多块（而不是一块）
 *
 * 一张底图等比 cover 后未必盖得住整个页面（页面比内容层高，且底图跟着地图滚）。
 * 差的那几块拿同一张图**错缝拼上**：每一行按 `territoryPageBackgroundStagger` 横移一段，
 * 竖缝就不会连成一条直线（用户口径「底图重复铺贴的接缝要有层次」）。
 *
 * 坐标系：**底图没缩放时的本地坐标**（原点 = `MapBackground` 的中心，一格 = 一张图）。
 * 视图把整层按 `MapBackground` 的世界缩放一起缩，所以这里只算"几格开外"。
 */

/** 一块底图的落点（本地坐标；锚点 0.5 ⇒ 这块覆盖 `[x − w/2, x + w/2]`）。 */
export interface ITerritoryPageBackgroundTile {
    readonly x: number;
    readonly y: number;
}

/** 铺贴块数上限：算出来比这还多说明入参（页面 / 底图尺寸）不对，宁可不铺。 */
export const TERRITORY_PAGE_BACKGROUND_MAX_TILES = 48;

/** 错缝比例的区间（占一块宽的比例）—— 太小看不出错开，太大竖向要多吃一整列。 */
export const TERRITORY_PAGE_BACKGROUND_STAGGER_MIN = 0.15;
export const TERRITORY_PAGE_BACKGROUND_STAGGER_MAX = 0.45;

/** 行号 → `[0, 1)` 的确定性噪声（同一个 row 每帧同值 ⇒ 滚动时不会跳）。 */
function rowNoise(row: number): number {
    let h = Math.imul(row | 0, 0x27d4eb2d) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/**
 * 这一行横向错开多少（本地坐标）。`0` 行不错开，其余行按噪声在
 * `[STAGGER_MIN, STAGGER_MAX] × 一块宽` 内取 —— 相邻两行几乎不会撞在同一段上。
 *
 * 非法入参返回 `0`（错开量算错会把整行推出覆盖区，比不错开更糟）。
 */
export function territoryPageBackgroundStagger(row: number, tileWidth: number): number {
    if (!Number.isFinite(row) || !Number.isFinite(tileWidth) || !(tileWidth > 0)) return 0;
    if (row === 0) return 0;
    const span = TERRITORY_PAGE_BACKGROUND_STAGGER_MAX - TERRITORY_PAGE_BACKGROUND_STAGGER_MIN;
    return tileWidth * (TERRITORY_PAGE_BACKGROUND_STAGGER_MIN + span * rowNoise(row));
}

/**
 * 铺满「以底图中心为中心、页面大小」的那一圈底图落点。
 *
 * @param pageWidth / @param pageHeight 页面尺寸（本地坐标；调用方已经把缩放除掉了）
 * @param tileWidth / @param tileHeight 一张底图 cover 之后的尺寸
 * @returns 行优先、确定性的落点数组；入参不合法或块数超上限 ⇒ 空数组（视图退化成不铺）
 */
export function territoryPageBackgroundTiles(
    pageWidth: number,
    pageHeight: number,
    tileWidth: number,
    tileHeight: number,
): ITerritoryPageBackgroundTile[] {
    for (const value of [pageWidth, pageHeight, tileWidth, tileHeight]) {
        if (!Number.isFinite(value) || !(value > 0)) return [];
    }
    const halfW = pageWidth / 2;
    const halfH = pageHeight / 2;
    // 上下各多铺一整行：底图要盖到页面之外，边缘那一条不能露底。
    const rowStart = Math.floor(-halfH / tileHeight) - 1;
    const rowEnd = Math.ceil(halfH / tileHeight) + 1;
    const tiles: ITerritoryPageBackgroundTile[] = [];
    for (let row = rowStart; row <= rowEnd; row += 1) {
        const y = row * tileHeight;
        const stagger = territoryPageBackgroundStagger(row, tileWidth);
        // 错开之后左右要各多算一列，否则错开那一侧会空出一条。
        const colStart = Math.floor((-halfW - stagger) / tileWidth) - 1;
        const colEnd = Math.ceil((halfW - stagger) / tileWidth) + 1;
        for (let col = colStart; col <= colEnd; col += 1) {
            tiles.push({ x: col * tileWidth + stagger, y });
            if (tiles.length > TERRITORY_PAGE_BACKGROUND_MAX_TILES) return [];
        }
    }
    return tiles;
}
