import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../core/hex/HexGridLayout';
import type { ITerritoryMapLayout } from '../territory/model/TerritoryMapLayout';
import { TERRITORY_MAP_ZOOM_DEFAULT, TERRITORY_MAP_ZOOM_MIN } from '../territory/model/TerritoryMapZoom';

export const PREVIEW_GUIDE_LEVEL_ID = 10005;

export const PREVIEW_GUIDE_DIALOG = 'D18';

const PREVIEW_GUIDE_FRAME_MARGIN = 60;

export interface IPreviewGuideStage {
    readonly levelId: number;
}

export interface IPreviewGuideSite {
    readonly cellId: number;
    readonly buildingId?: string;
}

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

export interface IPreviewGuideFrame {
    readonly x: number;
    readonly y: number;
    readonly zoom: number;
}

export function previewGuideFrame(
    layout: ITerritoryMapLayout,
    fromCellId: number,
    toCellId: number,
    viewport: Readonly<{ width: number; height: number }>,
): IPreviewGuideFrame | null {
    const from = layout.points.get(fromCellId);
    const to = layout.points.get(toCellId);
    if (!from || !to) return null;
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
