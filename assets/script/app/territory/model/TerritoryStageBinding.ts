import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { type TerritoryMapConfig, type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import { territoryPatrolBattleByCell } from './TerritoryMonsterPatrol';
import type { TerritoryProgress } from './TerritoryProgress';

export interface TerritoryStageBinding {
    site: TerritorySite;
    stage: TerritoryCampaignStage;
}

export interface TerritoryChapterCompletion {
    occupied: number;
    total: number;
    complete: boolean;
}

export function findCurrentTerritoryLevel(
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    progress: TerritoryProgress,
): TerritoryStageBinding | null {
    const candidates: TerritoryStageBinding[] = [];
    for (const site of sites) {
        const stage = stageByCell.get(site.cellId);
        if (!stage) continue;
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        if (progress.isDisabled(site.cellId)) continue;
        if (!isLevelUnlocked(progress, site.cellId)) continue;
        candidates.push({ site, stage });
    }
    const unpassed: { site: TerritorySite; stage: TerritoryCampaignStage }[] = [];
    for (let i = 0; i < candidates.length; i++) {
        if (!progress.isAreaPassed(candidates[i].site.cellId)) {
            unpassed.push(candidates[i]);
        }
    }
    const targets = unpassed.length ? unpassed : candidates;
    const direction = unpassed.length ? 1 : -1;
    targets.sort((a, b) => direction * (a.stage.stage - b.stage.stage || a.stage.levelId - b.stage.levelId)
        || Number(!!b.site.buildingId) - Number(!!a.site.buildingId) || a.site.cellId - b.site.cellId);
    return targets[0] ?? null;
}

export interface ITerritoryStagePassQuery {
    isAreaPassed(cellId: number): boolean;
    isDisabled(cellId: number): boolean;
}

export function findHighestPassedTerritoryLevel(
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    progress: ITerritoryStagePassQuery,
): TerritoryStageBinding | null {
    let best: TerritoryStageBinding | null = null;
    for (const site of sites) {
        const stage = stageByCell.get(site.cellId);
        if (!stage) continue;
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        if (progress.isDisabled(site.cellId)) continue;
        if (!progress.isAreaPassed(site.cellId)) continue;
        if (!best) {
            best = { site, stage };
            continue;
        }
        const better = stage.stage !== best.stage.stage
            ? stage.stage > best.stage.stage
            : stage.levelId !== best.stage.levelId
                ? stage.levelId > best.stage.levelId
                : site.cellId < best.site.cellId;
        if (better) best = { site, stage };
    }
    return best;
}

function isLevelUnlocked(progress: TerritoryProgress, cellId: number): boolean {
    return progress.isAreaPassed(cellId) || progress.isUnlockable(cellId);
}

export function territoryChapterCompletion(
    bindings: readonly TerritoryStageBinding[],
    ownedCells: readonly number[],
): TerritoryChapterCompletion {
    const owned = new Set(ownedCells);
    let occupied = 0;
    for (let i = 0; i < bindings.length; i++) {
        if (owned.has(bindings[i].site.cellId)) occupied += 1;
    }
    const total = bindings.length;
    return { occupied, total, complete: total > 0 && occupied === total };
}

export function chapterFinalBossCell(bindings: readonly TerritoryStageBinding[]): number | null {
    let best: TerritoryStageBinding | null = null;
    for (const binding of bindings) {
        if (binding.site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        if (!best) {
            best = binding;
            continue;
        }
        const byStage = binding.stage.stage - best.stage.stage;
        const byLevel = byStage || (binding.stage.levelId - best.stage.levelId);
        const byCell = byLevel || (binding.site.cellId - best.site.cellId);
        if (byCell > 0) best = binding;
    }
    return best ? best.site.cellId : null;
}

export function bindTerritoryStages(
    sites: readonly TerritorySite[],
    stages: readonly TerritoryCampaignStage[],
): TerritoryStageBinding[] {
    return bindStagesForSiteTypes(sites, stages, [TERRITORY_SITE_TYPE.Stage, TERRITORY_SITE_TYPE.Boss]);
}

export function bindTerritoryBattleStages(
    sites: readonly TerritorySite[],
    stages: readonly TerritoryCampaignStage[],
): TerritoryStageBinding[] {
    return bindStagesForSiteTypes(sites, stages, [TERRITORY_SITE_TYPE.Stage, TERRITORY_SITE_TYPE.Boss, TERRITORY_SITE_TYPE.AsyncPvp]);
}

export function bindTerritoryPatrolStages(
    sites: readonly TerritorySite[],
    stages: readonly TerritoryCampaignStage[],
): TerritoryStageBinding[] {
    const stageById = new Map<number, TerritoryCampaignStage>();
    for (let i = 0; i < stages.length; i++) {
        stageById.set(stages[i].levelId, stages[i]);
    }
    const battleByCell = territoryPatrolBattleByCell(sites);
    const bindings: TerritoryStageBinding[] = [];
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        const levelId = site.patrolLevelId ?? battleByCell.get(site.cellId);
        const stage = levelId === undefined ? undefined : stageById.get(levelId);
        if (stage) bindings.push({ site, stage });
    }
    return bindings;
}

function bindStagesForSiteTypes(
    sites: readonly TerritorySite[],
    stages: readonly TerritoryCampaignStage[],
    siteTypes: readonly TERRITORY_SITE_TYPE[],
): TerritoryStageBinding[] {
    const stageById = new Map<number, TerritoryCampaignStage>();
    for (let i = 0; i < stages.length; i++) {
        stageById.set(stages[i].levelId, stages[i]);
    }
    const usedLevelIds = new Set<number>();
    const bindings: TerritoryStageBinding[] = [];
    for (const site of sites) {
        if (!siteTypes.includes(site.type)) continue;
        const levelId = Number(site.configId);
        const stage = Number.isInteger(levelId) ? stageById.get(levelId) : undefined;
        if (!stage || usedLevelIds.has(stage.levelId)) continue;
        bindings.push({ site, stage });
        usedLevelIds.add(stage.levelId);
    }
    return bindings;
}

export function expandBindingsToAreaSites(
    sites: readonly TerritorySite[],
    bindings: readonly TerritoryStageBinding[],
): Map<number, TerritoryCampaignStage> {
    const stageById = new Map<number, TerritoryCampaignStage>();
    for (let i = 0; i < bindings.length; i++) {
        stageById.set(bindings[i].stage.levelId, bindings[i].stage);
    }
    const byCell = new Map<number, TerritoryCampaignStage>();
    for (const { site, stage } of bindings) byCell.set(site.cellId, stage);
    for (const site of sites) {
        if (byCell.has(site.cellId)) continue;
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss && site.type !== TERRITORY_SITE_TYPE.AsyncPvp) continue;
        const levelId = Number(site.configId);
        if (!Number.isInteger(levelId)) continue;
        const stage = stageById.get(levelId);
        if (stage) byCell.set(site.cellId, stage);
    }
    return byCell;
}
export function applyTerritoryStageUnlocks(
    map: TerritoryMapConfig,
    bindings: readonly TerritoryStageBinding[],
): TerritoryMapConfig {
    const ordered = Array.from(bindings).sort((a, b) => a.stage.stage - b.stage.stage || a.stage.levelId - b.stage.levelId);
    const requiredByCell = new Map<number, number>();
    for (const [index, binding] of ordered.entries()) {
        requiredByCell.set(binding.site.cellId, index === 0 ? map.startCellId : ordered[index - 1].site.cellId);
    }
    const newSites: TerritorySite[] = [];
    for (let i = 0; i < map.sites.length; i++) {
        const site = map.sites[i];
        const prerequisite = requiredByCell.get(site.cellId);
        if (prerequisite === undefined || site.unlock.requiredOpenedCellCount !== undefined) {
            newSites.push(site);
        } else {
            newSites.push({
                ...site,
                unlock: { ...site.unlock, requiredCells: [prerequisite] },
            });
        }
    }
    return {
        ...map,
        sites: newSites,
    };
}
