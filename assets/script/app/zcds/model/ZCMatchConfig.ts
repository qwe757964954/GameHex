import { ZCStatusBasis, ZCStatusBehaviorKind, ZCStatusEffectKind, ZCStatusRefreshPolicy, type ZCStatusBehaviorEvent, type ZCStatusEffectDef } from './ZCStatusEffect';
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
    id: string;
    name?: string;
    version?: number;
    rows: number;
    columns: number;
    playerHomeId: number;
    enemyHomeId: number;
    hexes: readonly ZCHexConfig[];
    owners: readonly ZCFaction[];
    /** 地图声明的对局人数（= 分区数）；缺省 2。第 1 席为本机玩家，其余席位为本地 AI。*/
    playerCount?: ZCPlayerCount;
    /** 主城模式；缺省 'fixed'。'select' 表示主城由开局选点产生，地图不产出坐标。*/
    cityMode?: ZCCityMode;
    /** 每格的分区归属；0 = 不属于任何分区（可通行时即中立格）。*/
    sections?: readonly ZCSection[];
    /** 固定主城模式下各方主城格 id（下标 0 = 1 区）；自选主城模式为空。*/
    homes?: readonly number[];
    /** 各方前 / 中 / 后区域；未圈画时为空。*/ regions?: readonly ZCMapRegion[];
    /** 备用自选主城候选格；仅在地图缺少前中后区域配置时读取。*/
    homeCandidates?: readonly ZCMapHomeCandidates[];
    /** 资源点位（开局据此抽中立资源）；无点位时为空。*/
    resourcePoints?: readonly ZCMapResourcePoint[];
    /** 选点结束后从各点位资源池抽出的本局结果。*/
    resolvedResources?: readonly ZCMapResolvedResource[];
    /** 服务器已冻结普通资源，客户端地图中的塔位尚待开局抽取。 */
    clientTowerPointsPending?: true;
    /** 可调间距参数（已补默认值）。*/
    spacing?: Readonly<Required<ZCMapSpacing>>;
    /** 美术配置。*/
    art?: Readonly<ZCMapArt>;
    /**
     * 局内镜头的倍率范围（R22 相机）。真源是地图 JSON 的 zoomMin / zoomMax，
     * 经 resolveZCMapZoom 补默认值后带到这里，由 ZCGame 交给 HUD。缺省 0.6 / 1.2。
    */
    zoomMin?: number;
    zoomMax?: number;
}

/** 领地塔防的确定性出怪计划；由关卡表投影，随本局配置一起冻结。*/
export interface ZCPveDefenceWave {
    waveId: number;
    showAtSeconds: number;
    cardId: string;
    /** 服务端 attrs 中使用的原始怪物 ID。*/
    monsterId?: number;
    monsterCount: number;
    tier: number;
    /**
     * 是否为首领波次（defenceModWave.monsterType 为 3）。
     *
     * 控制 HUD 首领大血条展示与击杀首领获胜条件；缺省时以最后一波作为兜底。
    */
    isBoss?: boolean;
    /**
     * 怪物体型倍率（defenceModWave.monsterSize）：1 为普通体型，大于 1 时等比放大模型。
    */
    monsterSize?: number;
    /**
     * 本波相对**关卡基准**的生命乘区（`defenceModWave.hpRate`）。缺省 1。
     *
     * 与服务端下发的关卡级倍率（`heroAttrs.rates.hpRate`，来自 `levelHpRatio`）是两个正交乘区：
     * 最终数值 = 关卡级 × 本波系数。服务端只负责关卡整体难度，波内起伏（普通波压低、BOSS 波抬高）
     * 由出怪表决定。同一张卡可在多波复用且每波系数不同，所以只能按波应用（生成单位时乘一次），
     * 不能并进按 `unitId` 聚合的 `unitRates`。
    */
    hpRate?: number;
    /** 本波相对关卡基准的攻击乘区（`defenceModWave.atkRate`）。语义同 `hpRate`，缺省 1。*/
    attackRate?: number;
}

export interface ZCPveDefenceConfig {
    waves: readonly ZCPveDefenceWave[];
    /** 波次卡资料随本局冻结，仅供战斗查表，不参与抽卡与羁绊。*/
    cards?: readonly ZCDeckCard[];
}

