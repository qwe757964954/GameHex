import type { TerritoryCampaignStage, TerritoryCampaignWave } from './TerritoryCampaignConfig';
import { TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';

export interface ITerritoryBossGuard {
    readonly cellId: number;
    readonly levelId: number;
    readonly monsterId: number;
    readonly monsterSize: number;
}

export function territoryBossWaveOf(stage: TerritoryCampaignStage): TerritoryCampaignWave | null {
    const waves = stage.waves;
    if (waves.length === 0) return null;
    for (let i = 0; i < waves.length; i++) {
        if (waves[i].isBoss) return waves[i];
    }
    return waves[waves.length - 1];
}

export function buildTerritoryBossGuards(
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    progress: {
        isCellUnlocked(cellId: number): boolean;
        isAreaPassed(cellId: number): boolean;
    },
    revealedCells?: readonly number[],
): readonly ITerritoryBossGuard[] {
    if (stageByCell.size === 0) return [];
    const revealed = revealedCells ? new Set<number>(revealedCells) : null;
    const guards: ITerritoryBossGuard[] = [];
    for (const site of sites) {
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) continue;
        if (!site.buildingId) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage || !stage.isBoss) continue;
        if (!progress.isCellUnlocked(site.cellId) && revealed && !revealed.has(site.cellId)) continue;
        if (progress.isAreaPassed(site.cellId)) continue;
        const wave = territoryBossWaveOf(stage);
        if (!wave || !(wave.monsterId > 0)) continue;
        guards.push(Object.freeze({
            cellId: site.cellId,
            levelId: stage.levelId,
            monsterId: wave.monsterId,
            monsterSize: wave.monsterSize,
        }));
    }
    return guards;
}
