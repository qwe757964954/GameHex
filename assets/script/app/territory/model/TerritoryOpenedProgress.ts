import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';

/**
 * 本章累计开地进度：主界面顶栏的经验条画的是它，不是玩家等级经验。
 *
 * · 分母 = 本章**可开地块总数** = 全部站点占的格 ∪ 随机资源候选格。与地图配表校验里的可开格数
 *   （`configureTerritoryMap` 的 `occupied.size + candidateCells.length`）同口径；空地、海面、装饰格不算，
 *   它们没有「开」这回事。
 * · 分子 = 这些可开格里**已经翻开**的（已占领 ∪ 服务端已解锁），与地图上地块摊开的外观同源
 *   （`TerritoryProgress.collectOpenedCells`）。只认可开格：旧档残留的格号不计，分子不会超过分母。
 * · 比例夹在 0..1；本章没有可开格（地图缺 / 没配站点）给 0，不给 NaN。
 *
 * 零 `cc`，只有纯函数，Node 单测直接跑。
 */
export interface ITerritoryOpenedProgress {
    /** 本章可开地块总数。 */
    readonly total: number;
    /** 其中已经翻开的格数。 */
    readonly opened: number;
    /** 填充比例 0..1。 */
    readonly ratio: number;
}

const TERRITORY_OPENED_PROGRESS_EMPTY: ITerritoryOpenedProgress = Object.freeze({ total: 0, opened: 0, ratio: 0 });

/** 按「已开格 / 本章可开格」算这一拍的开地进度；地图或进度还没到给空进度。 */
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
