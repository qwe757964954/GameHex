
export interface IHexStaggerCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

export function territoryHexStaggerDelays<T extends IHexStaggerCell>(
    cells: readonly T[],
    gapSeconds: number,
    capSeconds: number,
): ReadonlyMap<number, number> {
    const delays = new Map<number, number>();
    if (cells.length === 0) return delays;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const cell of cells) {
        if (cell.x < minX) minX = cell.x;
        if (cell.x > maxX) maxX = cell.x;
        if (cell.y < minY) minY = cell.y;
        if (cell.y > maxY) maxY = cell.y;
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const ordered: { cell: T; distance: number }[] = [];
    for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - centerX;
        const dy = cell.y - centerY;
        ordered.push({
            cell,
            distance: dx * dx + dy * dy,
        });
    }
    ordered.sort((a, b) => (a.distance !== b.distance ? a.distance - b.distance : a.cell.cellId - b.cell.cellId));

    for (let index = 0; index < ordered.length; index++) {
        delays.set(ordered[index].cell.cellId, Math.min(capSeconds, index * gapSeconds));
    }
    return delays;
}
