import { TERRITORY_SITE_TYPE, territoryNeighbors, type TerritoryMapConfig, type TerritorySite } from './TerritoryMapConfig';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';

const TERRITORY_MAINLINE_LEVEL_ID_MIN = 10001;
const TERRITORY_MAINLINE_LEVEL_ID_MAX = 20000;

export const TERRITORY_MAIN_ROAD_TILE_ART = 'img_land_04';

export interface ITerritoryMainRoadProgress {
    isCellUnlocked(cellId: number): boolean;
    isOwned(cellId: number): boolean;
    isAreaPassed(cellId: number): boolean;
}

interface IMainlineStageNode {
    readonly levelId: number;
    readonly mainCellId: number;
    readonly cells: readonly number[];
    readonly isBoss: boolean;
    readonly coloredCells: readonly number[];
}

function isMainlineStage(stage: TerritoryCampaignStage | undefined): boolean {
    if (!stage) return false;
    return stage.levelId >= TERRITORY_MAINLINE_LEVEL_ID_MIN
        && stage.levelId < TERRITORY_MAINLINE_LEVEL_ID_MAX;
}

function isMainlineBattleSite(site: TerritorySite): boolean {
    return site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss;
}

function hasBuilding(site: TerritorySite): boolean {
    return typeof site.buildingId === 'string' && site.buildingId.trim() !== '';
}

function siteCellsOf(site: TerritorySite): number[] {
    const out: number[] = [];
    const has = new Set<number>();
    for (const cell of [site.cellId, ...(site.footprint ?? [])]) {
        if (has.has(cell)) continue;
        has.add(cell);
        out.push(cell);
    }
    return out;
}

function sortedNeighbors(cellId: number, map: Pick<TerritoryMapConfig, 'rows' | 'columns'>): number[] {
    return territoryNeighbors(cellId, map).sort((a, b) => b - a);
}

function comparePathPreference(a: readonly number[], b: readonly number[]): number {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
        if (a[i] !== b[i]) return b[i] - a[i];
    }
    return a.length - b.length;
}

function shortestPathBetween(
    source: number,
    target: number,
    allowed: (cellId: number) => boolean,
    map: Pick<TerritoryMapConfig, 'rows' | 'columns'>,
): number[] | null {
    if (source === target) return allowed(source) ? [source] : null;
    if (!allowed(source) || !allowed(target)) return null;
    interface IFrontier {
        readonly path: readonly number[];
        readonly cellId: number;
    }
    const frontier: IFrontier[] = [{ path: [source], cellId: source }];
    frontier.sort((a, b) => (a.path.length - b.path.length) || comparePathPreference(a.path, b.path));
    const visited = new Set<number>();
    while (frontier.length > 0) {
        let bestIndex = 0;
        for (let i = 1; i < frontier.length; i += 1) {
            const a = frontier[i];
            const b = frontier[bestIndex];
            if (a.path.length < b.path.length
                || (a.path.length === b.path.length && comparePathPreference(a.path, b.path) < 0)) {
                bestIndex = i;
            }
        }
        const current = frontier.splice(bestIndex, 1)[0];
        if (visited.has(current.cellId)) continue;
        visited.add(current.cellId);
        if (current.cellId === target) return current.path.slice();
        for (const neighbor of sortedNeighbors(current.cellId, map)) {
            if (visited.has(neighbor) || !allowed(neighbor)) continue;
            frontier.push({ path: [...current.path, neighbor], cellId: neighbor });
        }
    }
    return null;
}

function mainlineStageNodesOf(
    map: Pick<TerritoryMapConfig, 'rows' | 'columns' | 'startCellId' | 'sites'>,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
): IMainlineStageNode[] {
    const groups = new Map<number, TerritorySite[]>();
    for (const site of map.sites) {
        if (!isMainlineBattleSite(site)) continue;
        const stage = stageByCell.get(site.cellId);
        if (!isMainlineStage(stage)) continue;
        const levelId = (stage as TerritoryCampaignStage).levelId;
        const list = groups.get(levelId);
        if (list) list.push(site);
        else groups.set(levelId, [site]);
    }
    const out: IMainlineStageNode[] = [];
    for (const [levelId, list] of groups) {
        const cells = new Set<number>();
        let mainCellId = Number.POSITIVE_INFINITY;
        let buildingCellId = Number.POSITIVE_INFINITY;
        let isBoss = false;
        for (const site of list) {
            if (site.type === TERRITORY_SITE_TYPE.Boss) isBoss = true;
            if (site.cellId < mainCellId) mainCellId = site.cellId;
            if (hasBuilding(site) && site.cellId < buildingCellId) buildingCellId = site.cellId;
            for (const cell of siteCellsOf(site)) cells.add(cell);
        }
        const main = Number.isFinite(buildingCellId) ? buildingCellId : mainCellId;
        const allCells = Array.from(cells);
        out.push({
            levelId,
            mainCellId: main,
            cells: allCells,
            isBoss,
            coloredCells: isBoss ? allCells : [main],
        });
    }
    out.sort((a, b) => a.levelId - b.levelId);
    return out;
}

