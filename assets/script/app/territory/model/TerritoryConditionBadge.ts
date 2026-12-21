
export const CONDITION_ICON_SCALE = 0.85;

export const CONDITION_VALUE_SCALE = 1.2;

export const TERRITORY_CONDITION_CHEST_GAP = 1;

export const TERRITORY_CONDITION_CHEST_SCALE = 0.665;

export const TERRITORY_CONDITION_BLOCK_LIFT = 3;

export const TERRITORY_CONDITION_FACE_MIN_MARGIN = 1;

export interface ITerritoryConditionBlock {
    readonly rowY: number;
    readonly chestY: number;
    readonly height: number;
}

export function territoryConditionBlockLayout(
    rowHeight: number,
    chestHeight: number,
): ITerritoryConditionBlock {
    const row = Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : 0;
    const chest = Number.isFinite(chestHeight) && chestHeight > 0 ? chestHeight : 0;
    if (chest === 0) return { rowY: 0, chestY: 0, height: row };
    const height = chest + TERRITORY_CONDITION_CHEST_GAP + row;
    return {
        rowY: -height / 2 + row / 2 + TERRITORY_CONDITION_BLOCK_LIFT,
        chestY: height / 2 - chest / 2 + TERRITORY_CONDITION_BLOCK_LIFT,
        height,
    };
}
