export const HEX_GRID_IMAGE_WIDTH = 130;
export const HEX_GRID_IMAGE_HEIGHT = 119;
export const HEX_GRID_FACE_WIDTH = 123;
export const HEX_GRID_FACE_HEIGHT = 90;
export const HEX_GRID_CONTENT_LIFT = 12.5;

export const HEX_GRID_FACE_CENTER_LIFT = 15.5;

export const HEX_GRID_LOGICAL_COLUMN_STEP = 36;
export const HEX_GRID_LOGICAL_ROW_STEP = 42;
export const HEX_GRID_LOGICAL_COLUMN_PHASE = HEX_GRID_LOGICAL_ROW_STEP / 4;

export const HEX_GRID_VIEW_COLUMN_SPACING = 92.25;
export const HEX_GRID_VIEW_ROW_SPACING = 90;
export const HEX_GRID_VIEW_COLUMN_PHASE = HEX_GRID_VIEW_ROW_SPACING / 4;

export function hexGridDistance(from: { row: number; column: number }, to: { row: number; column: number }): number {
    const dq = to.column - from.column;
    const dr = to.row - (to.column + (to.column & 1)) / 2
        - from.row + (from.column + (from.column & 1)) / 2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

export interface HexGridPoint {
    readonly x: number;
    readonly y: number;
}

export interface IHexGridLayout {
    readonly points: ReadonlyMap<number, HexGridPoint>;
    readonly width: number;
    readonly height: number;
    readonly paintOrder: readonly number[];
}

export function hexGridViewPoint(row: number, column: number, rows: number, columns: number): HexGridPoint {
    const logical = hexGridLogicalPoint(row, column, rows, columns);
    return {
        x: logical.x * HEX_GRID_VIEW_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP,
        y: logical.y * HEX_GRID_VIEW_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP,
    };
}

export function hexGridLogicalPoint(row: number, column: number, rows: number, columns: number): HexGridPoint {
    return {
        x: (column - (columns - 1) / 2) * HEX_GRID_LOGICAL_COLUMN_STEP,
        y: ((rows - 1) / 2 - row) * HEX_GRID_LOGICAL_ROW_STEP
            + (column % 2 === 0 ? -HEX_GRID_LOGICAL_COLUMN_PHASE : HEX_GRID_LOGICAL_COLUMN_PHASE),
    };
}

export function buildHexGridLayout(rows: number, columns: number): IHexGridLayout {
    if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows <= 0 || columns <= 0) {
        return { points: new Map(), width: 0, height: 0, paintOrder: [] };
    }
    const raw: { id: number; x: number; y: number }[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = hexGridViewPoint(row, column, rows, columns);
            raw.push({ id: row * columns + column, ...point });
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
        }
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const points = new Map<number, HexGridPoint>();
    for (const point of raw) points.set(point.id, { x: point.x - centerX, y: point.y - centerY });
    raw.sort((a, b) => b.y - a.y || a.x - b.x);
    return {
        points,
        width: maxX - minX + HEX_GRID_IMAGE_WIDTH,
        height: maxY - minY + HEX_GRID_IMAGE_HEIGHT,
        paintOrder: raw.map((point) => point.id),
    };
}

const NEIGHBOR_OFFSETS_EVEN: readonly (readonly [number, number])[] = [
    [-1, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1],
];
const NEIGHBOR_OFFSETS_ODD: readonly (readonly [number, number])[] = [
    [-1, 0], [1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1],
];

export function hexGridNeighborIds(cellId: number, rows: number, columns: number): number[] {
    if (!Number.isInteger(cellId) || !Number.isInteger(rows) || !Number.isInteger(columns)
        || rows <= 0 || columns <= 0 || cellId < 0 || cellId >= rows * columns) return [];
    const row = Math.floor(cellId / columns);
    const column = cellId % columns;
    const offsets = column % 2 === 0 ? NEIGHBOR_OFFSETS_EVEN : NEIGHBOR_OFFSETS_ODD;
    const result: number[] = [];
    for (let index = 0; index < offsets.length; index += 1) {
        const neighborRow = row + offsets[index][0];
        const neighborColumn = column + offsets[index][1];
        if (neighborRow >= 0 && neighborRow < rows && neighborColumn >= 0 && neighborColumn < columns) {
            result.push(neighborRow * columns + neighborColumn);
        }
    }
    return result;
}
