import { readConfigInteger as integer, readConfigObject as object, readConfigText as text } from '../../../core/config/ConfigValue';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../core/hex/HexGridLayout';
import type { ZCAttackProfile, ZCBondRule, ZCCounterRule, ZCDeckCard, ZCUnitDefinition, ZCUnitId } from './ZCCombatCatalog';
import type { IZCCarriedArtifact, ZCPvpTables, ZCRuntimeRules } from './ZCGameRuntimeConfig';
import { ZCArtifactEffectType } from './systems/ZCArtifactSystem';
import { parseZCLegacySkillEffectConfig, parseZCLegacySkillViewBindings } from './ZCLegacySkillEffect';
import {
    compileZCTowerPassivePlans,
    parseZCModifierCatalogs,
    type IZCTowerPassivePlan,
} from './ZCModifierRuntime';
import type { ZCSkillPlanRecord } from './ZCStatSchema';
import { ZC_WALL_MODIFIER_ATTRIBUTES, type ZCModifierRecord } from './ZCModifierEngine';
import {
    compileZCNeutralResourceCatalog,
    type IZCNeutralResourceCatalog,
} from './ZCNeutralResourceGroup';
import {
    globalNumber, globalNumberOr,
    isCaptainCardRow,
    isHqCard,
    kvToObject,
    normalizeCardRow,
    number,
    parseAttackProfiles,
    parseBondRules,
    parseCard,
    parseCounterRules,
    parseTileConfigs,
    parseTileWeights,
    parseUnits,
    refBool, refNullable,
} from './ZCPvpTableParser';
import { type ZCPvpTileConfig, type ZCPvpTileTypeWeight, ZCPvpTileType } from './ZCPvpTileRules';

export interface ZCTowerDefinition {
    readonly towerId: number;
    readonly name: string;
    readonly atkBase: number;
    readonly hpBase: number;
    readonly atkRange: number;
    readonly intervalSeconds: number;
    readonly attackSkillId: number;
    readonly attackSkill?: ZCAttackProfile;
    readonly passivePlans?: readonly IZCTowerPassivePlan[];
}

export interface ZCCaptainSkinDefinition {
    readonly skinId: number;
    readonly name: string;
    readonly armyId?: number;
    readonly modelPath: string;
    readonly attackSkillId?: number;
    readonly attackProfile?: ZCAttackProfile;
    readonly activeSkillId?: number;
    readonly attackRange?: number;
    readonly attackInterval?: number;
    /** 基地复活徽标头像名（`image/gameui/<name>`）；缺省走 prefab 默认 `tx_01`。 */
    readonly respawnHeadIcon?: string;
}

const CAPTAIN_RESPAWN_HEAD_BY_MODEL: Readonly<Record<string, string>> = Object.freeze({
    'skel/主角皮肤_重剑守护/jxjysw': 'tx_02',
    'skel/主角皮肤_刺客守护/gjsw': 'tx_03',
});

