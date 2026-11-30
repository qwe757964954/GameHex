import type { IZCBattleBuildingLevels, IZCBattleRates } from '../../battle/BattleStartModel';
export type { IZCBattleRates } from '../../battle/BattleStartModel';
import {
    getAllUnitDefinitions, getBondRules, getCounterRules, getEnemyDeck, getPlayerDeck,
    getZCMineIncomes,
    ZCBondRule, ZCCounterRule, ZCDeckCard, ZCUnitDefinition,
} from './ZCCombatCatalog';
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
import type { ZCStatusBehavior, ZCStatusEffectDef } from './ZCStatusEffect';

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
    /** 各方前 / 中 / 后区域；未圈画时为空。*/    regions?: readonly ZCMapRegion[];
    /** 旧版自选主城候选格；仅在地图没有前 / 中 / 后区域时用于兼容读取。*/
    homeCandidates?: readonly ZCMapHomeCandidates[];
    /** 资源点位（开局据此抽中立资源）；无点位时为空。*/
    resourcePoints?: readonly ZCMapResourcePoint[];
    /** 选点结束后从各点位资源池抽出的本局结果。*/
    resolvedResources?: readonly ZCMapResolvedResource[];
    /** 可调间距参数（已补默认值）。*/
    spacing?: Readonly<Required<ZCMapSpacing>>;
    /** 美术配置。*/
    art?: Readonly<ZCMapArt>;
    /**
     * 局内镜头的倍率范围（R22 相机：「每个地图配置对应的最大和最小倍率」）。
     *
     * 真源是地图 JSON 的 `zoomMin` / `zoomMax`，经 `resolveZCMapZoom` 补默认值后带到这里，
     * 由 `ZCGame` 交给 HUD。缺省 `0.6 / 1.2`。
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
     * BOSS 波（`defenceModWave.monsterType=3`，即每组最后一波）。
     *
     * 两处消费：HUD 那条大血条只在 BOSS 波显示（普通小怪只有头顶血条）；
     * 胜负判定只认「BOSS 已出场且被清空」。缺省 `undefined` ⇒ 用「最后一波」兜底。
    */
    isBoss?: boolean;
    /**
     * 怪物体型（`defenceModWave.monsterSize`）：`1` 普通 / `2` BOSS 体型。
     *
     * 直接当模型缩放倍率用（见 `defenceMonsterScale`）：1 = 保持 prefab 原尺寸，
     * 2 = 放大一倍。缺省 / ≤1 ⇒ 不缩放，等价于历史行为。
    */
    monsterSize?: number;
}

export interface ZCPveDefenceConfig {
    waves: readonly ZCPveDefenceWave[];
    /** 波次卡资料随本局冻结，仅供战斗查表，不参与抽卡与羁绊。*/
    cards?: readonly ZCDeckCard[];
}

