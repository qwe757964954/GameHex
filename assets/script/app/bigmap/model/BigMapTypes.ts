import type { IBigMapCitySchedule } from './BigMapCitySchedule';

export enum BigMapResType {
    Grain = 'grain',
    Wood = 'wood',
    Iron = 'iron',
    Coin = 'coin',
    Stamina = 'stamina',
}

export const BIGMAP_RES_ORDER: readonly BigMapResType[] = Object.freeze([
    BigMapResType.Grain, BigMapResType.Wood, BigMapResType.Iron, BigMapResType.Coin, BigMapResType.Stamina,
]);

export const BIGMAP_BUILD_RES: readonly BigMapResType[] = Object.freeze([
    BigMapResType.Grain, BigMapResType.Wood, BigMapResType.Iron,
]);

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

export enum BigMapQueueState {
    Idle = 0,
    Building = 1,
}

export enum BigMapCityLayer {
    Personal = 1,
    Legion = 2,
    WarAlliance = 3,
    Throne = 4,
}

export enum BigMapCityState {
    Locked = 'locked',
    Open = 'open',
    Breached = 'breached',
    Occupied = 'occupied',
    Unavailable = 'unavailable',
}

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

    readonly cityRing1: number;

    readonly cityRing2: number;
    readonly baseRadiusMin: number;
    readonly baseRadiusMax: number;

    readonly npcBaseCount: number;
    readonly monsterRingMax: number;
}

export interface IBigMapBuildingConfig {
    readonly id: number;
    readonly name: string;
    readonly kind: BigMapBuildingKind;

    readonly icon: string;

    readonly initialCellId: number | null;
    readonly occupyHex: number;
    /** 图标视觉缩放（默认 1）；只放大绘制，不改占格数 / 足迹判定。 */
    readonly visualScale: number;
    readonly maxOwnNum: number;

    readonly unlockChapter: number;

    readonly unlockType: number;

    readonly unlockParam: number;
    readonly queueType: number;
    readonly sort: number;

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

    readonly preBuild: readonly { readonly id: number; readonly level: number }[];

    readonly preBuildId: number;
    readonly preBuildLevel: number;
    readonly buildTime: number;
    readonly maxOtherLevel: number;

    readonly resCap: number;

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

    readonly itemId: number;
}

export interface IBigMapQueueConfig {
    readonly maxBuildQueue: number;
    readonly initBuildQueue: number;

    readonly queueUnlockCost2: number;
    readonly queueUnlockCost3: number;
    readonly cancelReturnRate: number;
    readonly offlineMaxHours: number;

    readonly upgradeUnlockChapter: number;
    readonly plotRows: number;
    readonly plotCols: number;
}

export interface IBigMapCityConfig {
    readonly cityId: number;
    readonly name: string;
    readonly layer: BigMapCityLayer;

    readonly available: boolean;
    readonly cityLevel: number;
    readonly unlockChapter: number;
    readonly openDay: number;
    readonly staminaCost: number;
    readonly defenseHp: number;
    readonly radiateCapacity: number;
    readonly cityLevelCoeff: number;

    readonly prevCityId: number;
    readonly rewardCoin: number;
    readonly desc: string;
    readonly slot: number;
    readonly slotCount: number;
}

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

    readonly firstReward: readonly IBigMapDrop[];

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

    readonly coeffPct: number;
}

export interface IBigMapScoreRuleConfig {

    readonly marginalDamageCap: number;

    readonly rankExtendStepPct: number;
    readonly rankExtendMinPct: number;
    readonly crowdBase: number;
    readonly crowdK: number;

    readonly offRangeDamageCutPct: number;

    readonly npcScoreRatio: number;
}

export interface IBigMapMonsterConfig {
    readonly id: number;
    readonly name: string;
    readonly level: number;
    readonly occupyHex: number;
    readonly staminaCost: number;
    readonly battle: IBigMapMonsterBattleConfig | null;

    readonly offlineBattle: IBigMapMonsterOfflineBattle | null;
}

export interface IBigMapDrop {
    readonly resId: number;
    readonly number: number;

    readonly pro: number;
}

export interface IBigMapMonsterRallyTier {
    readonly memberCount: number;
    readonly pct: number;
}

export interface IBigMapMonsterBattleConfig {
    readonly battleId: number;
    readonly recommendAttack: number;
    readonly unlockType: number;
    readonly unlockValue: number;
    readonly rallyOpen: boolean;
    readonly rallyNum: number;
    readonly rallyDamageBonusTiers: readonly IBigMapMonsterRallyTier[];
    readonly firstKillDrops: readonly IBigMapDrop[];
    readonly normalDrops: readonly IBigMapDrop[];
    readonly iconPath: string;
    readonly modelPath: string;
}

