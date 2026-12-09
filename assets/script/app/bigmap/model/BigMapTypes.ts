/**
 *大世界（BigMap）玩法的基础类型与枚举 —— 纯 TS，零 `cc` 依赖。
 *
 *分层约定（见 `AGENTS.md` 架构硬约束）：规则全部落在 `model/`，`view/` 只做渲染编排，
 *`application/` 负责把配置、存档、冒险进度接进来。所以这里不 import 任何引擎/框架模块。
 *
 *唯一的模块依赖是 `./BigMapCitySchedule` 的类型（日程是配置的一部分，两者互相需要）。
 *这里只做 `import type`，运行时零依赖，因此 `BigMapCitySchedule` 反向引用本文件的枚举不成环。
 */
import type { IBigMapCitySchedule } from './BigMapCitySchedule';

/** 大地图资源。`stamina` 是行动力，与建造资源同表配置但不进资源栏上限。 */
export enum BigMapResType {
    Grain = 'grain',
    Wood = 'wood',
    Iron = 'iron',
    Coin = 'coin',
    Stamina = 'stamina',
}

/** 资源栏顺序（UI 顶栏按此顺序渲染）。 */
export const BIGMAP_RES_ORDER: readonly BigMapResType[] = Object.freeze([
    BigMapResType.Grain, BigMapResType.Wood, BigMapResType.Iron, BigMapResType.Coin, BigMapResType.Stamina,
]);

/** 建造资源（可被主城 `resCap` 卡上限的那三种）。 */
export const BIGMAP_BUILD_RES: readonly BigMapResType[] = Object.freeze([
    BigMapResType.Grain, BigMapResType.Wood, BigMapResType.Iron,
]);

/** 建筑类型枚举，对应 `baseBuilding.baseBuildType`。 */
export enum BigMapBuildingKind {
    Main = 1,
    ResourceField = 2,
    WoodField = 3,
    IronField = 4,
    CoinField = 5,
    Tech = 6,
    Function = 7,
    Decoration = 8,
}

/** 建造队列槽位状态：空闲 / 建造中。 */
export enum BigMapQueueState {
    Idle = 0,
    Building = 1,
}

/** 城池层级：1 个人（本期唯一开放）/ 2 军团 / 3 战盟 / 4 王座。 */
export enum BigMapCityLayer {
    Personal = 1,
    Legion = 2,
    WarAlliance = 3,
    Throne = 4,
}

/**
 *据点可见状态（客户端表现用）。
 *
 *与文档的六态状态机对齐，但本期只有「个人层」：
 *`Locked` 未到开放条件 / `Open` 可攻打 / `Attacking` 已攻破但未结算 / `Occupied` 已占领 /
 *`Unavailable` 联盟战盟层（配置 `available = 0`，本期不开放）。
 */
export enum BigMapCityState {
    Locked = 'locked',
    Open = 'open',
    Breached = 'breached',
    Occupied = 'occupied',
    Unavailable = 'unavailable',
}

/** 世界格子的地形（线框图只用它区分底色，不影响规则）。 */
export enum BigMapTerrain {
    Plain = 'plain',
    Forest = 'forest',
    Rock = 'rock',
    Water = 'water',
}

export interface IBigMapWorldConfig {
    readonly worldId: number;
    readonly worldName: string;
    readonly rows: number;
    readonly cols: number;
    /** 个人层（外圈）半径，单位：格。 */
    readonly cityRing1: number;
    /** 军团层半径（本期只用于画灰环）。 */
    readonly cityRing2: number;
    readonly baseRadiusMin: number;
    readonly baseRadiusMax: number;
    /** 模拟「其他玩家」的 NPC 基地数量（真实联机版由服务器下发）。 */
    readonly npcBaseCount: number;
    readonly monsterRingMax: number;
}

