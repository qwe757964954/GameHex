import { ZCStatusBasis, ZCStatusBehaviorKind, ZCStatusEffectKind, type ZCStatusBehaviorEvent, type ZCStatusEffectDef } from './ZCStatusEffect';
import type { IZCBattleBuildingLevels, IZCBattleRates, IZCBattleWallIds, ZCBattleTower } from '../../battle/BattleStartModel';
export type { IZCBattleRates } from '../../battle/BattleStartModel';
import {
    getAllUnitDefinitions, getBondRules, getCounterRules, getEnemyDeck, getPlayerDeck,
    getZCCaptainSkins,
    getZCMineIncomes,
    getZCAttackSkills,
    getZCTowerDefinitions,
    type ZCAttackProfile,
    ZCBondRule, ZCCounterRule, ZCDeckCard, ZCUnitDefinition,
} from './ZCCombatCatalog';
import type { ZCCaptainSkinDefinition, ZCTowerDefinition } from './ZCPvpConfigCompiler';
import { getPvpRuntimeRules, getZCLegacySkillEffectConfig, ZCRuntimeRules } from './ZCGameRuntimeConfig';
import type { ZCLegacySkillEffectConfig } from './ZCLegacySkillEffect';
import {
    getZCMapOwner, getZCMapSection,
    ZC_ENEMY_HOME_ID,
    ZC_HEX_CONFIG,
    ZC_MAP_ART, ZC_MAP_CITY_MODE, ZC_MAP_COLUMNS,
    ZC_MAP_HOME_CANDIDATES,
    ZC_MAP_HOMES,
    ZC_MAP_ID,
    ZC_MAP_PLAYER_COUNT, ZC_MAP_REGIONS,
    ZC_MAP_RESOURCE_POINTS,
    ZC_MAP_ROWS, ZC_MAP_SPACING,
    ZC_MAP_ZOOM_MAX,
    ZC_MAP_ZOOM_MIN,
    ZC_OWNER_ORDER,
    ZC_PLAYER_HOME_ID,
    ZCCityMode, ZCFaction, ZCHexConfig, ZCMapArt, ZCMapHomeCandidates, ZCMapRegion,
    ZCMapResolvedResource, ZCMapResourcePoint, ZCMapSpacing, ZCOwner, ZCPlayerCount, ZCSection,
} from './ZCMapConfig';
import {
    compileZCGeneralStarLoadout,
    getZCModifierCatalogs, ZCCompiledModifierLoadout,
    ZCGeneralStarSelection
} from './ZCModifierRuntime';
import {
    getAllRandomGoldPity, getPvpTileConfigs, getPvpTileTypeWeights,
    ZCPvpRarityModifier, ZCPvpTileConfig, ZCPvpTileType, ZCPvpTileTypeWeight,
} from './ZCPvpTileRules';
import type { ZCSkillBinding, ZCStatusConfigRecord } from './ZCStatSchema';

export interface ZCMatchMap {
    readonly rallyBossOwner?: ZCOwner;
    readonly rallyAutoJoin?: { readonly owners: readonly ZCOwner[]; readonly developInterval: number };
    id: string;
    name?: string;
    version?: number;
    rows: number;
    columns: number;
    playerHomeId: number;
    enemyHomeId: number;
    hexes: readonly ZCHexConfig[];
    owners: readonly ZCFaction[];

    playerCount?: ZCPlayerCount;

    cityMode?: ZCCityMode;

    sections?: readonly ZCSection[];

    homes?: readonly number[];
     regions?: readonly ZCMapRegion[];

    homeCandidates?: readonly ZCMapHomeCandidates[];

    resourcePoints?: readonly ZCMapResourcePoint[];

    resolvedResources?: readonly ZCMapResolvedResource[];

    clientTowerPointsPending?: true;

    spacing?: Readonly<Required<ZCMapSpacing>>;

    art?: Readonly<ZCMapArt>;

    zoomMin?: number;
    zoomMax?: number;
}

export interface ZCPveDefenceWave {
    waveId: number;
    showAtSeconds: number;
    cardId: string;

    monsterId?: number;
    monsterCount: number;
    tier: number;

    isBoss?: boolean;

    monsterSize?: number;

    hpRate?: number;

    attackRate?: number;

    /** 场景剩余提前出怪阈值；缺省 0 表示只在清场（剩余 0）时提前下一波。 */
    restMonsterNum?: number;
}

