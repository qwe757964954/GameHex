/**
 * 关卡预告引导（2026-12-08）：玩家第一次在地图上看到 1-5 的地块虚影时，镜头拉高、把「章节地图 ↔ BOSS 关」
 * 一起圈进画面，再播一句；演完推近回第一关。
 *
 * 触发时机只有一个：`territoryPreview` 表里 `previewId=2`（target=10005，前置=`previewId 7` ⇒ 第 1 章第 2 关
 * 10002）那一行第一次满足条件 ⇒ 1-5 的格子进了 `previewCells`。也就是说它天然发生在「打完 1-2 回地图」那一拍
 * （清 1-1 时衔接的是卡牌升级引导，两者不抢同一拍），不需要再挂别的业务点。
 *
 * 判据与文案都在表里（`guideStep 10-2` / `guideDialog D18`），这里只放三件**纯**的取景数学：
 * 锚点格（BOSS 关在哪）、取景框（中点 + 倍率）、回位格（第一关）。
 */

import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../core/hex/HexGridLayout';
import type { ITerritoryMapLayout } from '../territory/model/TerritoryMapLayout';
import { TERRITORY_MAP_ZOOM_DEFAULT, TERRITORY_MAP_ZOOM_MIN } from '../territory/model/TerritoryMapZoom';

/** 首次看到这一关的预告时播引导。`10005` = 第 1 章第 5 关。 */
export const PREVIEW_GUIDE_LEVEL_ID = 10005;

/** 这一步的台词组（`guideStep 10-2` 的 `dialogId`）。 */
export const PREVIEW_GUIDE_DIALOG = 'D18';

/**
 * 取景框四周留出的空隙（px，**屏幕**口径）。
 *
 * 两格连线的包围盒贴到屏幕边就会读成「刚好卡住」；留一格面宽的四成左右，既不空也不挤。
 */
export const PREVIEW_GUIDE_FRAME_MARGIN = 60;

/** 地图里认这一关承载格需要的最小信息（`TerritoryCampaignStage` 的子集）。 */
export interface IPreviewGuideStage {
    readonly levelId: number;
}

/** 认「哪一格长着建筑」需要的最小信息（`TerritorySite` 的子集）。 */
export interface IPreviewGuideSite {
    readonly cellId: number;
    readonly buildingId?: string;
}

/**
 * 找这一关在地图上的代表格。
 *
 * 同一关常常占好几格（BOSS 是 7 格花），取景要的是**主地块**：优先挑有 `buildingId`（长着建筑 / BOSS）
 * 的那一格 —— 那才是玩家人眼里的「这一关」，也才和 `Map/Level_<id>` 引导焦点解析出来的格一致。
 * 没有建筑时退到 cellId 最小的那颗（不依赖遍历顺序）。
 *
 * 纯函数、零依赖。找不到（这一关还没披露 / 不在本章）返回 `0`，调用方据此什么也不做。
 */
export function previewGuideAnchorCell(
    previewCells: readonly number[] | undefined,
    stageByCell: ReadonlyMap<number, IPreviewGuideStage> | undefined,
    levelId: number,
    sites?: readonly IPreviewGuideSite[],
): number {
    if (!previewCells || previewCells.length === 0 || !stageByCell) return 0;
    let anchor = 0;
    let building = 0;
    for (const cellId of previewCells) {
        if (stageByCell.get(cellId)?.levelId !== levelId) continue;
        if (anchor === 0 || cellId < anchor) anchor = cellId;
        if (building > 0) continue;
        if (sites?.some(site => site.cellId === cellId && !!site.buildingId)) building = cellId;
    }
    return building > 0 ? building : anchor;
}

/** 预告镜头的取景框：落点（内容层坐标）+ 倍率。 */
export interface IPreviewGuideFrame {
    readonly x: number;
    readonly y: number;
    readonly zoom: number;
}

/**
 * 预告镜头怎么摆：**章节建筑与 BOSS 关连线的中点**落在屏幕正中，倍率拉到「两格刚好都进画面」。
 *
 * 用户 12-09：「不是将镜头居中，而是应该拉高镜头，boss 关卡出现在屏幕内，章节地图和 boss 关卡
 * 坐标连线的中点是屏幕的中心点位」—— 所以：
 * · 落点取两格中点（不是 BOSS 格本身，那样章节地图那一侧会被推出屏幕）；
 * · 倍率取「装得下两格」的最大值（再多就是无谓的空镜，再少就有一格出画），
 *   夹进 `[TERRITORY_MAP_ZOOM_MIN, TERRITORY_MAP_ZOOM_DEFAULT]`：预告只许拉高，不许比常规视角还近。
 *
 * 任一格不在布局里（换章 / 老夹具）返回 `null`，调用方退回「滚到 BOSS 格」的老口径。
 */
export function previewGuideFrame(
    layout: ITerritoryMapLayout,
    fromCellId: number,
    toCellId: number,
    viewport: Readonly<{ width: number; height: number }>,
): IPreviewGuideFrame | null {
    const from = layout.points.get(fromCellId);
    const to = layout.points.get(toCellId);
    if (!from || !to) return null;
    // 两格连线的包围盒（含格面本身，否则边缘那半格会被裁掉）。
    const spanX = Math.abs(to.x - from.x) + HEX_GRID_FACE_WIDTH;
    const spanY = Math.abs(to.y - from.y) + HEX_GRID_FACE_HEIGHT;
    const width = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0;
    const height = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const margin = PREVIEW_GUIDE_FRAME_MARGIN;
    const fitX = spanX > 0 ? (width - margin * 2) / spanX : TERRITORY_MAP_ZOOM_DEFAULT;
    const fitY = spanY > 0 ? (height - margin * 2) / spanY : TERRITORY_MAP_ZOOM_DEFAULT;
    const zoom = Math.min(TERRITORY_MAP_ZOOM_DEFAULT, Math.max(TERRITORY_MAP_ZOOM_MIN, Math.min(fitX, fitY)));
    return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, zoom };
}

/**
 * 预告演完要回的「第一关」格：本章 `levelId` 最小的那一关，优先它的实心建筑格。
 *
 * 用户 12-09：「对话结束再回到 第一关居中的镜头（推近）」—— 推近由调用方把倍率复位到
 * `TERRITORY_MAP_ZOOM_DEFAULT` 完成，这里只负责「回哪一格」。找不到关卡（老夹具）退起始格。
 */
export function previewGuideHomeCell(
    stageByCell: ReadonlyMap<number, IPreviewGuideStage> | undefined,
    sites: readonly IPreviewGuideSite[] | undefined,
    startCellId: number,
): number {
    if (!stageByCell || stageByCell.size === 0) return startCellId;
    let levelId = 0;
    for (const stage of stageByCell.values()) {
        if (levelId === 0 || stage.levelId < levelId) levelId = stage.levelId;
    }
    if (levelId === 0) return startCellId;
    const cells: number[] = [];
    for (const [cellId, stage] of stageByCell) {
        if (stage.levelId === levelId) cells.push(cellId);
    }
    if (cells.length === 0) return startCellId;
    const building = cells.find(cellId => sites?.some(site => site.cellId === cellId && !!site.buildingId));
    return building ?? Math.min(...cells);
}
