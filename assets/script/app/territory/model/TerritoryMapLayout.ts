import { HEX_GRID_FACE_HEIGHT, buildHexGridLayout, type HexGridPoint, type IHexGridLayout } from '../../../core/hex/HexGridLayout';
import type { TerritoryMapConfig } from './TerritoryMapConfig';

/** 地图格心坐标（已相对整张图包围盒中心平移）。 */
export type ITerritoryMapPoint = HexGridPoint;

export type ITerritoryMapLayout = IHexGridLayout;

/** 沿用共享六边形布局的坐标、包围盒与画家顺序。 */
export function buildTerritoryMapLayout(map: TerritoryMapConfig): ITerritoryMapLayout {
    return buildHexGridLayout(map.rows, map.columns);
}

/** 目标格停在视口中线偏上的抬升量（px），用于避开底部快速寻敌按钮。 */
export const TERRITORY_MAP_VIEW_LIFT = 100;

/**
 * 镜头「滚到某一格」的时长（秒）。
 *
 * 2026-12-03 用户：「领地的镜头移动到下一个地块要平滑的速度，现在有点像跳过去的」。
 * 根因不是曲线，是 `ScrollView.scrollToOffset(vec, 0)` 的第二个参数就是时长 ——
 * 传 0 等于**瞬移**，所有"挪到下一格"都变成一帧之内换画面。
 *
 * 一律走引擎的缓动（`scrollToOffset` 第三参 `attenuated = true`，缓入缓出），
 * 不再自己写 tween：`ScrollView` 内部还要同步边界与惯性，外挂 tween 会打架。
 *
 * ⚠️ 两条路径**故意留在 0**（瞬时落位），别一起改：
 * · 进页面 / 换章的首帧（`resetScroll`）：页面刚出现，从原点滑过去会读成"镜头乱跑"；
 * · 战斗胜利回城：紧接着要量 `cellWorldPoint` 当宝箱起飞点，镜头还在动就会量到半路。
 *
 * 调参只改这一个数：0.3 更利落、0.6 更从容；**不许改回 0**（那就是"跳"）。
 */
export const TERRITORY_MAP_SCROLL_SECONDS = 0.45;

/** 内容层底部留白缺省值（px）。 */
export const TERRITORY_MAP_CONTENT_PADDING = 300;

/** 地图底边与顶部 HUD 框底边的最小间隙（px）。 */
export const TERRITORY_MAP_HUD_GAP = 15;

/** 地图底边与底部挂件上沿允许的最大空当（px）。 */
export const TERRITORY_MAP_BOTTOM_GAP = 50;

/** 量不到底部挂件时的兜底咬入高度（px）。 */
export const TERRITORY_MAP_BOTTOM_INSET = 300;

/**
 * 由视口高与底部挂件咬入高度反算内容层底部留白。
 *
 * 滚到底时地图底边停在挂件上沿上方 `GAP`，即 `pad = inset + GAP`，
 * 结果夹在 `[0, 视口高]`。
 */
export function territoryMapContentPaddingBottom(
    viewportHeight: number,
    bottomInset = TERRITORY_MAP_BOTTOM_INSET,
): number {
    const height = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
    const inset = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : TERRITORY_MAP_BOTTOM_INSET;
    const pad = inset + TERRITORY_MAP_BOTTOM_GAP;
    return height > 0 ? Math.min(height, pad) : pad;
}

/** 内容层顶部留白缺省值（px），运行时由页面注入。 */
export const TERRITORY_MAP_CONTENT_PADDING_TOP = 0;

/** 第一排地块可见顶边高出格心的距离，即半个格面高。 */
export const TERRITORY_MAP_TOP_FACE_RISE = HEX_GRID_FACE_HEIGHT / 2;

/** 第一排完整露出后仍可继续下拉的手感余量（px）。 */
export const TERRITORY_MAP_TOP_BREATH = 60;

/**
 * 由顶部 HUD 底边反算内容层顶部留白。
 *
 * `padTop = hudBottom + GAP + FACE_RISE + BREATH`，非有限值按 0 处理。
 */
export function territoryMapContentPaddingTop(hudBottom: number): number {
    const bottom = Number.isFinite(hudBottom) ? Math.max(0, hudBottom) : 0;
    return bottom + TERRITORY_MAP_HUD_GAP + TERRITORY_MAP_TOP_FACE_RISE + TERRITORY_MAP_TOP_BREATH;
}

