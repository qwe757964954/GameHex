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
    /** `pvpArtifact[].name` 原文；神器发动横栏要拿它拼「谁 使用了神器 【什么】」。 */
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
    /**
     * 本局神器的图标名（pvpArtifact[].icon），不带目录与后缀。
     * 渲染层按 image/artifact/<icon> 拼路径加载；中立资源点「神器充能」显示当前携带的神器，换神器自动跟随。
    */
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
    /** 每个席位在自己主城邻格里的金矿保底个数（`ZCPvpTileRules.createPvpTileTypes` 阶段 1a）。*/
    initialGuaranteedMine: number;
    wallMaxHp: number;
    wallHpByLevel?: Readonly<Record<number, number>>;
    hqMaxHp: number;
    /**
     * 主城外观图名（pvpCard 主城行的 buildIcon，如 base_main），不带目录与后缀。
     * 主城不是上阵卡：isHqCard 把主城行从卡组摘掉，按卡牌取建筑图扫不到它；
     * 主城格 cardId 恒为 null，ZCHexView 也不会问。因此单独拍一个字段，
     * 由 ZCGameLoader 加载期按图名取帧（hqFrame）。空串 = 没配，回退 hq-base。
     */
    hqBuildIcon: string;
    /** 单位受击仇恨保持秒数（默认 5s，可通过 pvpGlobal.hatredSeconds 配置）。*/
    hatredSeconds: number;
    captainSearchRadius: number;
    captainPatrolRadiusHex: number;
    captainPatrolIdleSeconds: number;
    captainPatrolSpeedScale: number;
    /** 追击最大超时秒数（默认 5s，可通过 pvpGlobal.chaseMaxSeconds 配置）。*/
    chaseMaxSeconds: number;
    /** 伤害飘字存活时长（默认 0.85s，可通过 pvpGlobal.floatTextDamageSeconds 配置）。*/
    floatTextDamageSeconds: number;
    /** 受击特效存活时长（默认 0.15s，可通过 pvpGlobal.hitFxSeconds 配置）。*/
    hitFxSeconds: number;
}

/** 运行时目录已就绪（getTable + compile + loadPvpTables 完成），进对局可直接复用。*/
export function isZCRuntimeCompiled(): boolean {
    return ZC_RUNTIME_CONFIG.ready;
}

/** 退出登录时重置；下次进对局强制重新编译，避免跨会话复用旧配置。*/
export function resetZCRuntime(): void {
    ZC_RUNTIME_CONFIG.reset();
}

/** 取运行时全局规则；配置未加载（初始化失败路径）时抛错，不做内置兜底。*/
export function getPvpRuntimeRules(): Readonly<ZCRuntimeRules> {
    const rules = ZC_RUNTIME_CONFIG.snapshot.rules;
    if (!rules) throw new Error('[ZCGameRuntimeConfig] PVP 全局配置未加载');
    return rules;
}

/** Frozen into each match together with the normal PVP tables.*/
export function getZCLegacySkillEffectConfig(): Readonly<ZCLegacySkillEffectConfig> {
    return ZC_RUNTIME_CONFIG.snapshot.legacySkillEffects ?? null;
}

/** 一张出战卡引用了「上不了场」的单位（单位表缺「单位预设」或「普攻技能ID」）。*/
export interface ZCUnplayableDeckCard {
    cardId: string;
    cardName: string;
    unitId: string;
}

/**
 * 引用完整性检查：列出配置了无效或缺失单位字段的出战卡。
 *
 * 避免缺少单位列的兵种卡在解析阶段被当成建筑跳过，导致开战出兵时才暴露缺失错误。
*/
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

/** 当前 remoteRef 中的 PVP 分表。*/
export interface ZCPvpTables {
    gameConfig?: Array<{ key: string; value: unknown }>;
    pvpGlobal?: Array<{ key: string; value: unknown }>;
    pvpArtifact?: Array<Record<string, unknown>>;
    pvpCard?: Array<Record<string, unknown>>;
    /**
     * 怪物卡牌表（PVP-怪物卡牌），仅用于中立资源点的随机野怪与怪物单位目录，不进入玩家卡组。
     */
    monsterCard?: Array<Record<string, unknown>>;
    // 单位字段已内联在 pvpCard 行内，此处不保留冗余单位表字段。
    pvpSkill?: Array<Record<string, unknown>>;
    pvpCounter?: Array<Record<string, unknown>>;
    pvpBond?: Array<Record<string, unknown>>;
    pvpTile?: Array<Record<string, unknown>>;
    pvpPity?: Array<Record<string, unknown>>;
    pvpTileGen?: Array<Record<string, unknown>>;
    pvpTileGenParams?: Array<{ key: string; value: unknown }>;
    // 基础阵容权重与数量限制直接读取 pvpTile 配置，由 createPvpTileTypes 消费。
    /**
     * 中立资源组合表（PVP-中立资源配置）：地图点位通过 groupId 索引组合并按权重抽取。
    */
    neutralResourceGroup?: Array<Record<string, unknown>>;
    neutralEnhanceGate?: Array<Record<string, unknown>>;
    /**
     * 金矿升级表（mineLevelUp）：对局仅读取 id、level 与 digGoldNum，
     * 按服务端下发的金矿等级换算每次产金数量；升级消耗与耐久由卡牌界面模块读取。
     */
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
    /** Old-client tables kept as the Excel-authoring compatibility surface.*/
    skillAttr?: Array<Record<string, unknown>>;
    skillView?: Array<Record<string, unknown>>;
    skillEffect?: Array<Record<string, unknown>>;
    skillBuff?: Array<Record<string, unknown>>;
}

/** 编译成功后一次性安装运行时目录；外部仍使用原入口。*/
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
