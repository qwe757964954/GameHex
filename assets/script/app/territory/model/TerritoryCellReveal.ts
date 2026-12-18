import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';

export function territoryRevealedCells(
    map: TerritoryMapConfig,
    progress: TerritoryProgress,
    previewCells: readonly number[] = [],
): number[] {
    const opened = new Set(progress.ownedCells.concat(progress.unlockedCells));
    const frontier = new Set<number>();
    for (const cellId of opened) {
        if (progress.isCellAwaitingBattle(cellId)) continue;
        for (const neighbor of hexGridNeighborIds(cellId, map.rows, map.columns)) {
            frontier.add(neighbor);
        }
    }
    const revealed = new Set<number>(opened);
    for (const site of map.sites) {
        const required = site.unlock.requiredCells;
        if (required.length > 0) {
            let allComplete = true;
            for (let i = 0; i < required.length; i++) {
                if (!progress.isPrerequisiteComplete(required[i])) {
                    allComplete = false;
                    break;
                }
            }
            if (allComplete) revealed.add(site.cellId);
        } else if (frontier.has(site.cellId)) {
            revealed.add(site.cellId);
        }
    }
    for (const cellId of map.randomSites?.candidateCells ?? []) {
        if (frontier.has(cellId)) revealed.add(cellId);
    }
    for (const cellId of previewCells) revealed.add(cellId);
    return Array.from(revealed).sort((a, b) => a - b);
}