export interface IZCPvpCompiledConfig {
    readonly cards: readonly (ZCDeckCard & { enabled: boolean })[];
    /**
     * 怪物卡牌目录（monsterCard），与 player 卡池分离，仅用于中立野怪与单位目录查询。
     */
    readonly monsterCards: readonly (ZCDeckCard & { enabled: boolean })[];
    readonly playerDeck: readonly ZCDeckCard[];
    readonly enemyDeck: readonly ZCDeckCard[];
    readonly units: ReadonlyMap<ZCUnitId, ZCUnitDefinition>;
    readonly counters: readonly ZCCounterRule[];
    readonly bonds: readonly ZCBondRule[];
    readonly tileConfigs: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
    readonly tileWeights: readonly ZCPvpTileTypeWeight[];
    /** 中立资源组合目录（`neutralResourceGroup` 表）；表缺失时为空目录。*/
    readonly neutralResources: IZCNeutralResourceCatalog;
    readonly goldPity: number;
    readonly modifierCatalogs: ReturnType<typeof parseZCModifierCatalogs>;
    readonly legacySkillEffects: ReturnType<typeof parseZCLegacySkillEffectConfig>;
    readonly rules: Readonly<ZCRuntimeRules>;
    /**
     * 金矿每级产金映射（mineLevelUp）：卡编号映射等级再映射 digGoldNum；
     * 缺失时开局构筑回落卡表默认值。
     */
    readonly mineIncomes: Readonly<Record<string, Readonly<Record<string, number>>>>;
    readonly towerDefinitions: Readonly<Record<string, ZCTowerDefinition>>;
    /** 仅城墙技能与皮肤被动修正，装备皮肤的阵容词条仍走阵营属性通道。 */
    readonly wallModifierIds: ReadonlySet<number>;
    /** 防御塔旧式技能词条（`towerDefence.exSkillId`）：不属于阵营宝石，构筑期直接排除。*/
    readonly towerSkillModifierIds: ReadonlySet<number>;
    readonly lineupPowerTables: Pick<ZCPvpTables, 'pvpCard' | 'pvpUnitGrowth' | 'cardLevelUp'>;
    readonly attackSkills: Readonly<Record<string, ZCAttackProfile>>;
    readonly captainSkins: Readonly<Record<string, ZCCaptainSkinDefinition>>;
}

const ZC_WALL_MODIFIER_KEYS: readonly string[] = Object.values(ZC_WALL_MODIFIER_ATTRIBUTES);

/**
 * 修改器是否作用于城墙。
 * 兼容旧表：`pvpWallSkillLevel.modify` 曾是唯一的城墙来源；新版导出删掉该列后，
 * 只能按词条键识别，否则城墙技能会被当成阵营宝石的未适配词条。
*/
function isZCWallModifier(record: ZCModifierRecord): boolean {
    return record.modify.some((operation) => {
        const data = operation.data;
        if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
        return ZC_WALL_MODIFIER_KEYS.some((key) => Object.prototype.hasOwnProperty.call(data, key));
    });
}