/**
 * 地图内容层相对内容层中心的 y 偏移。
 *
 * 底部比顶部多出多少，地图中心就要高出一半，保证地图顶边贴住内容层顶边。
 */
export function territoryMapContentShiftY(
    paddingBottom = TERRITORY_MAP_CONTENT_PADDING,
    paddingTop = TERRITORY_MAP_CONTENT_PADDING_TOP,
): number {
    const bottom = Number.isFinite(paddingBottom) ? Math.max(0, paddingBottom) : TERRITORY_MAP_CONTENT_PADDING;
    const top = Number.isFinite(paddingTop) ? Math.max(0, paddingTop) : TERRITORY_MAP_CONTENT_PADDING_TOP;
    return (bottom - top) / 2;
}

/** ScrollView 内容层尺寸 = 地图包围盒 + 顶部与底部留白。 */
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

/**
 * 将地图格心换算为 ScrollView 从左上角计量的滚动偏移。
 *
 * `options.zoom`（第 126 批）是相机倍率：内容层（`MapLayer`）被整体缩放了 `zoom`，
 * 而 `ScrollView` 的偏移与可滚区间都在**视口 px** 里量，所以格心、留白、内容层尺寸
 * 三样都要乘上它；`lift` 是**屏幕**偏移（避开底部快速寻敌按钮），不随倍率缩。
 *
 * 不传 / 传脏值按 1 处理 ⇒ 未缩放的调用点（老夹具、单测）行为一字不变。
 */
export function territoryMapOffsetForCell(
    layout: ITerritoryMapLayout,
    cellId: number,
    viewport: Readonly<{ width: number; height: number }>,
    options?: Readonly<{ lift?: number; paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    return territoryMapOffsetForPoint(layout, layout.points.get(cellId), viewport, options);
}

/**
 * 同一套推导，但目标可以是**任意内容层坐标**（不限于格心）。
 *
 * 关卡预告要用「章节建筑 ↔ BOSS 格连线的中点」当落点（用户 12-09），那不是任何一个格心；
 * 居中公式必须与 {@link territoryMapOffsetForCell} 共用一份，否则两条路径的可滚上限、
 * 留白与倍率迟早对不上（差一截的表现就是"停在半路"）。
 *
 * `point` 传空 ⇒ `{0,0}`（与原口径一致：缺格就当原点，不抛）。
 */
export function territoryMapOffsetForPoint(
    layout: ITerritoryMapLayout,
    point: Readonly<{ x: number; y: number }> | undefined | null,
    viewport: Readonly<{ width: number; height: number }>,
    options?: Readonly<{ lift?: number; paddingBottom?: number; paddingTop?: number; zoom?: number }>,
): ITerritoryMapPoint {
    if (!point) return { x: 0, y: 0 };

    const lift = options?.lift ?? TERRITORY_MAP_VIEW_LIFT;
    const paddingBottom = options?.paddingBottom ?? TERRITORY_MAP_CONTENT_PADDING;
    const paddingTop = options?.paddingTop ?? TERRITORY_MAP_CONTENT_PADDING_TOP;
    const zoom = Number.isFinite(options?.zoom) && (options?.zoom as number) > 0 ? options?.zoom as number : 1;
    const width = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0;
    const height = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const content = territoryMapContentSize(layout, paddingBottom, paddingTop);
    const contentWidth = content.width * zoom;
    const contentHeight = content.height * zoom;
    const maxX = Math.max(0, contentWidth - width);
    const maxY = Math.max(0, contentHeight - height);
    // 内容层纵向偏移（`applyContentShift` 写在**每个子节点**上）同样被内容层缩放带着走。
    const shift = territoryMapContentShiftY(paddingBottom, paddingTop) * zoom;
    return {
        x: Math.min(maxX, Math.max(0, point.x * zoom + contentWidth / 2 - width / 2)),
        y: Math.min(maxY, Math.max(0, contentHeight / 2 - shift - height / 2 - point.y * zoom + lift)),
    };
}

/**
 * 留白（顶部 / 底部）更新后，换算保持当前视角不动的新滚动偏移，并夹进新可滚区间。
 *
 * 推导：任意地图点 `p` 在视口中的纵坐标满足 `viewY = vpH/2 - (layoutH/2 + padTop)·z + offsetY + p.y·z`，
 * 因此 `padTop` 变化 `ΔT` 时将 `offsetY` 同步补偿 `ΔT·z` 即可保持画面零跳动，同时把新的上下留白纳入可滚上限。
 */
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
