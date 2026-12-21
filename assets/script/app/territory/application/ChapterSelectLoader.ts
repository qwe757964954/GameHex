import { JsonAsset } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { LEVEL_INFO_TABLE } from '../../../core/config/TableNames';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { configureTerritoryMap, TERRITORY_SITE_TYPE, type TerritorySite } from '../model/TerritoryMapConfig';
import { buildChapterSelectRows, type IChapterSelectMapInfo, type IChapterSelectRow } from '../model/ChapterSelectRows';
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

export { readTerritorySaveOwner };

function buildAreaGroups(sites: readonly TerritorySite[]): number[][] {
    const groups = new Map<string, number[]>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.Stage
            && site.type !== TERRITORY_SITE_TYPE.Boss
            && site.type !== TERRITORY_SITE_TYPE.AsyncPvp) continue;
        const configId = site.configId;
        if (typeof configId !== 'string' || !/^\d+$/.test(configId)) continue;
        const group = groups.get(configId);
        if (group) group.push(site.cellId);
        else groups.set(configId, [site.cellId]);
    }
    const result: number[][] = [];
    for (const group of groups.values()) if (group.length > 1) result.push(group);
    return result;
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
        const siteCells: number[] = [];
        for (let i = 0; i < map.sites.length; i++) {
            const site = map.sites[i];
            siteCells.push(site.cellId);
            if (bossConfigId && site.configId === bossConfigId) {
                finalBossCells.push(site.cellId);
            }
        }
        return {
            name: map.name,
            siteCells,
            areaGroups: buildAreaGroups(map.sites),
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
    const cells = new Map<number, readonly number[]>();
    for (let i = 0; i < chapterIds.length; i++) {
        const chapterId = chapterIds[i];
        const info = infos[i];
        if (info) maps.set(chapterId, info);
        if (availableChapters.includes(chapterId)) cells.set(chapterId, store.loadOwnedCells(chapterId));
    }
    const chapterNames = new Map<number, string>();
    for (let i = 0; i < chapterConfigs.length; i++) {
        const row = chapterConfigs[i];
        chapterNames.set(row.chapterId, row.chapterName);
    }
    return buildChapterSelectRows(availableChapters, currentChapterId, maps, cells, chapterNames, totalChapters);
}
