import type { ConfigService } from '../../../core/config/ConfigService';
import type { ZCPvpTables } from '../model/ZCGameRuntimeConfig';
import { compilePvpTables } from '../model/ZCPvpConfigCompiler';
import { ZC_RUNTIME_CONFIG } from '../model/ZCRuntimeConfigStore';

export const ZC_RUNTIME_TABLE_NAMES = [
    'pvpGlobal',
    'gameConfig',
    'pvpArtifact',
    'pvpCard',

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

    'mineLevelUp',
    'pvpWall',
    'pvpWallSkillLevel',
    'pvpWallType',
    'leadSkin',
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