export interface IBigMapBuildingConfig {
    readonly id: number;
    readonly name: string;
    readonly kind: BigMapBuildingKind;
    /** `baseBuildIcon`，空值时与同类型建筑共用图片。 */
    readonly icon: string;
    /** 基建图格子 ID（`basebuildPositon`）；不是现有基地数组下标。 */
    readonly initialCellId: number | null;
    readonly occupyHex: number;
    readonly maxOwnNum: number;
    /**
     *解锁所需冒险章节 —— `unlockType = 1` 时等于 `unlockParam`，其它解锁方式为 0。
     *
     * 这张表来自策划表 `baseBuilding`（`DM-建筑配置.xlsx`），不是早期的
     *`gen_bigmap_tables.py` 推算版：id 是 71001~71023，每座田各占一个 id
     *（71002~71006 粮食田×5、71007~71011 木材田×5、71012~71014 铁矿田×3、71015 货币田）。
     *服务端按这张表校验 `CmdSlgBuildReqMsg.buildingId`，两边必须同一套 id。
     */
    readonly unlockChapter: number;
    /** 解锁方式：1=章节（`unlockParam` 是章节号）/ 2=赛季开始天数 / 3=赛季小玩法积分购买。 */
    readonly unlockType: number;
    /** 解锁参数，语义随 `unlockType`。 */
    readonly unlockParam: number;
    readonly queueType: number;
    readonly sort: number;
    /** 建造后是否允许搬移（`baseBuilding.canMove`）；0 = 钉死原地。 */
    readonly canMove: boolean;
    readonly info: string;
}

export interface IBigMapBuildingLevelConfig {
    readonly id: number;
    readonly level: number;
    readonly costGrain: number;
    readonly costWood: number;
    readonly costIron: number;
    readonly instantCost: number;
    /**
     *前置建筑列表（`baseBuildingLevel.preBuild`，形如 `[{buildId:71007,buildLevel:1}]`）。
     *
     * 是数组：策划表里主城升 2 级要求「木材田-1 + 铁矿田-1 都到 1 级」两个前置。
     *早期 `bigmapBuildingLevel` 只有单值 `preBuildId/preBuildLevel`，照抄会漏判。
     */
    readonly preBuild: readonly { readonly id: number; readonly level: number }[];
    /** 兼容字段：`preBuild[0]`，没有前置时为 0。 */
    readonly preBuildId: number;
    readonly preBuildLevel: number;
    readonly buildTime: number;
    readonly maxOtherLevel: number;
    /** 主城等级决定资源栏上限；非主城为 0。 */
    readonly resCap: number;
    /** 千分比：50 = +5%。 */
    readonly attrBonus: number;
}

export interface IBigMapProduceConfig {
    readonly id: number;
    readonly level: number;
    readonly resType: BigMapResType;
    readonly producePerHour: number;
    readonly produceCap: number;
}

export interface IBigMapResConfig {
    readonly resType: BigMapResType;
    readonly name: string;
    readonly startAmount: number;
    /**
     *背包道具 id（`W-物品表` 的 18501 粮食 / 18502 木材 / 18503 矿石 / 18504 钻石 / 18505 行动力）。
     *
     *`0` = 没配 ⇒ 顶栏图标只用大地图概念图。配了的话优先走 `item.icon`
     *（`icons/item/xxx` + `spriteFramePathOf` + `main-pages` 分包），图标为空再退回来。
     */
    readonly itemId: number;
}

export interface IBigMapQueueConfig {
    readonly maxBuildQueue: number;
    readonly initBuildQueue: number;
    /** 第 2 / 3 个队列的解锁价（大地图货币）。 */
    readonly queueUnlockCost2: number;
    readonly queueUnlockCost3: number;
    readonly cancelReturnRate: number;
    readonly offlineMaxHours: number;
    /** 第几章解锁「建筑升级」功能（此前只能摆放）。 */
    readonly upgradeUnlockChapter: number;
    readonly plotRows: number;
    readonly plotCols: number;
}