/** 只包含数据，允许测试、机器人模拟和回放注入独立的配置版本。*/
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
    /** 正式多方对局的逐 owner 卡池；旧配置缺省时仍按 playerDeck / enemyDeck 兼容。*/
    ownerDecks?: Readonly<Partial<Record<ZCOwner, readonly ZCDeckCard[]>>>;
    /** 服务端开战快照中的建筑等级，与局内建筑品级独立。 */
    ownerBuildingLevels?: Readonly<Partial<Record<ZCOwner, IZCBattleBuildingLevels>>>;
    ownerWallIds?: Readonly<Partial<Record<ZCOwner, IZCBattleWallIds>>>;
    ownerWallSkills?: Readonly<Partial<Record<ZCOwner, IZCWallSkills>>>;
    /** 各阵营开战时选定的守卫塔与服务端下发的战斗数值。 */
    ownerDefenceTowers?: Readonly<Partial<Record<ZCOwner, readonly ZCBattleTower[]>>>;
    /**
     * 金矿每级产金映射（mineLevelUp.digGoldNum）：卡编号映射等级再映射每次产金数。
     *
     * 使用普通对象存储以支持配置深拷贝与冻结；表缺失时回落卡表默认值。
     */
    mineIncomes?: Readonly<Record<string, Readonly<Record<string, number>>>>;
    /** 防御塔基础配置表（towerDefence）；缺省时模型按内置基础值回落。*/
    towerDefinitions?: Readonly<Record<string, ZCTowerDefinition>>;
    /** 全量 pvpSkill 普攻/技能配置（供服务端 unitSkillIds 动态索引）。*/
    attackSkills?: Readonly<Record<string, ZCAttackProfile>>;
    ownerHqMaxHp?: Readonly<Partial<Record<ZCOwner, number>>>;
    units: readonly ZCUnitDefinition[];
    /** 仅在正式对局入口启用，从主角行 soilderAddTime 冻结。*/
    captainSpawnSeconds?: number;
    /** 按席位冻结的主角开关与皮肤（`heroInfos` 含 1001 才启用，`skinId` 来自 `CmdBattleUnitInfo.skinId`）。缺省表示离线局全席启用默认外观。 */
    ownerCaptains?: Readonly<Partial<Record<ZCOwner, IZCOwnerCaptainConfig>>>;
    /** 主角皮肤表（`leadSkin`）；随对局冻结，战斗期不回读全局表。 */
    captainSkins?: Readonly<Record<string, ZCCaptainSkinDefinition>>;
    bonds: readonly ZCBondRule[];
    counters: readonly ZCCounterRule[];
    tiles: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
    tileWeights: readonly ZCPvpTileTypeWeight[];
    goldPity: number;
    /** 客户端选定武将与星级后编译出的本局属性修正；缺省表示不启用。*/
    modifiers?: Readonly<Partial<Record<ZCOwner, readonly ZCCompiledModifierLoadout[]>>>;
    /** 独立于英雄成长和技能参数，在单位静态属性编译完成后相乘。*/
    ownerRates?: Readonly<Partial<Record<ZCOwner, IZCBattleRates>>>;
    aiArtifactIds?: Readonly<Partial<Record<ZCOwner, number>>>;
    /**
     * 本方本局携带的神器 id（服务端 `CmdBattleUnitInfo.artifactId`；解锁条件由后端判定，客户端只看是否 > 0）。
     *
     * 三态，不能合并：
     * - `undefined`：这一局没有服务端席位数据（单机 / 自选地图）⇒ 默认显示；
     * - `0`：服务端未下发神器（`artifactId <= 0`）⇒ 隐藏按钮；
     * - `> 0`：服务端已下发神器 ⇒ 显示按钮。
     */
    playerArtifactId?: number;
    /** 逐单位倍率，按席位和运行时 unitId 冻结。*/
    unitRates?: Readonly<Partial<Record<ZCOwner, Readonly<Record<string, IZCBattleRates>>>>>;
    /** 本局冻结的技能行为绑定与状态定义，不在战斗中读取全局表。*/
    skillBindings?: readonly ZCSkillBinding[];
    statusDefinitions?: readonly ZCStatusEffectDef[];
    /** Old-client formulas frozen at match start; absent/empty keeps fixed pvpSkill damage fallback.*/
    legacySkillEffects?: Readonly<ZCLegacySkillEffectConfig>;
    /** 仅领地塔防局存在；普通 PVP / 异步匹配均为空。*/
    pveDefence?: Readonly<ZCPveDefenceConfig>;
    /**
     * 塔防关卡标志：NPC 席位卡池已按本地 npcTeam.npcCard 确定，不按服务端花名册裁剪。
     * 为真时非玩家席位直接用裁剪后的 enemyDeck，并跳过服务端 heroAttrs 耐久覆盖。
     */
    npcDeckFromTeam?: boolean;
    /**
     * 本局属于非真人玩家的 NPC 席位列表，用于伤害飘字按阵营区分配色。
     * 缺省为空 = 全员真人（如 PVP 匹配），不能直接以非 player 席位反推 NPC。
     */
    npcOwners?: readonly ZCOwner[];
    /**
     * NPC 两次翻地块之间的最小间隔（秒，0 表示按全局节奏）。
     *
     * 实际间隔取 1 秒下限与配置值的较大值，仅约束本地 AI 席位且不影响领地探索时长。
    */
    openGrideTime?: number;
    /**
     * NPC 席位翻地块抽卡的品质权重乘数（仅作用于非玩家席位，并关闭 NPC 金色保底）。
     *
     * 缺省或空对象表示按原表权重抽取。
    */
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

/** 把 pvpStatus 的 handlerKey 翻译成状态系统可执行的行为钩子（不再退化成 custom 死代码）。*/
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

/** 从共享只读目录构筑本局数据；地图由 Loader 独立解析，不写共享地图。*/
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

/** 外部输入复制隔离；本模块创建的冻结快照可安全复用。*/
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
    // 自选主城地图不产出主城坐标（ZC_PLAYER_HOME_ID / ZC_ENEMY_HOME_ID = -1），只允许
    // ZCGame 的选点预备阶段显式放行；正式建模仍要求已解析为 fixed，避免 -1 向下游泄漏。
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

/** 客户端组装开局参数的唯一入口：只传武将 id/星级，不直接拼 modifier id。*/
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