export interface ZCPveDefenceConfig {
    waves: readonly ZCPveDefenceWave[];

    cards?: readonly ZCDeckCard[];

    /** 所属章节配置 `chapterBossHpShow`（如 20000）：首领大血条按它折算总条数。 */
    bossHpShow?: number;
}

export interface IZCWallSkills {
    readonly hpPct: number;
    readonly damageReductionPct: number;
    readonly burstDamage?: number;
    readonly burstRadius: number;
    readonly reflectChancePct: number;
    readonly reflectDamagePct: number;
}

export interface IZCOwnerCaptainConfig {
    readonly enabled: boolean;
    readonly skinId?: number;
}

export interface ZCMatchConfig {
    map: ZCMatchMap;
    rules: Readonly<ZCRuntimeRules>;
    playerDeck: readonly ZCDeckCard[];
    enemyDeck: readonly ZCDeckCard[];

    ownerDecks?: Readonly<Partial<Record<ZCOwner, readonly ZCDeckCard[]>>>;

    ownerBuildingLevels?: Readonly<Partial<Record<ZCOwner, IZCBattleBuildingLevels>>>;
    ownerWallIds?: Readonly<Partial<Record<ZCOwner, IZCBattleWallIds>>>;
    ownerWallSkills?: Readonly<Partial<Record<ZCOwner, IZCWallSkills>>>;

    ownerDefenceTowers?: Readonly<Partial<Record<ZCOwner, readonly ZCBattleTower[]>>>;

    mineIncomes?: Readonly<Record<string, Readonly<Record<string, number>>>>;

    towerDefinitions?: Readonly<Record<string, ZCTowerDefinition>>;

    attackSkills?: Readonly<Record<string, ZCAttackProfile>>;
    ownerHqMaxHp?: Readonly<Partial<Record<ZCOwner, number>>>;
    units: readonly ZCUnitDefinition[];

    captainSpawnSeconds?: number;

    ownerCaptains?: Readonly<Partial<Record<ZCOwner, IZCOwnerCaptainConfig>>>;

    captainSkins?: Readonly<Record<string, ZCCaptainSkinDefinition>>;
    bonds: readonly ZCBondRule[];
    counters: readonly ZCCounterRule[];
    tiles: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
    tileWeights: readonly ZCPvpTileTypeWeight[];
    goldPity: number;

    modifiers?: Readonly<Partial<Record<ZCOwner, readonly ZCCompiledModifierLoadout[]>>>;

    ownerRates?: Readonly<Partial<Record<ZCOwner, IZCBattleRates>>>;
    aiArtifactIds?: Readonly<Partial<Record<ZCOwner, number>>>;

    playerArtifactId?: number;

    unitRates?: Readonly<Partial<Record<ZCOwner, Readonly<Record<string, IZCBattleRates>>>>>;

    skillBindings?: readonly ZCSkillBinding[];
    statusDefinitions?: readonly ZCStatusEffectDef[];

    legacySkillEffects?: Readonly<ZCLegacySkillEffectConfig>;

    pveDefence?: Readonly<ZCPveDefenceConfig>;

    npcDeckFromTeam?: boolean;

    npcOwners?: readonly ZCOwner[];

    openGrideTime?: number;

    gradeProModifier?: ZCPvpRarityModifier;
    configHash?: string;
}

const CAPTURED_CONFIGS = new WeakSet<ZCMatchConfig>();

function freezeData<T>(value: T): T {
    if (value && typeof value === 'object') {
        for (const child of Object.values(value)) freezeData(child);
        Object.freeze(value);
    }
    return value;
}

function translateStatusBehavior(item: ZCStatusConfigRecord): ZCStatusBehaviorEvent {
    switch (item.handlerKey) {
        case 'none':
            return { kind: ZCStatusBehaviorKind.None };
        case 'periodic_damage':
        case 'periodic_heal':
            return {
                kind: ZCStatusBehaviorKind.Periodic,
                intervalSeconds: item.intervalSeconds,
                effect: item.handlerKey === 'periodic_heal' ? ZCStatusEffectKind.Heal : ZCStatusEffectKind.Damage,
                amountPct: item.periodicAmountPct ?? 0,
                basis: item.periodicBasis ?? ZCStatusBasis.TargetMaxHp,
                capAttackMultiplier: item.periodicCapMultiplier,
            };
        default:
            return { kind: ZCStatusBehaviorKind.Custom, key: item.handlerKey };
    }
}