/** 校验并编译当前 PVP 分表；任何字段失败都不会污染运行时配置。*/
export function compilePvpTables(tables: ZCPvpTables): IZCPvpCompiledConfig {
    const global = kvToObject(tables.pvpGlobal);
    const gameConfig = kvToObject(tables.gameConfig);
    if (tables.gameConfig) for (const key of ['neutralMonsterFocusSwitchCdSeconds', 'neutralMonsterRegenDelaySeconds', 'neutralMonsterRegenRate']) {
        if (typeof gameConfig[key] !== 'number' || !Number.isFinite(gameConfig[key]) || Number(gameConfig[key]) < 0) throw new Error(`gameConfig.${key} 必须是非负数`);
    }
    const monsterRegenRate = globalNumberOr(gameConfig, 'neutralMonsterRegenRate', 0, 0, true);
    if (!Number.isSafeInteger(monsterRegenRate)) throw new Error('neutralMonsterRegenRate 必须是非负整数');
    const schemaVersion = typeof global.schemaVersion === 'number' ? global.schemaVersion : 2;
    if (schemaVersion < 2) throw new Error('pvpGlobal.schemaVersion 必须不小于 2');

    const cards = (tables.pvpCard ?? [])
        .map(normalizeCardRow)
        // 主角行只进单位目录，type=6 不参与卡牌和建筑类型解析。
        .filter(row => !isCaptainCardRow(row))
        .map(parseCard)
        .filter((card) => card.enabled);
    // 主城也是「金币建筑」：耐久与收入都取自卡表 type=5 的那一行
    // （`baseHp` 耐久、`goldDigTime` 产金周期、`buildDigGoldNum` 每次产金数量）。
    // 主城不进入双方可抽取的卡组。
    const hqCard = cards.find(isHqCard);
    if (!hqCard) throw new Error('pvpCard 缺少已启用的主城卡');
    // deck/slot 列已删除：双方卡组由后端 CmdStartBattleRspMsg.unitInfos 下发，
    // 本地 pvpCard 只提供数值模板。这里保留全量 enabled 卡作为 fallback（后端未给 heroIds 时用）。
    // 编译期双方共用同一份只读 fallback 卡池（readonly 共享安全）；PVE 敌方定制在
    // ZCBattleEntryBuilder 里单独替换 enemyDeck，不影响这里的 playerDeck。
    const fallbackDeck = cards.filter((card) => !isHqCard(card));
    //  怪物卡（`PVP-怪物卡牌`）：同构字段，单独一组。
    //  只被中立资源点的「随机野怪」按 `resId` 引用 —— 那两行（1400901/1400902）
    //  配的 50038/50039 是怪物卡 id，`pvpCard` 里根本没有这两个 id。
    //  不能并进 `cards`：`fallbackDeck` 会把它带进出战卡组，玩家就能抽到怪物。
    //  `unitId` 过滤掉主城/金矿（`unitId=null`）—— 它们是建筑，不能当野怪引用。
    const monsterCards = (tables.monsterCard ?? [])
        .map(normalizeCardRow)
        .map(parseCard)
        .filter((card) => card.enabled && card.unitId);
    const skillRows = (tables.pvpSkill ?? []).map((row) => ({
        ...row,
        effectKey: refNullable(row.effectKey),
        projectileKey: refNullable(row.projectileKey),
        effectPrefabPath: refNullable(row.effectPrefabPath),
    }));
    const parsedSkills = parseAttackProfiles(skillRows);
    const legacyBindings = parseZCLegacySkillViewBindings(
        tables.skillView ?? [],
        new Map(Array.from(parsedSkills, ([skillId, profile]) => [skillId, profile.empoweredSkillId])),
    );
    const skills = new Map<number, ZCAttackProfile>();
    for (const [skillId, profile] of parsedSkills) {
        const keys = legacyBindings[skillId] ?? [];
        skills.set(skillId, keys.length ? { ...profile, legacyEffectKeys: keys } : profile);
    }
    const referencedLegacyKeys = new Set<string>();
    for (const profile of skills.values()) {
        for (const key of profile.legacyEffectKeys ?? []) referencedLegacyKeys.add(key);
    }
    const nextLegacySkillEffects = parseZCLegacySkillEffectConfig(
        tables.skillAttr ?? [],
        tables.skillEffect ?? [],
        tables.skillBuff ?? [],
        tables.pvpStatus ?? [],
        referencedLegacyKeys,
    );

    //  合表后单位属性内联在卡行上（起 `pvpUnit` 表已下线）：直接用原始卡行
    // 建单位目录。不能复用上面那份 `cards` —— 那是过滤后的出战卡，
    // 而卡池里的兵种同样要能上场（抽到卡池卡 → 进卡组 → 出兵）。
    //  单位目录同时吃玩家卡与怪物卡：中立资源点的野怪要能建单位
    //  （`ZCGameModel.monsterDefinition(card)` → `units.get(card.unitId)`），
    //  漏掉怪物卡会拖到「野怪苏醒」那一刻才炸，而不是在配置边界。
    const units = parseUnits([
        ...(tables.pvpCard ?? []),
        ...(tables.monsterCard ?? []),
    ].map(normalizeCardRow), skills);
    const wallSkins = tables.pvpWallType ?? [];
    const modifierCatalogs = Object.assign(parseZCModifierCatalogs(
        tables.skillAttrModifier ?? [],
        tables.generalStar ?? [],
        {
            pvpAttrMap: tables.pvpAttrMap ?? [],
            pvpModifierOverride: tables.pvpModifierOverride ?? [],
            pvpUnitGrowth: tables.pvpUnitGrowth ?? [],
            pvpSkillBinding: tables.pvpSkillBinding ?? [],
            pvpStatus: tables.pvpStatus ?? [],
            pvpSkillPlan: tables.pvpSkillPlan ?? [],
        },
    ), {
        wallSkinEquipModifierIds: new Set(wallSkins.flatMap(row =>
            Array.isArray(row.modify) ? row.modify.filter(id => Number.isSafeInteger(id) && id > 0) : [])),
    } satisfies Pick<ReturnType<typeof parseZCModifierCatalogs>, 'wallSkinEquipModifierIds'>);

    const towerDefinitions = parseTowerDefinitions(
        tables.towerDefence ?? [],
        skills,
        modifierCatalogs.adapters.skillPlans,
    );
    const towerIds = tables.towerDefence?.length
        ? new Set(Object.values(towerDefinitions).map((definition) => definition.towerId))
        : undefined;

    // 中立资源组合：引用的卡牌必须在本局编译出来的卡目录里（含建筑卡）。
    //  表缺失 ⇒ 空目录（资源点不会出资源，但不会让整局起不来）；表在但配错 ⇒ 编译期抛。
    const neutralResources = compileZCNeutralResourceCatalog(
        tables.neutralResourceGroup ?? [],
        //  资源点的卡目录 = 玩家卡 + 怪物卡：`resourceType=11`（随机野怪）引用的是怪物卡。
        new Map([...cards, ...monsterCards].map((card) => [card.id, card])),
        tables.neutralEnhanceGate ?? [],
        towerIds,
    );

    const tileRows = (tables.pvpTile ?? []).map((row) => ({
        ...row,
        pityGroup: refNullable(row.pityGroup),
    }));
    const tileConfigs = parseTileConfigs(tileRows);
    // 抽取权重直接来自 `pvpTile` 每行的 weight / initialCountLimit / setCountLimit
    // （旧的「基础阵容权重随机表」pvpBaseTeamWeight 已废弃）。
    const tileWeights = parseTileWeights(tileConfigs);

    const pityRules = (tables.pvpPity ?? []).map((row) => object(row, 'pvpPity[]'));
    // 保底规则按 `tileType` 关联地块（`pvpPity.tileType` = `pvpTile.id`），不是按自己的 `id`。
    const goldPity = number(
        pityRules.find((rule) => rule.tileType === ZCPvpTileType.AllRandom)?.triggerCount,
        'pvpPity[\u5168\u7c7b\u578b\u968f\u673a].triggerCount',
    );
    const counters = parseCounterRules(tables.pvpCounter ?? []);
    const bonds = parseBondRules(tables.pvpBond ?? []);
    const artifactRows: Array<Record<string, unknown> & { unlocked: boolean }> = (tables.pvpArtifact ?? []).map((row) => ({
        ...row,
        unlocked: refBool(row.unlocked) ?? false,
    }));
    const artifact = artifactRows.find((row) => row.unlocked && row.effectType === 'freezeDamage')
        ?? artifactRows.find((row) => row.unlocked);
    if (!artifact) throw new Error('pvpArtifact 至少需要一个已解锁神器');
    const carriedArtifacts: Record<number, IZCCarriedArtifact> = {};
    for (const row of artifactRows) {
        const effectType = row.effectType;
        if (!row.unlocked || (effectType !== ZCArtifactEffectType.FreezeDamage
            && effectType !== ZCArtifactEffectType.MoveSpeed && effectType !== ZCArtifactEffectType.Attack)) continue;
        const id = number(row.artifactId, 'pvpArtifact[].artifactId');
        carriedArtifacts[id] = {
            name: text(row.name, 'pvpArtifact[].name'),
            artifactChargePerDevelopment: number(row.chargePerGoldSpend, 'pvpArtifact[].chargePerGoldSpend'),
            artifactChargeFull: number(row.chargeFull, 'pvpArtifact[].chargeFull'),
            artifactMaxStored: number(row.maxStored, 'pvpArtifact[].maxStored'),
            artifactCooldownSeconds: number(row.cooldownSeconds, 'pvpArtifact[].cooldownSeconds', 0, true),
            effectType,
            effectValue: number(row.effectValue, 'pvpArtifact[].effectValue', 0, true),
            effectSeconds: number(row.effectSeconds, 'pvpArtifact[].effectSeconds', 0, true),
        };
    }

    const tileParameters = kvToObject(tables.pvpTileGenParams);
    const wallHpByLevel: Record<number, number> = Object.fromEntries((tables.pvpWall ?? []).flatMap(row => {
        const { level, hp } = row;
        if (typeof level !== 'number' || !Number.isSafeInteger(level) || level < 0
            || typeof hp !== 'number' || !Number.isSafeInteger(hp) || hp <= 0) return [];
        return [[level, hp]];
    }));
    //  新版 pvpWall 导出删掉了 Lv0 行（原值与 Lv1 同为 50）。未升级城墙仍按 Lv1 的耐久算，
    //  不能落到 rules.wallMaxHp —— 那是「没有城墙」的兜底。
    if (wallHpByLevel[0] === undefined && wallHpByLevel[1] !== undefined) wallHpByLevel[0] = wallHpByLevel[1];
    const nextRules: ZCRuntimeRules = {
        schemaVersion,
        sourceSha256: 'remoteRef',
        matchDurationSeconds: globalNumber(global, 'matchDurationSeconds'),
        initialGold: globalNumber(global, 'initialGold'),
        // 主城收入：卡表「主城」行的 `buildDigGoldNum`（每次产金数量，固定值不随品级）
        // 与 `goldDigTime`（产金周期）。缺值时退回 `PVP-全局` 的 hqIncome*。
        hqIncomeAmount: hqCard.buildDigGoldNum > 0
            ? hqCard.buildDigGoldNum
            : globalNumber(global, 'hqIncomeAmount'),
        hqIncomeIntervalSeconds: hqCard.cycleSeconds > 0
            ? hqCard.cycleSeconds
            : globalNumber(global, 'hqIncomeIntervalSeconds'),
        artifactChargePerDevelopment: number(artifact.chargePerGoldSpend, 'pvpArtifact[].chargePerGoldSpend'),
        artifactChargeFull: number(artifact.chargeFull, 'pvpArtifact[].chargeFull'),
        artifactMaxStored: number(artifact.maxStored, 'pvpArtifact[].maxStored'),
        artifactName: text(artifact.name, 'pvpArtifact[].name'),
        /**
         * 本局神器的图标名（pvpArtifact[].icon），不带目录、不带后缀。
         * 渲染层按 image/artifact/<icon> 拼路径加载；中立资源点「神器充能」图标显示当前携带的神器，
         * 换神器后图标自动跟随。
        */
        artifactIcon: text(artifact.icon, 'pvpArtifact[].icon'),
        artifactCooldownSeconds: number(artifact.cooldownSeconds, 'pvpArtifact[].cooldownSeconds', 0, true),
        artifactFreezeSeconds: number(artifact.effectSeconds, 'pvpArtifact[].effectSeconds', 0, true),
        artifactEnemySpeedMultiplier: globalNumber(global, 'artifactEnemySpeedMultiplier'),
        artifactDamage: number(artifact.effectValue, 'pvpArtifact[].effectValue', 0, true),
        carriedArtifacts,
        unitCapPerSide: globalNumber(global, 'unitCapPerSide'),
        unitHpPerTier: globalNumber(global, 'unitHpPerTier', 0, true),
        unitAttackPerTier: globalNumber(global, 'unitAttackPerTier', 0, true),
        spawnTierReduction: globalNumber(global, 'spawnTierReduction', 0, true),
        spawnMinimumSeconds: globalNumber(global, 'spawnMinimumSeconds'),
        towerAttackInterval: globalNumber(global, 'towerAttackInterval'),
        towerRangeHex: globalNumber(global, 'towerRangeHex'),
        combatDamageMultiplier: globalNumber(global, 'combatDamageMultiplier'),
        combatDistanceScale: globalNumber(global, 'combatDistanceScale'),
        enemyAiIntervalSeconds: globalNumber(global, 'enemyAiIntervalSeconds'),
        captureSeconds: globalNumberOr(global, 'captureSeconds', .1),
        captureExtraUnitRate: globalNumberOr(global, 'captureExtraUnitRate', .25, 0, true),
        captureMaxSpeedMultiplier: globalNumberOr(global, 'captureMaxSpeedMultiplier', 2, 1, true),
        captureDecayMultiplier: globalNumberOr(global, 'captureDecayMultiplier', 1),
        captureDefendMultiplier: globalNumberOr(global, 'captureDefendMultiplier', 2),
        captureRequireSupply: refBool(global.captureRequireSupply) ?? true,
        killUnitGoldReward: globalNumber(global, 'killUnitGoldReward', 0, true),
        neutralMonsterFocusSwitchCdSeconds: globalNumberOr(gameConfig, 'neutralMonsterFocusSwitchCdSeconds', 3, 0, true),
        neutralMonsterRegenDelaySeconds: globalNumberOr(gameConfig, 'neutralMonsterRegenDelaySeconds', 3, 0, true),
        neutralMonsterRegenRate: monsterRegenRate,
        destroyBuildingGoldReward: globalNumber(global, 'destroyBuildingGoldReward', 0, true),
        // 每个席位各保底几个金矿 —— 口径见 `createPvpTileTypes` 阶段 1a（不是全场合计）。
        initialGuaranteedMine: number(tileParameters.initialGuaranteedMine, 'pvpTileGenParams.initialGuaranteedMine', 0, true),
        // 城墙耐久走全局表 —— 城墙不是卡牌、耐久挂在「边」上，卡表里没有它的行。
        // 主城耐久取自卡表主城行：`baseHp + 品级 × cyclePerTierValue`，主城格子开局即
        // `developed` 且品级固定为 1，所以这里直接拍下算好的值。
        wallMaxHp: globalNumber(global, 'wallMaxHp'),
        wallHpByLevel,
        hqMaxHp: Math.round(hqCard.baseHp + hqCard.cyclePerTierValue),
        // 主城外观同源：`pvpCard` 主城行的 `buildIcon`。
        //  主城不进卡组、主城格 cardId 恒 null ⇒ `buildingFramesByCardId` 那条链永远看不到它，
        //  只能在这里连同 hqMaxHp 一起拍下来交给表现层（详见 `ZCRuntimeRules.hqBuildIcon`）。
        hqBuildIcon: hqCard.buildIcon ?? '',
        hatredSeconds: globalNumberOr(global, 'hatredSeconds', 5, 0),
        captainSearchRadius: globalNumberOr(global, 'captainSearchRadius', 120, 0, true),
        captainPatrolRadiusHex: globalNumberOr(global, 'captainPatrolRadiusHex', 3, 0, true),
        captainPatrolIdleSeconds: globalNumberOr(global, 'captainPatrolIdleSeconds', 1, 0, true),
        captainPatrolSpeedScale: globalNumberOr(global, 'captainPatrolSpeedScale', 0.6, 0, true),
        chaseMaxSeconds: globalNumberOr(global, 'chaseMaxSeconds', 5, 0),
        floatTextDamageSeconds: globalNumberOr(global, 'floatTextDamageSeconds', 0.85, 0),
        hitFxSeconds: globalNumberOr(global, 'hitFxSeconds', 0.15, 0),
    };

    //  城墙来源：旧表 `pvpWallSkillLevel.modify` + 皮肤收集 `modify2` 仍保留；
    //  新版导出已删除 `modify` 列，再按修改器词条键补全，避免城墙技能漏算。
    const wallModifierIds = new Set<number>([
        ...(tables.pvpWallSkillLevel ?? []).map(row => row.modify),
        ...wallSkins.map(row => row.modify2),
    ].flatMap(ids => Array.isArray(ids) ? ids.filter(id => Number.isSafeInteger(id) && id > 0) : []));
    for (const [id, record] of modifierCatalogs.modifiers) {
        if (isZCWallModifier(record)) wallModifierIds.add(id);
    }

    return {
        cards, monsterCards, playerDeck: fallbackDeck, enemyDeck: fallbackDeck, units, counters, bonds,
        tileConfigs, tileWeights, goldPity, modifierCatalogs, neutralResources,
        legacySkillEffects: nextLegacySkillEffects, rules: nextRules,
        mineIncomes: parseMineIncomes(tables.mineLevelUp ?? []),
        towerDefinitions,
        wallModifierIds,
        towerSkillModifierIds: new Set((tables.towerDefence ?? []).flatMap(row => (
            Array.isArray(row.exSkillId) ? row.exSkillId.filter(id => Number.isSafeInteger(id) && id > 0) : []
        ))),
        lineupPowerTables: { pvpCard: tables.pvpCard, pvpUnitGrowth: tables.pvpUnitGrowth, cardLevelUp: tables.cardLevelUp },
        attackSkills: Object.fromEntries(Array.from(skills, ([id, profile]) => [String(id), profile])),
        captainSkins: parseCaptainSkins(tables.leadSkin ?? [], skills),
    };
}