export interface IBigMapCityConfig {
    readonly cityId: number;
    readonly name: string;
    readonly layer: BigMapCityLayer;
    /** 0 = 本期不开放（联盟 / 战盟 / 王座）。 */
    readonly available: boolean;
    readonly cityLevel: number;
    readonly unlockChapter: number;
    readonly openDay: number;
    readonly staminaCost: number;
    readonly defenseHp: number;
    readonly radiateCapacity: number;
    readonly cityLevelCoeff: number;
    /** 0 = 链头，否则必须占领该城才解锁本城。 */
    readonly prevCityId: number;
    readonly rewardCoin: number;
    readonly desc: string;
    readonly slot: number;
    readonly slotCount: number;
}

/** 联机据点身份与开战参数；地图位置仍由布局中的 cityId/campId 决定。 */
export interface IBigMapCampConfig {
    readonly campId: number;
    readonly battleId: number;
    readonly name: string;
    readonly staminaCost: number;
    readonly desc: string;
    readonly chapter: number;
    readonly gateNo: number;
    readonly occupyType: BigMapCityLayer;
    readonly rallyOpen: boolean;
    readonly campSize: number;
    readonly adjacentCampIds: readonly number[];
    readonly openDay: number;
    readonly dailyBattleLimit: number;
    readonly rankMinScore: number;
    readonly warScoreRate: number;
    readonly singleDamageScoreMax: number;
    readonly maxScoreConfig: number;
    readonly occupyScore: number;
    readonly minOccupyScore: number;
    readonly rankResetTime: number;
    readonly warScoreReset: number;
    readonly buffGroupIds: readonly number[];
    readonly occupyBuffEffectId: readonly Readonly<Record<string, number>>[];
    readonly campDefenceEffect: readonly Readonly<Record<string, number>>[];
    /**
     *首占奖励（`bigMapCamp.firstReward`，2026-10-30 由单个 `firstRewardId` 改成掉落数组）。
     *
     *客户端只做展示/预览，实际发奖以服务端结算广播为准；空数组 = 这张表这一格没配奖励。
     */
    readonly firstReward: readonly IBigMapDrop[];
    /** 占领奖励（`bigMapCamp.occupyReward`），结构同 `firstReward`。 */
    readonly occupyReward: readonly IBigMapDrop[];
    readonly buffConNum: number;
    readonly buffReduceRate: number;
    readonly buffInflucenRate: number;
    readonly iconPath: string;
}

export interface IBigMapCityLevelConfig {
    readonly level: number;
    readonly warScoreRate: number;
    readonly occupyScore: number;
    readonly powerThreshold: number;
    readonly cityLevelCoeff: number;
    readonly staminaCost: number;
    readonly minOccupyWarScore: number;
    readonly defenseHp: number;
}

export interface IBigMapRankConfig {
    readonly rank: number;
    /** 百分比整数：100 = 100%。 */
    readonly coeffPct: number;
}

export interface IBigMapScoreRuleConfig {
    /** 伤害转战功的边际递减上限（伤害达到该值时约拿到 63% 上限）。 */
    readonly marginalDamageCap: number;
    /** 第 11 名起每降一名扣的百分点。 */
    readonly rankExtendStepPct: number;
    readonly rankExtendMinPct: number;
    readonly crowdBase: number;
    readonly crowdK: number;
    /** 基地不在城池势力范围内时的伤害削减（百分点）。 */
    readonly offRangeDamageCutPct: number;
    /** NPC 竞争者积分相对玩家同分位的比例。 */
    readonly npcScoreRatio: number;
}

export interface IBigMapMonsterConfig {
    readonly id: number;
    readonly name: string;
    readonly level: number;
    readonly occupyHex: number;
    readonly staminaCost: number;
    readonly battle: IBigMapMonsterBattleConfig | null;
    /** 仅旧版离线配置提供；新版的战斗与掉落由战斗配置和服务端结算。 */
    readonly offlineBattle: IBigMapMonsterOfflineBattle | null;
}

/**
 *一条掉落：`{resId, number, pro}`。
 *
 *据点首占/占领奖励（`bigMapCamp.firstReward` / `occupyReward`）与野怪掉落
 *（`bigmapMonster.firstKillDropId` / `normalDropId`）是同一个结构，
 *所以共用一个类型，别为据点再造一份等价的。
 */
