import { type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';


export const TERRITORY_ASYNC_PVP_BUBBLE_TEXT = 'PVP';

export const TERRITORY_PVP_BUBBLE_WIDTH = 94;
export const TERRITORY_PVP_BUBBLE_HEIGHT = 103;
export const TERRITORY_PVP_BUBBLE_SCALE = 0.85;
const TERRITORY_PVP_BUBBLE_BADGE_SCALE = 1 / TERRITORY_PVP_BUBBLE_SCALE;
export const TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE = 69;

export const TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH = 'image/main/hud/hud_avatar_frame/spriteFrame';
export const TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH = 'image/main/hud/hud_level_bg/spriteFrame';

export const TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH = 'image/spawn-region/pvp_clear_frame/spriteFrame';
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH = 'image/spawn-region/pvp_clear_icon/spriteFrame';
export const TERRITORY_PVP_CLEAR_BUBBLE_WIDTH = 94;
export const TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT = 103;
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE = 74;
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y =
    TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT / 2 - 10 - TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE / 2;

export const TERRITORY_PVP_BUBBLE_FRAME_HEIGHT = 45;
export const TERRITORY_PVP_BUBBLE_BODY_BOTTOM_ROW = 36;
export const TERRITORY_PVP_BUBBLE_TAIL_ROWS =
    TERRITORY_PVP_BUBBLE_FRAME_HEIGHT - TERRITORY_PVP_BUBBLE_BODY_BOTTOM_ROW - 1;
export const TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y = TERRITORY_PVP_BUBBLE_TAIL_ROWS / 2;

export interface ITerritoryPortraitFrameGeometry {
    readonly originalSize?: { readonly width: number; readonly height: number } | null;
    readonly offset?: { readonly x: number; readonly y: number } | null;
}

export interface ITerritoryPortraitPosition {
    readonly x: number;
    readonly y: number;
}

function portraitPositionOf(
    canvasWidth: number, canvasHeight: number,
    offsetX: number, offsetY: number, size: number,
): ITerritoryPortraitPosition {
    return {
        x: 0 - offsetX * size / canvasWidth,
        y: TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y - offsetY * size / canvasHeight,
    };
}

function fallbackPortraitPosition(): ITerritoryPortraitPosition {
    return { x: 0, y: TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y };
}

export const TERRITORY_PVP_BUBBLE_PORTRAIT_Y = fallbackPortraitPosition().y;

export function territoryPvpBubblePortraitPosition(
    frame: ITerritoryPortraitFrameGeometry | null | undefined,
    size = TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE,
): ITerritoryPortraitPosition {
    const canvas = frame?.originalSize;
    const offset = frame?.offset;
    if (!canvas || !(canvas.width > 0) || !(canvas.height > 0) || !(size > 0)) {
        return fallbackPortraitPosition();
    }
    return portraitPositionOf(canvas.width, canvas.height,
        offset && Number.isFinite(offset.x) ? offset.x : 0,
        offset && Number.isFinite(offset.y) ? offset.y : 0, size);
}

export type TerritoryBubbleSite = Pick<TerritorySite, 'type'>;

export function territoryLevelBubbleText(
    site: TerritoryBubbleSite | null | undefined,
    stage: TerritoryCampaignStage | null | undefined,
): string | undefined {
    if (site?.type === TERRITORY_SITE_TYPE.AsyncPvp) return TERRITORY_ASYNC_PVP_BUBBLE_TEXT;
    if (!stage) return undefined;
    return `${stage.chapterId}-${stage.stage}`;
}

export interface ITerritoryStagePassedQuery {
    isAreaPassed(cellId: number): boolean;
    isDisabled?(cellId: number): boolean;
}

export function territoryLatestPassedStageLevelId(
    sites: readonly TerritorySite[] | undefined,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage> | undefined,
    progress: ITerritoryStagePassedQuery | null | undefined,
): number {
    if (!sites || !stageByCell || !progress) return 0;
    let best: TerritoryCampaignStage | null = null;
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage) continue;
        if (progress.isDisabled?.(site.cellId)) continue;
        if (!progress.isAreaPassed(site.cellId)) continue;
        if (!best || stage.stage > best.stage
            || (stage.stage === best.stage && stage.levelId > best.levelId)) {
            best = stage;
        }
    }
    return best ? best.levelId : 0;
}

export const TERRITORY_DECORATION_BUBBLE_SECONDS = 3;

export const TERRITORY_DECORATION_BUBBLE_FRAME_PATH = 'image/spawn-region/decor_bubble/spriteFrame';

export const TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH = 94;
export const TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT = 45;

export const TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW = 36;

export const TERRITORY_DECORATION_BUBBLE_TAIL_ROWS =
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT - TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW - 1;

export const TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y =
    TERRITORY_DECORATION_BUBBLE_TAIL_ROWS / 2;

export const TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y = 0;

export const TERRITORY_DECORATION_BUBBLE_TEXT_Y =
    TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y + TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y;

export const TERRITORY_DECORATION_BUBBLE_MIN_WIDTH = 88;

export const TERRITORY_DECORATION_BUBBLE_MAX_WIDTH = 320;

export const TERRITORY_DECORATION_BUBBLE_PADDING_X = 16;

export function territoryDecorationBubbleWidth(textWidth: number): number {
    if (!(textWidth > 0) || !Number.isFinite(textWidth)) return TERRITORY_DECORATION_BUBBLE_MIN_WIDTH;
    const width = Math.ceil(textWidth + TERRITORY_DECORATION_BUBBLE_PADDING_X * 2);
    return Math.min(TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
        Math.max(TERRITORY_DECORATION_BUBBLE_MIN_WIDTH, width));
}

export function territoryDecorationBubbleText(
    site: unknown,
    bubbleText: string | null | undefined,
): string {
    if (site !== null && site !== undefined) return '';
    return typeof bubbleText === 'string' ? bubbleText.trim() : '';
}