function positiveFinite(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        throw new Error(`${field} 必须是正数`);
    }
    return value;
}

/**
 * towerDefence.atkRange（逻辑 px）→ 索敌半径（格）。
 * 这一列此前没有消费方：updateTowers 读全局 pvpGlobal.towerRangeHex（现值 2），四座塔射程完全一样，
 * v0.23 配的 230/230/130/130 从未生效。
 * 换算：atkRange × combatDistanceScale(0.3) ÷ 行距 42 → 69001/69002 得 2 格、69003/69004 得 1 格。
 * 下限钉 1 格：130 逻辑只有 0.93 格，取整到 0 等于塔永远打不到相邻格。
 */
export function zcTowerRangeHex(atkRange: number, distanceScale: number): number {
    const rows = atkRange * distanceScale / HEX_GRID_LOGICAL_ROW_STEP;
    return Math.max(1, Math.round(rows));
}

const DEFAULT_TOWER_ID_MIN = 69001;
const DEFAULT_TOWER_ID_MAX = 69099;

function defaultTowerAttackSkillId(towerId: number): number {
    if (towerId >= DEFAULT_TOWER_ID_MIN && towerId <= DEFAULT_TOWER_ID_MAX) {
        return 30690 + (towerId - 69000);
    }
    return 30691;
}

