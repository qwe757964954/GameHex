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
import { configureTerritoryMap } from '../model/TerritoryMapConfig';
import { TERRITORY_PATROL_OUTLINE_EFFECT_PATH } from '../model/TerritoryMonsterPatrol';
import { territoryBossWaveOf } from '../model/TerritoryBossGuard';
import { parsePrefabSize } from '../../../core/table/RowParse';
import { PVP_CARD_TABLE } from '../../../core/config/TableNames';
import { EffectAsset, Material, Prefab, sp } from 'cc';
import { RefUtil } from '../../../framework/ref/RefUtil';

/**
 * 章节加载适配器：把「资源入口 + 地图 JSON + campaign + 美术」打包成 {@link ITerritoryChapterBundle}。
 *
 * 唯一允许碰 cc / RefUtil 的加载路径。Controller 只消费归一化后的结构，不感知资源加载方式。
 * 地图 JSON 拉不到（≠ 单张美术缺失）返回 `null`，Controller 展示加载失败。
 */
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
        const [mapJson, campaign] = await Promise.all([
            loadTerritoryMapJson(this.assets, chapterId),
            loadTerritoryCampaign(chapterId),
        ]);
        if (mapJson == null) return null;
        // 先解析地图拿 background，再决定背景图路径；单张美术缺失由 loadTerritoryBattleArt 内部回落。
        const sourceMap = configureTerritoryMap(mapJson);
        const art = await loadTerritoryBattleArt(this.assets, sourceMap.background);
        const patrolIds = new Set<number>();
        for (let i = 0; i < sourceMap.sites.length; i++) {
            const patrolId = sourceMap.sites[i].patrolId;
            if (patrolId !== undefined && patrolId !== null) patrolIds.add(patrolId);
        }
        const monsterIds = new Set(patrolIds);
        const patrolRedSkeletons = new Map<number, sp.SkeletonData>();
        // BOSS 关的「招牌形象」与巡逻野怪同源（`monsterCard.unitPrefabPath`）：
        // 一章最多两只（第 5 / 第 10 关），和巡逻怪一起预载，视图侧才能同步建出来。
        // 取不到 BOSS 波（表里没 `monsterType=3` 且没波次）⇒ 不加 id，那一格保留建筑样式。
        for (let i = 0; i < campaign.stages.length; i++) {
            const stage = campaign.stages[i];
            if (!stage.isBoss) continue;
            const wave = territoryBossWaveOf(stage);
            if (wave && wave.monsterId > 0) monsterIds.add(wave.monsterId);
        }
        const monsterPrefabs = new Map<number, Prefab>();
        //  巡逻野怪的体型系数（`monsterCard.prefabSize`）：与战斗内单位同一列、同一个解析口径
        //  （留空 1、0/负数抛）。这里必须和 prefab 一起取 —— 视图只拿到 prefab 时
        //  只能按骨架高度做「塞进六边格」的技术归一，体型差（冰霜巨龙 1.5 / 豌豆游侠 0.8）
        //  会整个丢掉，画出来所有怪一样大。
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
                        if (!this.disposed) console.warn('[Territory] 巡逻怪红方资源加载失败，沿用原色压暗', redPath, error);
                    }));
            }
            await Promise.all(monsterTasks);
            if (this.disposed) return null;
        }
        // 救援主角：`monsterBoxRescue.heroCardId` 是 `pvpCard.id`（1001 = 主角铁拳），
        // prefab 走 `pvpCard.unitPrefabPath` —— 与战斗内同一个单位 prefab。
        // 只加载本章救援表真的用到的卡：没有救援格的老章节连一次查表都不发生。
        const heroCardIds = new Set<number>();
        // 老夹具 / 未接这张表的章节可能不带这份 Map ⇒ 空表即「没有救援主角」，别在 `.values()` 上崩。
        const rescueRules = campaign.chestRescueRules;
        if (rescueRules) {
            for (const rule of rescueRules.values()) {
                if (rule.heroCardId > 0) heroCardIds.add(rule.heroCardId);
            }
        }
        // 预告格上的「卡牌形象」（`territoryPreview.previewCardId`）与救援主角同源
        // （`pvpCard.unitPrefabPath` + `prefabSize`）：并进同一批预载，视图侧两个实例
        // （救援主角 / 卡牌格）各取 `art.heroPrefabs` 里自己那张，不重复查表也不重复加载。
        const previewRules = campaign.previewRules;
        if (previewRules) {
            for (let i = 0; i < previewRules.length; i++) {
                const cardId = previewRules[i].cardId;
                if (cardId > 0) heroCardIds.add(cardId);
            }
        }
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
                    // 与怪物不同：主角只是「宝箱旁边多一个人」，缺资源不该让整章地图打不开。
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
                    console.warn(`[Territory] 救援主角卡 ${id} 预载失败，这一格只留宝箱：${String(error)}`);
                }));
            }
            await Promise.all(heroTasks);
        }
        // 巡逻宝箱怪「未挑战成功」要叠暗色 + 红描边，描边是战斗内 `ZCUnitView`
        // 同一份 `shaders/unit-outline-copy`（放大副本把不透明像素压成纯色）。
        // 只有这章真有巡逻怪时才加载，并在当前页生命周期内复用同一份材质实例，销毁时统一释放。
        let monsterOutlineMaterial: Material | null = null;
        if (monsterIds.size && !this.disposed) {
            if (this.outlineMaterial?.isValid) {
                monsterOutlineMaterial = this.outlineMaterial;
            } else {
                try {
                    const effect = await this.assets.load(TERRITORY_PATROL_OUTLINE_EFFECT_PATH, EffectAsset);
                    if (effect && !this.disposed) {
                        const material = new Material();
                        material.initialize({ effectAsset: effect });
                        this.outlineMaterial = material;
                        monsterOutlineMaterial = material;
                    }
                } catch (error) {
                    console.warn(`[Territory] 巡逻野怪描边 shader 加载失败，本次只压暗不描边：${String(error)}`);
                }
            }
        }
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
