import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    territoryDecorationBubbleWidth,
} from './TerritoryLevelBubble';


export const TERRITORY_MONSTER_BUBBLE_HEIGHT = TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT;

export const TERRITORY_MONSTER_BUBBLE_FONT_SIZE = 16;
export const TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT = 20;

export const TERRITORY_MONSTER_BUBBLE_GAP = 4;

export const TERRITORY_MONSTER_BUBBLE_HEAD_RATIO = 0.78;

export function territoryMonsterBubbleLift(bodyHeight: number): number {
    const height = Number.isFinite(bodyHeight) && bodyHeight > 0 ? bodyHeight : 0;
    return height * TERRITORY_MONSTER_BUBBLE_HEAD_RATIO
        + TERRITORY_MONSTER_BUBBLE_GAP
        + TERRITORY_MONSTER_BUBBLE_HEIGHT / 2;
}

export function territoryMonsterBubbleWidth(textWidth: number): number {
    return territoryDecorationBubbleWidth(textWidth);
}

export const TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS = 3;
export const TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS = 12;
export const TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS =
    TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS + TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS;

export function territoryMonsterBubbleVisible(elapsed: number): boolean {
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    return seconds % TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS < TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS;
}

export function territoryMonsterBubblePhaseSeconds(cellId: number, monsterId = 0): number {
    const cell = Number.isFinite(cellId) ? Math.trunc(cellId) : 0;
    const monster = Number.isFinite(monsterId) ? Math.trunc(monsterId) : 0;
    let h = Math.imul(cell + 1, 0x27d4eb2d) ^ Math.imul(monster + 1, 0x85ebca6b);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2545f491);
    h ^= h >>> 13;
    const unit = (h >>> 0) / 4294967296;
    return unit * TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS;
}
