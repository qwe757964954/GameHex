import { hexGridNeighborIds } from '../hex/HexGridLayout';

export interface ITerritoryRandomCellOpenInput {
    readonly cellId: number;
    readonly rows: number;
    readonly columns: number;
    readonly candidateCells: readonly number[];
    readonly openedCells: readonly number[] | ReadonlySet<number>;
    readonly silver: number;
    readonly stamina: number;
    readonly silverCost: number;
    readonly staminaCost: number;
}

export type TerritoryRandomCellOpenCheck =
    | { readonly ok: true }
    | { readonly ok: false; readonly reason: 'notCandidate' | 'alreadyOpen' | 'needsNeighbor' | 'silver' | 'stamina' };

type TerritoryCellCollection = readonly number[] | ReadonlySet<number>;

function isCellSet(cells: TerritoryCellCollection): cells is ReadonlySet<number> {
    return !Array.isArray(cells);
}

function containsCell(cells: TerritoryCellCollection, cellId: number): boolean {
    return isCellSet(cells) ? cells.has(cellId) : cells.includes(cellId);
}

function asCellSet(cells: TerritoryCellCollection): ReadonlySet<number> {
    return cells instanceof Set ? cells : new Set(cells);
}

export function canOpenTerritoryRandomCell(input: ITerritoryRandomCellOpenInput): TerritoryRandomCellOpenCheck {
    const { cellId, rows, columns } = input;
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= rows * columns
        || !input.candidateCells.includes(cellId)) return { ok: false, reason: 'notCandidate' };
    const opened = asCellSet(input.openedCells);
    if (opened.has(cellId)) return { ok: false, reason: 'alreadyOpen' };
    if (!hexGridNeighborIds(cellId, rows, columns).some((neighbor) => opened.has(neighbor))) {
        return { ok: false, reason: 'needsNeighbor' };
    }
    if (!Number.isFinite(input.silver) || input.silver < input.silverCost) {
        return { ok: false, reason: 'silver' };
    }
    if (!Number.isFinite(input.stamina) || input.stamina < input.staminaCost) {
        return { ok: false, reason: 'stamina' };
    }
    return { ok: true };
}

export interface ITerritoryRandomResourceSelection {
    readonly rows: number;
    readonly columns: number;
    readonly candidateCells: readonly number[];
    readonly occupiedCells: readonly number[];
    readonly blockedCells: readonly number[];
    readonly activeCells: readonly number[];
    readonly claimedCells: readonly number[];
    readonly ownedCells?: readonly number[];
    readonly maxActive: number;
}

export function selectTerritoryRandomResourceCell(
    input: ITerritoryRandomResourceSelection,
    draw: number,
): number | null {
    if (!Number.isSafeInteger(draw) || draw < 0) throw new RangeError('draw must be a non-negative safe integer');
    if (!Number.isInteger(input.rows) || !Number.isInteger(input.columns)
        || input.rows <= 0 || input.columns <= 0
        || !Number.isInteger(input.maxActive) || input.maxActive < 1) {
        throw new RangeError('invalid territory random resource dimensions or maxActive');
    }
    if (input.activeCells.length >= input.maxActive) return null;
    const excluded = new Set([
        ...input.occupiedCells,
        ...input.blockedCells,
        ...input.activeCells,
        ...input.claimedCells,
    ]);
    const total = input.rows * input.columns;
    const eligible = Array.from(new Set(input.candidateCells))
        .filter((cell) => Number.isInteger(cell) && cell >= 0 && cell < total && !excluded.has(cell))
        .sort((a, b) => a - b);
    const owned = new Set(input.ownedCells ?? []);
    const adjacent = owned.size ? eligible.filter((cell) =>
        hexGridNeighborIds(cell, input.rows, input.columns).some((neighbor) => owned.has(neighbor))) : [];
    const pool = adjacent.length ? adjacent : eligible;
    return pool.length ? pool[draw % pool.length] : null;
}

export function canClaimTerritoryRandomResource(
    cellId: number,
    activeCells: TerritoryCellCollection,
    ownedCells: TerritoryCellCollection,
    dimensions: Readonly<{ rows: number; columns: number }>,
): boolean {
    if (!containsCell(activeCells, cellId) || containsCell(ownedCells, cellId)) return false;
    const owned = asCellSet(ownedCells);
    const neighbors = hexGridNeighborIds(cellId, dimensions.rows, dimensions.columns);
    for (let index = 0; index < neighbors.length; index += 1) {
        if (owned.has(neighbors[index])) return true;
    }
    return false;
}

export interface ITerritoryRandomResourceState {
    readonly activeCells: readonly number[];
    readonly claimedCells: readonly number[];
}

export type ITerritoryRandomResourceClaim = ITerritoryRandomResourceState & {
    readonly ok: boolean;
};

export function claimTerritoryRandomResource(
    cellId: number,
    state: ITerritoryRandomResourceState,
    ownedCells: readonly number[],
    dimensions: Readonly<{ rows: number; columns: number }>,
): ITerritoryRandomResourceClaim {
    if (state.claimedCells.includes(cellId)
        || !canClaimTerritoryRandomResource(cellId, state.activeCells, ownedCells, dimensions)) {
        return { ok: false, activeCells: [...state.activeCells], claimedCells: [...state.claimedCells] };
    }
    return {
        ok: true,
        activeCells: state.activeCells.filter((activeCell) => activeCell !== cellId),
        claimedCells: [...state.claimedCells, cellId].sort((a, b) => a - b),
    };
}
