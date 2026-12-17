import {
    getEnemyDeck, getPlayerDeck, hasUnitDefinition,
} from './ZCCombatCatalog';
import type { ZCLegacySkillEffectConfig } from './ZCLegacySkillEffect';
import { compilePvpTables } from './ZCPvpConfigCompiler';
import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import type { ZCArtifactEffectType } from './systems/ZCArtifactSystem';
export { compilePvpTables } from './ZCPvpConfigCompiler';
export {
    isCaptainCardRow, isHqCard, normalizeCardRow, parseBondRules, parseCard, parseCardCatalogRow, parseUnits,
} from './ZCPvpTableParser';

export interface ZCConfigLoadResult {
    readonly schemaVersion: number;
    readonly sourceSha256: string;
    readonly cardCount: number;
    readonly unitCount: number;
}

export interface IZCCarriedArtifact {

    readonly name: string;
    readonly artifactChargePerDevelopment: number;
    readonly artifactChargeFull: number;
    readonly artifactMaxStored: number;
    readonly artifactCooldownSeconds: number;
    readonly effectType: ZCArtifactEffectType;
    readonly effectValue: number;
    readonly effectSeconds: number;
}

export interface ZCRuntimeRules {
    schemaVersion: number;
    sourceSha256: string;
    matchDurationSeconds: number;
    initialGold: number;
    hqIncomeAmount: number;
    hqIncomeIntervalSeconds: number;
    artifactChargePerDevelopment: number;
    artifactChargeFull: number;
    artifactMaxStored: number;
    artifactName: string;

    artifactIcon: string;
    artifactCooldownSeconds: number;
    artifactFreezeSeconds: number;
    artifactEnemySpeedMultiplier: number;
    artifactDamage: number;
    carriedArtifacts?: Readonly<Record<number, IZCCarriedArtifact>>;
    unitCapPerSide: number;
    unitHpPerTier: number;
    unitAttackPerTier: number;
    spawnTierReduction: number;
    spawnMinimumSeconds: number;
    towerAttackInterval: number;
    towerRangeHex: number;
    combatDamageMultiplier: number;
    combatDistanceScale: number;
    enemyAiIntervalSeconds: number;
    captureSeconds: number;
    captureExtraUnitRate: number;
    captureMaxSpeedMultiplier: number;
    captureDecayMultiplier: number;
    captureDefendMultiplier: number;
    captureRequireSupply: boolean;
    killUnitGoldReward: number;
    neutralMonsterFocusSwitchCdSeconds: number;
    neutralMonsterRegenDelaySeconds: number;
    neutralMonsterRegenRate: number;
    destroyBuildingGoldReward: number;

    initialGuaranteedMine: number;
    wallMaxHp: number;
    wallHpByLevel?: Readonly<Record<number, number>>;
    hqMaxHp: number;

    hqBuildIcon: string;

    hatredSeconds: number;
    captainSearchRadius: number;
    captainPatrolRadiusHex: number;
    captainPatrolIdleSeconds: number;
    captainPatrolSpeedScale: number;

    chaseMaxSeconds: number;

    floatTextDamageSeconds: number;

    hitFxSeconds: number;
}

export function isZCRuntimeCompiled(): boolean {
    return ZC_RUNTIME_CONFIG.ready;
}

export function resetZCRuntime(): void {
    ZC_RUNTIME_CONFIG.reset();
}

export function getPvpRuntimeRules(): Readonly<ZCRuntimeRules> {
    const rules = ZC_RUNTIME_CONFIG.snapshot.rules;
    if (!rules) throw new Error('[ZCGameRuntimeConfig] PVP 全局配置未加载');
    return rules;
}

export function getZCLegacySkillEffectConfig(): Readonly<ZCLegacySkillEffectConfig> {
    return ZC_RUNTIME_CONFIG.snapshot.legacySkillEffects ?? null;
}

export interface ZCUnplayableDeckCard {
    cardId: string;
    cardName: string;
    unitId: string;
}

export function findUnplayableDeckCards(): ZCUnplayableDeckCard[] {
    const missing: ZCUnplayableDeckCard[] = [];
    const seen = new Set<string>();
    for (const card of [...getPlayerDeck(), ...getEnemyDeck()]) {
        if (!card.unitId) continue;
        if (hasUnitDefinition(card.unitId)) continue;
        if (seen.has(card.unitId)) continue;
        seen.add(card.unitId);
        missing.push({ cardId: card.id, cardName: card.name, unitId: card.unitId });
    }
    return missing;
}

export interface ZCPvpTables {
    gameConfig?: Array<{ key: string; value: unknown }>;
    pvpGlobal?: Array<{ key: string; value: unknown }>;
    pvpArtifact?: Array<Record<string, unknown>>;
    pvpCard?: Array<Record<string, unknown>>;

    monsterCard?: Array<Record<string, unknown>>;

    pvpSkill?: Array<Record<string, unknown>>;
    pvpCounter?: Array<Record<string, unknown>>;
    pvpBond?: Array<Record<string, unknown>>;
    pvpTile?: Array<Record<string, unknown>>;
    pvpPity?: Array<Record<string, unknown>>;
    pvpTileGen?: Array<Record<string, unknown>>;
    pvpTileGenParams?: Array<{ key: string; value: unknown }>;

    neutralResourceGroup?: Array<Record<string, unknown>>;
    neutralEnhanceGate?: Array<Record<string, unknown>>;

    mineLevelUp?: Array<Record<string, unknown>>;
    pvpWall?: Array<Record<string, unknown>>;
    pvpWallSkillLevel?: Array<Record<string, unknown>>;
    pvpWallType?: Array<Record<string, unknown>>;
    leadSkin?: Array<Record<string, unknown>>;
    cardLevelUp?: Array<Record<string, unknown>>;
    towerDefence?: Array<Record<string, unknown>>;
    skillAttrModifier?: Array<Record<string, unknown>>;
    generalStar?: Array<Record<string, unknown>>;
    pvpAttrMap?: Array<Record<string, unknown>>;
    pvpModifierOverride?: Array<Record<string, unknown>>;
    pvpUnitGrowth?: Array<Record<string, unknown>>;
    pvpSkillBinding?: Array<Record<string, unknown>>;
    pvpStatus?: Array<Record<string, unknown>>;
    pvpSkillPlan?: Array<Record<string, unknown>>;

    skillAttr?: Array<Record<string, unknown>>;
    skillView?: Array<Record<string, unknown>>;
    skillEffect?: Array<Record<string, unknown>>;
    skillBuff?: Array<Record<string, unknown>>;
}

export function loadPvpTables(tables: ZCPvpTables): ZCConfigLoadResult {
    const compiled = compilePvpTables(tables);
    ZC_RUNTIME_CONFIG.install(compiled);
    return {
        schemaVersion: compiled.rules.schemaVersion,
        sourceSha256: compiled.rules.sourceSha256,
        cardCount: compiled.playerDeck.length + compiled.enemyDeck.length,
        unitCount: compiled.units.size,
    };
}
