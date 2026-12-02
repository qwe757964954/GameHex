import type { ConfigService } from '../../../core/config/ConfigService';
import type { ZCPvpTables } from '../model/ZCGameRuntimeConfig';
import { compilePvpTables } from '../model/ZCPvpConfigCompiler';
import { ZC_RUNTIME_CONFIG } from '../model/ZCRuntimeConfigStore';

/** 进对局要用的全部 PVP 分表；空闲期预编译和进对局加载共用这份清单。*/
export const ZC_RUNTIME_TABLE_NAMES = [
    'pvpGlobal',
    'gameConfig',
    'pvpArtifact',
    'pvpCard',
    //  怪物卡牌：中立资源点「随机野怪」（`neutralResourceGroup.resourceType=11`）
    //  按 `resId` 引用怪物卡，单位目录与卡目录都要能看到它们。
    'monsterCard',
    'pvpSkill',
    'pvpCounter',
    'pvpBond',
    'pvpTile',
    'pvpPity',
    'pvpTileGen',
    'pvpTileGenParams',
    'neutralResourceGroup',
    'neutralEnhanceGate',
    //  金矿升级表：对局里的金矿产金数量按服务端下发的等级查这张表（`mineIncomes`）。
    'mineLevelUp',
    'pvpWall',
    'pvpWallSkillLevel',
    'cardLevelUp',
    'towerDefence',
    'skillAttrModifier',
    'generalStar',
    'pvpAttrMap',
    'pvpModifierOverride',
    'pvpUnitGrowth',
    'pvpSkillBinding',
    'pvpStatus',
    'pvpSkillPlan',
    'skillAttr',
    'skillView',
    'skillEffect',
    'skillBuff',
] as const;

/** 并发调用共用同一个配置任务；会话 reset 后旧结果返回 false，不会装进新会话。*/
export function ensureZCRuntimeCompiled(configs: ConfigService): Promise<boolean> {
    return ZC_RUNTIME_CONFIG.ensure(async () => {
        await configs.initialize();
        const values = await Promise.all(ZC_RUNTIME_TABLE_NAMES.map((name) => configs.getTable(name)));
        const tables: Partial<ZCPvpTables> = {};
        ZC_RUNTIME_TABLE_NAMES.forEach((name, index) => {
            (tables as Record<string, unknown>)[name] = values[index] ?? [];
        });
        return compilePvpTables(tables);
    });
}
