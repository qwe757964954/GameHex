import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';

export interface ITerritoryOpenedProgress {
    readonly total: number;
    readonly opened: number;
    readonly ratio: number;
}

const TERRITORY_OPENED_PROGRESS_EMPTY: ITerritoryOpenedProgress = Object.freeze({ total: 0, opened: 0, ratio: 0 });

export function buildTerritoryOpenedProgress(
    map: Pick<TerritoryMapConfig, 'sites' | 'randomSites'> | null | undefined,
    progress: Pick<TerritoryProgress, 'isOwned' | 'isCellUnlocked'> | null | undefined,
): ITerritoryOpenedProgress {
    if (!map || !progress) return TERRITORY_OPENED_PROGRESS_EMPTY;
    const openable = new Set<number>();
    for (const site of map.sites) {
        for (const cell of site.footprint) openable.add(cell);
    }
    for (const cell of map.randomSites?.candidateCells ?? []) openable.add(cell);
    let opened = 0;
    for (const cell of openable) {
        if (progress.isOwned(cell) || progress.isCellUnlocked(cell)) opened++;
    }
    return Object.freeze({
        total: openable.size,
        opened,
        ratio: openable.size > 0 ? Math.min(1, opened / openable.size) : 0,
    });
}
