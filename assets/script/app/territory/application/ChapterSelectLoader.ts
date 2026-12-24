import { JsonAsset } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { LEVEL_INFO_TABLE } from '../../../core/config/TableNames';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { configureTerritoryMap } from '../model/TerritoryMapConfig';
import {
    CHAPTER_SELECT_CHEST_COUNT,
    buildChapterSelectRows,
    type IChapterSelectCellState,
    type IChapterSelectMapInfo,
    type IChapterSelectRow,
} from '../model/ChapterSelectRows';
import { readChapterNameCollectRow, validateChapterCollectTiers } from '../model/TerritoryChapterCollectProgress';
import { collectTerritoryOpenableCells } from '../model/TerritoryOpenedProgress';
import type { TerritorySaveStore } from '../model/TerritorySaveStore';
import type { TerritoryChapterInfoRepository } from './TerritoryChapterInfoRepository';
import { territoryMapPath } from './TerritoryPageAssets';
import { createTerritorySaveStore, readTerritorySaveOwner } from './TerritorySaveStoreAdapter';


interface IChapterNameConfig {
    readonly chapterId: number;
    readonly chapterName: string;
}

interface ILevelStageRow {
    readonly levelId: number;
    readonly levelChapter: number;
    readonly chapterStage: number;
    readonly levelMod: number;
}

function finalBossLevelIdOf(levels: readonly ILevelStageRow[], chapterId: number): number | null {
    let best: ILevelStageRow | null = null;
    for (const row of levels) {
        if (row.levelChapter !== chapterId || row.levelMod !== 2) continue;
        if (!best) {
            best = row;
            continue;
        }
        const cmp = row.chapterStage - best.chapterStage || row.levelId - best.levelId;
        if (cmp > 0) best = row;
    }
    return best ? best.levelId : null;
}

/**
 * 章节格子状态的只读来源（账号级 `TerritoryChapterCellStateRepository`）。
 * 登录后按 `info.chapters` 逐章拉过 `cellInfo`，比本地存档更权威：换设备/清缓存后本地是空的。
 */
export interface IChapterSelectCellSource {
    hasChapter(chapter: number): boolean;
    readCells(chapter: number): { readonly unlocked: readonly number[]; readonly passed: readonly number[] } | null;
}

function chapterCellStateOf(
    chapterId: number,
    cellSource: IChapterSelectCellSource | null,
    store: TerritorySaveStore,
): IChapterSelectCellState {
    const server = cellSource != null && cellSource.hasChapter(chapterId)
        ? cellSource.readCells(chapterId)
        : null;
    return server
        ? { passedCells: server.passed, serverConfirmed: true }
        : { passedCells: store.loadOwnedCells(chapterId) };
}

async function loadMapInfo(
    assets: AssetService,
    chapterId: number,
    levels: readonly ILevelStageRow[],
): Promise<IChapterSelectMapInfo | null> {
    const path = territoryMapPath(chapterId);
    try {
        if (!await assets.has(path, JsonAsset)) return null;
        const asset = await assets.load(path, JsonAsset);
        const map = configureTerritoryMap(asset.json);
        const bossLevelId = finalBossLevelIdOf(levels, chapterId);
        const bossConfigId = bossLevelId === null ? '' : String(bossLevelId);
        const finalBossCells: number[] = [];
        for (let i = 0; i < map.sites.length; i++) {
            const site = map.sites[i];
            if (bossConfigId && site.configId === bossConfigId) {
                finalBossCells.push(site.cellId);
            }
        }
        return {
            name: map.name,
            openableCells: Array.from(collectTerritoryOpenableCells(map)),
            ...(finalBossCells.length ? { finalBossCells } : {}),
        };
    } catch (error) {
        if (isResourceLoadCancelled(error)) throw error;
        console.warn(`[ChapterSelect] 章节 ${chapterId} 地图读取失败，按未开放处理`, error);
        return null;
    }
}

export async function loadChapterSelectRows(
    resources: Pick<IControllerResources, 'assets' | 'configs'>,
    currentChapterId: number,
    chapterInfo: Pick<TerritoryChapterInfoRepository, 'availableChapters'>,
    cellSource: IChapterSelectCellSource | null = null,
): Promise<IChapterSelectRow[]> {
    const store = createTerritorySaveStore(readTerritorySaveOwner());
    const availableChapters = chapterInfo.availableChapters;
    const [chapterConfigs, levels] = await Promise.all([
        resources.configs.getTable<IChapterNameConfig>('chapterName'),
        resources.configs.getTable<ILevelStageRow>(LEVEL_INFO_TABLE),
    ]);
    let totalChapters = 0;
    for (const row of chapterConfigs) if (row.chapterId > totalChapters) totalChapters = row.chapterId;
    let highest = 0;
    for (const chapterId of availableChapters) if (chapterId > highest) highest = chapterId;
    if (totalChapters < highest) totalChapters = highest;
    if (totalChapters === 0) totalChapters = 1;

    const chapterIds: number[] = [];
    for (let i = 1; i <= totalChapters; i++) {
        chapterIds.push(i);
    }
    const mapInfoPromises: Promise<IChapterSelectMapInfo | null>[] = [];
    for (let i = 0; i < chapterIds.length; i++) {
        const id = chapterIds[i];
        mapInfoPromises.push(loadMapInfo(resources.assets, id, levels));
    }
    const infos = await Promise.all(mapInfoPromises);

    const maps = new Map<number, IChapterSelectMapInfo>();
    const cellStates = new Map<number, IChapterSelectCellState>();
    for (let i = 0; i < chapterIds.length; i++) {
        const chapterId = chapterIds[i];
        const info = infos[i];
        if (info) {
            const config = readChapterNameCollectRow(chapterConfigs, chapterId);
            const { targets } = validateChapterCollectTiers(info.openableCells.length, config?.chapterCollectReward);
            // 卡片固定四个槽位。配置异常时不显示虚假的领取门槛。
            maps.set(chapterId, { ...info, chestTargets: targets.length === CHAPTER_SELECT_CHEST_COUNT ? targets : [] });
        }
        if (availableChapters.includes(chapterId)) {
            cellStates.set(chapterId, chapterCellStateOf(chapterId, cellSource, store));
        }
    }
    const chapterNames = new Map<number, string>();
    for (let i = 0; i < chapterConfigs.length; i++) {
        const row = chapterConfigs[i];
        chapterNames.set(row.chapterId, row.chapterName);
    }
    return buildChapterSelectRows(availableChapters, currentChapterId, maps, cellStates, chapterNames, totalChapters);
}
