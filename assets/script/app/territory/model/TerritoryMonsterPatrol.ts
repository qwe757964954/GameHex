import { TERRITORY_SITE_TYPE, territoryNeighbors, type TerritoryMapConfig, type TerritorySite } from './TerritoryMapConfig';

export const TERRITORY_MONSTER_PATROL_STEP_MS = 1600;

export const TERRITORY_PATROL_DIM_RGB: readonly [number, number, number] = Object.freeze([0x82, 0x82, 0x82] as const);
export const TERRITORY_PATROL_EDGE_RGB: readonly [number, number, number] = Object.freeze([251, 73, 105] as const);
export const TERRITORY_PATROL_OUTLINE_SCALE = 1.08;
export const TERRITORY_PATROL_OUTLINE_EFFECT_PATH = 'shaders/unit-outline-copy';

export interface ITerritoryMonsterPatrol {
    readonly cellId: number;
    readonly monsterId: number;
    readonly route: readonly number[];
}

function territoryPatrolGroupKey(site: TerritorySite): string {
    return site.id;
}

export function territoryPatrolBattleByCell(
    sites: readonly TerritorySite[],
): ReadonlyMap<number, number> {
    const battleByCell = new Map<number, number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        if (site.battleId === undefined) continue;
        battleByCell.set(site.cellId, site.battleId);
    }
    return battleByCell;
}

export function territoryPatrolPassedCells(
    sites: readonly TerritorySite[],
    progress: { isOwned(cellId: number): boolean },
): ReadonlySet<number> {
    const battleByCell = territoryPatrolBattleByCell(sites);
    const passedBattles = new Set<number>();
    for (const [cellId, battleId] of battleByCell) {
        if (progress.isOwned(cellId)) passedBattles.add(battleId);
    }
    const out = new Set<number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        const battleId = battleByCell.get(site.cellId);
        if (battleId === undefined || !passedBattles.has(battleId)) continue;
        out.add(site.cellId);
        for (const cell of site.footprint) out.add(cell);
    }
    return out;
}

export function territoryPatrolAnchorCell(
    site: TerritorySite,
    sites: readonly TerritorySite[],
): number {
    if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) return site.cellId;
    let anchor: number | null = null;
    for (const item of sites) {
        if (item.type !== TERRITORY_SITE_TYPE.PatrolChest || item.id !== site.id) continue;
        if (!item.patrolId) continue;
        if (item.cellId === site.cellId) return item.cellId;
        if (anchor === null || item.cellId < anchor) anchor = item.cellId;
    }
    return anchor ?? site.cellId;
}

export function territoryPatrolAnchorByCell(sites: readonly TerritorySite[]): ReadonlyMap<number, number> {
    const anchors = new Map<string, number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest || !site.patrolId) continue;
        const key = territoryPatrolGroupKey(site);
        anchors.set(key, Math.min(anchors.get(key) ?? site.cellId, site.cellId));
    }

    const byCell = new Map<number, number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        const anchor = anchors.get(territoryPatrolGroupKey(site));
        if (anchor === undefined) continue;
        byCell.set(site.cellId, site.patrolId ? site.cellId : anchor);
    }

    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest || !anchors.has(territoryPatrolGroupKey(site))) continue;
        const anchor = byCell.get(site.cellId);
        if (anchor === undefined) continue;
        for (const cell of site.footprint) {
            if (!byCell.has(cell)) byCell.set(cell, anchor);
        }
    }
    return byCell;
}

function territoryRouteCells(sites: readonly TerritorySite[]): ReadonlyMap<string, ReadonlySet<number>> {
    const cellsByGroup = new Map<string, Set<number>>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        const key = territoryPatrolGroupKey(site);
        let cells = cellsByGroup.get(key);
        if (!cells) {
            cells = new Set<number>();
            cellsByGroup.set(key, cells);
        }
        for (const cell of site.footprint) cells.add(cell);
    }
    return cellsByGroup;
}

export function buildTerritoryMonsterPatrols(
    map: TerritoryMapConfig,
    progress: { isCellUnlocked(cellId: number): boolean; isOwned(cellId: number): boolean },
): readonly ITerritoryMonsterPatrol[] {
    const cellsByGroup = territoryRouteCells(map.sites);
    const patrols: ITerritoryMonsterPatrol[] = [];
    for (const site of map.sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest || !site.patrolId) continue;
        const cells = cellsByGroup.get(territoryPatrolGroupKey(site));
        if (!cells) continue;
        let allUnlockedOrOwned = true;
        for (const cell of cells) {
            if (!progress.isCellUnlocked(cell) && !progress.isOwned(cell)) {
                allUnlockedOrOwned = false;
                break;
            }
        }
        if (!allUnlockedOrOwned) continue;
        const route = [site.cellId];
        const visited = new Set(route);
        const visit = (cellId: number): void => {
            for (const neighbor of territoryNeighbors(cellId, map)) {
                if (!cells.has(neighbor) || visited.has(neighbor)) continue;
                visited.add(neighbor);
                route.push(neighbor);
                visit(neighbor);
                route.push(cellId);
            }
        };
        visit(site.cellId);
        if (route.length > 1) route.pop();
        patrols.push({ cellId: site.cellId, monsterId: site.patrolId, route });
    }
    return patrols;
}

export function territoryPatrolChestPreview(
    site: TerritorySite,
    previewCells?: readonly number[] | null,
): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) return false;
    if (!site.patrolId) return false;
    return !!previewCells && previewCells.includes(site.cellId);
}