export interface IBigMapMonsterOfflineBattle {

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

export interface IBigMapConfig {
    readonly world: IBigMapWorldConfig;

    readonly schedule: IBigMapCitySchedule;
    readonly buildings: ReadonlyMap<number, IBigMapBuildingConfig>;
    readonly levels: ReadonlyMap<number, ReadonlyMap<number, IBigMapBuildingLevelConfig>>;
    readonly produce: ReadonlyMap<number, ReadonlyMap<number, IBigMapProduceConfig>>;
    readonly resources: ReadonlyMap<BigMapResType, IBigMapResConfig>;

    readonly resourceIcons: ReadonlyMap<BigMapResType, string>;
    readonly queue: IBigMapQueueConfig;
    readonly cities: ReadonlyMap<number, IBigMapCityConfig>;
    readonly camps: ReadonlyMap<number, IBigMapCampConfig>;
    readonly cityLevels: ReadonlyMap<number, IBigMapCityLevelConfig>;
    readonly ranks: readonly IBigMapRankConfig[];
    readonly scoreRule: IBigMapScoreRuleConfig;
    readonly monsters: ReadonlyMap<number, IBigMapMonsterConfig>;
    readonly stamina: IBigMapStaminaConfig;

    readonly mainBuildingId: number;
}

export interface IBigMapWorldTile {
    readonly id: number;
    readonly row: number;
    readonly column: number;

    readonly ring: number;
    readonly terrain: BigMapTerrain;
}

export interface IBigMapCitySite {
    readonly cityId: number;
    readonly anchorHexId: number;

    readonly hexIds: readonly number[];
    readonly ring: number;

    readonly rangeHex?: readonly number[];

    readonly adjacentCityIds?: readonly number[];
}

export interface IBigMapMonsterSite {
    readonly instanceId: number;
    readonly monsterId: number;
    readonly level: number;
    readonly anchorHexId: number;
    readonly hexIds: readonly number[];
}

export interface IBigMapBaseSite {
    readonly baseId: string;
    readonly name: string;
    readonly isPlayer: boolean;
    readonly hexId: number;
    readonly ring: number;

    readonly power: number;
}

export interface IBigMapWorld {
    readonly worldId: number;
    readonly worldName: string;
    readonly rows: number;
    readonly cols: number;
    readonly seed: number;
    readonly centerHexId: number;
    readonly tiles: readonly IBigMapWorldTile[];
    readonly tileById: ReadonlyMap<number, IBigMapWorldTile>;

    readonly ringCounts: readonly number[];
    readonly cities: ReadonlyMap<number, IBigMapCitySite>;

    readonly cityByHex: ReadonlyMap<number, number>;
    readonly monsters: readonly IBigMapMonsterSite[];

    readonly monsterByHex: ReadonlyMap<number, number>;
    readonly bases: readonly IBigMapBaseSite[];
    readonly playerBase: IBigMapBaseSite;

    readonly baseByHex: ReadonlyMap<number, IBigMapBaseSite>;
}

export interface IBigMapBuildingInstance {
    readonly instanceId: number;
    readonly buildingId: number;
    readonly level: number;
    readonly hexId: number;

    readonly stored: number;

    readonly lastTickAt: number;
}

export interface IBigMapQueueSlot {
    readonly slotIndex: number;
    readonly state: BigMapQueueState;
    readonly buildingId: number;
    readonly instanceId: number;
    readonly targetLevel: number;

    readonly anchorHexId?: number;
    readonly startAt: number;
    readonly finishAt: number;
}

export interface IBigMapBaseState {
    readonly instanceSeq: number;
    readonly buildings: readonly IBigMapBuildingInstance[];
    readonly queues: readonly IBigMapQueueSlot[];

    readonly queueUnlocked: number;
    readonly res: Readonly<Record<BigMapResType, number>>;
    readonly stamina: number;

    readonly staminaAt: number;
}

export interface IBigMapMissingRes {
    readonly res: BigMapResType;

    readonly label: string;

    readonly amount: number;
}

export enum BigMapRejectCode {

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

    Internal = 16,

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

export interface IBigMapActionResult {
    readonly ok: boolean;
    readonly reject: IBigMapReject | null;
    readonly state?: IBigMapBaseState;
}