export interface IBigMapDrop {
    readonly resId: number;
    readonly number: number;
    /** 概率，万分比（10000 = 100%）。 */
    readonly pro: number;
}

export interface IBigMapMonsterBattleConfig {
    readonly battleId: number;
    readonly recommendAttack: number;
    readonly unlockType: number;
    readonly unlockValue: number;
    readonly rallyOpen: boolean;
    readonly rallyNum: number;
    readonly firstKillDrops: readonly IBigMapDrop[];
    readonly normalDrops: readonly IBigMapDrop[];
    readonly iconPath: string;
    readonly modelPath: string;
}

export interface IBigMapMonsterOfflineBattle {
    /** 需要先通关的等级（0 = 无门槛）。 */
    readonly preLevel: number;
    readonly warScore: number;
    readonly defenseHp: number;
    readonly respawnSeconds: number;
    readonly rewardGrain: number;
    readonly rewardWood: number;
    readonly rewardIron: number;
    readonly rewardCoin: number;
}

export interface IBigMapStaminaConfig {
    readonly staminaMax: number;
    readonly recoverInterval: number;
    readonly buyTimesDaily: number;
}

/** 全部配置的只读快照。构造后不再变化，可安全跨帧复用。 */
export interface IBigMapConfig {
    readonly world: IBigMapWorldConfig;
    /** 攻城日程（`bigmapSchedule` 表）：四个切换时点 + 时区偏移。 */
    readonly schedule: IBigMapCitySchedule;
    readonly buildings: ReadonlyMap<number, IBigMapBuildingConfig>;
    readonly levels: ReadonlyMap<number, ReadonlyMap<number, IBigMapBuildingLevelConfig>>;
    readonly produce: ReadonlyMap<number, ReadonlyMap<number, IBigMapProduceConfig>>;
    readonly resources: ReadonlyMap<BigMapResType, IBigMapResConfig>;
    /**
     *资源类型 → 背包道具图标路径（`item.icon`，如 `icons/item/图标_粮食`）。
     *
     *由 `attachBigMapResourceItemIcons` 在配置加载时并进来（`parseBigMapConfig` 仍是纯函数，
     *不碰 item 表）。没配 itemId / item.icon 为空 ⇒ 这里没有这一项，视图退回概念图。
     */
    readonly resourceIcons: ReadonlyMap<BigMapResType, string>;
    readonly queue: IBigMapQueueConfig;
    readonly cities: ReadonlyMap<number, IBigMapCityConfig>;
    readonly camps: ReadonlyMap<number, IBigMapCampConfig>;
    readonly cityLevels: ReadonlyMap<number, IBigMapCityLevelConfig>;
    readonly ranks: readonly IBigMapRankConfig[];
    readonly scoreRule: IBigMapScoreRuleConfig;
    readonly monsters: ReadonlyMap<number, IBigMapMonsterConfig>;
    readonly stamina: IBigMapStaminaConfig;
    /** 主城 id（`baseBuildType = 1` 的那条），基地逻辑处处要用。 */
    readonly mainBuildingId: number;
}

//------------------------------------------------------------------ 世界地图实例

/** 世界格：`id = row * cols + column`，与领地/对局的格子编号口径一致。 */
export interface IBigMapWorldTile {
    readonly id: number;
    readonly row: number;
    readonly column: number;
    /** 距地图中心的六边距离（环数），解锁与分布规则都用它。 */
    readonly ring: number;
    readonly terrain: BigMapTerrain;
}