/** 未加载 towerDefence 表时模型侧兜底防御塔定义，避免与编译器各维护一份常数。 */
export function zcFallbackTowerDefinition(towerId: number): ZCTowerDefinition {
    return {
        towerId,
        name: String(towerId),
        atkBase: 27,
        hpBase: 530,
        atkRange: 230,
        intervalSeconds: 1.8,
        attackSkillId: defaultTowerAttackSkillId(towerId),
    };
}

function parseTowerDefinitions(
    rows: readonly Record<string, unknown>[],
    skills: ReadonlyMap<number, ZCAttackProfile>,
    skillPlans: readonly ZCSkillPlanRecord[] = [],
): Readonly<Record<string, ZCTowerDefinition>> {
    const definitions: Record<string, ZCTowerDefinition> = {};
    rows.forEach((row, index) => {
        const field = `towerDefence[${index}]`;
        const towerId = integer(row.id, `${field}.id`, 1);
        const missingSkill = row.unitSkillId === undefined || row.unitSkillId === null;
        if (missingSkill && (towerId < DEFAULT_TOWER_ID_MIN || towerId > DEFAULT_TOWER_ID_MAX)) {
            throw new Error(`${field}.unitSkillId 缺失`);
        }
        const attackSkillId = missingSkill
            ? defaultTowerAttackSkillId(towerId)
            : integer(row.unitSkillId, `${field}.unitSkillId`, 1);
        const attackSkill = skills.get(attackSkillId);
        const passivePlans = compileZCTowerPassivePlans(towerId, skillPlans);
        definitions[String(towerId)] = {
            towerId,
            name: String(row.guardsName ?? towerId),
            atkBase: positiveFinite(row.atkBase, `${field}.atkBase`),
            hpBase: positiveFinite(row.hpBase, `${field}.hpBase`),
            atkRange: positiveFinite(row.atkRange, `${field}.atkRange`),
            intervalSeconds: positiveFinite(row.intervalSeconds, `${field}.intervalSeconds`),
            attackSkillId,
            ...(attackSkill ? { attackSkill } : {}),
            ...(passivePlans.length ? { passivePlans } : {}),
        };
    });
    return definitions;
}