/** 只包含数据，允许测试、机器人模拟和回放注入独立的配置版本。*/
export interface ZCMatchConfig {
    map: ZCMatchMap;
    rules: Readonly<ZCRuntimeRules>;
    playerDeck: readonly ZCDeckCard[];
    enemyDeck: readonly ZCDeckCard[];
    /** 正式多方对局的逐 owner 卡池；旧配置缺省时仍按 playerDeck / enemyDeck 兼容。*/
    ownerDecks?: Readonly<Partial<Record<ZCOwner, readonly ZCDeckCard[]>>>;
    /** 服务端开战快照中的建筑等级，与局内建筑品级独立。 */
    ownerBuildingLevels?: Readonly<Partial<Record<ZCOwner, IZCBattleBuildingLevels>>>;
    /**
     * 金矿每级产金（`mineLevelUp.digGoldNum`）：卡 id → 等级 → 每次产金数量。
     *
     * 和 `ownerBuildingLevels` 配着用：服务端只下发**等级**，本局每次产金数量在这里查；
     * 缺表 / 没这一级 ⇒ `ZCGameModel` 回落卡表 `buildDigGoldNum`（旧行为）。
     * 用普通对象而不是 Map：`captureZCMatchConfig` 会 JSON 复制冻结，Map 存不下来。
     */
    mineIncomes?: Readonly<Record<string, Readonly<Record<string, number>>>>;
    ownerHqMaxHp?: Readonly<Partial<Record<ZCOwner, number>>>;
    units: readonly ZCUnitDefinition[];
    /** 仅在正式对局入口启用，从主角行 soilderAddTime 冻结。*/
    captainSpawnSeconds?: number;
    bonds: readonly ZCBondRule[];
    counters: readonly ZCCounterRule[];
    tiles: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
    tileWeights: readonly ZCPvpTileTypeWeight[];
    goldPity: number;
    /** 客户端选定武将/星级后编译出的本局修正；缺省表示本局不启用旧表修正。*/
    modifiers?: Readonly<Partial<Record<ZCOwner, readonly ZCCompiledModifierLoadout[]>>>;
    /** 独立于英雄成长和技能参数，在单位静态属性编译完成后相乘。*/
    ownerRates?: Readonly<Partial<Record<ZCOwner, IZCBattleRates>>>;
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
     * 塔防关：NPC 席位的**抽卡池已经按 `npcTeam.npcCard`（卡牌组）定好**，不要再拿服务端花名册重建。
     *
     * 🔴 为什么需要这个开关（2026-11-23 用户报「塔防里 NPC 还是翻不出新卡牌」）：
     * 塔防的敌方阵容是**本地配表**（`extraCards.enemy → npcTeam.npcCard`），服务端开战回包
     * 只带玩家那侧的 `heroIds`，NPC 席位是空花名册。而 `ZCClientCombatConfig` 只要拿到
     * `battle` 就走 `buildBattleDeck(sourceDeck, roster[owner])` —— 空花名册会把英雄卡全滤掉，
     * 只留 `unitId` 为空的系统卡（金矿）。实测 10005：裁剪后本该有 5 张，最终只剩 `2001 金矿`
     * ⇒ NPC 一辈子只能建金矿。
     *
     * 置真时 `ownerDecks` 的非玩家席位直接吃裁剪后的 `enemyDeck`（= 卡牌组投影），
     * 服务端 `heroAttrs` 的耐久覆盖也一并跳过（塔防 NPC 不下发）。
     * 缺省 / false ⇒ 维持「服务端花名册权威」的旧行为（PVP 匹配、普通领地关）。
     */
    npcDeckFromTeam?: boolean;
    /**
     * 本局哪些席位是**非真人玩家**（关卡 PVE / 塔防的 NPC 队伍，按 `enemy` → `enemy3` 顺序）。
     *
     * 只服务伤害飘字的显示口径（2026-11-20 用户）：
     * · 两个非玩家席位互打 ⇒ 只留血条变化，不出数字；
     * · 本机席位（`player`）的卡牌被另一个玩家扣血 ⇒ 红字 + 负号；
     * · 其余一律白字（含玩家打出的伤害、克制增伤、NPC 打我方卡）。
     *
     * 缺省 / 空 = 全员真人（PVP 匹配）。玩家席位恒为 `player`，不进这张表。
     *
     * 🔴 别用「不是 `player`」代替它：PVP 4 人局里另外三个席位也是真人玩家，
     * 用 owner 反推会把「别的玩家打我」判成 NPC 打玩家，红色飘字整块失效。
    */
    npcOwners?: readonly ZCOwner[];
    /**
     * `levelInfo.openGrideTime`：NPC 两次点地块之间的最小间隔（秒，0 = 按全局节奏）。
     *
     * 只约束 NPC（本地 AI 席位）翻地块的速度，可快可慢：AI 的开发间隔取
     * `max(1, openGrideTime)`（下限 `ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS`，不是全局 2.8s ——
     * 旧实现拿 `rules.enemyAiIntervalSeconds` 当下限，填 1~2.7 秒会被静默抬回去）。
     * 计时从第一次翻格之后起算，见 `ZCGameModel.advance`。
     * 缺省 / 0 ⇒ 不额外限速（旧行为）。与领地格子「探索中」时长无关。
    */
    openGrideTime?: number;
    /**
     * `levelInfo.gradeProModifier`：NPC 席位翻地块抽卡的品质权重乘数（玩家不受影响）。
     *
     * 谁套用由 `ZCGameModel.buildDevelopmentContext().drawRulesOf` 决定 ——
     * `owner === Player` 一律 `null`，其余席位给 `{ rarityModifier: 这一份, goldPity: false }`
     *（NPC 同时不吃金色保底）。原表 `pvpTile.rarityWeights` 本身不改，只是 NPC 抽的时候
     * 乘一层再归一（见 `applyPvpRarityModifier`）：绿蓝抬升的份额从紫金分走，`empty` 空手率不变。
     *
     * 缺省 / 空对象 ⇒ 不调整（塔防关卡与未配该列的关卡都走这条）。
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
function translateStatusBehavior(item: ZCStatusConfigRecord): ZCStatusBehavior {
    switch (item.handlerKey) {
        case 'none':
            return { kind: 'none' };
        case 'periodic_damage':
        case 'periodic_heal':
            return {
                kind: 'periodic',
                intervalSeconds: item.intervalSeconds,
                effect: item.handlerKey === 'periodic_heal' ? 'heal' : 'damage',
                amountPct: item.periodicAmountPct ?? 0,
                basis: item.periodicBasis ?? 'targetMaxHp',
                capAttackMultiplier: item.periodicCapMultiplier,
            };
        default:
            return { kind: 'custom', key: item.handlerKey };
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
            refreshOnReapply: item.refreshPolicy === 'refresh',
            refreshPolicy: item.refreshPolicy,
            statMods: item.statMods,
            behavior: translateStatusBehavior(item),
            control: item.control,
            sourceType: 'pvpStatus',
        })),
        legacySkillEffects: getZCLegacySkillEffectConfig(),
        mineIncomes: getZCMineIncomes(),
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
    if (config.map.cityMode === 'select' && !options?.allowUnresolvedSelect) {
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