/** 城池在地图上的落位：一个锚点格 + 占格块（文档：据点占 4 格）。 */
export interface IBigMapCitySite {
    readonly cityId: number;
    readonly anchorHexId: number;
    /**
     *城池实际占据的格子（4~6 格）。
     *
     *只用来做「点哪一格算点到这座城」（`cityByHex` / `bigMapOccupantOf`）。
     *染色不要用它 —— 染色用下面的 `rangeHex`。
     */
    readonly hexIds: readonly number[];
    readonly ring: number;
    /**
     *势力范围格（布局里的 `rangeHex`，编辑器按「范围笔刷」刷出来的那一片）。
     *
     *2026-10-22 用户口径：「根据 bigMap 中每个城池的势力范围，给对应城池势力范围内的
     *所有地块都上色，现在只有城池所在的地块上了色」 —— 染色必须铺满这一片，不是只染 4 格。
     *
     * 三个口径：
     *1. 不进规则：现在「是否在势力范围内」仍走 `radiateCapacity` 距离（`bigMapWithinCityRange`），
     *   这份格子目前只服务表现层；哪天要用它判规则，得先改 `BigMapUnlock` 并在文档里写清优先级。
     *2. 只读快照：`buildBigMapWorldFromLayout` 直接引用布局数组（布局本身只读）。
     *3. 种子世界为空：没有布局文件时没有范围数据，表现层要回退到 `hexIds`（见 `BigMapWorldView`）。
     */
    readonly rangeHex?: readonly number[];
    /**
     *相邻城池 id（编辑器按范围邻接自动推导，双向一致）。
     *
     *势力染色的唯一邻接真源：用它才谈得上「相邻两片不同色」，靠距离猜不准 ——
     *范围形状不规则，两片贴在一起时锚点可能隔着 6 格以上。
     *种子世界没有这份数据，表现层回退成距离判定。
     */
    readonly adjacentCityIds?: readonly number[];
}

/** 野怪实例落位。`instanceId` 与 `monsterId`（配置 id）区分：同一配置可刷多只。 */
export interface IBigMapMonsterSite {
    readonly instanceId: number;
    readonly monsterId: number;
    readonly level: number;
    readonly anchorHexId: number;
    readonly hexIds: readonly number[];
}

/** 玩家 / NPC 基地落位。真实联机版由服务器下发，本地用种子生成的 NPC 模拟「其他玩家」。 */
export interface IBigMapBaseSite {
    readonly baseId: string;
    readonly name: string;
    readonly isPlayer: boolean;
    readonly hexId: number;
    readonly ring: number;
    /** NPC 展示用战力，玩家基地为 0。 */
    readonly power: number;
}

/** 生成好的世界：一次性只读快照，渲染与规则共用同一份实例。 */
export interface IBigMapWorld {
    readonly worldId: number;
    readonly worldName: string;
    readonly rows: number;
    readonly cols: number;
    readonly seed: number;
    readonly centerHexId: number;
    readonly tiles: readonly IBigMapWorldTile[];
    readonly tileById: ReadonlyMap<number, IBigMapWorldTile>;
    /** 每个环的格子数，下标即环号。 */
    readonly ringCounts: readonly number[];
    readonly cities: ReadonlyMap<number, IBigMapCitySite>;
    /** 格 → 城池 id（占格块内每一格都登记，点击任意一格都能选中城池）。 */
    readonly cityByHex: ReadonlyMap<number, number>;
    readonly monsters: readonly IBigMapMonsterSite[];
    /** 格 → 野怪实例 id。 */
    readonly monsterByHex: ReadonlyMap<number, number>;
    readonly bases: readonly IBigMapBaseSite[];
    readonly playerBase: IBigMapBaseSite;
    /** 格 → 基地。 */
    readonly baseByHex: ReadonlyMap<number, IBigMapBaseSite>;
}

//------------------------------------------------------------------ 基地运行时状态

/**
 *基地里的一座建筑实例。
 *
 *`hexId` 是建造区格 id（`row * plotCols + column`），与大地图格 id 不同域，
 *千万别混用 —— 建造区只有 5×5，大地图 40×40。
 */
export interface IBigMapBuildingInstance {
    readonly instanceId: number;
    readonly buildingId: number;
    readonly level: number;
    readonly hexId: number;
    /** 资源田未收获的存量（其它建筑恒为 0）。 */
    readonly stored: number;
    /** 上次产出结算时刻（逻辑秒）。 */
    readonly lastTickAt: number;
}