/**
 * 金矿升级表 → 每级产金。只取 id / level / digGoldNum 三列：升级消耗与耐久由 CardMineUpgrade 自己读。
 * 等级和卡 id 必须是安全整数，产金允许 0（等于该级不产），配错在配置边界直接抛。
 */
function parseMineIncomes(rows: readonly Record<string, unknown>[]): Readonly<Record<string, Readonly<Record<string, number>>>> {
    const levelsOfCard: Record<string, Record<string, number>> = {};
    rows.forEach((row, index) => {
        const field = `mineLevelUp[${index}]`;
        const cardId = String(integer(row.id, `${field}.id`, 1));
        const level = integer(row.level, `${field}.level`, 1);
        const digGoldNum = integer(row.digGoldNum, `${field}.digGoldNum`, 0);
        levelsOfCard[cardId] ??= {};
        levelsOfCard[cardId][String(level)] = digGoldNum;
    });
    return levelsOfCard;
}

function optionalPositiveFinite(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function optionalPositiveInt(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function parseCaptainSkins(
    rows: readonly Record<string, unknown>[],
    skills: ReadonlyMap<number, ZCAttackProfile>,
): Readonly<Record<string, ZCCaptainSkinDefinition>> {
    const skins: Record<string, ZCCaptainSkinDefinition> = {};
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const skinId = optionalPositiveInt(row.id);
        const modelPath = typeof row.model === 'string' ? row.model.trim() : '';
        if (skinId === undefined || !modelPath) continue;
        const armyId = optionalPositiveInt(row.armyId);
        const attackSkillId = optionalPositiveInt(row.attackSkillId);
        const activeSkillId = optionalPositiveInt(row.activeSkillId);
        const attackRange = optionalPositiveFinite(row.attackRange);
        const attackInterval = optionalPositiveFinite(row.attackInterval);
        const rawProfile = attackSkillId !== undefined ? skills.get(attackSkillId) : undefined;
        // 与 pvpCard 主角行同口径：借用普通兵种普攻资源时剥离原兵种强化与副轨，避免串放民兵/弓兵主动技。
        const attackProfile = rawProfile ? {
            ...rawProfile,
            empoweredEvery: undefined,
            empoweredSkillId: undefined,
            secondarySkillId: undefined,
            legacyEffectKeys: undefined,
        } : undefined;
        const respawnHeadIcon = CAPTAIN_RESPAWN_HEAD_BY_MODEL[modelPath];
        skins[String(skinId)] = {
            skinId,
            name: typeof row.advisorName === 'string' && row.advisorName.trim()
                ? row.advisorName.trim() : String(skinId),
            modelPath,
            ...(armyId === undefined ? {} : { armyId }),
            ...(attackSkillId === undefined ? {} : { attackSkillId }),
            ...(attackProfile ? { attackProfile } : {}),
            ...(activeSkillId === undefined ? {} : { activeSkillId }),
            ...(attackRange === undefined ? {} : { attackRange }),
            ...(attackInterval === undefined ? {} : { attackInterval }),
            ...(respawnHeadIcon ? { respawnHeadIcon } : {}),
        };
    }
    return skins;
}