export function createZCMatchConfig(map: ZCMatchMap): ZCMatchConfig {
    const adapters = getZCModifierCatalogs().adapters;
    return {
        map,
        rules: getPvpRuntimeRules(), playerDeck: getPlayerDeck(), enemyDeck: getEnemyDeck(),
        units: getAllUnitDefinitions(), bonds: getBondRules(), counters: getCounterRules(),
        tiles: getPvpTileConfigs(), tileWeights: getPvpTileTypeWeights(), goldPity: getAllRandomGoldPity(),
        skillBindings: adapters.skillBindings.filter((item) => item.enabled),
        statusDefinitions: adapters.statuses.filter((item) => item.enabled).map((item) => ({
            id: item.statusId,
            name: item.name,
            durationSeconds: item.durationSeconds,
            maxStacks: item.maxStacks,
            refreshPolicy: item.refreshPolicy,
            statMods: item.statMods,
            behavior: translateStatusBehavior(item),
            control: item.control,
            sourceType: 'pvpStatus',
        })),
        legacySkillEffects: getZCLegacySkillEffectConfig(),
        mineIncomes: getZCMineIncomes(),
        towerDefinitions: getZCTowerDefinitions(),
        attackSkills: getZCAttackSkills(),
        captainSkins: getZCCaptainSkins(),
        configHash: adapters.configHash,
    };
}

export function captureZCMatchConfig(
    source?: ZCMatchConfig,
    options?: { allowUnresolvedSelect?: boolean },
): ZCMatchConfig {
    const config = source ?? createZCMatchConfig({
        id: ZC_MAP_ID, rows: ZC_MAP_ROWS, columns: ZC_MAP_COLUMNS,
        playerHomeId: ZC_PLAYER_HOME_ID, enemyHomeId: ZC_ENEMY_HOME_ID,
        playerCount: ZC_MAP_PLAYER_COUNT, cityMode: ZC_MAP_CITY_MODE,
        sections: ZC_HEX_CONFIG.map((hex) => getZCMapSection(hex.id)),
        homes: ZC_MAP_HOMES, regions: ZC_MAP_REGIONS, homeCandidates: ZC_MAP_HOME_CANDIDATES,
        resourcePoints: ZC_MAP_RESOURCE_POINTS,
        spacing: ZC_MAP_SPACING, art: ZC_MAP_ART,
        zoomMin: ZC_MAP_ZOOM_MIN, zoomMax: ZC_MAP_ZOOM_MAX,
        hexes: ZC_HEX_CONFIG, owners: ZC_HEX_CONFIG.map((hex) => getZCMapOwner(hex.id)),
    });
    if (!config.map.hexes.length) throw new Error('地图配置未加载');

    if (config.map.cityMode === ZCCityMode.Select && !options?.allowUnresolvedSelect) {
        throw new Error('自选主城地图需要先完成开局选点，当前尚不支持直接开局');
    }
    if (CAPTURED_CONFIGS.has(config)) return config;
    const normalized: ZCMatchConfig = {
        ...config,
        modifiers: config.modifiers ?? { player: [], enemy: [] },
        skillBindings: config.skillBindings ?? [],
        statusDefinitions: config.statusDefinitions ?? [],
        legacySkillEffects: config.legacySkillEffects ?? {
            attributes: {}, effectsByKey: {}, buffDefaults: {}, buffTypes: {}, legacyStatusIds: {},
        },
        configHash: config.configHash ?? 'legacy',
    };
    const captured = freezeData(JSON.parse(JSON.stringify(normalized)) as ZCMatchConfig);
    CAPTURED_CONFIGS.add(captured);
    return captured;
}

export function withZCGeneralStarSelections(
    source: ZCMatchConfig,
    selections: Partial<Record<ZCOwner, readonly ZCGeneralStarSelection[]>>,
): ZCMatchConfig {
    const config = captureZCMatchConfig(source);
    return captureZCMatchConfig({
        ...config,
        modifiers: Object.fromEntries(ZC_OWNER_ORDER.map((owner) => [owner,
            (selections[owner] ?? []).map((selection) => compileZCGeneralStarLoadout(selection, config.units)),
        ])),
    });
}