export function territoryMainRoadCells(
    map: Pick<TerritoryMapConfig, 'rows' | 'columns' | 'startCellId' | 'sites'>,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    progress: ITerritoryMainRoadProgress | null | undefined,
    blockedCells?: ReadonlySet<number>,
): ReadonlySet<number> {
    const empty: ReadonlySet<number> = new Set<number>();
    if (!progress || !map || !map.sites) return empty;
    const total = map.rows * map.columns;
    const inRange = (cellId: number): boolean => Number.isInteger(cellId) && cellId >= 0 && cellId < total;
    const startCellId = map.startCellId;

    const nodes = mainlineStageNodesOf(map, stageByCell);
    const passedStages = nodes.filter((node) => progress.isAreaPassed(node.mainCellId));
    const terminals = new Set<number>();
    terminals.add(startCellId);
    const passedStageCells = new Set<number>();
    for (const stage of passedStages) {
        for (const cell of stage.cells) passedStageCells.add(cell);
        for (const cell of stage.coloredCells) terminals.add(cell);
    }

    const siteBlocked = new Set<number>();
    for (const site of map.sites) {
        if (site.type === TERRITORY_SITE_TYPE.FixedResource) continue;
        for (const cell of siteCellsOf(site)) {
            if (!terminals.has(cell) && !passedStageCells.has(cell)) siteBlocked.add(cell);
        }
    }
    const allowed = (cellId: number): boolean => {
        if (!inRange(cellId)) return false;
        if (terminals.has(cellId)) return true;
        if (siteBlocked.has(cellId)) return false;
        if (blockedCells?.has(cellId)) return false;
        if (passedStageCells.has(cellId)) return true;
        return progress.isCellUnlocked(cellId) || progress.isOwned(cellId) || progress.isAreaPassed(cellId);
    };

    const result = new Set<number>();
    const connected = new Set<number>();
    result.add(startCellId);
    connected.add(startCellId);
    let previousMainCellId = startCellId;
    for (const stage of passedStages) {
        let touchesNetwork = false;
        for (const cell of stage.coloredCells) {
            if (connected.has(cell) || territoryNeighbors(cell, map).some((neighbor) => connected.has(neighbor))) {
                touchesNetwork = true;
                break;
            }
        }
        if (!touchesNetwork) {
            const path = shortestPathBetween(previousMainCellId, stage.mainCellId, allowed, map);
            if (path) {
                for (const cell of path) {
                    result.add(cell);
                    connected.add(cell);
                }
            }
        }
        for (const cell of stage.coloredCells) {
            result.add(cell);
            connected.add(cell);
        }
        for (const cell of stage.cells) connected.add(cell);
        previousMainCellId = stage.mainCellId;
    }
    if (passedStages.length > 0) {
        const lastPassed = passedStages[passedStages.length - 1];
        const nextStage = nodes.find((node) => node.levelId > lastPassed.levelId
            && !progress.isAreaPassed(node.mainCellId));
        if (nextStage) {
            const targetCellId = nextStage.mainCellId;
            const path = shortestPathBetween(
                previousMainCellId,
                targetCellId,
                (cellId) => allowed(cellId) || cellId === targetCellId,
                map,
            );
            if (path) {
                for (const cell of path) {
                    if (cell === targetCellId) continue;
                    result.add(cell);
                    connected.add(cell);
                }
            } else {
                const nextStageCells = new Set(nextStage.cells);
                const fallbackPath = shortestPathBetween(
                    previousMainCellId,
                    targetCellId,
                    (cellId) => nextStageCells.has(cellId) || allowed(cellId),
                    map,
                );
                if (fallbackPath) {
                    for (const cell of fallbackPath) {
                        if (nextStageCells.has(cell)) continue;
                        result.add(cell);
                        connected.add(cell);
                    }
                }
            }
        }
    }
    return result;
}
