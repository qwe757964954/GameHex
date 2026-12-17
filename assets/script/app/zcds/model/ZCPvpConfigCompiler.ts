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

    readonly respawnHeadIcon?: string;
}

const CAPTAIN_RESPAWN_HEAD_BY_MODEL: Readonly<Record<string, string>> = Object.freeze({
    'skel/主角皮肤_重剑守护/jxjysw': 'tx_02',
    'skel/主角皮肤_刺客守护/gjsw': 'tx_03',
});

export interface IZCPvpCompiledConfig {
    readonly cards: readonly (ZCDeckCard & { enabled: boolean })[];

    readonly monsterCards: readonly (ZCDeckCard & { enabled: boolean })[];
    readonly playerDeck: readonly ZCDeckCard[];
    readonly enemyDeck: readonly ZCDeckCard[];
    readonly units: ReadonlyMap<ZCUnitId, ZCUnitDefinition>;
    readonly counters: readonly ZCCounterRule[];
    readonly bonds: readonly ZCBondRule[];
    readonly tileConfigs: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
    readonly tileWeights: readonly ZCPvpTileTypeWeight[];

    readonly neutralResources: IZCNeutralResourceCatalog;
    readonly goldPity: number;
    readonly modifierCatalogs: ReturnType<typeof parseZCModifierCatalogs>;
    readonly legacySkillEffects: ReturnType<typeof parseZCLegacySkillEffectConfig>;
    readonly rules: Readonly<ZCRuntimeRules>;

    readonly mineIncomes: Readonly<Record<string, Readonly<Record<string, number>>>>;
    readonly towerDefinitions: Readonly<Record<string, ZCTowerDefinition>>;

    readonly wallModifierIds: ReadonlySet<number>;

    readonly towerSkillModifierIds: ReadonlySet<number>;

    readonly bondModifierIds: ReadonlySet<number>;
    readonly lineupPowerTables: Pick<ZCPvpTables, 'pvpCard' | 'pvpUnitGrowth' | 'cardLevelUp'>;
    readonly attackSkills: Readonly<Record<string, ZCAttackProfile>>;
    readonly captainSkins: Readonly<Record<string, ZCCaptainSkinDefinition>>;
}

const ZC_WALL_MODIFIER_KEYS: readonly string[] = Object.values(ZC_WALL_MODIFIER_ATTRIBUTES);

function isZCWallModifier(record: ZCModifierRecord): boolean {
    return record.modify.some((operation) => {
        const data = operation.data;
        if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
        return ZC_WALL_MODIFIER_KEYS.some((key) => Object.prototype.hasOwnProperty.call(data, key));
    });
}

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

        .filter(row => !isCaptainCardRow(row))
        .map(parseCard)
        .filter((card) => card.enabled);

    const hqCard = cards.find(isHqCard);
    if (!hqCard) throw new Error('pvpCard 缺少已启用的主城卡');

    const fallbackDeck = cards.filter((card) => !isHqCard(card));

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

    const neutralResources = compileZCNeutralResourceCatalog(
        tables.neutralResourceGroup ?? [],

        new Map([...cards, ...monsterCards].map((card) => [card.id, card])),
        tables.neutralEnhanceGate ?? [],
        towerIds,
    );

    const tileRows = (tables.pvpTile ?? []).map((row) => ({
        ...row,
        pityGroup: refNullable(row.pityGroup),
    }));
    const tileConfigs = parseTileConfigs(tileRows);

    const tileWeights = parseTileWeights(tileConfigs);

    const pityRules = (tables.pvpPity ?? []).map((row) => object(row, 'pvpPity[]'));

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

    if (wallHpByLevel[0] === undefined && wallHpByLevel[1] !== undefined) wallHpByLevel[0] = wallHpByLevel[1];
    const nextRules: ZCRuntimeRules = {
        schemaVersion,
        sourceSha256: 'remoteRef',
        matchDurationSeconds: globalNumber(global, 'matchDurationSeconds'),
        initialGold: globalNumber(global, 'initialGold'),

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

        initialGuaranteedMine: number(tileParameters.initialGuaranteedMine, 'pvpTileGenParams.initialGuaranteedMine', 0, true),

        wallMaxHp: globalNumber(global, 'wallMaxHp'),
        wallHpByLevel,
        hqMaxHp: Math.round(hqCard.baseHp + hqCard.cyclePerTierValue),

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
        bondModifierIds: new Set(bonds.flatMap(rule => rule.modifierIds)),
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
