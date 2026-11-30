import {
    getEnemyDeck, getPlayerDeck, hasUnitDefinition,
} from './ZCCombatCatalog';
import type { ZCLegacySkillEffectConfig } from './ZCLegacySkillEffect';
import { compilePvpTables } from './ZCPvpConfigCompiler';
import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
export { compilePvpTables } from './ZCPvpConfigCompiler';
export {
    isHqCard, normalizeCardRow, parseBondRules, parseCard, parseCardCatalogRow, parseUnits
} from './ZCPvpTableParser';

export interface ZCConfigLoadResult {
    readonly schemaVersion: number;
    readonly sourceSha256: string;
    readonly cardCount: number;
    readonly unitCount: number;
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
     * 本局神器的图标名（`pvpArtifact[].icon`，如「霜封冰刃」），不带目录与后缀。
     *
     * 渲染层按 `image/artifact/<icon>` 拼路径加载（规则 137）；中立资源点「神器充能」
     * 格的图标显示的就是玩家携带的这件神器，所以换神器后格子图标会自动跟着变。
    */
    artifactIcon: string;
    artifactCooldownSeconds: number;
    artifactFreezeSeconds: number;
    artifactEnemySpeedMultiplier: number;
    artifactDamage: number;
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
    hqMaxHp: number;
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
 * 出战卡 → 单位 的引用完整性：列出所有引用了不可上场单位的出战卡。
 *
 * 合表后（2026-09-20）单位列内联在卡行上，「卡引用的单位」就是它自己那一行。
 * 缺口的形态因此变成：某个兵种卡行两项单位列都没配（被 `parseUnits` 当建筑卡跳过），
 * 而这张卡却在出战卡组里 —— 场面会在第一次出兵时抛「本局单位有效属性不存在」，
 * 报错点离原因很远。所以由这里提前一次性汇总。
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
     * 怪物卡牌（`PVP-怪物卡牌.xlsx`）。
     *
     * 只服务中立资源点的「随机野怪」（`neutralResourceGroup.resourceType=11`）与
     * 怪物侧单位目录 —— **不进** `cards` / 出战卡组，玩家抽不到。
     * 字段与 `pvpCard` 同构，缺 `skillList` / `prefabSize` / `unitValueFactor`，
     * 由 `parseCard` 按空技能表、缩放 1 处理。
     */
    monsterCard?: Array<Record<string, unknown>>;
    //  `pvpUnit` 已于 2026-09-20 并入 `pvpCard`（单位列内联、加 `unit` 前缀）——
    // 表本身已下线，这里也刻意不再留可选字段：留着会让"表没了但代码还读得到空数组"
    // 变成一种能跑通的假象。
    pvpSkill?: Array<Record<string, unknown>>;
    pvpCounter?: Array<Record<string, unknown>>;
    pvpBond?: Array<Record<string, unknown>>;
    pvpTile?: Array<Record<string, unknown>>;
    pvpPity?: Array<Record<string, unknown>>;
    pvpTileGen?: Array<Record<string, unknown>>;
    pvpTileGenParams?: Array<{ key: string; value: unknown }>;
    //  `pvpBaseTeamWeight`（基础阵容权重随机表）已于 2026-11-10 并入 `pvpTile` 并下线：
    //  weight / initialCountLimit / setCountLimit 现在直接挂在地块行上，读取方是 `createPvpTileTypes`。
    /**
     * 中立资源组合（`PVP-中立资源配置.xlsx / 中立资源组合`）。
     *
     * 地图资源点只写 `groupId`，组内按 `weight` 抽一个资源项 —— 见 `ZCNeutralResourceGroup`。
     * 旧表 `neutralResource`（PVP-地块 / 中立资源 sheet）已于 2026-10-26 下线。
    */
    neutralResourceGroup?: Array<Record<string, unknown>>;
    neutralEnhanceGate?: Array<Record<string, unknown>>;
    /**
     * 金矿升级表（`mineLevelUp`）。
     *
     * 对局只取 `id` / `level` / `digGoldNum`：服务端开战回包下发金矿**等级**
     * （`ZCBattleUnit.buildingLevels.mine`），本局每次产金数量按这张表换算 ——
     * 编译结果见 `IZCPvpCompiledConfig.mineIncomes`。
     * 升级消耗与耐久归卡牌界面（`app/card/CardMineUpgrade.ts`），对局不读那两列。
     */
    mineLevelUp?: Array<Record<string, unknown>>;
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
