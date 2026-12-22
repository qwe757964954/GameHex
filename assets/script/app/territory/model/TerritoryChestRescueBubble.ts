import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    territoryDecorationBubbleWidth,
} from './TerritoryLevelBubble';
import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';


export interface ITerritoryChestRescueBubble {
    readonly cellId: number;
    readonly text: string;
}

export const TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX = 2;
/** 「救救我！」气泡整体缩放（底图 UI + 字体一起放大 1.5 倍；地图与宝箱面板共用同一口径）。 */
export const TERRITORY_RESCUE_BUBBLE_SCALE = 1.5;

export function territoryRescueBubbleLiftOf(modelTop: number | null | undefined): number {
    const top = Number.isFinite(modelTop as number) ? Math.max(0, modelTop as number) : 0;
    return top + TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX
        + TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT * TERRITORY_RESCUE_BUBBLE_SCALE / 2;
}

export function territoryRescueBubbleWidth(textWidth: number): number {
    return territoryDecorationBubbleWidth(textWidth);
}

export function buildTerritoryChestRescueBubbles(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    progress: {
        isAreaPassed(cellId: number): boolean;
        isCellUnlocked(cellId: number): boolean;
        isOwned(cellId: number): boolean;
    },
    revealedCells?: readonly number[] | null,
    previewCells?: readonly number[] | null,
    passedCells?: ReadonlySet<number> | null,
): readonly ITerritoryChestRescueBubble[] {
    if (!rules || rules.size === 0) return [];
    if (!revealedCells || revealedCells.length === 0) return [];
    const bubbles: ITerritoryChestRescueBubble[] = [];
    for (const [cellId, rule] of rules) {
        const text = typeof rule.bubbleText === 'string' ? rule.bubbleText.trim() : '';
        if (!text) continue;
        if (!revealedCells.includes(cellId)) continue;
        const previewed = !!previewCells && previewCells.includes(cellId);
        if (!previewed && !progress.isCellUnlocked(cellId) && !progress.isOwned(cellId)) continue;
        if (progress.isAreaPassed(cellId)) continue;
        // 2026-12-21：267 的「救救我！」挂在女主头顶，但 267 本身被片区收敛成 muted、不一定
        // 变成 owned；整片通过（同组任一格 owned）也算通过 ⇒ 气泡收、救援主角站出来。
        if (passedCells?.has(cellId)) continue;
        bubbles.push(Object.freeze({ cellId, text }));
    }
    bubbles.sort((a, b) => a.cellId - b.cellId);
    return bubbles;
}