/** 建造队列槽位。`instanceId = 0` 表示新建，否则是升级。 */
export interface IBigMapQueueSlot {
    readonly slotIndex: number;
    readonly state: BigMapQueueState;
    readonly buildingId: number;
    readonly instanceId: number;
    readonly targetLevel: number;
    /** 新建时的目标格（升级时为 undefined，取建筑自己的格）。 */
    readonly anchorHexId?: number;
    readonly startAt: number;
    readonly finishAt: number;
}

/** 基地运行时状态（存档主体）。所有改动都是「返回新对象」，不原地改。 */
export interface IBigMapBaseState {
    readonly instanceSeq: number;
    readonly buildings: readonly IBigMapBuildingInstance[];
    readonly queues: readonly IBigMapQueueSlot[];
    /** 已解锁的队列数（1..maxBuildQueue）。 */
    readonly queueUnlocked: number;
    readonly res: Readonly<Record<BigMapResType, number>>;
    readonly stamina: number;
    /** 上次行动力结算时刻（逻辑秒）。 */
    readonly staminaAt: number;
}

/** 缺料一项：给界面直接渲染（带中文名与差额），不用再解析字符串。 */
export interface IBigMapMissingRes {
    readonly res: BigMapResType;
    /** 中文资源名（`bigmapResource.name`，缺表时退回 key）。 */
    readonly label: string;
    /** 还差多少（向上取整，>= 1）。 */
    readonly amount: number;
}

/**
 *建造 / 升级 / 搬移被拒的原因码。
 *
 * `model` 只回答「为什么被拒」，不决定说给谁听：玩家文案由
 * `application/BigMapActionText` 统一翻译。配表或入参错误落 {@link Internal}，
 * 只带日志细节，玩家侧给通用失败提示。
 */
export enum BigMapRejectCode {
    /** 功能 / 建筑 / 升级未解锁；条件文案由 `BigMapUnlock` 产出，动作层原样透传。 */
    Locked = 1,
    BuildingMissing = 2,
    CountLimit = 3,
    PlotSpaceShort = 4,
    PlotOutOfRange = 5,
    PlotOccupied = 6,
    SamePosition = 7,
    QueueFull = 8,
    ResourceShort = 9,
    MaxLevel = 10,
    Upgrading = 11,
    MainLevelGate = 12,
    PreBuildGate = 13,
    QueueIdle = 14,
    CoinNotEnough = 15,
    /** 配表 / 存档 / 入参错误：`detail` 只进日志。 */
    Internal = 16,
    /** 目标格还没解锁（建造区随已建建筑数量逐格开放）。 */
    PlotLocked = 17,
}

export type IBigMapReject =
    | { readonly code: BigMapRejectCode.Locked; readonly reason: string }
    | { readonly code: BigMapRejectCode.BuildingMissing }
    | { readonly code: BigMapRejectCode.CountLimit; readonly name: string; readonly max: number }
    | { readonly code: BigMapRejectCode.PlotSpaceShort }
    | { readonly code: BigMapRejectCode.PlotOutOfRange }
    | { readonly code: BigMapRejectCode.PlotOccupied }
    | { readonly code: BigMapRejectCode.SamePosition }
    | { readonly code: BigMapRejectCode.QueueFull }
    | { readonly code: BigMapRejectCode.ResourceShort; readonly missing: readonly IBigMapMissingRes[] }
    | { readonly code: BigMapRejectCode.MaxLevel }
    | { readonly code: BigMapRejectCode.Upgrading }
    | { readonly code: BigMapRejectCode.MainLevelGate; readonly mainLevel: number; readonly targetLevel: number }
    | { readonly code: BigMapRejectCode.PreBuildGate; readonly name: string; readonly level: number }
    | { readonly code: BigMapRejectCode.QueueIdle }
    | { readonly code: BigMapRejectCode.CoinNotEnough; readonly need: number }
    | { readonly code: BigMapRejectCode.PlotLocked }
    | { readonly code: BigMapRejectCode.Internal; readonly detail: string };

/** 统一的动作结果：成功可带新状态，失败给原因码，不含玩家文案。 */
export interface IBigMapActionResult {
    readonly ok: boolean;
    readonly reject: IBigMapReject | null;
    readonly state?: IBigMapBaseState;
}
