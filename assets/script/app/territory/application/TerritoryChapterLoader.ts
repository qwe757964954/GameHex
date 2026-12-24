import type { AssetService } from '../../../core/asset/AssetService';
import { BATTLE_BUNDLE } from '../../../core/asset/BundleCatalog';
import * as ZCGameResourcePlan from '../../zcds/model/ZCGameResourcePlan';
import { ZCOwner } from '../../zcds/model/ZCMapConfig';
import type {
    ITerritoryChapterBundle,
    ITerritoryChapterLoader,
} from './TerritoryModel';
import {
    loadTerritoryBattleArt,
    loadTerritoryMapJson,
} from './TerritoryPageAssets';
import { loadTerritoryCampaign } from './TerritoryCampaignRepository';
import { configureTerritoryMap, territoryStartModelOf } from '../model/TerritoryMapConfig';
import { TERRITORY_PATROL_OUTLINE_EFFECT_PATH } from '../model/TerritoryMonsterPatrol';
import { territoryBossWaveOf } from '../model/TerritoryBossGuard';
import { parsePrefabSize } from '../../../core/table/RowParse';
import { PVP_CARD_TABLE } from '../../../core/config/TableNames';
import { EffectAsset, Material, Prefab, sp } from 'cc';
import { RefUtil } from '../../../framework/ref/RefUtil';
import { ResourceLoadCancelledError, isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';

export class TerritoryChapterLoader implements ITerritoryChapterLoader {
    private outlineMaterial: Material | null = null;
    private disposed = false;

    constructor(private readonly assets: AssetService) {}

    dispose(): void {
        this.disposed = true;
        const material = this.outlineMaterial;
        this.outlineMaterial = null;
        if (material?.isValid) material.destroy();
    }

    async load(chapterId: number): Promise<ITerritoryChapterBundle | null> {
        if (this.disposed) throw new ResourceLoadCancelledError();
        const [mapJson, campaign] = await Promise.all([
            loadTerritoryMapJson(this.assets, chapterId),
            loadTerritoryCampaign(chapterId),
        ]);
        if (this.disposed) throw new ResourceLoadCancelledError();
        if (mapJson == null) return null;
        const sourceMap = configureTerritoryMap(mapJson);
        const art = await loadTerritoryBattleArt(this.assets, sourceMap.background);
        if (this.disposed) throw new ResourceLoadCancelledError();
        const patrolIds = new Set<number>();
        for (let i = 0; i < sourceMap.sites.length; i++) {
            const patrolId = sourceMap.sites[i].patrolId;
            if (patrolId !== undefined && patrolId !== null) patrolIds.add(patrolId);
        }
        const monsterIds = new Set(patrolIds);
        const patrolRedSkeletons = new Map<number, sp.SkeletonData>();
        for (let i = 0; i < campaign.stages.length; i++) {
            const stage = campaign.stages[i];
            if (!stage.isBoss) continue;
            const wave = territoryBossWaveOf(stage);
            if (wave && wave.monsterId > 0) monsterIds.add(wave.monsterId);
        }
        const monsterPrefabs = new Map<number, Prefab>();
        const monsterPrefabSizes = new Map<number, number>();
        if (monsterIds.size) {
            const rows = await RefUtil.instance.getRefAllAsync('monsterCard');
            const rowById = new Map<number, { id: number; unitPrefabPath?: string; prefabSize?: unknown }>();
            for (let i = 0; i < rows.length; i++) {
                const item = rows[i] as { id: number; unitPrefabPath?: string; prefabSize?: unknown };
                rowById.set(item.id, item);
            }
            const monsterTasks: Promise<void>[] = [];
            for (const id of monsterIds) {
                const row = rowById.get(id);
                if (!row || typeof row.unitPrefabPath !== 'string' || !row.unitPrefabPath) {
                    throw new Error(`[Territory] 怪物 ${id} 缺少 monsterCard.unitPrefabPath`);
                }
                const path = row.unitPrefabPath;
                monsterPrefabSizes.set(id, parsePrefabSize(row.prefabSize, `monsterCard[${id}].prefabSize`));
                monsterTasks.push(this.assets.load(path, Prefab).then((prefab) => {
                    monsterPrefabs.set(id, prefab);
                }));
                if (!patrolIds.has(id)) continue;
                const redPath = ZCGameResourcePlan.factionSkeletonPath(path, ZCOwner.Enemy);
                if (!redPath) continue;
                monsterTasks.push(this.assets.load(redPath, sp.SkeletonData, { bundle: BATTLE_BUNDLE })
                    .then(data => {
                        if (!this.disposed) patrolRedSkeletons.set(id, data);
                    }, error => {
                        if (isResourceLoadCancelled(error)) throw error;
                        if (!this.disposed) console.warn('[Territory] 巡逻怪红方资源加载失败，沿用原色压暗', redPath, error);
                    }));
            }
            await Promise.all(monsterTasks);
            if (this.disposed) throw new ResourceLoadCancelledError();
        }
        const heroCardIds = new Set<number>();
        const rescueRules = campaign.chestRescueRules;
        if (rescueRules) {
            for (const rule of rescueRules.values()) {
                if (rule.heroCardId > 0) heroCardIds.add(rule.heroCardId);
            }
        }
        const previewRules = campaign.previewRules;
        if (previewRules) {
            for (let i = 0; i < previewRules.length; i++) {
                const cardId = previewRules[i].cardId;
                if (cardId > 0) heroCardIds.add(cardId);
            }
        }
        // 起始格装饰模型（第 1 章 367 站篮球少年 68030）：与主角形象共用同一份 pvpCard 资源预载。
        const startModel = territoryStartModelOf(sourceMap);
        if (startModel) heroCardIds.add(startModel.cardId);
        const heroPrefabs = new Map<number, Prefab>();
        const heroPrefabSizes = new Map<number, number>();
        if (heroCardIds.size) {
            const rows = await RefUtil.instance.getRefAllAsync(PVP_CARD_TABLE);
            const rowById = new Map<number, { id: number; unitPrefabPath?: string; prefabSize?: unknown }>();
            for (let i = 0; i < rows.length; i++) {
                const item = rows[i] as { id: number; unitPrefabPath?: string; prefabSize?: unknown };
                rowById.set(item.id, item);
            }
            const heroTasks: Promise<void>[] = [];
            for (const id of heroCardIds) {
                const row = rowById.get(id);
                if (!row || typeof row.unitPrefabPath !== 'string' || !row.unitPrefabPath) {
                    console.warn(`[Territory] 救援主角卡 ${id} 缺少 pvpCard.unitPrefabPath，这一格只留宝箱`);
                    continue;
                }
                const path = row.unitPrefabPath;
                let prefabSize: number;
                try {
                    prefabSize = parsePrefabSize(row.prefabSize, `pvpCard[${id}].prefabSize`);
                } catch (error) {
                    console.warn(`[Territory] 救援主角卡 ${id} 预载失败，这一格只留宝箱：${String(error)}`);
                    continue;
                }
                heroTasks.push(this.assets.load(path, Prefab).then((prefab) => {
                    heroPrefabSizes.set(id, prefabSize);
                    heroPrefabs.set(id, prefab);
                }).catch((error) => {
                    if (isResourceLoadCancelled(error)) throw error;
                    console.warn(`[Territory] 救援主角卡 ${id} 预载失败，这一格只留宝箱：${String(error)}`);
                }));
            }
            await Promise.all(heroTasks);
            if (this.disposed) throw new ResourceLoadCancelledError();
        }
        let monsterOutlineMaterial: Material | null = null;
        if (monsterIds.size && !this.disposed) {
            if (this.outlineMaterial?.isValid) {
                monsterOutlineMaterial = this.outlineMaterial;
            } else {
                try {
                    const effect = await this.assets.load(TERRITORY_PATROL_OUTLINE_EFFECT_PATH, EffectAsset);
                    if (this.disposed) throw new ResourceLoadCancelledError();
                    if (effect) {
                        const material = new Material();
                        material.initialize({ effectAsset: effect });
                        this.outlineMaterial = material;
                        monsterOutlineMaterial = material;
                    }
                } catch (error) {
                    if (isResourceLoadCancelled(error)) throw error;
                    console.warn(`[Territory] 巡逻野怪描边 shader 加载失败，本次只压暗不描边：${String(error)}`);
                }
            }
        }
        if (this.disposed) throw new ResourceLoadCancelledError();
        return {
            mapJson,
            campaign: {
                stages: campaign.stages,
                playerCardCount: campaign.playerCardCount,
                idleRewardMaxHours: campaign.idleRewardMaxHours,
                levelAutoStart: campaign.levelAutoStart,
                patrolLevelIdByBattleId: campaign.patrolLevelIdByBattleId,
                monsterBoxGroups: campaign.monsterBoxGroups,
                monsterGroupByLevelId: campaign.monsterGroupByLevelId,
                itemBoxItemCounts: campaign.itemBoxItemCounts,
                previewRules: campaign.previewRules,
                chestRescueRules: campaign.chestRescueRules,
                treasureChests: campaign.treasureChests,
                chapterCollect: campaign.chapterCollect,
            },
            art: {
                ...art,
                monsterPrefabs,
                patrolRedSkeletons,
                monsterPrefabSizes,
                monsterOutlineMaterial,
                heroPrefabs,
                heroPrefabSizes,
            },
        };
    }
}
