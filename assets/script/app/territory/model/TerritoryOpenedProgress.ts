import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';

export interface ITerritoryOpenedProgress {
    readonly total: number;
    readonly opened: number;
    readonly ratio: number;
}

/** 地图里「可开格」的最小输入面：站点 footprint ∪ 随机资源候选格，起始格不算。 */
export interface ITerritoryOpenableMapSource {
    readonly sites: readonly { readonly footprint: readonly number[] }[];
    readonly randomSites?: { readonly candidateCells: readonly number[] };
    readonly startCellId?: number;
}

const TERRITORY_OPENED_PROGRESS_EMPTY: ITerritoryOpenedProgress = Object.freeze({ total: 0, opened: 0, ratio: 0 });

/**
 * 章节「可开格」并集：所有站点 footprint ∪ 随机资源候选格。
 *
 * 这里是**唯一口径**：收集进度条（{@link buildTerritoryOpenedProgress}）与章节列表的
 * 「通关格数」分母都走它，避免一边数站点格、一边数全格，出现同一章节两个进度。
 * 起始格在地图配置里就不允许被站点/随机格占用，这里再删一次兜底。
 */
export function collectTerritoryOpenableCells(
    map: ITerritoryOpenableMapSource | null | undefined,
): Set<number> {
    const openable = new Set<number>();
    if (!map) return openable;
    for (const site of map.sites) {
        for (const cell of site.footprint) openable.add(cell);
    }
    for (const cell of map.randomSites?.candidateCells ?? []) openable.add(cell);
    if (typeof map.startCellId === 'number') openable.delete(map.startCellId);
    return openable;
}

export function buildTerritoryOpenedProgress(
    map: Pick<TerritoryMapConfig, 'sites' | 'randomSites'> | null | undefined,
    progress: Pick<TerritoryProgress, 'isOwned' | 'isCellUnlocked'> | null | undefined,
): ITerritoryOpenedProgress {
    if (!map || !progress) return TERRITORY_OPENED_PROGRESS_EMPTY;
    const openable = collectTerritoryOpenableCells(map);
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
