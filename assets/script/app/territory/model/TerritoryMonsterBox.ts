
export interface ITerritoryMonsterBox {
    readonly cellId: number;
    readonly lv: number;
}

export function readTerritoryMonsterBox(raw: unknown): ITerritoryMonsterBox | null {
    if (!raw || typeof raw !== 'object') return null;
    const record = raw as { cellId?: unknown; lv?: unknown };
    const cellId = Number(record.cellId);
    const lv = Number(record.lv);
    if (!Number.isInteger(cellId) || cellId < 0) return null;
    if (!Number.isInteger(lv) || lv < 0) return null;
    return { cellId, lv };
}

export function readTerritoryMonsterBoxes(raw: unknown, maxCell?: number): ITerritoryMonsterBox[] {
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) return [];
    const limit = typeof maxCell === 'number' && Number.isFinite(maxCell) && maxCell > 0 ? maxCell : Infinity;
    const byCell = new Map<number, ITerritoryMonsterBox>();
    for (const item of raw) {
        const box = readTerritoryMonsterBox(item);
        if (!box || box.cellId >= limit) continue;
        byCell.set(box.cellId, box);
    }
    return Array.from(byCell.values()).sort((a, b) => a.cellId - b.cellId);
}

export function withTerritoryMonsterBox(
    boxes: readonly ITerritoryMonsterBox[],
    box: ITerritoryMonsterBox,
): ITerritoryMonsterBox[] {
    const byCell = new Map<number, ITerritoryMonsterBox>();
    for (const item of boxes) byCell.set(item.cellId, item);
    byCell.set(box.cellId, box);
    return Array.from(byCell.values()).sort((a, b) => a.cellId - b.cellId);
}

export function territoryMonsterBoxLvByCell(
    boxes: readonly ITerritoryMonsterBox[] | null | undefined,
): ReadonlyMap<number, number> {
    const levels = new Map<number, number>();
    if (!boxes) return levels;
    for (const box of boxes) levels.set(box.cellId, box.lv);
    return levels;
}
