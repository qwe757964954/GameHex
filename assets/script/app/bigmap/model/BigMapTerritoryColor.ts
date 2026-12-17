export interface ITerritoryColorRegion {

    readonly id: number;

    readonly hexIds: readonly number[];
}

export enum BigMapTerritoryOwner {
    Self = 'self',
    Other = 'other',
    Neutral = 'neutral',
}

export function bigMapTerritoryOwnerOf(mine: boolean, occupied: boolean): BigMapTerritoryOwner {
    if (mine) return BigMapTerritoryOwner.Self;
    return occupied ? BigMapTerritoryOwner.Other : BigMapTerritoryOwner.Neutral;
}

export function bigMapPlayerBaseColorSlot(
    campId: number,
    slots: ReadonlyMap<number, number>,
): number | null {
    if (!Number.isInteger(campId) || campId <= 0) return null;
    const slot = slots.get(campId);
    return slot === undefined ? null : slot;
}

export function assignTerritoryColorSlots(
    regions: readonly ITerritoryColorRegion[],
    distance: (a: number, b: number) => number,
    paletteSize: number,
    neighborGap = 2,
): Map<number, number> {
    const neighbors = regions.map(() => [] as number[]);
    for (let i = 0; i < regions.length; i += 1) {
        for (let j = i + 1; j < regions.length; j += 1) {
            if (!isNeighbor(regions[i].hexIds, regions[j].hexIds, distance, neighborGap)) continue;
            neighbors[i].push(j);
            neighbors[j].push(i);
        }
    }
    return colorGraph(regions, neighbors, paletteSize);
}

export function assignTerritoryColorSlotsFromAdjacency(
    regions: readonly ITerritoryColorRegion[],
    neighborsOf: (id: number) => readonly number[],
    paletteSize: number,
): Map<number, number> {
    const indexById = new Map<number, number>();
    regions.forEach((region, index) => indexById.set(region.id, index));
    const neighbors = regions.map((region) => neighborsOf(region.id)
        .map((id) => indexById.get(id))
        .filter((index): index is number => index !== undefined && index >= 0));
    return colorGraph(regions, neighbors, paletteSize);
}

function colorGraph(
    regions: readonly ITerritoryColorRegion[],
    neighbors: readonly (readonly number[])[],
    paletteSize: number,
): Map<number, number> {
    const result = new Map<number, number>();
    if (regions.length === 0 || paletteSize <= 0) return result;

    const count = regions.length;
    const slots = new Array<number>(count).fill(-1);
    for (let step = 0; step < count; step += 1) {
        let pick = -1;
        let pickSaturation = -1;
        let pickDegree = -1;
        for (let i = 0; i < count; i += 1) {
            if (slots[i] >= 0) continue;
            const saturation = distinctNeighborColors(neighbors[i], slots);
            const degree = neighbors[i].length;
            if (saturation > pickSaturation || (saturation === pickSaturation && degree > pickDegree)) {
                pick = i;
                pickSaturation = saturation;
                pickDegree = degree;
            }
        }
        if (pick < 0) break;

        const taken = new Set<number>();
        for (const neighbor of neighbors[pick]) {
            if (slots[neighbor] >= 0) taken.add(slots[neighbor]);
        }
        let slot = 0;
        while (slot < paletteSize && taken.has(slot)) slot += 1;
        slots[pick] = slot < paletteSize ? slot : pick % paletteSize;
    }

    regions.forEach((region, index) => result.set(region.id, slots[index]));
    return result;
}

function isNeighbor(
    a: readonly number[],
    b: readonly number[],
    distance: (x: number, y: number) => number,
    gap: number,
): boolean {
    for (const from of a) {
        for (const to of b) {
            if (distance(from, to) <= gap) return true;
        }
    }
    return false;
}

function distinctNeighborColors(neighbors: readonly number[], slots: readonly number[]): number {
    const seen = new Set<number>();
    for (const neighbor of neighbors) {
        const slot = slots[neighbor];
        if (slot >= 0) seen.add(slot);
    }
    return seen.size;
}
