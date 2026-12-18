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

export function territoryRescueBubbleLiftOf(modelTop: number | null | undefined): number {
    const top = Number.isFinite(modelTop as number) ? Math.max(0, modelTop as number) : 0;
    return top + TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX + TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT / 2;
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
        bubbles.push(Object.freeze({ cellId, text }));
    }
    bubbles.sort((a, b) => a.cellId - b.cellId);
    return bubbles;
}
