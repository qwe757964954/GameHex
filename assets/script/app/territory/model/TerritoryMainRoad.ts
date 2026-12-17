import { TERRITORY_SITE_TYPE, territoryNeighbors, type TerritoryMapConfig, type TerritorySite } from './TerritoryMapConfig';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';

/**
 * 主线关卡（战斗 id `10001` 起顺延）的号段。
 *
 * 第 1～7 章主线关卡 / 首领的 `levelId` 是 `10001`～`10070`；
 * 异步据点（PVP 据点）是 `20001+`，巡逻宝箱是 `1001+`（走 `battleId` / 独立表）。
 * 所以「只认主线关卡」必须同时卡住站点类型（`stage` / `boss`）与这个号段。
 */
export const TERRITORY_MAINLINE_LEVEL_ID_MIN = 10001;
export const TERRITORY_MAINLINE_LEVEL_ID_MAX = 20000;

/** 主线连接路（橙色成品地块）的美术名：`image/buildings/img_land_04.png`。 */
export const TERRITORY_MAIN_ROAD_TILE_ART = 'img_land_04';

/** 算连接路只需要进度里的三个只读查询。 */
export interface ITerritoryMainRoadProgress {
    isCellUnlocked(cellId: number): boolean;
    isOwned(cellId: number): boolean;
    isAreaPassed(cellId: number): boolean;
}

interface IMainlineStageNode {
    readonly levelId: number;
    /** 主建筑格：组内配了 `buildingId` 的那一格（多个取小 `cellId`，没有则取组内最小 `cellId`）。 */
    readonly mainCellId: number;
    /** 整关地块 footprint 并集（连通判定与可通行范围）。 */
    readonly cells: readonly number[];
    /** 战斗类型：`boss` 关卡整片 footprint 染橙；普通 `stage` 只染主建筑格。 */
    readonly isBoss: boolean;
    /** 这一关实际铺橙色地皮的格子（普通关仅主建筑格；boss 关整块 footprint）。 */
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

/** 这一格是否配了指认的主建筑（空串 / 缺字段都算没配，与 `TerritoryNodeUI` 同口径）。 */
function hasBuilding(site: TerritorySite): boolean {
    return typeof site.buildingId === 'string' && site.buildingId.trim() !== '';
}

/** 站点实际占的全部格（`cellId` + `footprint` 去重）。 */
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

/** 六边形邻格按 cellId 降序：多条同长候选路线按「优先大 id 格」取。 */
function sortedNeighbors(cellId: number, map: Pick<TerritoryMapConfig, 'rows' | 'columns'>): number[] {
    return territoryNeighbors(cellId, map).sort((a, b) => b - a);
}

/** 等长候选取舍：整条格 id 序列从首格起逐位比，先出现更大 `cellId` 的路线优先。 */
function comparePathPreference(a: readonly number[], b: readonly number[]): number {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
        if (a[i] !== b[i]) return b[i] - a[i];
    }
    return a.length - b.length;
}

/**
 * 两个主建筑格之间的最短连接路（1 格宽，只走可通行格）。
 *
 * 距离最近优先；同长度有多条时比较整条格 id 序列（字典序大者优先，等价于每一步
 * 在等距候选里挑大 `cellId`）。走不通返回 `null`（红格 / 未解锁格 / 巡逻宝箱 /
 * PVP 据点不在可通行格里，路到边界即停）。两端相邻时返回 `[source, target]`，
 * 不额外补路格。
 */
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

/** 同关卡节点（同 `levelId`）全部站点合并成一关：主建筑格 + 整关 footprint。 */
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

/**
 * 主线连接路覆盖的格子（橙色 `img_land_04` 地皮，路宽恒为 1 格）：
 * - 初始生成点（`startCellId`，含起始基地格）；
 * - 已通过的主线关卡站点（`stage` / `boss`，`levelId` 在 `10001..19999`）：
 *   **普通关卡只把主建筑格染橙，boss 关卡整块 footprint 染橙**（其余关卡格仍走原有
 *   已通过草地色）；
 * - 相邻两关（按 `levelId` 顺序，起点视作第一关之前的主建筑格）之间，
 *   只用**双方主建筑格**判距离，铺一条 1 格宽的最短连接路：距离最近优先，
 *   同距离优先大 `cellId`；关卡**主建筑格 / 染色格**已与路网相邻 ⇒ 不补路格
 *   （兄弟格没染橙，不算连通：初始格与第一关之间该补的连接格照补）；
 * - 已通过关卡之后的第一关若尚未通过，也**提前展示连接路格**：把 1 格宽连接路
 *   往它的主建筑格方向铺到可通行边界为止（未通过关卡自身地块保持红台面、不染橙）；
 * - 只走已开启 / 已占领 / 已通过的可通行格（固定资源格可作路格），
 *   未通过关卡红格、巡逻宝箱、PVP 异步据点与卡住灰格均不进入。
 *
 * 走不到（被红格等隔断）的关卡不硬铺，保持原规则 —— 路延伸不到就停。
 */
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

    // 非主线关卡的站点格不改色、也不作为连接路穿过；固定资源格允许作为 1 格路格；
    // 已通过主线关卡的整块 footprint（含普通关未染橙的兄弟格）仍可通行 / 作路格。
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
        // 关卡**染色格**（普通关＝主建筑格；boss＝整块 footprint）已与已铺路网相同/相邻
        // ⇒ 不补路格。不能拿整关 footprint 判：普通关未染橙的兄弟格贴着路网不算连通，
        // 否则初始格 367 与第一关主建筑格 328 之间会漏掉 347/348 那格连接路。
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
    // 已通过关卡之后的第一关尚未通过：提前把连接路格铺到它主建筑格门口（目标格本身
    // 仍保持红台面、不染橙）；只走可通行格，走不到就停。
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
                // 2026-12-16 第 259 批：常规寻路到不了主建筑格（典型是 boss 关：主建筑格被自家
                // 整块 footprint 包住，兄弟格全在 `siteBlocked` 里）⇒ 把**下一关自身整块地块**
                // 临时放行接进门口，只把门外的连接路格加入染色（已通过的连接格如 1-4→1-5 的 253
                // 即使 1-5 未解锁 / 待激活 / 待通过，也照常铺橙）；下一关自身地块一律不染橙。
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
