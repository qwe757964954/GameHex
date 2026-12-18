import { type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';
import { territoryLatestPassedStageLevelId } from './TerritoryLevelBubble';

export interface ITerritoryChestRescueHero {
    readonly cellId: number;
    readonly cardId: number;
    readonly rescueCellId: number;
}

export const TERRITORY_RESCUE_HERO_POP_SECONDS = 0.46;

export const TERRITORY_RESCUE_HERO_POP_OVERSHOOT = 1.15;

const RESCUE_HERO_POP_RISE_RATIO = 0.62;

export function territoryRescueHeroPopScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    if (elapsed >= TERRITORY_RESCUE_HERO_POP_SECONDS) return 1;
    const t = elapsed / TERRITORY_RESCUE_HERO_POP_SECONDS;
    if (t < RESCUE_HERO_POP_RISE_RATIO) {
        const k = t / RESCUE_HERO_POP_RISE_RATIO;
        return TERRITORY_RESCUE_HERO_POP_OVERSHOOT * (1 - (1 - k) * (1 - k));
    }
    const k = (t - RESCUE_HERO_POP_RISE_RATIO) / (1 - RESCUE_HERO_POP_RISE_RATIO);
    return TERRITORY_RESCUE_HERO_POP_OVERSHOOT
        + (1 - TERRITORY_RESCUE_HERO_POP_OVERSHOOT) * k * k * (3 - 2 * k);
}

function hasRescueHeroBuilding(site: TerritorySite): boolean {
    return typeof site.buildingId === 'string' && site.buildingId.trim() !== '';
}

export function territoryRescueHeroStageCell(
    sites: readonly TerritorySite[] | undefined,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage> | undefined,
    progress: { isAreaPassed(cellId: number): boolean; isDisabled?(cellId: number): boolean } | null | undefined,
): number {
    if (!sites || !stageByCell || !progress) return 0;
    const latestLevelId = territoryLatestPassedStageLevelId(sites, stageByCell, progress);
    if (!(latestLevelId > 0)) return 0;
    let bestCell = 0;
    let bestHasBuilding = false;
    for (let i = 0; i < sites.length; i += 1) {
        const site = sites[i];
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage || stage.levelId !== latestLevelId) continue;
        if (progress.isDisabled?.(site.cellId)) continue;
        if (!progress.isAreaPassed(site.cellId)) continue;
        const hasBuilding = hasRescueHeroBuilding(site);
        if (bestCell === 0
            || (hasBuilding && !bestHasBuilding)
            || (hasBuilding === bestHasBuilding && site.cellId < bestCell)) {
            bestCell = site.cellId;
            bestHasBuilding = hasBuilding;
        }
    }
    return bestCell;
}

export function buildTerritoryChestRescueHeroes(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    progress: { isAreaPassed(cellId: number): boolean; isDisabled?(cellId: number): boolean },
    sites?: readonly TerritorySite[],
    stageByCell?: ReadonlyMap<number, TerritoryCampaignStage>,
): readonly ITerritoryChestRescueHero[] {
    if (!rules || rules.size === 0) return [];
    const stageCell = sites && stageByCell
        ? territoryRescueHeroStageCell(sites, stageByCell, progress) : 0;
    const heroes: ITerritoryChestRescueHero[] = [];
    for (const [cellId, rule] of rules) {
        if (!(rule.heroCardId > 0)) continue;
        if (!progress.isAreaPassed(cellId)) continue;
        heroes.push(Object.freeze({
            cellId: stageCell > 0 ? stageCell : cellId,
            cardId: rule.heroCardId,
            rescueCellId: cellId,
        }));
    }
    heroes.sort((a, b) => a.rescueCellId - b.rescueCellId || a.cellId - b.cellId);
    return heroes;
}
