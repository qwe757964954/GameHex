import { EventMgr } from '../../../framework/event/EventMgr';
import { TerritoryMonsterPatrolView } from './TerritoryMonsterPatrolView';
import { TerritoryBossGuardView } from './TerritoryBossGuardView';
import { TerritoryChestRescueHeroView } from './TerritoryChestRescueHeroView';
import { TerritoryCharacterEmoteView } from './TerritoryCharacterEmoteView';
import { TerritoryChestRescueBubbleView } from './TerritoryChestRescueBubbleView';
import { TerritoryConditionBubbleView } from './TerritoryConditionBubbleView';
// 海面波光（静止底图之上的两层 UV 滚动光带）：挂成 `MapBackground` 的子节点，跟着底图 cover 尺寸走。
import { TerritorySeaWavesView } from './TerritorySeaWavesView';
import type { ITerritoryMonsterPatrol } from '../model/TerritoryMonsterPatrol';
import {
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    TERRITORY_UNLOCK_FLIGHT_WINDOW_MS,
    territoryBubbleShowsRescue,
    type ITerritoryBubbleAlternation,
    type ITerritoryConditionBubble,
} from '../model/TerritoryConditionBubble';
import type { ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import type { ITerritoryChestRescueHero } from '../model/TerritoryChestRescueHero';
import type { ITerritoryBonusCard } from '../model/TerritoryBonusCard';
import type { ITerritoryStartModel } from '../model/TerritoryMapConfig';
import type { ITerritoryChestRescueBubble } from '../model/TerritoryChestRescueBubble';
import { _decorator, Component, instantiate, Node, Prefab, Sprite, UIOpacity, UITransform, Vec3, view, type EffectAsset, type SpriteFrame } from 'cc';
import { TerritoryCameraRig } from './TerritoryCameraRig';
import { applyUiOpacity } from './TerritoryViewUtil';
import { HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import { TerritoryHexGridPool } from './TerritoryHexGridPool';
import {
    TERRITORY_GHOST_FADE_SECONDS,
    TerritoryGhostLayer,
    type ITerritoryGhostLayerHost,
} from './TerritoryGhostLayer';
import { TerritoryRewardFxCoordinator, type IChestHeroFlightBatch } from './TerritoryRewardFxCoordinator';
import {
    TERRITORY_GAIN_READOUT_LIFT_PX,
    TERRITORY_GAIN_STACK_GAP_PX,
    TERRITORY_GAIN_START_LIFT_PX,
    territoryBurstCountForTotal
} from './TerritoryResourceGain';
import { TerritoryResourceGainView } from './TerritoryResourceGainView';
import { TerritoryGainBurst } from './TerritoryGainBurst';
import {
    TerritoryHeroFlight,
    type ITerritoryHeroFlightEntry,
    type ITerritoryHeroFlightPoint,
} from './TerritoryHeroFlight';
import {
    territoryHeroFlightCountOf,
    territoryHeroFlightDistance,
    territoryHeroFlightSecondsAtSpeed,
    territoryHeroFlightTotalSeconds,
} from './TerritoryHeroReward';
import { TerritoryChestView, type ITerritoryChestIconEntry } from './TerritoryChestView';
import { TerritoryTapFeedback } from './TerritoryTapFeedback';
import { TerritoryStageRewardView, type ITerritoryStageRewardDeparture } from './TerritoryStageRewardView';
import type { ITerritoryStageBuildingCell, ITerritoryStageRewardCell } from '../model/TerritoryStageReward';
import type { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
// 巡逻宝箱胜利结算的读条数据（比例 / 档位 / 文案 / 颜色在 model 里算，视图只转发给 `TerritoryChestView`）。
import type {
    ITerritoryMonsterBoxSettleReadout,
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
} from '../model/TerritoryMonsterBoxSettle';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import type { ITerritoryMapLayout, ITerritoryMapPoint } from '../model/TerritoryMapLayout';
import {
    TERRITORY_MAP_CONTENT_PADDING,
    TERRITORY_MAP_CONTENT_PADDING_TOP,
    territoryMapContentSize,
    territoryMapContentShiftY,
    territoryMapOffsetForPaddingChange,
} from '../model/TerritoryMapLayout';
// 相机缩放（第 126 批）：倍率区间 / 夹取 / 锚点钉住的纯函数都在 model 里（零 `cc`），
// 视图只管把结果写进 `MapLayer`（缩放 + 内容层尺寸）并请页面挪滚动容器。
import {
    TERRITORY_MAP_ZOOM_DEFAULT,
    territoryMapClampZoom,
    territoryMapScrollOffsetOf,
    territoryMapWheelZoom,
    territoryMapZoomPinnedOffset,
} from '../model/TerritoryMapZoom';
import {
    clampTerritoryCameraOffset,
    isTerritoryCellInSafeViewport,
    isTerritoryOffsetWithinBounds,
    territoryExploredOffsetBounds,
    territoryMapPositionOfOffset,
    type ITerritoryCameraOffsetBounds,
} from '../model/TerritoryCameraBounds';
import { type TerritoryMapConfig, type TerritorySite, isTerritoryChestSite, TERRITORY_SITE_TYPE } from '../model/TerritoryMapConfig';
import {
    TERRITORY_BATTLE_WALL_ART_DENSITY,
    territoryBattleWallGroupByCell,
    territoryBattleWallPlacements,
} from '../model/TerritoryBattleWall';
import {
    TERRITORY_CHEST_HINT_SECONDS,
    territoryChestHintBounceOffset,
    territoryChestHintCell,
    territoryPrerequisiteChestCell,
} from '../model/TerritoryChestHint';
// 点了被前置卡住的地块 ⇒ 那颗锁「放大缩小摇晃」（与生成弹跳 / 解锁退场是三条不同曲线）。
import {
    TERRITORY_LOCK_SHAKE_SECONDS,
    territoryLockShakeScale,
} from '../model/TerritoryLockShake';
// 镜头居中的那一格「引导抖动」（第 102 批）：抖 1.5s → 歇 4s → 再抖，三条形态各一条曲线。
import {
    TERRITORY_GUIDE_SHAKE_MODE,
    TERRITORY_GUIDE_SHAKE_SECONDS,
    territoryGuideBubbleScale,
    territoryGuideOffsetY,
    territoryGuideShakeElapsed,
    territoryGuideTileOffsetX,
} from '../model/TerritoryGuideShake';
import {
    territoryNodeGreyCells,
    territoryNodeLockCells,
    territoryNodeMutedCells,
    territoryNodeStateCellByCell,
    territoryNodeTapCell,
} from '../model/TerritoryNodeUI';
import {
    stepTerritoryPreviewCinema,
    territoryPreviewCinema,
    type ITerritoryPreviewCinemaState,
} from './TerritoryPreviewCinema';
import { territoryUnlockShortfall } from '../model/TerritoryCostShortfall';
// 序列帧建筑「点一次播几轮」（木马玩具 `69006`）：与预制体同一张清单，别在这里再抄一份 id。
import { territorySeriesBuildingTapLoops } from '../model/TerritorySeriesBuilding';
// 原地割草机（随机格装饰 `69023`）：每 15s 前 3s 抖动 + 冒浓烟，判据 / 周期全在模型里。
import { isTerritoryIdleMowerBuilding } from '../model/TerritoryMowerIdle';
// 逐图纵向微调（推土机 / 两道门）：单位是地图像素，只影响这一张图的落点。
import { territoryBuildingLift } from '../model/TerritoryBuildingLift';
// 归一化口径（按可见宽 / 按可见高）：白名单跟「两态建筑」同一份，别再抄一遍 id。
import { territoryBuildingHeightFit } from '../model/TerritoryBuildingVariant';
// 装饰树「格内散落」（69010~69013）：几棵 / 在哪 / 多大全在模型里，视图不许自己掷骰子
// （`syncStations` 每秒全量重画，`Math.random` 会让树每秒换位置）。
import { territoryDecorationTrees, territoryUsesScatteredTree } from '../model/TerritoryDecorationScatter';
import {
    TERRITORY_UNLOCK_TRANSITION_SECONDS,
    territoryUnlockLockScale,
    territoryUnlockPriceScale,
} from './TerritoryUnlockTransition';
import type { TerritoryWallet } from '../model/TerritorySaveStore';
import { territoryBattleApproachFx } from './TerritoryBattleApproach';
import type { ITerritoryBattleIntroFx } from './TerritoryBattleIntro';
import { TerritoryBattleCover } from './TerritoryBattleCover';
import type { ITerritoryProgressView, ITerritoryStationState } from '../application/TerritoryViewState';
import { type ITerritoryStationLayers, type ITerritoryStationRender, type TerritoryStationTarget, TerritoryRandomResourceTarget, TerritoryStationView, territoryUsesBottomAnchor } from './TerritoryStationView';
import { TERRITORY_EVENTS, TerritoryIntent, TerritoryUiEvent } from '../application/TerritoryEvents';
import { TerritoryHexFlip } from './TerritoryHexFlip';
import { TerritoryHexSpawn } from './TerritoryHexSpawn';
import {
    TERRITORY_HEX_SPAWN_TIMING,
    TERRITORY_HEX_SPAWN_VICTORY_TIMING,
    territoryHexSpawnBatchSeconds,
    territoryHexSpawnDelays,
} from './TerritoryHexSpawnCurve';
import { territoryCloudCells, territoryCloudDollyFitScale, type ITerritoryCloudCell } from './TerritoryCloud';
import type { ITerritoryCloudIcon } from '../model/TerritoryCloudFogField';
import { TerritoryHexRecolor } from './TerritoryHexRecolor';
import { territoryHexRecolorDelays } from './TerritoryHexRecolorCurve';
import {
    TerritoryCloudView,
    TERRITORY_CLOUD_POCKET_NODE,
    TERRITORY_CLOUD_ROOT_NODE,
    type ITerritoryCloudFrames,
} from './TerritoryCloudView';
import { territoryPageBackgroundTiles } from '../model/TerritoryMapBackground';
import { TERRITORY_COLORS } from './TerritoryTheme';
import type { ITerritoryMapArt } from './TerritoryMapArt';
import {
    bossGuardOf,
    buildScaleOf,
    stageBuildingStationRenderOf,
    stationRenderOf,
    territoryPatrolChestPreview,
} from './TerritoryStationPresentation';
// 已通过关卡里「最新一关」的 levelId：其余已通过关卡的编号气泡要收起（2026-12-17）。
import { territoryLatestPassedStageLevelId } from '../model/TerritoryLevelBubble';

const { ccclass, property } = _decorator;

/** 女主被笼子关着的格子（第 1 章野怪片区预告格 267）。 */
export const TERRITORY_RESCUE_CAGE_CELL_ID = 267;

/** 笼子图原始边长（`image/territory/rescue_cage`，120×120）。 */
export const TERRITORY_RESCUE_CAGE_SIZE = 120;

/** 笼子展示比例：原图缩到 75%（展示边长 90×90）。 */
export const TERRITORY_RESCUE_CAGE_SCALE = 0.75;

/** 笼子图片中心相对地块中心（台面中心 = 格根 + `HEX_GRID_CONTENT_LIFT`）的抬高量（设计像素，+y 向上；略高于格心；缩到 75% 后上移 15px：6 → 21）。 */
export const TERRITORY_RESCUE_CAGE_LIFT = 21;

/** 267 笼子节点名（运行时建在 StationIconLayer）。 */
const TERRITORY_RESCUE_CAGE_NODE = 'TerritoryRescueCage';

/**
 * 异步据点（`asyncPvp`）的气泡文案 —— 「PVP」。
 *
 * 「异步据点气泡文案从【1-4】改为【PVP】」。
 *
 * **值搬到了 `model/TerritoryLevelBubble`**：点击一个还不能解锁的格子时，
 * 提示要说「卡在哪一块」，那串名字必须与气泡文案**同源**（原文「名字同气泡文案」）。
 * 视图这边只剩转发，别在这里再写一份字面量 —— 两份迟早各改一半。
 */
export { TERRITORY_ASYNC_PVP_BUBBLE_TEXT } from '../model/TerritoryLevelBubble';

/** 地图渲染需要的建筑帧（页面持有更全的一套，多出的字段不影响结构类型兼容）。 */
/**
 * 「已解锁未通关」站点类型 → 格面高亮框字段（定：框放**立体格子上**）。
 *
 * `bonus` **不在表里** —— 美术框只给了首领 / 普通关卡 / 宝箱，奖励据点没有对应框，
 * 所以查不到就**不叠框**（`?? null`）。别为了"表要全"给它硬指一张。
 *
 * 巡逻宝箱（patrolChest）与普通关卡同样使用红色 frameStage 高亮框。
 * 异步据点（asyncPvp）2026-12-14 第 201 批起也改吃红 `frame_01`（原橙 `frame_02`）：
 * 用户口径「异步据点的橙色也改成红色（和关卡一致）」—— 橘框退役，`frameAsyncPvp` 槽位一并删除。
 *
 * 🔴 2026-12-18 起**全部红框退役**：用户口径「两个红色地块不一样，统一使用待激活的地块样式」——
 * 「已解锁未通关」的关卡 / 首领 / 异步 / 巡逻原先叠红 `frame_01`（整面半透明红橙罩），
 * 与「待激活」纯红 `img_land_02` 台面看起来是两种红。现统一为**纯红台面、一格框都不叠**，
 * 表清空（`TERRITORY_SITE_FRAME` 保留空表只为不拆框架；框节点仍由 `applyHexFrame` 收起）。
 * 固定资源宝箱未通过同样无框（2026-12-16 第 253 批起）。
 */
const TERRITORY_SITE_FRAME: Readonly<Partial<Record<TERRITORY_SITE_TYPE, TerritoryFrameKey>>> = {};

/** 只允许指向 `ITerritoryMapArt` 里那三个「框」字段。 */
type TerritoryFrameKey = 'frameBoss' | 'frameStage' | 'frameChest';

/**
 * 未解锁**锁标层**的节点名（运行时建、`MapLayer` 的子节点）。
 *
 * `MapLayer` 的兄弟顺序是
 * `GridLayer → StationIconLayer → StationCaptionLayer → StationTextLayer → StationBadgeLayer → StationHitLayer`，
 * 锁挂在格子里会被建筑图、银币数字、关卡编号整片压住 ⇒ 只剩空地上看得见锁。
 * 这一层排在 `StationBadgeLayer` 之前（压住建筑/价格/编号）、`StationHitLayer` 之前（不挡点击）。
 */
const TERRITORY_HEX_LOCK_LAYER = 'HexLockLayer';

/**
 * 战斗地块城墙层（运行时建、`MapLayer` 子节点）：插在 `GridLayer` 之后、`StationIconLayer` 之前。
 *
 * 与战斗内 `ZCGameBoard` 的层级一致（`HexLayer → OutlineLayer → PermanentWallLayer → … → BuildingOverlay`）：
 * 墙压在全部地块之上、建筑 / 宝箱 / 怪物 / 编号之下；又因在 `MapLayer` 里，随地图缩放 / 内容层位移 /
 * 云层遮罩一起走（2026-12-18 用户：战斗内城墙用到领地，只围红色战斗地块，通过后撤墙）。
 */
const TERRITORY_BATTLE_WALL_LAYER = 'BattleWallLayer';
const TERRITORY_BATTLE_WALL_PIECE = 'BattleWallPiece';

/**
 * 页面级地形底图的节点名（运行时建、**页面根的第 0 个孩子**）。
 *
 * 它必须在 `MapViewport` 之前 ⇒ 画在视口下面；又必须在页面里（不是 `MapLayer` 里），
 * 否则会被视口的 rect `Mask` 裁掉，视口底边那条带就补不上。
 */
export const TERRITORY_PAGE_BACKGROUND_NODE = 'PageBackground';

/**
 * 宝箱「生成」抖动比地块那一下**晚多少秒**（§3：
 * 「宝箱生成动画需要比地块生成动画稍晚展示」）。
 *
 * · 地块（地皮换色 / 翻转）在**这一帧**就发生，宝箱是叠在同一个格子上的次级元素；
 * 同一帧一起动会读成「整格整体弹了一下」，读不出"格子上长出一只宝箱"。
 * · `0.22s` ≈ 地块动效的第一段收势，此时再抖宝箱，前后关系清楚、又不会让人等。
 * 别调到 0.4s 以上：`syncStations` 每秒才全量走一遍，太晚会被下一轮渲染盖掉节奏感。
 */
const CHEST_SPAWN_SHAKE_DELAY_SECONDS = 0.22;

/** 起始格装饰模型（第 1 章 367 篮球少年 68030）整体略放大一档，别按原 prefabSize 显得偏小。 */
const TERRITORY_START_MODEL_SCALE = 1.15;
/** 让路压下的首通奖励飞行队列上限（防引导长时间占用时无限堆积）。 */
const TERRITORY_STAGE_REWARD_DEFERRED_MAX = 16;

/**
 * 空集合常量：`stationRenderOf` 的 `mutedCells` 缺省值。
 *
 * 用它当默认参数（而不是 `new Set()`）是为了让「不传」这条路**不产生任何分配** ——
 * 每帧每格都会走一次 `stationRenderOf`，默认值写成 `new Set()` 等于每秒白造几百个空集合。
 */
const EMPTY_CELL_SET: ReadonlySet<number> = new Set<number>();

/**
 * 一格待播的「换色」：本帧地皮**帧 → 帧**真的变了，攒起来统一算错峰。
 *
 * 错峰要按**这一批**的簇心排
 * （见 `territoryHexRecolorDelays`），循环里一格一格播就只能按扫描顺序，屏幕上读成乱序闪。
 */
interface ITerritoryHexRecolorPending {
    readonly cellId: number;
    readonly node: Node;
    readonly from: SpriteFrame | null;
    readonly to: SpriteFrame | null;
    readonly x: number;
    readonly y: number;
}

/** 一次完整的地图渲染输入（纯数据 + 只读状态查询）。 */
export interface ITerritoryMapRenderInput {
    readonly chapterId: number;
    readonly isInitialCellSync?: boolean;
    /**
     * 起始格那颗「章节」气泡现在该不该出现（open 表 refId=712 的显示条件：激活 1-9 才开）。
     *
     * `false` ⇒ **不画气泡**、且建筑与气泡两处点击一起关掉（同一颗 `content.interactive`）；
     * `undefined` / `true` ⇒ 老行为（气泡常驻、可点）——老夹具与别的页面零改动。
     *
     * 判据在 `app/main/ChapterEntryGate`（`visibleCondition` 口径），本视图只认这个布尔，
     * 不查表：视图层不许碰全局配置。
     */
    readonly chapterEntryVisible?: boolean;
    readonly monsterPatrols?: readonly ITerritoryMonsterPatrol[];
    /**
     * BOSS 关承载格上「未通过前」要站的 BOSS 形象（每章 0~2 只，见 `model/TerritoryBossGuard`）。
     *
     * 两份用途、同一判据：① 本视图在格心建 `spine` 播待机；② `stationRenderOf` 把这一格
     * 原本的建筑图摘掉（`icon: null`）。两份都以「prefab 是否取到」为兜底 ⇒ 美术缺失时
     * 建筑照旧显示，不会出现「摘了建筑、BOSS 却没建出来」的空格。
     */
    readonly bossGuards?: readonly ITerritoryBossGuard[];
    /**
     * 救援格上「通过后」常驻的主角形象（第 1 章只有 `cellId 246` 那一格）。
     *
     * 与 `monsterPatrols` 同一拍快照；本视图在宝箱旁建 `spine` 播待机，**层级压在宝箱之上**。
     * 见 `model/TerritoryChestRescueHero` / `view/TerritoryChestRescueHeroView`。
     */
    readonly rescueHeroes?: readonly ITerritoryChestRescueHero[];
    /**
     * 预告格上要站的**卡牌形象**（第 1 章：332 = 分裂菇 68014、249 = 水手菇 68011）。
     *
     * 复用 `TerritoryChestRescueHeroView`（横向偏移传 0 ⇒ 站格心），prefab 与
     * 救援主角同源（`pvpCard.unitPrefabPath`）。激活后照旧站，见 `model/TerritoryBonusCard`。
     */
    readonly bonusCards?: readonly ITerritoryBonusCard[];
    /**
     * 起始格上要站的装饰模型（第 1 章 367 站篮球少年 68030，见 `model/TerritoryMapConfig.territoryStartModelOf`）。
     *
     * 只在起始格叠一层 `spine` 播**持续呼吸待机**（`idleOnly: true`，不切攻击段）；没配 / 没取到 prefab 就不建。
     */
    readonly startModel?: ITerritoryStartModel | null;
    /**
     * 救援格上「通过前」常驻的「救救我！」气泡（见 `model/TerritoryChestRescueBubble`）。
     *
     * 挂在 `StationBadgeLayer`（与关卡编号气泡同层）⇒ 压在宝箱之上、不被宝箱缩放带着走。
     * 与 {@link rescueHeroes} 互为补集：通过那一刻气泡收、主角站出来。
     */
    readonly rescueBubbles?: readonly ITerritoryChestRescueBubble[];
    /**
     * 巡逻区「已挑战成功」的格子（含 footprint），由 `TerritoryViewState` 与
     * `monsterPatrols` 同一拍算出。视图三处共用：
     * ① 地皮换草地块；② 摘掉红色 `frameStage`；③ 野怪取消暗色 / 红描边。
     *
     * 可选：老夹具不传等价于「没有一片通过」，`paintHexes` 每秒全量走一遍，
     * 用模块级空集合兜底，别在循环里 `new Set()`。
     */
    readonly patrolPassedCells?: ReadonlySet<number>;
    /**
     * 主线连接路覆盖的格子（初始生成点 + 已通过主线关卡 + 1 格宽连接路），由
     * `TerritoryViewState` 与进度同一拍算出，供 `paintHexes` 铺橙色 `tileRoad`（`img_land_04`）。
     *
     * 可选：老夹具不传等价于「没有连接路」；`paintHexes` 每帧全量跑，缺省用模块级空集合。
     */
    readonly mainRoadCells?: ReadonlySet<number>;
    /**
     * 锁住地块头顶的「解锁条件」水滴气泡（地块 icon + 数字 + 绿色水线，见 `model/TerritoryConditionBubble`）。
     *
     * 只给锁着、还没解锁的节点承载格；视图把它画在格子**上方**（`StationBadgeLayer`），
     * 与「救救我」气泡同层。2026-12-11 起取代 182d 的九宫格进度条（用户口径「不要现在的进度条了」）。
     * 可选：老夹具不传等价于「没有这条条件」。
     */
    readonly conditionBubbles?: readonly ITerritoryConditionBubble[];
    /**
     * 「救救我」与条件气泡的交替节奏（巡逻宝箱 1-1 两颗都有 ⇒ 3 秒 / 12 秒轮播）。
     *
     * 只作用于**两颗都挂**的那几格；其余格条件气泡常驻。不传 = 模型默认（3 / 12）。
     */
    readonly bubbleAlternation?: ITerritoryBubbleAlternation;
    readonly stationStates: ReadonlyMap<number, ITerritoryStationState>;
    readonly map: TerritoryMapConfig;
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryMapArt;
    readonly progress: ITerritoryProgressView;
    readonly revealedCells: readonly number[];
    /**
     * **提前披露**的格：视图据此给「还没激活」的关卡建筑画 **35% 虚影**。
     *
     * 这些格**已经包含在** {@link revealedCells} 里（模型侧并过），这里只用来区分
     * 「正常露出」与「提前披露」—— 只看 `revealedCells` 分不出来。
     *
     * 可选：`undefined` 等价于「没有披露」，老调用方（沙箱用例 / 别的页面）零改动。
     * 披露 ≠ 能开：点击与扣费链路完全不看这份集合。
     */
    readonly previewCells?: readonly number[];
    readonly siteOpenableCells: readonly number[];
    /**
     * 「被结构性条件卡住、现在开不了」的格 —— 未解锁锁标**只认这一份**（配图）：
     * 站点格 = 前置没打通（「PVP 关卡通关后解锁」那种）；随机候选格 = 四周没有已开格。
     *
     * **不含「银币 / 体力不够」**：缺钱靠价格数字变红表达，整图上锁会让玩家
     * 每花一笔银子就看见一片锁。模型侧同口径，见 `ITerritoryViewState.lockBlockedCells`。
     */
    readonly lockBlockedCells: readonly number[];
    /** cellId → 已绑定的关卡；固定资源点不绑定战斗关卡。 */
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    /** 关卡空格上的首通奖励展示位（`firstPassRewardShow`）；缺省 / 空 = 不展示。 */
    readonly stageRewards?: readonly ITerritoryStageRewardCell[];
    /**
     * 关卡空格上的装饰建筑展示位（`firstPassBuildingShow`）；缺省 / 空 = 没有展示建筑。
     *
     * 每格一个建筑 id：无奖励光圈、通过后保留、点击弹装饰气泡（不派发选关意图）。
     */
    readonly stageBuildings?: readonly ITerritoryStageBuildingCell[];
    readonly randomResourceOpenableCells: readonly number[];
    readonly pendingRandomResourceCells: readonly number[];
    readonly pendingFixedResourceCells: readonly number[];
    /**
     * 这一批里**「胜利通过」收进来的格子**（打完关卡 / 战斗胜利后新归我的那几格）。
     *
     * 它们在 `syncHexSpawn` 里走**更重的节奏档**（`TERRITORY_HEX_SPAWN_VICTORY_TIMING`：
     * 更长、带过冲、错峰更分明）。普通生成（云散开 / 解锁一片）仍然是轻的那一档 ——
     * 「胜利通过的地块动画节奏感需要比普通的地块生成动画更强、更明显」。
     */
    readonly victoryClaimCells: readonly number[];
    /**
     * 玩家当前钱包（只读快照）。
     *
     * 只用来判「这颗数字够不够」：银币不足 ⇒ 银币数字红；体力不足 ⇒ 体力数字红
     * 「体力不足或银币不足时，对应的数字 UI 显示红色」。
     * 判据走 `model/TerritoryCostShortfall`，**不要**在这里另写比较。
     */
    readonly wallet: Readonly<TerritoryWallet>;
    /**
     * 本章**已通关**（= 通过本章最后一个首领关卡，见 `chapterCompletion`）。
     *
     * 通关那一刻要演「整章云散」：`sync` 里那条 `isMapCleared` 判的是"全图都打通了"，
     * 而新口径下通关时可能还剩几个异步据点没打 —— 只靠老判据，玩家永远等不到散雾
     * 「完成章节云层消散的动画没有了」。
     */
    readonly chapterCleared: boolean;
    /**
     * 本章**刚刚**通关（一次性信号，模型发一拍就消费掉）。
     *
     * `chapterCleared` 是持久状态，`chapterClearPending` 是边沿：散雾只给首次通关演，
     * 切回已通过的章节时前者仍为 `true`、后者为 `false` ⇒ 直接把雾收掉、不演
     * 「通过的动画只有首次通关章节播放，切换章节后获取到通过状态也不用播放」。
     */
    readonly chapterClearPending: boolean;
    /**
     * 低优先级纯表现让路标记：引导对话 / 弹窗正占屏 ⇒ 关卡首通奖励飞行**不起播**。
     *
     * 奖励已在服务端领取，飞行只是与绿色地块生成同帧的前端动画；优先级低于引导类对话与弹窗，
     * 被占用时直接让路（不排队、不延迟、不阻塞任何引导 / 弹窗流程）。
     */
    readonly rewardFlightBlocked?: boolean;
    /**
     * 左上角玩家卡的**玩家本人头像**（未通关 PVP 的气泡用它代替旧英雄头像）。
     *
     * 与 `MainResBar` 同源（`HeadArt.loadHeadFrame(role.img)`）；页面异步取，取不到时
     * PVP 气泡退回原「PVP」文字胶囊 —— 气泡文案与点击都不受影响。
     */
    readonly playerPortrait?: SpriteFrame | null;
    /** 玩家等级（PVP 气泡左下角的等级角标；≤0 不显示）。 */
    readonly playerLevel?: number;
}

/**
 * 一条**合成**的奖励读数（见 {@link TerritoryMapView.playResourceGain} 的 `readout`）。
 *
 * 随机资源格一次会发好几种种族经验，页面上不想要「4 行、4 个不同的图」——
 * 所以把图标统一成一张（`TERRITORY_RANDOM_GAIN_READOUT_ART`）、数字取总和，
 * **只出一条**；喷发粒子不受影响（仍按每种奖励各自的图）。
 *
 * 图是 `SpriteFrame`（cc 类型），所以这个接口只能放在 view 层，不能落到
 * `view/TerritoryResourceGain`。
 */
export interface ITerritoryGainReadout {
    /** 读数前面那张图；`null` = 没取到图，只飘数字（与逐条模式的降级口径一致）。 */
    readonly frame: SpriteFrame | null;
    /** 要显示的数量 —— 多笔奖励时是**全部数量之和**。 */
    readonly amount: number;
}

/**
 * 领地地图的**数据渲染层**，挂在 `MainTerritoryMap.prefab` 的 `MapLayer`（滚动内容节点）上。
 *
 * 它只做两件事，别的一概不碰：
 * 1. 按 `ITerritoryMapLayout` 摆六边格（`GridLayer`）；
 * 2. 把「站点 + 进度」算成 `ITerritoryStationRender` 喂给池化复用的 `TerritoryStationView`。
 *
 * **不负责**：拖拽（归 `cc.ScrollView`）、主城 HUD 文案（归 `MainPage`）、
 * 弹窗（归 `LevelInfoPanel` / `BigMapPlayerLevelPanel`）、数据加载与存档（归页面）。
 *
 * 站点之间的**解锁连线已去掉**—— 原来由 `RouteLayer` 的 `Graphics`
 * 按 `site.unlock.requiredCells` 整层重画，视觉上太乱，改由**编辑器**（`tools/map-editor/territory.html`）
 * 的「依赖连线」开关承担查看职责，运行时不再绘制。
 *
 * **节点按 cellId diff 复用，不再每次 `destroyAllChildren` 重建。**
 * 旧实现里 `tickProgress`（每秒）会走一遍 `drawMap()` → `clearPage()`，把 100+ 个六边格节点
 * 连同十几张站点一起销毁重建；现在只有**换章节**才会动格子（几何变了），同一章内每秒只更新
 * 站点的状态色与文案 —— 节点实例全程不变。
 */
@ccclass('TerritoryMapView')
export class TerritoryMapView extends Component {
    private monsterPatrolView: TerritoryMonsterPatrolView | null = null;
    /**
     * BOSS 关承载格上的待机 BOSS（`spine`）。
     *
     * 与站点建筑**互斥**：`stationRenderOf` 见到这一格有 guard 就把 `icon` 写成 `null`，
     * 本视图负责把 BOSS 建在同一条落点（`StationIconLayer`）上；通关后 guard 从列表里消失，
     * 两边同一帧一起换回建筑。资源未到位（prefab / 骨架缺）时**两侧同判** ⇒ 保留建筑，不留空格。
     */
    private bossGuardView: TerritoryBossGuardView | null = null;
    private rescueHeroView: TerritoryChestRescueHeroView | null = null;
    /** 预告格卡牌形象：与救援主角同一个视图类，偏移 0（站格心）。 */
    private bonusCardView: TerritoryChestRescueHeroView | null = null;

    private startModelView: TerritoryChestRescueHeroView | null = null;
    /** 267 格女主笼子：女主站在 267 时压在女主上层的铁笼图。 */
    private rescueCageNode: Node | null = null;
    private rescueCageSprite: Sprite | null = null;
    /** 角色点击表情（蓝底框 + 随机表情 icon）：挂徽标层，压在模型之上。 */
    private characterEmoteView: TerritoryCharacterEmoteView | null = null;
    /** 关卡空格首通奖励展示（光圈序列帧 + 图标）：独立层插在 GridLayer 之上、站点图标之下。 */
    private stageRewardView: TerritoryStageRewardView | null = null;
    /** 被引导对话 / 弹窗让路压下的首通奖励飞行（等占屏解除后补播；换章 / 销毁清空）。 */
    private readonly deferredStageRewardFlights: ITerritoryStageRewardDeparture[] = [];
    /**
     * 待起播的「从宝箱里跳出来」（格号）。
     *
     * 页面在开箱交棒那一刻点名，但主角这时候可能还没建出来（片区刚通过，`render` 慢一拍），
     * 所以队列留在这里、每帧 `render` 里见到节点再起播。换章 / 销毁时清空。
     */
    private readonly rescueHeroPops = new Set<number>();
    /** 「跳出箱」播完的回调：页面拿它接「感谢你的解救」那句旁支引导。 */
    private rescueHeroPopSettled: ((cellId: number) => void) | null = null;
    /**
     * 救援宝箱头顶「救救我！」的常驻白气泡。
     *
     * 单独挂 **`StationBadgeLayer`**（不是宝箱所在的图标层）：一方面压在宝箱与地块之上，
     * 另一方面不会被宝箱的缩放 / 生成抖动 / 开箱演出带着放大缩小（野怪那只同理）。
     */
    private rescueBubbleView: TerritoryChestRescueBubbleView | null = null;
    /**
     * 锁住地块头顶的「解锁条件」水滴气泡（见 `model/TerritoryConditionBubble`）。
     *
     * 与「救救我！」同挂 `StationBadgeLayer`：压在宝箱与锁标之上，不吃站点的缩放 / 抖动。
     * 只有锁着、还没解锁的承载格才会有一枚；达成时里面只剩一个居中的对号。
     */
    private conditionBubbleView: TerritoryConditionBubbleView | null = null;
    /**
     * 两颗气泡的交替时钟（秒）与节奏。
     *
     * 只在「同一格两颗都挂」时推进（巡逻宝箱 1-1）：0~3 秒「救救我」、3~15 秒条件气泡，循环。
     * 换章 / `clear` 时归零，让玩家第一眼先看到「救救我」。
     * 读取一律加 `|| 0` / `?? fallback`：既有夹具用 `Object.create(prototype)` 造视图，
     * 字段初始化器不会跑，直接读会拿到 `undefined`。
     */
    private bubbleClock = 0;
    private bubbleAlternation: ITerritoryBubbleAlternation = TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
    /** 这一拍是否存在「两颗都挂」的格（没有 ⇒ 不推进时钟，普通章节零开销）。 */
    private bubbleAlternates = false;
    /**
     * 这一帧 `paintHexes` 里**刚激活**的格（2026-12-11 第 186d 批，第 186e 批扩口径）。
     *
     * 两类来源都算「激活」：
     * · 银币解锁的固定格 / 随机格 —— `syncHexSpawn` 的「新解锁」diff（`isCellUnlocked` 这一拍才变 true）；
     * · 各类关卡**胜利通过**收地 —— `input.victoryClaimCells`（打完关卡 / 战斗胜利后新归我的那几格）。
     *
     * 它既是格子换态那一拍的证据，也是"地块小图标飞进条件气泡"的起点。
     * 只在**激活那一拍**被消费（解锁回包到页面重渲染可能隔几帧），
     * 所以不按帧清、按 {@link TERRITORY_UNLOCK_FLIGHT_WINDOW_MS} 过期。
     */
    private readonly unlockedFlightCells: number[] = [];
    /** 上一颗「刚激活」格的时刻（`Date.now()`）；观察窗见 `TERRITORY_UNLOCK_FLIGHT_WINDOW_MS`。 */
    private unlockedFlightAt = 0;
    /** 上一次渲染看到的条件气泡累计数（`bubbles[0].opened`）；`-1` = 还没建基线。 */
    private lastConditionOpened = -1;
    /**
     * `MapLayer/MapBackground`：地图底图。
     *
     * 它**必须在 `MapLayer` 里**（不能挂在页面根或 `MapViewport` 上）——
     * 那两处都在 `cc.ScrollView` 的 content 之外 ⇒ 滑动时格子走、背景不动，
     * 表现为「格子飘在一张静止的底图上」（修）。
     * 渲染序同理：它必须是 `MapLayer` 的**第一个子节点**，格子才画在背景上（子节点顺序 = 渲染序）。
     */
    @property({ type: Sprite, group: '节点引用', tooltip: 'MapLayer/MapBackground：随地图一起滑动的底图（须是 MapLayer 第一个子节点）' })
    mapBackground: Sprite = null!;

    /**
     * 页面级地形底图（用户 2026-11-30 第七轮：底部补云带删掉，直接露出地图）。
     *
     * `MapViewport` 是带 `bottom = 168` 的 rect `Mask`，底栏被引导收起后，视口底边到屏幕底
     * 那一条**不再铺云**，改成露底图。所以这里在**页面根**挂一层与 `MapBackground`
     * 同图同尺寸的底图，每帧镜像它的世界变换 —— 视口里外是同一块地面的延续，没有接缝。
     *
     * 必须挂在页面（`MapViewport` 的父级）上：挂在 `MapLayer` 里会被视口 Mask 裁掉，
     * 等于没铺；挂在视口上则拿不到"视口之外"那条带的位置。
     */
    @property({ type: Node, group: '节点引用', tooltip: 'PageBackground：页面级地形底图容器（MainTerritoryMap 首子节点）' })
    pageBackgroundNode: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'PageBackground/PageBackgroundTileTemplate：底图铺贴块模板（默认隐藏）' })
    pageBackgroundTileTemplate: Node = null;

    /** 页面底图的铺贴块（同一张图错缝重复；块数由 {@link territoryPageBackgroundTiles} 定）。 */
    private readonly pageBackgroundSprites: Array<{ sprite: Sprite; transform: UITransform | null }> = [];
    /** 页面底图指纹（帧 + 底图尺寸 + 页面尺寸）；同指纹不重建那十几块节点。 */
    private pageBackgroundKey = '';
    /**
     * 海面波光两层（大波浪 / 细碎波光）：`MapBackground` 的子节点，跟着底图尺寸与位置走。
     *
     * 每帧只写两个材质 uniform（平铺倍数 + UV 偏移），4 个顶点不动 ⇒ 与关闭前相比几乎不增开销。
     * 美术缺失时它自己藏起来（见 `applyArt`），这里不需要判空。
     */
    private readonly seaWaves = new TerritorySeaWavesView();

    @property({ type: Node, group: '节点引用', tooltip: 'GridLayer：六边格容器（按 cellId 复用）' })
    gridLayer: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'StationIconLayer：连续渲染全部建筑图标' })
    stationIconLayer: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'StationCaptionLayer：连续渲染全部名称底条' })
    stationCaptionLayer: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'StationTextLayer：连续渲染全部站点名称' })
    stationTextLayer: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'StationBadgeLayer：连续渲染全部站点角标' })
    stationBadgeLayer: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'StationHitLayer：只保存站点按钮根节点' })
    stationHitLayer: Node = null;

    @property({ type: Prefab, group: '节点引用', tooltip: '站点条目 prefab（ui/territory/TerritoryStation）' })
    stationPrefab: Prefab = null;

    @property({ type: Prefab, group: '节点引用', tooltip: '资源飘字 prefab（ui/territory/TerritoryResourceGain）' })
    gainPrefab: Prefab = null;

    @property({ type: Prefab, group: '节点引用', tooltip: '格心喷发 prefab（ui/territory/TerritoryGainBurst）' })
    burstPrefab: Prefab = null;

    @property({ type: Prefab, group: '节点引用', tooltip: '随机格飞行图标 prefab（ui/territory/TerritoryHeroFlight）' })
    heroFlightPrefab: Prefab = null;

    /**
     * 六边格模板（`ui/territory/TerritoryHex`）。
     *
     * 一章 400 格都从这份 prefab 实例化；换章淘汰的节点回池复用，不再 `destroy` / `new Node`。
     * 结构、尺寸、层级都改在 prefab 里；未绑定（用例 / 资源缺失）时退回代码兜底。
     */
    @property({ type: Prefab, group: '节点引用', tooltip: '六边格模板 prefab（ui/territory/TerritoryHex）' })
    hexPrefab: Prefab = null;

    @property({ type: Node, group: '节点引用', tooltip: 'MapLayer/StationGhostLayer：建筑虚影静态层（prefab 预置）' })
    stationGhostLayer: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'StationGhostLayer/GhostShell：虚影非图标节点的隐藏壳' })
    stationGhostShell: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'MapLayer/HexLockLayer：未解锁锁标静态层（prefab 预置，位于气泡下层）' })
    hexLockLayer: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'HexLockLayer/HexLockTemplate：锁标模板（RAW，默认隐藏）' })
    hexLockTemplate: Node = null;

    /**
     * `MapLayer/GainLayer`：飘字容器（**必须是 MapLayer 的最后一个子节点**）。
     *
     * 挂在 `MapLayer` 里 ⇒ 与格子同一坐标系、随地图一起滚动；排在最后 ⇒ 画在全部站点之上。
     */
    @property({ type: Node, group: '节点引用', tooltip: 'MapLayer/GainLayer：资源飘字容器（MapLayer 最后一个子节点）' })
    gainLayer: Node = null;

    /** 六边格节点池与组件索引协作者。 */
    private _hexGrid?: TerritoryHexGridPool;
    private get hexGrid(): TerritoryHexGridPool {
        return this._hexGrid ??= new TerritoryHexGridPool();
    }
    private get hexNodes(): Map<number, Node> {
        return this.hexGrid.nodes;
    }
    private set hexNodes(value: Map<number, Node>) {
        this.hexGrid.nodes = value;
    }
    private get hexPool(): TerritoryHexGridPool['pool'] {
        return this.hexGrid.pool;
    }
    /**
     * cellId → 未解锁锁标的 Sprite（住在 `HexLockLayer` 里，见 {@link TERRITORY_HEX_LOCK_LAYER}）。
     *
     * 与 `hexNodes` 同一个生命周期：`paintHexes` 建/开关，`syncGrid` 淘汰时删缓存。
     * 锁层自己不持有「格子 → 节点」的映射，位置每轮由 `layout.points` 写。
     */
    private readonly hexLocks = new Map<number, Sprite>();
    /**
     * 战斗地块城墙（2026-12-18，§268）：`BattleWallLayer`（`MapLayer` 子节点，插在 `GridLayer` 后、
     * `StationIconLayer` 前）里的堆叠 sprite 池 + 上次绘制缓存键。
     *
     * 只围「带战斗配置 id 的红色战斗格」（关卡 / BOSS / 异步据点 / 巡逻怪片的未通关格）；
     * 通关变草地块后 `paintHexes` 下一拍不再把这些格交给墙层 ⇒ 城墙消失。
     */
    private battleWallLayer: Node | null = null;
    private readonly battleWallSprites: Sprite[] = [];
    private battleWallLayout: ITerritoryMapLayout | null = null;
    private battleWallCellsKey = '';
    private battleWallFramesRef: ReadonlyMap<string, SpriteFrame> | null = null;
    /** `cellId → 战斗片 key` 缓存（按 `sites` 数组引用失效）。 */
    private battleWallGroupSites: readonly TerritorySite[] | null = null;
    private battleWallGroupByCell: ReadonlyMap<number, string> = new Map();
    /** 建筑虚影层协作者。 */
    private _ghosts?: TerritoryGhostLayer;
    private get ghosts(): TerritoryGhostLayer {
        return this._ghosts ??= new TerritoryGhostLayer();
    }
    private get ghostViews(): Map<number, TerritoryStationView> {
        return this.ghosts.views;
    }
    private get ghostFades(): Map<number, number> {
        return this.ghosts.fades;
    }
    private get ghostFadeIn(): Map<number, number> {
        return this.ghosts.fadeIn;
    }
    private get ghostKey(): string {
        return this.ghosts.key;
    }
    private set ghostKey(value: string) {
        this.ghosts.key = value;
    }
    /** cellId → 站点视图（含「起点」以外的全部站点）。 */
    private readonly stationViews = new Map<number, TerritoryStationView>();
    /** 起始格单独一个实例：唯一、不可点、不参与池化。 */
    private startView: TerritoryStationView | null = null;
    /** 上一次渲染的地图标识；变了才重建格子（同一章内每秒 tick 只更新站点状态）。 */
    private gridLayout: ITerritoryMapLayout | null = null;
    private stationLayers: ITerritoryStationLayers | null = null;

    /**
     * 随机资源格的「翻开」表现 —— 与对局地块激活共用同一份动作曲线与透视材质
     * （见 `TerritoryHexFlip` 的类注释）。
     */
    private readonly hexFlip = new TerritoryHexFlip();
    /** 已记录为「已开启」的随机候选格；用来 diff 出**本次新翻开**的那几格。 */
    private readonly openedRandomCells = new Set<number>();
    /**
     * 是否已经用首帧做过一次「已开启」快照。
     *
     * 少了它，进页面 / 换章的首帧会把**历史上所有**已开启的随机格都当成「刚翻开」，
     * 一次性放出一串翻格动画。
     */
    private hexFlipBootstrapped = false;

    /**
     * 「新地块生成」表现：整格透明渐显 + 由小变大，多格按簇心错峰。
     *
     * 与 `hexFlip` 的分工见 `view/TerritoryHexSpawnCurve` 的模块注释：翻格是**玩家点开某一格**，
     * 生成是**进度推进后新露出的一批格**。同一格两件事撞上时以翻格优先。
     */
    private readonly hexSpawn = new TerritoryHexSpawn();
    /**
     * 「关卡通过后地皮换色」：旧地皮缩小淡出 + 新地皮放大淡入，多格按簇心错峰。
     *
     * 三方让位顺序 **翻格 > 生成 > 换色**：翻格起播时会 `hexRecolor.stop(node)`（翻格要靠
     * 格根地皮演"旧 → 新"，而换色正把格根地皮藏着，两套一起跑必然打架）；生成与换色靠
     * `isPlaying` 判据互相避开。见 `view/TerritoryHexRecolor` 的类注释。
     */
    private readonly hexRecolor = new TerritoryHexRecolor();
    /**
     * 是否已经用首帧做过一次「换色」破冰。
     *
     * 与 `hexFlipBootstrapped` / `spawnBootstrapped` 同一个理由：进页面 / 换章的首帧，
     * 整张图的地皮帧都会"从一开始的 null 变成正式帧"—— 不闸住就是**全屏一起换色**。
     */
    private recolorBootstrapped = false;
    /**
     * 云层静态根（prefab `MainTerritoryMap/MapLayer/TerritoryCloudRoot`）。
     *
     * 层节点、遮罩、Graphics 全在 prefab 里；`TerritoryCloudView` 只取引用 + 写参数，
     * 不再运行时 `new Node` 拼层级。未绑定时按名字在 `MapLayer` 下兜底找一次。
     */
    @property({ type: Node, group: '节点引用', tooltip: 'TerritoryCloudRoot：云层静态根（MapLayer 下）' })
    cloudRoot: Node = null;

    /** 云洞层（prefab 页面根 `TerritoryCloudPocket`，压在 `MapViewport` 之上）。 */
    @property({ type: Node, group: '节点引用', tooltip: 'TerritoryCloudPocket：云洞层（页面根下）' })
    cloudPocketRoot: Node = null;

    @property({ type: Prefab, group: '节点引用', tooltip: '地图对白气泡 prefab（ui/territory/TerritoryMonsterBubble）' })
    monsterBubblePrefab: Prefab = null;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'MapLayer 的 UIOpacity：整页过场时淡出地图' })
    battleIntroOpacity: UIOpacity = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'MainTerritoryMap 根节点 UITransform：测算整页云盖尺寸' })
    pageTransform: UITransform = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'MapViewport UITransform：测算视口与推镜边界' })
    viewportTransform: UITransform = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'MapLayer 自身 UITransform：缩放尺寸与滚动偏移基准' })
    contentTransform: UITransform = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'GridLayer UITransform：散场与过场对焦点定位' })
    gridTransform: UITransform = null!;

    /**
     * 「未解锁云」：没露出来的格位盖一朵循环飘动的云，那一格露出的那一帧
     * 就地播一次消散并收掉。层序 / 落点 / 帧推进都在 `TerritoryCloudView` 里，这里只负责接线。
     */
    private readonly clouds = new TerritoryCloudView();
    /**
     * 云要盖的格位 —— **只有地图里配置过的那几十格**（站点 + 随机候选 + 起始格），
     * 不是整张图的 400 个格位（见 `syncClouds`）。`cloudCellsKey` 变了才重建。
     */
    private readonly cloudCells: ITerritoryCloudCell[] = [];
    private readonly cloudIcons = new Map<number, ITerritoryCloudIcon>();
    /** 上面那份快照的指纹：`格位总数 | 站点数 | 随机候选格数 | 起始格`。 */
    private cloudCellsKey = '';
    /**
     * 云层用的「预告格」集合：由 `input.previewCells` 转 Set，**数组引用没变就复用**
     * （`state` 每次重建都是新数组，同一次渲染里却会被 `syncClouds` 反复读）。
     */
    private cloudPreviewCells: ReadonlySet<number> = EMPTY_CELL_SET;
    private cloudPreviewCellsSource: readonly number[] | null = null;
    /**
     * 上一帧**已露出**的格子集合 —— 生成本身就是「这一帧有、上一帧没有」的 diff。
     *
     * 只在 `paintHexes` 里维护；换章 / 布局重建时必须清空（否则新图上的格子会被判成"新增"）。
     */
    private readonly revealedSnapshot = new Set<number>();
    /**
     * 上一帧**已解锁**的格子集合。
     *
     * `revealed` 里本来就包含「前沿看得见、还没花钱开」的格子，
     * 关卡格从「锁着（银币 + 数字）」变成「已解锁（关卡建筑）」时它**前后都在 revealed 里**
     * ⇒ 露出集合的 diff 恒为 0，解锁这一步就静默换了外观、没有动画。
     * 交互规则：「点击地块消耗银币，播放地块切换成关卡地块的动画（与其他新生成的地块动画一致）」。
     *
     * 与 `revealedSnapshot` 同生共死：同一帧更新、换章时一起清空。
     */
    private readonly unlockedSnapshot = new Set<number>();
    /**
     * 是否已经用首帧做过一次「已露出」快照。
     *
     * 与 `hexFlipBootstrapped` 同一个理由：少了它，进页面 / 换章的首帧会把**整张图**的格子
     * 都当成"刚生成"，上百格一起淡入 —— 表现为"进页面地图闪一下才出来"。
     */
    private spawnBootstrapped = false;

    /**
     * 「建筑展示要滞后到地块翻转结束」的待办格（row14）—— **key 存在 = 还在等**。
     *
     * 随机资源格翻开的那一帧，进度上已经是「已开启」，但地皮正在翻 ⇒ 建筑**先不出现**；
     * 本格的 `hexFlip` 播完才由 {@link resolveBuildingReveal} 补上建筑并播一次生成抖动。
     *
     * 没有翻格表现时（没注入 effect ⇒ `play` 返回 `false`）**不会**登记 ⇒ 建筑照旧立刻出现，
     * 不会出现「格子不动、建筑也不出来」的静默丢失。
     */
    private readonly pendingBuildingReveal = new Set<number>();
    /**
     * 上面那些格子**这一帧**该用的站点数据 —— 由 `syncStations` 每次渲染刷新。
     *
     * 解除待办发生在 `update`（每帧），而站点数据只在 `renderMap` 里算得出，
     * 两者不同拍。存的是**最新一版**（同一格在等待期间还会被每秒的 tick 重算）。
     */
    private readonly pendingBuildingRender = new Map<number, ITerritoryStationRender>();
    /**
     * 最近一次 `renderMap` 的入参 —— 点击时要用它算「前置宝箱是谁」。
     *
     * `onStationClick` 只拿得到一个站点，而判定需要整张 `sites` + `progress`；
     * 为此把入参留一份引用（不拷贝），比在点击回调里再把数据透传一遍划算。
     */
    private lastRenderInput: ITerritoryMapRenderInput | null = null;
    /**
     * 正在播「宝箱还没点我」跳动的那一格（`null` = 没在播）。
     *
     * 秒表由这里的 `update` 推进（视图只管把偏移写进节点），1.5s 到点自动收，
     * 并把气泡抑制解开 —— 收尾只有这一条路径，不会有"跳完气泡再也回不来"的漏放。
     */
    private chestHint: { cellId: number; elapsed: number } | null = null;

    /**
     * 「镜头居中的那一格」的**引导抖动**目标（`null` = 不抖）。
     *
     * 同一时刻只有一个 —— 需求原话「只有居中的那个才有引导抖动动画，其他的不播」，
     * 所以这里存的是**单值**而不是集合：页面每次把镜头滚到某一格就调
     * {@link setGuideShakeTarget}，目标一变旧的立刻收干净。
     *
     * 周期（抖 1.5s → 歇 4s → 再抖）由 {@link guideShakeClock} 自己走，
     * 与 `chestHint` 的**一次性**秒表是两套表：那条是点击触发的一次 1.5s，
     * 这条是常驻循环，两者可以同时存在（跳的是同一只宝箱，但偏移字段各记各的）。
     */
    private guideShakeCellId: number | null = null;
    private guideShakeMode: TERRITORY_GUIDE_SHAKE_MODE | null = null;
    /** 引导抖动的周期时钟（秒）。目标一变就归零 ⇒ 新目标从"抖"开始，不用等 4s。 */
    private guideShakeClock = 0;

    /**
     * 「点击被前置挡住」时指过去的那一格，**一次性**整块抖（1.5s，`null` = 没在播）。
     *
     * 与 {@link guideShakeCellId} 互斥：两者写的是同一批通道（`setGuideShift` + 格根坐标），
     * 引导抖先挂上就让位（`playCellNotice` 直接不播 / `stepNoticeShake` 发现被接管就收）。
     * 存在的理由只有一个：前置格**还没解锁**时不属于七档，引导抖不会挂 —— 而玩家需要看到
     * 「就是这一格卡着你」。
     */
    private noticeShake: { cellId: number; elapsed: number } | null = null;

    /** 地图站点缓存（避免 paintHexes 每秒分配新 Map）。 */
    private cachedMapSites: readonly TerritorySite[] | null = null;
    private readonly cachedSiteByCell = new Map<number, TerritorySite>();
    /** 候选格缓存（避免 paintHexes 每秒分配新 Set）。 */
    private cachedCandidateSource: readonly number[] | undefined = undefined;
    private readonly cachedCandidateCells = new Set<number>();
    /** 揭示格缓存（避免 paintHexes 每秒分配新 Set）。 */
    private cachedRevealedSource: readonly number[] | null = null;
    private readonly cachedRevealedCells = new Set<number>();
    /** 站点渲染临时记录（避免 syncStations 每轮分配新 Set）。 */
    private readonly stationSeen = new Set<number>();
    private cachedOpenableSource: readonly number[] | null = null;
    private readonly cachedOpenableCells = new Set<number>();
    private cachedPendingSource: readonly number[] | null = null;
    private readonly cachedPendingCells = new Set<number>();
    private cachedFixedPendingSource: readonly number[] | null = null;
    private readonly cachedFixedPendingCells = new Set<number>();

    /** 飘字用的资源图标：`resId → 帧`（页面在资源就绪后注入，缺哪张只是那一条没图标）。 */
    private gainIcons = new Map<number, SpriteFrame | null>();
    /** 正在播的飘字。 */
    private readonly activeGains: TerritoryResourceGainView[] = [];
    /** 播完回收的飘字（有界复用池，不无限新建节点）。 */
    private readonly gainPool: TerritoryResourceGainView[] = [];
    /** 正在喷的粒子组。 */
    private readonly activeBursts: TerritoryGainBurst[] = [];
    /** 喷完回收的粒子组（与 `gainPool` 同一套有界复用策略）。 */
    private readonly burstPool: TerritoryGainBurst[] = [];
    /**
     * 喷发抖动种子（每次点击自增）。
     *
     * 用自增计数而不是 `Math.random()`：纯函数对同一 seed 必须**可复现**
     * （单测验「倒圆锥」那条不等式就靠它），「每次不一样」由这里换 seed 提供。
     */
    private burstSeed = 0;

    /** 顶层奖励飞行与固定宝箱改道批次协作者。 */
    private _rewardFx?: TerritoryRewardFxCoordinator;
    private get rewardFx(): TerritoryRewardFxCoordinator {
        return this._rewardFx ??= new TerritoryRewardFxCoordinator();
    }
    private get heroRewardTarget(): ITerritoryHeroFlightPoint | null {
        return this.rewardFx.target;
    }
    private set heroRewardTarget(value: ITerritoryHeroFlightPoint | null) {
        this.rewardFx.target = value;
    }
    private get heroRewardLandedHandler(): (() => void) | null {
        return this.rewardFx.landedHandler;
    }
    private set heroRewardLandedHandler(value: (() => void) | null) {
        this.rewardFx.landedHandler = value;
    }
    private get activeHeroFlights(): TerritoryHeroFlight[] {
        return this.rewardFx.activeFlights;
    }
    private set activeHeroFlights(value: TerritoryHeroFlight[]) {
        this.rewardFx.activeFlights = value;
    }
    private get heroFlightPool(): TerritoryHeroFlight[] {
        return this.rewardFx.flightPool;
    }
    private set heroFlightPool(value: TerritoryHeroFlight[]) {
        this.rewardFx.flightPool = value;
    }
    private get chestHeroFlight(): IChestHeroFlightBatch | null {
        return this.rewardFx.pendingChestFlight;
    }
    private set chestHeroFlight(value: IChestHeroFlightBatch | null) {
        this.rewardFx.pendingChestFlight = value;
    }
    private get rewardFxHost(): Node | null {
        return this.rewardFx.host;
    }
    private set rewardFxHost(value: Node | null) {
        this.rewardFx.host = value;
    }
    private get rewardFxOwned(): Node | null {
        return this.rewardFx.ownedLayer;
    }
    private set rewardFxOwned(value: Node | null) {
        this.rewardFx.ownedLayer = value;
    }

    /** 页面坐标系覆盖层宿主（已合并入 MainTerritoryMap.prefab，承载开箱表演与点击反馈）。 */
    @property({ type: Node, group: '覆盖层节点', tooltip: 'MainTerritoryMap/TerritoryOverlay：页面覆盖层宿主' })
    overlayHost: Node = null;

    @property({ type: UITransform, group: '覆盖层节点', tooltip: 'TerritoryOverlay 的 UITransform' })
    overlayTransform: UITransform = null;

    @property({ type: TerritoryChestView, group: '覆盖层节点', tooltip: 'TerritoryOverlay/TerritoryChest：开箱表演视图（合并单例）' })
    chestView: TerritoryChestView = null;

    @property({ type: TerritoryTapFeedback, group: '覆盖层节点', tooltip: 'TerritoryOverlay/TerritoryTapFeedback：点击反馈视图（合并单例）' })
    tapFeedback: TerritoryTapFeedback = null;

    private overlayInitialized = false;
    /**
     * 宝箱**补帧序列**（`image/territory/chest/chest_seq_0 … chest_seq_N-1`）。
     *
     * 第 0 张闭合、最后一张全开（`zw_0005`），中间帧由 `tools/gen_chest_open_frames.py` 烘焙。
     * 空数组 = 只播光效、没有箱体（与「资源缺失静默降级」同口径）。
     */
    private chestArt: readonly (SpriteFrame | null)[] = [];
    /**
     * 巡逻宝箱结算读条的**底槽**贴图（`image/main/chest/chest_time_bg`）。
     *
     * 存一份的原因是**时序**：页面注入时覆盖层未必已经建出来（`chestView` 还是 null），
     * 只转发不存盘就会静默丢掉一个底槽。建视图时补喂一次（与 `chestArt` 同口径）。
     */
    private settleBarArt: SpriteFrame | null = null;
    /**
     * 巡逻宝箱结算读条的**四档艺术字**（`image/territory/word_fx/*`）。
     *
     * 与 {@link settleBarArt} 同一套时序：页面注入时覆盖层可能还没建出来，所以存一份，
     * 首次初始化时补喂给 `chestView`。`null` = 页面还没注入过。
     */
    private settleTierArt: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null = null;
    /**
     * 上一轮渲染时**摆着宝箱**的格子（固定资源格，§1）。
     *
     * 判「刚生成宝箱」只能靠 diff：`syncStations` 每秒全量走一遍，没有「新增」事件可用。
     */
    private readonly chestCells = new Set<number>();
    /**
     * 是否已经用首帧做过一次「摆着宝箱」快照。
     *
     * 少了它，进页面 / 换章的首帧会把**所有**固定资源格都当成「刚生成」，
     * 一屏几十个宝箱同时抖一下。
     */
    private stationsReady = false;
    /**
     * 「再等几秒就抖一下」的宝箱格（`cellId → 剩余秒`）。
     *
     * 需求要求宝箱比**地块**晚一点动（见
     * `CHEST_SPAWN_SHAKE_DELAY_SECONDS`），而 `playBuildingShake` 是"立刻开始"的。
     * 与全工程一致，不建 tween/定时器 —— 在 `update` 里扣时间，扣到 0 再播
     * （节点销毁时 Map 一起走，没有悬空回调）。
     */
    private readonly chestSpawnDelay = new Map<number, number>();
    /**
     * 正在播开箱表演的格子（`null` = 没在播）。
     *
     * 表演用的是**覆盖层**里那只宝箱，地图格子上那只还在（进度没变）—— 两只叠在一起时
     * 看不出问题，但收尾淡出会把覆盖层那只淡掉，**底下那只就露出来了**，
     * 读作「宝箱没消失」（§2「奖励光效和宝箱消失同步关闭」）。
     * 所以表演期间把地图上那一格的宝箱图摘掉，等结算后进度变成"已领取"，它本来也不再出现。
     */
    private chestPlayingCell: number | null = null;
    /**
     * 表演期间的输入锁（§4）。
     *
     * 只挡**输入**，不挡渲染：开箱时地图照常画，只是拖不动、点不了下一格。
     */
    private inputLocked = false;
    /**
     * 「首次解锁直开」前奏那把锁（`setPreludeLock`）。
     *
     * `true` 时 `update` 的自动解锁不生效 —— 前奏的地块生成段没有镜头动画，
     * 只按 `cameraBusy` 判的话会在下一帧就把锁放掉。
     */
    private preludeLocked = false;
    /**
     * 切章转场那把锁（`setChapterSwitchActive`）+ 转场用的地图位移。
     *
     * 同样不参与 `cameraBusyLocked`：转场期间没有任何"镜头时间轴"在写 `MapLayer`
     * （云盖层不碰地图），所以只能靠这把锁把输入按住、靠 `chapterSwitchOffsetY`
     * 演「世界往下走」。
     */
    private chapterSwitchActive = false;
    private chapterSwitchOffsetY = 0;
    /** 转场前 `MapLayer` 的 y（第一次写偏移时量，归位用它；`null` = 没有位移要还原）。 */
    private chapterSwitchRestY: number | null = null;
    /** 云盖层这会儿是不是**切章转场**在用（收工时别把整页过场那层一起藏了）。 */
    private chapterSwitchCoverOwned = false;
    /**
     * 锁滚动容器的端口（页面注入）：`locked = true` 时关掉 `ScrollView`。
     *
     * `MapLayer` 是 ScrollView 的 content，
     * 但滚动容器是页面 prefab 上的一个独立节点 —— 视图不该反向依赖页面结构。
     */
    scrollLock: ((locked: boolean) => void) | null = null;
    /** 停止滚动容器自动滚动 / 惯性的端口（页面注入）：推镜采集基准前先停滚，防基准漂移。 */
    scrollStop: (() => void) | null = null;
    /** 推镜归位后的通知端口（页面注入）：供页面同步 ScrollView 边界并校验探索范围。 */
    cameraRestored: (() => void) | null = null;
    /** 滚动偏移的写入口（页面注入，第 126 批） */
    scrollOffset: ((offset: Readonly<{ x: number; y: number }>) => void) | null = null;
    /**
     * 当前相机倍率（1 = 设计尺寸，区间见 `model/TerritoryMapZoom`）。
     *
     * 真源放在视图：内容是 `MapLayer`，缩放要同时改**节点 scale**与**内容层尺寸**
     * （`cc.ScrollView` 的可滚区间只看后者），两件事必须原子地一起写。
     * 页面只读 {@link zoom}、只调 {@link setMapZoom}；`scrollToCell` 也要把倍率传给
     * `territoryMapOffsetForCell`，否则缩放过之后"挪到下一格"会停在半路。
     */
    private mapZoom = TERRITORY_MAP_ZOOM_DEFAULT;
    /**
     * 内容层的**未缩放**尺寸（`territoryMapContentSize` 的结果）。
     *
     * 写进 `UITransform` 的恒是 `base × 倍率`；只存缩放后的值会让下一次改倍率无法还原。
     * `null` = 还没 sync 过（此时改倍率只写节点 scale，等内容层尺寸落地时一起补上）。
     */
    private contentBaseSize: { width: number; height: number } | null = null;
    /** 地图内容层推镜控制器（开箱 / 散场 / 推镜 / 战斗过场共用基准与还原）。 */
    private readonly cameraRig = new TerritoryCameraRig();
    private deferredPaddingOffset: {
        readonly fromBottom: number;
        readonly fromTop: number;
        readonly offset: Readonly<{ x: number; y: number }>;
    } | null = null;
    private get chestCameraActive(): boolean {
        return this.cameraRig.isActive;
    }
    /** 推镜控制器是否正在接管内容层位置与缩放（页面据此避让自动移镜）。 */
    get isCameraRigActive(): boolean {
        return this.cameraRig.isActive;
    }
    /** 地图是否存在任何镜头动画 / 转场占用（开箱 / 散场 / 推镜 / 预告过场 / 战斗过场 / 切章）。 */
    get isCameraBusy(): boolean {
        return this.cameraBusyLocked || this.chapterClearPlaying || this.chapterSwitchActive;
    }
    /**
     * 「首次解锁 ⇒ 自动进战斗」的镜头推进过场（`null` = 没在播）。
     *
     * 与开箱**共用**同一套镜头基准与 {@link applyChestCamera}，只是换一条时间曲线
     * （`view/TerritoryBattleApproach`）。曲线播完把这里置 `null`，
     * 由 `update` 里那条唯一的 `cameraBusy` 收尾路径还原地图并放开输入锁。
     */
    private battleApproach: { elapsed: number; origin: Vec3 } | null = null;

    // ============================================================
    // 「预告首领关」过场：镜头推过去 → 放开被压住的格 → 停 1s → 镜头归位
    // ============================================================

    /**
     * 正在演的预告过场（`null` = 没在演）。
     *
     * 与开箱 / 推镜 / 过场**共用同一套镜头基准**（`captureChestCamera` + `applyChestCamera`），
     * 时间轴在 `view/TerritoryPreviewCinema`（纯函数、可单测）。本字段只持「演到哪 + 对着哪」。
     */
    private previewCinema: { state: ITerritoryPreviewCinemaState; cells: number[]; anchor: Vec3 } | null = null;
    /**
     * 过场期间**临时压住**的格（`wait` / `pan` 两段）。
     *
     * 这些格已经被模型披露进 `revealedCells` 了 —— 不压住的话，云在**同一帧**就散完、
     * 地块也在同一帧长完，等镜头推过去只剩一块静态地形（动画全在镜头背后播完了）。
     */
    private previewCinemaHold = new Set<number>();
    /** 上一轮渲染见过的披露格（判「这一帧新披露了哪些」）。 */
    private previewSeen = new Set<number>();
    /** 这一轮渲染是「过场放开后的那一帧」⇒ 新做出来的虚影 / 锁要补生成动画。 */
    private previewCinemaRevealPending = false;
    /** `renderMap` 重入闸（过场放开时要在 `update` 里自己再渲染一次）。 */
    private cinemaRerendering = false;
    /** 锁标的生成弹跳剩余秒数（同上，0.2s 从 0.55 过冲到 1.12 再回 1）。 */
    private readonly lockPops = new Map<number, number>();
    /**
     * 锁标「放大缩小摇晃」已经摇了几秒（`cellId → elapsed`）。
     *
     * 玩家点了**被前置卡住**的地块时起播（用户 2026-11-30：「锁 icon 播放放大缩小的摇晃动画」）。
     * 与 {@link lockPops}（刚长出来）和 {@link unlockTransitions}（正在消失）写的是同一颗
     * 节点的 `scale`，所以三者在起播时互相让位（见 `playLockShake`）。
     */
    private readonly lockShakes = new Map<number, number>();
    /**
     * 「未解锁 → 可激活」的 1s 过渡已播秒数（`cellId → elapsed`）。
     *
     * 「锁放大 1.2，再缩小消失，总时间 1s」+「银币和数字 UI 生成动画，总时间 1s」。
     * 两条曲线都在 `view/TerritoryUnlockTransition`，这里只管计时与写节点。
     *
     * 两段**同时起手同时收工**：锁层压在价格层上（`HexLockLayer` 插在 `StationBadgeLayer` 之前），
     * 前半段锁挡住价格、后半段锁缩没了价格已经长好 —— 把价格延后就是 2s，不符合口径。
     * 与 {@link lockPops} 是两件事：那个是过场里「锁刚长出来」的弹跳，这个是「锁消失」。
     * 起播时要先 `lockPops.delete`，否则两套曲线抢同一颗节点的 `scale`。
     */
    private readonly unlockTransitions = new Map<number, number>();
    /**
     * 本帧**锁刚被摘掉**的格子（`applyHexLock` 记，`syncStations` 消费，帧末清空）。
     *
     * `applyHexLock` 是所有锁显隐路径的唯一交汇点，而它排在 `paintHexes` 里、
     * 早于同一帧的 `syncStations` ⇒ 这份集合正好让后者判出「这一格刚刚变可激活」。
     * 不能靠 `hexLocks.get(cellId).node.active` 判：`applyHexLock` 已经把这帧的
     * `active = false` 写进去了，冲到 `syncStations` 时读到的永远是"本来就没有"。
     */
    private readonly lockVanishedCells = new Set<number>();

    /** 整页过场是否在演（代表推镜写权限、`MapLayer` 透明度与云盖层归属）。 */
    private battleIntroActive = false;
    private battleIntroOrigin: Vec3 | null = null;
    private battleCover: TerritoryBattleCover | null = null;
    /** 盖层纯云体帧（`image/territory/cloud/cloud_body_0`），由页面加载后注入。 */
    private battleCloudFrames: readonly SpriteFrame[] = [];

    /** 初始化共享层引用与喷发粒子层（页面在 `onLoad` 里调，只需一次）。 */
    protected onEnable(): void {
        EventMgr.instance.on(TERRITORY_EVENTS.STATION_TAP, this.onStationClick, this);
    }

    protected onDisable(): void {
        EventMgr.instance.offTarget(this);
    }

    protected onDestroy(): void {
        // 云海自己 new 的迷雾场纹理 / 噪点 / 两份材质必须在这里释放（页面不许碰本视图）。
        this.clouds.destroyResources();
        // 翻格动画持有的动态克隆材质必须在销毁时立刻收口释放，避免 GPU 材质泄漏。
        this.hexFlip.reset();
        this.hexRecolor.reset();
        this.hexSpawn.reset();
        // 六边格池里的节点跟着 `GridLayer` 一起销毁，这里只丢引用（否则池会攥着已销毁的 Node）。
        this.hexGrid.clearReferences();
        // 城墙层是 MapLayer 的懒建子节点，随它销毁；这里只丢引用与 sprite 池，别攥着已销毁节点。
        this.battleWallSprites.length = 0;
        this.battleWallLayer = null;
        this.clearBattleWallCache();
        this.ghosts.clear();
        for (const view of this.stationViews.values()) {
            if (view.isValid !== false) view.dispose();
        }
        this.stationViews.clear();
        if (this.startView && this.startView.isValid !== false) this.startView.dispose();
        this.startView = null;
        if (this.pageBackgroundNode?.isValid) this.pageBackgroundNode.destroy();
        this.pageBackgroundNode = null;
        this.pageBackgroundSprites.length = 0;
        this.pageBackgroundKey = '';
        // 波光两层是运行时建的（材质 / 节点都归它自己），销毁时必须还回去，否则 GPU 材质泄漏。
        this.seaWaves.dispose();
        // 地图比页面先销毁，覆盖层却挂在地图节点之外。由持有者在这里收尾。
        this.scrollLock = null;
        this.scrollStop = null;
        this.cameraRestored = null;
        this.scrollOffset = null;
        this.deferredPaddingOffset = null;
        this.heroRewardLandedHandler = null;
        this.disposeRewardFxLayer();
        this.monsterPatrolView?.clear();
        this.bossGuardView?.clear();
        this.rescueHeroView?.clear();
        this.bonusCardView?.clear();
        this.startModelView?.clear();
        this.clearRescueCage();
        this.characterEmoteView?.clear();
        this.stageRewardView?.clear();
        this.deferredStageRewardFlights.length = 0;
        this.rescueHeroPops.clear();
        this.rescueBubbleView?.clear();
        this.conditionBubbleView?.clear();
        this.bubbleAlternates = false;
        this.bubbleClock = 0;
        // 第 186d 批的「刚解锁格」与累计数基线一起作废：换章后整图都从锁变亮，那不是玩家解锁。
        this.unlockedFlightCells.length = 0;
        this.lastConditionOpened = -1;
        // 过场云盖层自己持着帧引用（`TerritoryBattleCover.held`，跨流程交接时那几帧比页面活得久）。
        // 页面都没了就要还回去，否则这一屏云图永远掉不出引用计数。
        this.battleCover?.dispose();
        this.battleCover = null;
        if (this.overlayHost?.isValid) {
            this.chestView?.setCameraHook(null);
            this.chestView?.stop();
            this.tapFeedback?.stop();
            this.tapFeedback = null;
            this.overlayHost.destroy();
        }
        this.overlayHost = null;
        this.overlayTransform = null;
        this.overlayInitialized = false;
    }

    initialize(): void {
        this.stationLayers = {
            icon: this.stationIconLayer,
            caption: this.stationCaptionLayer,
            text: this.stationTextLayer,
            badge: this.stationBadgeLayer,
            hit: this.stationHitLayer,
        };
        // 战斗城墙层先就位（`GridLayer` 之后）：稍后懒建的 `StageRewardLayer` 以它为锚插在它上面，
        // 保证层级恒为 `GridLayer → BattleWallLayer → StageRewardLayer → StationIconLayer`，
        // 与战斗内「地皮/轮廓 → 城墙 → 资源/装饰 → 建筑」同序，与创建先后无关。
        this.ensureBattleWallLayer();
        const page = this.pageTransform?.node ?? null;
        let root: Node | null = this.cloudRoot?.isValid
            ? this.cloudRoot
            : (this.node?.getChildByName(TERRITORY_CLOUD_ROOT_NODE) ?? null);
        let pocket: Node | null = this.cloudPocketRoot?.isValid
            ? this.cloudPocketRoot
            : (page?.getChildByName(TERRITORY_CLOUD_POCKET_NODE) ?? null);
        // prefab 被外部回退成旧版时，静态根会整棵消失。这里按同一结构补一棵，
        // 否则整页云直接不画（2026-12-07 用户实机「云不见了」）。
        if (!root?.isValid && this.clouds) {
            const fallback = this.clouds.createFallbackLayer(
                this.gridLayer?.parent ?? this.node,
                page,
                pocket,
            );
            root = fallback.root;
            pocket = fallback.pocket;
        }
        if (root?.isValid) {
            this.clouds.bind(root, pocket);
        } else {
            console.warn('[TerritoryMapView] 未找到 TerritoryCloudRoot，运行时兜底也失败');
        }
        // 内容层纵向偏移必须在云层绑好之后跑（它要连 `CloudLayer` 一起挪）。
        this.applyContentShift();
    }

    /**
     * 内容层**底部**留白（px）—— **运行时值**，由页面按「视口高 + 顶部 HUD 底边」反算后注入。
     *
     * 它是 `cc.ScrollView` 可滚范围的**全部来源**（`elastic = false` ⇒ 拖不过去、松手也不回弹），
     * 也就是「地图能拖到哪」的硬上限。缺省 {@link TERRITORY_MAP_CONTENT_PADDING}（300）只服务
     * 没注入的场景（单测 / 页面还没量到 HUD）。
     *
     * 改它必须走 {@link setContentPaddingBottom}：内容层偏移是 `(bottom − top)/2`，
     * 直接赋字段会让偏移停在旧值上。
     */
    contentPaddingBottom: number = TERRITORY_MAP_CONTENT_PADDING;

    /**
     * 内容层**顶部**留白（px）—— 同样是运行时值，由页面按同一个 HUD 底边反算注入。
     *
     * 缺省 0（{@link TERRITORY_MAP_CONTENT_PADDING_TOP}）是老行为：滚到顶时第一排格子贴视口顶。
     * 页面上第一排会被浮在视口之上的 `TopHud` 挡住且拖不下来（口径）。
     */
    contentPaddingTop: number = TERRITORY_MAP_CONTENT_PADDING_TOP;

    /** 地图视口尺寸（页面注入，见 `setViewportSize`）；散场镜头算入画倍率用。 */
    private viewportWidth = 0;
    private viewportHeight = 0;
    /** 散场镜头是否已起跑（起跑那帧要量基准、取对焦点、锁输入，只做一次）。 */
    private cloudDollyStarted = false;
    /** 散场镜头的对焦点（地图包围盒中心，只取一次）。 */
    private cloudDollyOrigin: Vec3 = null;

    /** 页面注入：底部留白（顺带重写内容层偏移、同步内容层尺寸/背景并补偿当前视角）。 */
    setContentPaddingBottom(padding: number): void {
        const value = Number.isFinite(padding) ? Math.max(0, padding) : TERRITORY_MAP_CONTENT_PADDING;
        if (value === this.contentPaddingBottom) return;
        const previousBottom = this.contentPaddingBottom;
        const previousOffset = this.lastRenderInput ? this.readScrollOffset() : null;
        this.contentPaddingBottom = value;
        this.applyContentShift();
        this.syncPaddingGeometry(previousBottom, this.contentPaddingTop, previousOffset);
    }

    /** 页面注入：顶部留白（顺带重写内容层偏移、同步内容层尺寸/背景并补偿当前视角）。 */
    setContentPaddingTop(padding: number): void {
        const value = Number.isFinite(padding) ? Math.max(0, padding) : TERRITORY_MAP_CONTENT_PADDING_TOP;
        if (value === this.contentPaddingTop) return;
        const previousTop = this.contentPaddingTop;
        const previousOffset = this.lastRenderInput ? this.readScrollOffset() : null;
        this.contentPaddingTop = value;
        this.applyContentShift();
        this.syncPaddingGeometry(this.contentPaddingBottom, previousTop, previousOffset);
    }

    /**
     * 留白在渲染后发生变化（首帧 Widget 撑开、切 Tab 恢复、屏幕尺寸变化）：
     * 同步刷新内容层尺寸、底图 cover 尺寸与滚动容器位置，避免「只移动子层偏移却沿用旧内容层高度」
     * 导致画面下沉、底部可滚上限收缩（无法往上滑）。
     */
    private syncPaddingGeometry(
        fromBottom: number,
        fromTop: number,
        previousOffset: Readonly<{ x: number; y: number }> | null,
    ): void {
        const input = this.lastRenderInput;
        if (!input?.layout || !input.map) return;
        const rigBusy = this.chestCameraActive || this.battleIntroActive || this.chapterSwitchActive;
        if (rigBusy && !this.deferredPaddingOffset && this.viewportWidth > 0 && this.viewportHeight > 0) {
            const basePos = this.cameraRig.basePosition ?? this.node?.position;
            const prevSize = this.contentTransform?.contentSize;
            if (basePos && prevSize) {
                this.deferredPaddingOffset = {
                    fromBottom,
                    fromTop,
                    offset: territoryMapScrollOffsetOf(
                        basePos,
                        prevSize,
                        { width: this.viewportWidth, height: this.viewportHeight },
                    ),
                };
            }
        }
        this.syncContentSize(input.layout, input.map.rows, input.map.columns);
        if (this.mapBackground?.node?.isValid) this.syncBackground(input);
        if (!previousOffset || !this.scrollOffset) return;
        if (this.chestCameraActive || this.battleIntroActive || this.chapterSwitchActive) return;
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;
        const offset = this.clampOffsetToExplored(territoryMapOffsetForPaddingChange({
            layout: input.layout,
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            offset: previousOffset,
            fromPaddingBottom: fromBottom,
            fromPaddingTop: fromTop,
            toPaddingBottom: this.contentPaddingBottom,
            toPaddingTop: this.contentPaddingTop,
            zoom: this.mapZoom,
        }));
        this.scrollOffset(offset);
    }

    /**
     * 把「与格子同坐标系的内容层」整体上移到 {@link territoryMapContentShiftY}。
     *
     * 需要整体上移
     *
     * 内容层高度 = 包围盒 + 底部留白 + 顶部留白。`MapLayer` 锚点居中 ⇒ 内容层比地图高的那截
     * 会上下均分 —— 滚到顶就会有一块没有格子的空底图（截图「格子没有铺到顶端」）。
     * 把内容层上移 `(bottom − top)/2`，地图顶部正好与内容层顶部对齐。
     *
     * 两份留白都是**运行时值**（页面注入），偏移必须每次现算，别缓存。
     *
     * 谁不动
     *
     * `MapBackground` **不参与**：它是按内容层尺寸 cover 铺满的（`syncBackground`），
     * 跟着偏反而会在顶部露边。它的 `pos` 恒为 `(0, 0)`。
     */
    private applyContentShift(): void {
        const shift = territoryMapContentShiftY(this.contentPaddingBottom, this.contentPaddingTop);
        // `TerritoryCloudPocket` 是**页面根**的孩子（压在 UI 之上），不在这层子树里，
        // 吃不到下面的统一平移 ⇒ 显式告诉它，否则留白一变就整层漂（2026-10-28 实机截图）。
        this.clouds.setContentShiftY(shift);
        for (const child of this.node.children) {
            if (child === this.mapBackground.node) continue;
            if (child.position.y === shift) continue;
            child.setPosition(child.position.x, shift, child.position.z);
        }
    }

    /** 首次使用时初始化已合入 MainTerritoryMap.prefab 的覆盖层与单例表现组件（零运行时建树）。 */
    private ensureOverlayHost(): Node {
        const host = this.overlayHost;
        if (!host?.isValid) throw new Error('MainTerritoryMap.prefab 缺少 TerritoryOverlay 节点引用');
        if (this.overlayInitialized) return host;
        this.overlayInitialized = true;
        const size = this.readViewportSize();
        if (this.chestView) {
            this.chestView.mount(size);
            this.chestView.setArt({ frames: this.chestArt });
            // 读条底槽同样要在首次初始化时补喂一次：页面注入可能早于首次打开覆盖层。
            this.chestView.setSettleBarArt(this.settleBarArt);
            if (this.settleTierArt) this.chestView.setSettleTierArt(this.settleTierArt);
            // 镜头**拆两半**：覆盖层那半由视图自己缩 `Stage`，地图这半在这里接上。
            this.chestView.setCameraHook((scale, focus) => this.applyChestCamera(scale, focus));
            // 固定格宝箱的非钱包类奖励在「起飞时刻」改道飞向底部卡牌 icon。
            this.chestView.setFlyStartHook?.(() => this.launchChestHeroFlight());
            this.chestView.setCatchPoint(0, size.height / 2 - 46);
        }
        return host;
    }

    /** 云盖层覆盖整页尺寸（与 UI 推出、过场交接一致）。 */
    private readCoverSize(): { width: number; height: number } {
        const transform = this.pageTransform;
        const width = transform?.isValid ? transform.contentSize.width : 0;
        const height = transform?.isValid ? transform.contentSize.height : 0;
        if (width > 0 && height > 0) return { width, height };
        const visible = view.getVisibleSize();
        return { width: visible?.width ?? 1080, height: visible?.height ?? 1920 };
    }

    private readViewportSize(): { width: number; height: number } {
        const viewport = this.viewportTransform;
        const width = viewport?.isValid ? viewport.contentSize.width : 0;
        const height = viewport?.isValid ? viewport.contentSize.height : 0;
        return {
            width: width > 0 ? width : 1080,
            height: height > 0 ? height : 1920,
        };
    }

    /**
     * 格心（台面中心）→ **覆盖层局部坐标**（开箱 / 点击反馈 / 推镜用）。
     *
     * 走 `convertToWorldSpaceAR` → `convertToNodeSpaceAR` 而不是自己算偏移：
     * 地图在 ScrollView 里滚动、章节之间布局尺寸也不同，只有引擎的矩阵是权威。
     * 拿不到节点 / 变换时返回 `null`（调用方直接跳过这次表现，不猜一个坐标）。
     */
    /**
     * 格心（台面中心）→ **世界坐标**。
     *
     * 给跨宿主的表现用：战斗掉落宝箱从地图上的 PVP 格起飞、落到 `ArenaRoot/BottomHud`
     * 里的 `ChestEntry`，起点与终点必须用**同一个宿主**再换算一次（见 `ChestDropFlightView`）。
     * 拿不到节点 / 变换时返回 `null`（调用方自己兜底，不猜一个坐标）。
     */
    cellWorldPoint(cellId: number): Vec3 | null {
        const hex = this.hexNodes.get(cellId);
        if (!hex?.isValid) return null;
        const hexTransform = hex.getComponent(UITransform);
        if (!hexTransform) return null;
        // `HEX_GRID_CONTENT_LIFT` = 锚点与"人眼看到的台面中心"的差（见 `cellCenter`）。
        return hexTransform.convertToWorldSpaceAR(
            new Vec3(0, HEX_GRID_CONTENT_LIFT, 0), new Vec3());
    }

    /** 取指定格子当前展示的站点/地块小图标，供通过地块飞向章节入口使用；缺图标时回退已通关格面帧。 */
    cellCollectIconFrame(cellId: number): SpriteFrame | null {
        // 关卡空格展示建筑通过后仍保留在格上：不能拿它飞向章节入口（同一建筑会同时留在原地与终点），
        // 沿用无站点图标时的已通关格面帧。
        const input = this.lastRenderInput;
        const stageBuildings = input?.stageBuildings;
        if (stageBuildings) {
            for (let i = 0; i < stageBuildings.length; i += 1) {
                if (stageBuildings[i].cellId === cellId) return input?.art.tileCleared ?? null;
            }
        }
        const station = this.stationViews.get(cellId);
        const stationFrame = station?.isValid && station.iconSprite?.enabled !== false
            ? station.iconSprite?.spriteFrame ?? null
            : null;
        if (stationFrame) return stationFrame;
        return input?.art.tileCleared ?? null;
    }

    private cellPointInOverlay(cellId: number): Vec3 | null {
        return this.cellPointInNode(cellId, this.ensureOverlayHost());
    }

    /**
     * 格心 → **指定宿主**的局部坐标（抽出）。
     *
     * 飞舞图标换了 `MainRoot` 顶层宿主之后，起点与终点必须落在**同一套坐标系**里；
     * 其它全屏表演仍走 {@link cellPointInOverlay}，不受影响。
     */
    private cellPointInNode(cellId: number, host: Node): Vec3 | null {
        const world = this.cellWorldPoint(cellId);
        if (!world) return null;
        const hostTransform = this.resolveHostTransform(host);
        if (!hostTransform || hostTransform.isValid === false) return null;
        return hostTransform.convertToNodeSpaceAR(world, new Vec3());
    }

    private resolveHostTransform(host: Node): UITransform | null {
        return this.rewardFx.resolveTransform(host, this.overlayHost, this.overlayTransform);
    }

    /**
     * 注入宝箱**补帧序列**（页面在资源就绪后调；不注入 / 全空 = 只播光效、没有箱体）。
     *
     * 传的是「按 0…N-1 排好的帧数组」而不是单张图：开盖这件事现在是**换帧**演出来的
     * （§2），单张图只能演「一直是开盖态」，读不出「正在打开」。
     */
    setChestArt(frames: readonly (SpriteFrame | null)[]): void {
        this.chestArt = frames;
        this.chestView?.setArt({ frames });
    }

    /**
     * 注入**巡逻宝箱读条**的底槽贴图（页面资源就绪后调）。
     *
     * 底槽用的是战斗掉落宝箱那条进度条的底（`image/main/chest/chest_time_bg`）——
     * 用户要的「样式与战斗掉落宝箱的绿色进度一致」指的就是这一张，别另画胶囊。
     * 本类只转发；不注入 = 只画填充与文字，底槽留空。
     */
    setSettleBarArt(frame: SpriteFrame | null): void {
        this.settleBarArt = frame;
        this.chestView?.setSettleBarArt(frame);
    }

    /**
     * 注入**巡逻宝箱读条**的四档艺术字（页面资源就绪后调）。
     *
     * 四档图（不错 / 运气爆棚 / 欧皇 / 超级大奖）在 `model/TerritoryMonsterBoxSettle` 里
     * 有唯一路径表；缺图只是那档不显图，不阻断开箱。本类只转发 + 存一份补喂。
     */
    setSettleTierArt(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.settleTierArt = frames;
        this.chestView?.setSettleTierArt(frames);
    }

    /** 飞向的落点（覆盖层坐标）；页面能拿到真实资源栏时调这个接口。 */
    setRewardCatchPoint(x: number, y: number): void {
        this.ensureOverlayHost();
        this.chestView?.setCatchPoint(x, y);
    }

    /**
     * 给**某一种资源**指定落点，坐标是**世界坐标**（页面从资源栏那一格取到的是什么就传什么）。
     *
     * 不要求调用方先换算成覆盖层坐标
     *
     * 覆盖层节点是 `TerritoryMapView` 自己懒建的（`ensureOverlayHost`），页面拿不到它；
     * 而「世界坐标 → 覆盖层局部坐标」只有引擎矩阵说得准（页面缩放 / 安全区都会影响）。
     * 所以换算留在本类，页面只负责「哪个 resId → 哪一格的世界坐标」这一层业务判断。
     *
     * @param world `null` = 清掉这一种资源的专属落点（回落 `setRewardCatchPoint` 的全局落点）。
     * **只影响这一个 resId** —— 一次开箱要登记两种资源，这里不能顺手清别的。
     */
    setRewardCatchWorldPoint(resId: number, world: Vec3 | null): void {
        if (!world) {
            this.chestView?.clearCatchPointOf(resId);
            return;
        }
        this.ensureOverlayHost();
        const transform = this.overlayTransform;
        if (!transform?.isValid) return;
        const local = transform.convertToNodeSpaceAR(world, new Vec3());
        this.chestView?.setCatchPointOf(resId, local.x, local.y);
    }

    /** 清空**全部**按资源登记的落点（页面在每次开箱前调一次，避免上一批的残留）。 */
    clearRewardCatchPoints(): void {
        this.chestView?.clearCatchPoints();
    }

    /**
     * 页面把顶层根节点（`MainRoot`）交进来，由**视图**建特效层并排到最后一个子节点。
     *
     * 页面不许自己搭 UI（`territory-page-split` / `territory-battle-intro` 两条架构守卫
     * 禁止页面出现 `new Node(` / `addComponent(`），所以建节点 / 排兄弟序全在这里。
     * 弹窗由 `PopupManager` 挂在 `MainRoot` 之外，仍盖在图标之上。
     *
     * `null`（页面连 `ArenaRoot` 都找不到）⇒ 不建层，`rewardFxLayer()` 回退页面内覆盖层。
     */
    mountRewardFxLayer(root: Node | null): Node | null {
        return this.rewardFx.mountLayer(root);
    }

    disposeRewardFxLayer(): void {
        this.rewardFx.disposeLayer();
    }

    setRewardFxHost(host: Node | null, transform: UITransform | null = null): void {
        this.rewardFx.setHost(host, transform);
    }

    /** 飞舞图标的宿主：顶层优先，没注入 / 已失效时回退页面内覆盖层（旧行为）。 */
    private rewardFxLayer(): Node {
        return this.rewardFx.layer(() => this.ensureOverlayHost());
    }

    /**
     * 随机格飞行的终点（**世界坐标** → 飞舞图标宿主局部坐标，矩阵换算留在视图）。
     *
     * `null` = 清掉 ⇒ 随机格飞行整段跳过（**纯表现**：喷发、读数、发奖一个都不少）。
     * 与 {@link setRewardCatchWorldPoint} 同一套换算，只是目标从「资源栏某一格」换成
     * 「底栏英雄按钮」—— 两者都在 `MainRoot` 层，页面根在 `Content` 层，只有引擎矩阵说得准。
     */
    setHeroRewardTargetWorld(world: Vec3 | null): void {
        this.rewardFx.setTargetWorld(
            world,
            () => this.rewardFxLayer(),
            (host) => this.resolveHostTransform(host),
        );
    }

    /** 注入「随机格飞行落地」回调（页面据此让英雄按钮播受击抖动，本批只调一次）。 */
    setHeroRewardLandedHandler(handler: (() => void) | null): void {
        this.rewardFx.landedHandler = handler;
    }

    /**
     * 随机格：在原有「格心喷发 + 合成读数」之外，**再补一段**飞向英雄按钮的动画
     * （②）。不建覆盖层表演、不锁输入、不接管奖励结算。
     *
     * @returns `true` = 起播；`false` = 格心 / 终点拿不到 ⇒ 整段跳过，
     * 喷发、读数与发奖完全不受影响（缺图只是空图标，不阻断）。
     */
    playHeroRewardFlight(
        cellId: number,
        entries: readonly ITerritoryHeroFlightEntry[],
    ): boolean {
        return this.rewardFx.playHeroFlight(
            cellId,
            entries,
            () => this.rewardFxLayer(),
            (id, host) => this.cellPointInNode(id, host),
            (host) => this.acquireHeroFlight(host),
        );
    }

    /**
     * 这一批图标从格心飞向角色 icon 的总时长（秒）：按 320px/s 直线距离算单枚时长 + 错峰。
     * 起点 / 终点取不到时回退默认时长（不阻断性能预算计算）。
     */
    heroRewardFlightTotalSeconds(cellId: number, entryCount: number): number {
        const count = territoryHeroFlightCountOf(entryCount);
        const target = this.rewardFx.target;
        if (!target) return territoryHeroFlightTotalSeconds(count);
        const origin = this.cellPointInNode(cellId, this.rewardFxLayer());
        if (!origin) return territoryHeroFlightTotalSeconds(count);
        const seconds = territoryHeroFlightSecondsAtSpeed(territoryHeroFlightDistance(origin, target));
        return territoryHeroFlightTotalSeconds(count, seconds);
    }

    /**
     * 开箱起播后登记**固定格宝箱**那一束改道奖励。
     *
     * 页面只负责「哪个格子 / 哪些奖励」；节点、宿主、坐标换算、起播时刻全在本类：
     * `setHeroRewardTargetWorld` 已把底栏卡牌 icon 换算进顶层宿主，
     * `setFlyStartHook` 会等三档表演走到 `flyStart` 再回调 {@link launchChestHeroFlight}。
     *
     * 空批次 / 非法格子 ⇒ 清空待飞，绝不让上一场的奖励在下一场里冒出来。
     */
    private armChestHeroFlight(cellId: number, entries?: readonly ITerritoryHeroFlightEntry[]): void {
        this.rewardFx.armChestFlight(cellId, entries ?? []);
    }

    /** 到 `flyStart` 那一刻起播：与随机格同一条飞行链路，只差起点取的是「这一帧」的格心。 */
    private launchChestHeroFlight(): void {
        this.rewardFx.launchChestFlight((cellId, entries) => this.playHeroRewardFlight(cellId, entries));
    }

    /**
     * 注入「奖励图标落进资源栏」的回调（页面据此让那一格跳一下 + **那一格**闪光，别的格不动）。
     *
     * 本类只做转发：`resId → 资源栏的哪一格` 是**玩法/版面口径**，归页面。
     */
    setRewardLandedHandler(handler: ((resId: number, amount: number) => void) | null): void {
        this.ensureOverlayHost();
        this.chestView?.setLandedHandler(handler);
    }

    /**
     * 播一次「**银币宝箱**」的独立打开动画。
     *
     * 与 {@link playChestOpen} 是**两条互不相干的路**：那条给卡牌碎片宝箱用
     * （黄铜藤蔓箱 `chest_seq_*` 开盖补帧 + 三档镜头 / 光柱 / 粒子 / 飞图标 + 覆盖层 + 输入锁）；
     * 这条只让地图上那颗 `coinBox` icon 放大 → 缩小 → 消失（0.4s 纯缩放，曲线在
     * `view/TerritorySilverChestOpen`），**不建覆盖层、不锁输入、不推镜头、不接管结算**。
     *
     * 图标能对上的原因：动画直接作用在站点自己的 `Icon` 节点上，那颗节点画的正是
     * `stationRenderOf` 给的 `buildingId = 69020`（`coinBox`）；不需要另找一张图来演开箱。
     *
     * @returns `true` = 起播成功；`false` = 格子不在视口 / 视图已回收 / 这一刻没有宝箱图。
     * **纯表现**：调用方不要据此决定发不发奖（奖励在页面当场结算）。
     */
    playSilverChestOpen(cellId: number): boolean {
        // 玩家已经动手了 ⇒ 引导抖动的"指路"使命结束，立刻收（否则开箱那 0.4s 里
        // 宝箱还在原地跳，和"放大 → 缩小 → 消失"两条曲线抢同一个 `Icon`）。
        this.clearGuideShake();
        return this.stationViews.get(cellId)?.playSilverChestIconPop() === true;
    }

    /**
     * 播一次**开箱表演**（三档由 `territoryChestTierOfRewards` 判，本方法只负责演）。
     *
     * @param heroEntries 这一批里要**改道飞向底栏卡牌**的那几枚（页面已按资源 id 分好）；
     * 传了就在 `flyStart` 那一刻起播飞行，等价于先调 {@link armChestHeroFlight}
     * （两步并一步，省掉页面「先登记、再起播」的时序配合）。
     * @param readout 巡逻宝箱胜利结算的读条数据；缺省 = 不画条（普通固定格宝箱走这条）。
     * @returns `true` = 真的开播了（页面据此决定"奖励弹窗等它播完再弹"）；
     * `false` = 没播（格子不在视口内 / 还没建覆盖层），页面应按原逻辑立刻发奖。
     */
    playChestOpen(
        cellId: number,
        tier: TERRITORY_CHEST_TIER,
        rewards: readonly ITerritoryChestIconEntry[],
        heroEntries?: readonly ITerritoryHeroFlightEntry[],
        onDone?: () => void,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
    ): boolean {
        if (this.isChestPlaying) return false;
        const point = this.cellPointInOverlay(cellId);
        if (!point) return false;
        // 开箱表演本身就在"看这一格"，引导抖动留着只会和推镜 / 图标飞行抢画面。
        this.clearGuideShake();
        this.ensureOverlayHost();
        // 起播**之前**登记待飞：`play()` 内部第一帧就可能走到 `flyStart`（弱档）。
        this.armChestHeroFlight(cellId, heroEntries ?? []);
        // 基准必须在 `play()` **之前**量：`play` 里第一句 `apply(0)` 就会把镜头摆到
        // 「k=1 / focus=0」那一帧 —— 先量，基准才是"没被推过"的地图。
        this.captureChestCamera(point);
        this.chestView?.play(tier, point, rewards, onDone, readout);
        const started = this.chestView?.isPlaying === true;
        // 开演即锁输入（§4）：表演挂在**页面坐标**上，而地图是 ScrollView content，
        // 播放期间拖动一次地图，宝箱就会和地块错位（实机 screenshot-3）。
        if (started) {
            this.syncInputLock();
            // 摘掉地图上那只（见 `chestPlayingCell`：不摘会在收尾淡出时透出来）。
            this.chestPlayingCell = cellId;
        } else {
            // 起播失败（格子挪出视口 / 覆盖层没建）⇒ 待飞奖励一并作废，
            // 否则下一场开箱会在 `flyStart` 冒出上一场的图标。
            this.chestHeroFlight = null;
        }
        return started;
    }

    /** 开箱表演是否在播（页面据此避免同时弹奖励窗）。 */
    get isChestPlaying(): boolean {
        return this.chestView?.isPlaying === true;
    }

    /**
     * 点名让救援格的主角「从宝箱里跳出来」（`0 → 1.15 → 1`，0.46s）。
     *
     * 由页面在**开箱交棒**那一拍调（那时箱盖刚开、奖励还没弹窗），播完走
     * {@link setRescueHeroPopSettledHandler} 回调去接「感谢你的解救」那句旁支引导。
     *
     * 主角还没建出来（片区这一帧刚通过）⇒ 记进队列，`render` 见到节点再起播 ——
     * 页面不需要知道"这一拍有没有渲染过"。
     *
     * @returns `false` = 格号非法（表现层的失败不影响奖励发放）。
     */
    playRescueHeroPop(cellId: number): boolean {
        const id = Number(cellId);
        if (!Number.isFinite(id) || id <= 0) return false;
        const view = this.rescueHeroView;
        if (view?.hasVisual(id)) return view.playPop(id);
        this.rescueHeroPops.add(id);
        return true;
    }

    /** 注册「跳出箱」播完回调（参数是格号）；传 `null` 摘掉。 */
    setRescueHeroPopSettledHandler(handler: ((cellId: number) => void) | null): void {
        this.rescueHeroPopSettled = handler;
        this.rescueHeroView?.setPopSettledHandler(handler);
    }

    private createRescueHeroView(): TerritoryChestRescueHeroView {
        const view = new TerritoryChestRescueHeroView(this.stationIconLayer);
        view.setPopSettledHandler(this.rescueHeroPopSettled);
        return view;
    }

    /**
     * 267 格女主笼子：女主站在 267 时把铁笼压在她头上（图心对齐格心，略抬高）。
     *
     * 层级：`StationIconLayer` 内的角色模型每次 `sync` 都会把自己挪到末尾，
     * 所以本方法必须在全部角色视图之后调用，并把笼子节点也挪回末尾。
     */
    private syncRescueCage(input: ITerritoryMapRenderInput): void {
        const frame = input.art.rescueCageFrame ?? null;
        const cellId = TERRITORY_RESCUE_CAGE_CELL_ID;
        const point = frame ? input.layout.points.get(cellId) : undefined;
        if (!frame || !point || !this.hasRescueHeroOnCell(input, cellId)) {
            this.hideRescueCage();
            return;
        }
        const node = this.ensureRescueCageNode();
        const sprite = this.rescueCageSprite;
        if (!node || !sprite) return;
        if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        // 格心（2.5D 台面中心）是 `cellCenter` = 格根 + HEX_GRID_CONTENT_LIFT，女主模型也站在这条线上。
        node.setPosition(point.x, point.y + HEX_GRID_CONTENT_LIFT + TERRITORY_RESCUE_CAGE_LIFT, 0);
        if (!node.active) node.active = true;
        node.setSiblingIndex(this.stationIconLayer.children.length - 1);
    }

    /** 这一拍是否有女主站在指定格（预告卡牌形象或救援主角）。 */
    private hasRescueHeroOnCell(input: ITerritoryMapRenderInput, cellId: number): boolean {
        const bonus = input.bonusCards;
        if (bonus) {
            for (let i = 0; i < bonus.length; i += 1) {
                if (bonus[i].cellId === cellId) return true;
            }
        }
        const heroes = input.rescueHeroes;
        if (heroes) {
            for (let i = 0; i < heroes.length; i += 1) {
                if (heroes[i].cellId === cellId) return true;
            }
        }
        return false;
    }

    private ensureRescueCageNode(): Node | null {
        if (this.rescueCageNode?.isValid) return this.rescueCageNode;
        const parent = this.stationIconLayer;
        if (!parent?.isValid) return null;
        const node = new Node(TERRITORY_RESCUE_CAGE_NODE);
        node.layer = parent.layer;
        node.setParent(parent);
        const cageSize = TERRITORY_RESCUE_CAGE_SIZE * TERRITORY_RESCUE_CAGE_SCALE;
        node.addComponent(UITransform).setContentSize(cageSize, cageSize);
        const sprite = node.addComponent(Sprite);
        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        this.rescueCageNode = node;
        this.rescueCageSprite = sprite;
        return node;
    }

    private hideRescueCage(): void {
        const node = this.rescueCageNode;
        if (node?.isValid && node.active) node.active = false;
    }

    private clearRescueCage(): void {
        const node = this.rescueCageNode;
        if (node?.isValid) node.destroy();
        this.rescueCageNode = null;
        this.rescueCageSprite = null;
    }

    /** 笼子可见顶（相对 `layout.points.y` 口径）：气泡要躲到笼顶上方；没显示 ⇒ null。 */
    private rescueCageTopFor(cellId: number): number | null {
        if (cellId !== TERRITORY_RESCUE_CAGE_CELL_ID) return null;
        const node = this.rescueCageNode;
        if (!node?.isValid || !node.active) return null;
        return HEX_GRID_CONTENT_LIFT + TERRITORY_RESCUE_CAGE_LIFT + (TERRITORY_RESCUE_CAGE_SIZE * TERRITORY_RESCUE_CAGE_SCALE) / 2;
    }

    /**
     * 女主角走前闸（用户 2026-12-17）：「先播放地块生成动效，动效结束，女主角再移动」。
     *
     * 目的地格（新通过的关卡承载格）上还压着生成 / 换色动效 ⇒ 返回 `false`，她原地待机；
     * 动效收尾后 `step` 下一拍放行，起播 `move` 走过去。
     */
    private canRescueHeroStartMove(cellId: number): boolean {
        const node = this.hexNodes.get(cellId);
        if (node && (this.hexSpawn.isPlaying(node) || this.hexRecolor.isPlaying(node))) return false;
        // 整批新地块生成（含通过关卡后新露出的那批）也要等播完：她在旧格原地待机。
        return this.hexSpawnRemainingSeconds() <= 0;
    }

    /**
     * 切去其他主城页签（保活挂起）时收掉正在播的开箱 / 推镜镜头。
     *
     * 挂起后整页节点 `active = false`，`update` 停跑 ⇒ `cameraRig` 不会自己还原；节点恢复后
     * 镜头仍停在放大 / 平移的半路姿态，与页面按挂起状态算出来的滚动偏移打架（切回领地镜头
     * 严重偏移）。与换章同一处置：直接 `stopChestPlay()` 归位 `MapLayer` 并放开输入锁。
     */
    stopChestPerformances(): void {
        if (this.isChestPlaying || this.chestCameraActive) this.stopChestPlay();
    }

    /** 在地图仍可用时结束表演，归位镜头并重新计算输入锁。 */
    private stopChestPlay(): void {
        this.chestView?.stop();
        // 表演被打断（换章 / 页面销毁）⇒ 待起飞的改道奖励也作废，别带进下一场。
        this.chestHeroFlight = null;
        // 过场与开箱共用同一套镜头基准：不先清掉，`restoreChestCamera` 之后它还会继续写位置。
        this.battleApproach = null;
        // 还原地图**必须**在解锁滚动之前：`stop()` 以 `(1, 0)` 触发钩子只是"数值上回到原位"，
        // 真正把 position / scale 写回基准的是这一句；带着放大 + 平移过的 content 去开 `ScrollView`，
        // 之后的拖拽边界会按错的尺寸算（见 §3.1.1）。
        this.restoreChestCamera();
        this.syncInputLock();
        // 地图上那只宝箱要还回来：被打断时进度没变，格子还是"可领取"。
        this.chestPlayingCell = null;
    }

    /**
     * 「首次解锁关卡 ⇒ 自动进战斗」的**镜头推进**过场。
     *
     * 只做镜头那一半：曲线在 `view/TerritoryBattleApproach`（纯函数、可单测），
     * 目标格与开箱一样从 `cellPointInOverlay` 拿，基准同样走 `captureChestCamera`。
     * 提示条「遭遇敌人，即将开始战斗」归页面 —— 它才知道 toast 是谁。
     *
     * @returns `true` = 真的在推（页面据此把跳转推迟一个 `TERRITORY_BATTLE_APPROACH_SECONDS`）；
     * `false` = 播不了（格子不在视口 / 拿不到覆盖层），页面应**立刻**跳转，别白等 1.2s。
     */
    playBattleApproach(cellId: number): boolean {
        // 开箱还在演 / 已经在推：不叠第二套镜头（两套同时写 scale 会互相打架）。
        if (this.battleApproach || this.chestView?.isPlaying) return false;
        const point = this.cellPointInOverlay(cellId);
        if (!point) return false;
        this.ensureOverlayHost();
        // 基准要在第一帧写位置**之前**量，否则量到的就是"已经被推过"的地图。
        this.captureChestCamera(point);
        if (!this.chestCameraActive) return false;
        this.battleApproach = { elapsed: 0, origin: point };
        // 推镜期间锁输入：地图是 ScrollView content，推着的时候被拖一下，格心与屏幕就对不上了
        // （与开箱同一条理由，见 §3.4）。
        this.syncInputLock();
        this.applyChestCamera(1, 0, point);
        return true;
    }

    /** 过场是否在播（页面/测试可读）。 */
    get isBattleApproachPlaying(): boolean {
        return this.battleApproach !== null;
    }

    /** 推进过场；播完只置空状态，还原与解锁交给 `update` 里那条唯一的 `cameraBusy` 收尾。 */
    private stepBattleApproach(dt: number): void {
        const approach = this.battleApproach;
        if (!approach) return;
        approach.elapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        const fx = territoryBattleApproachFx(approach.elapsed);
        this.applyChestCamera(fx.scale, fx.focus, approach.origin);
        if (fx.done) this.battleApproach = null;
    }

    // ============================================================
    // 「预告首领关」过场
    // ============================================================

    /** 过场是否在演（页面 / 用例可读）。 */
    get isPreviewCinemaPlaying(): boolean {
        return this.previewCinema !== null;
    }

    /**
     * 起演判定（每帧渲染调用；**幂等** —— 已经在演就直接返回）。
     *
     * 起演条件四条，缺一不可：
     * ① 这一帧**新披露**了格子（`previewCells` 相对上一轮有增量）；
     * ② 新披露的格子里有**首领**关（披露序列里只有首领走这段预告，第 1 关是开局恒披露）；
     * ③ 这一帧有「胜利通过」的格子 —— 也就是**刚打完一关**，这正是「通过第 1 关」那一刻；
     * ④ 不是进页面 / 换章的首帧（`spawnBootstrapped` 为真），免得重进页面就重播一遍。
     *
     * 满足则：压住这一批格 → 量镜头基准 → 等第 1 关那批胜利地块长完（`wait`）→ 推镜。
     */
    private armPreviewCinema(input: ITerritoryMapRenderInput): void {
        const preview = input.previewCells ?? [];
        const added: number[] = [];
        for (let i = 0; i < preview.length; i += 1) {
            const cellId = preview[i];
            if (!this.previewSeen.has(cellId)) added.push(cellId);
        }
        this.previewSeen = new Set(preview);
        if (this.previewCinema) return;
        if (added.length === 0) return;
        if (input.isInitialCellSync || input.victoryClaimCells.length === 0) return;
        if (!this.spawnBootstrapped) return;
        let hasBoss = false;
        for (let i = 0; i < added.length; i += 1) {
            if (input.stageByCell.get(added[i])?.isBoss === true) {
                hasBoss = true;
                break;
            }
        }
        if (!hasBoss) return;
        const anchor = this.previewCinemaAnchor(input, added);
        if (anchor === null) return;
        const point = this.cellPointInOverlay(anchor);
        if (!point) return;
        this.ensureOverlayHost();
        this.captureChestCamera(point);
        if (!this.chestCameraActive) return;
        this.previewCinema = {
            // 需求「通过第 1 关的地块动画结束」⇒ 等这一批胜利格按胜利档长完再推镜。
            state: territoryPreviewCinema(territoryHexSpawnBatchSeconds(
                input.victoryClaimCells.length, TERRITORY_HEX_SPAWN_VICTORY_TIMING)),
            cells: added.slice(),
            anchor: point,
        };
        this.previewCinemaHold = new Set(added);
        this.syncInputLock();
        this.applyChestCamera(1, 0, point);
    }

    /** 镜头对着哪一格：优先「配了建筑」的那格（虚影画在它身上，镜头也该对着它）。 */
    private previewCinemaAnchor(input: ITerritoryMapRenderInput, cells: readonly number[]): number | null {
        for (const site of input.map.sites) {
            if (site.buildingId && cells.includes(site.cellId)) return site.cellId;
        }
        return cells.length > 0 ? cells[0] : null;
    }

    /**
     * 压住这一批格：`revealedCells` 与 `previewCells` 一起剔掉。
     *
     * · 剔 `revealedCells` ⇒ 格子不画、云不散（云按 `revealed` 判"该不该让开"）；
     * · 剔 `previewCells` ⇒ 虚影不建（否则一圈 35% 建筑浮在云上）。
     */
    private holdPreviewCinemaCells(input: ITerritoryMapRenderInput): ITerritoryMapRenderInput {
        const hold = this.previewCinemaHold;
        return {
            ...input,
            revealedCells: input.revealedCells.filter((cellId) => !hold.has(cellId)),
            previewCells: (input.previewCells ?? []).filter((cellId) => !hold.has(cellId)),
        };
    }

    /**
     * 推进过场：每帧写一次镜头；`reveal` 段一到就**放开压住格并重渲染一次**。
     *
     * 重渲染是整段的开关：云散（`clouds.sync` 见到 revealed ⇒ 播消散）、地块生成
     * （`syncHexSpawn` 见到新格 ⇒ 播生成）、虚影（`syncGhosts` 新建 ⇒ 淡入）、
     * 锁（`applyHexLock` 新显示 ⇒ 弹跳）**全都在同一次渲染里同时起手** —— 这就是需求里
     * 「云层消失动画、地块生成动画、建筑虚影和锁同时生成动画」。
     */
    private stepPreviewCinema(dt: number): void {
        const cinema = this.previewCinema;
        if (!cinema) return;
        const step = stepTerritoryPreviewCinema(cinema.state, dt);
        cinema.state = step.state;
        this.applyChestCamera(1, step.focus, cinema.anchor);
        if (step.revealed && this.previewCinemaHold.size > 0) {
            this.previewCinemaHold.clear();
            this.previewCinemaRevealPending = true;
            this.rerenderForPreviewCinema();
        }
        if (step.done) {
            // 收尾交给 `update` 里那条唯一的 `cameraBusy` 路径：还原镜头 + 放开输入。
            this.previewCinema = null;
            this.previewCinemaHold.clear();
        }
    }

    /** 放开压住格之后立刻重渲染一帧（用上一帧的入参快照；带重入闸）。 */
    private rerenderForPreviewCinema(): void {
        const input = this.lastRenderInput;
        if (!input || this.cinemaRerendering) return;
        this.cinemaRerendering = true;
        try {
            this.renderMap(input);
        } finally {
            this.cinemaRerendering = false;
            // 只在这一帧生效：生成动画的"新节点"判据就是它。
            this.previewCinemaRevealPending = false;
        }
    }

    /** 作废过场（换章 / 重建格子时调）：被压住的格、镜头基准、已看快照全清。 */
    private cancelPreviewCinema(): void {
        this.previewCinema = null;
        this.previewCinemaHold.clear();
        this.previewSeen.clear();
        this.previewCinemaRevealPending = false;
        this.ghostFadeIn.clear();
        this.lockPops.clear();
        this.lockShakes.clear();
        // 「未解锁 → 可激活」的过渡同样作废：换章后 `hexLocks` / `stationViews` 都要重建，
        // 留着的秒表会去写一批已经销毁或复用给别格的节点。
        // 但价格系数必须先掰回 1：直接 `clear()` 会把这一格停在中途倍率（比如 0.4）上，
        // 而秒表已经没了 —— 再也没有人把它推回 1，表现为「价格一直小一号」。
        // 锁那颗节点不碰：它马上要被 `applyHexLock` 重建，这里写它等于写一批将死的节点。
        for (const cellId of this.unlockTransitions.keys()) {
            this.stationViews.get(cellId)?.setConditionSpawnScale(1);
        }
        this.unlockTransitions.clear();
        this.lockVanishedCells.clear();
    }

    /** 锁标生成弹跳：0.55 → 1.12 → 1（0.2s），只写那几颗刚出现的锁。 */
    private stepLockPops(dt: number): void {
        if (this.lockPops.size === 0) return;
        const total = TERRITORY_GHOST_FADE_SECONDS;
        for (const [cellId, elapsed] of this.lockPops) {
            const next = elapsed + (Number.isFinite(dt) && dt > 0 ? dt : 0);
            const node = this.hexLocks.get(cellId)?.node;
            // 节点被回收（换章 / 淘汰）⇒ 这条弹跳没有意义了，直接丢掉。
            if (!node || !node.isValid) {
                this.lockPops.delete(cellId);
                continue;
            }
            if (next >= total) {
                this.lockPops.delete(cellId);
                node.setScale(1, 1, 1);
                continue;
            }
            this.lockPops.set(cellId, next);
            const t = next / total;
            // 前 72% 长到 1.12，后 28% 收回来（与「建筑生成抖一下」同一条观感）。
            const scale = t < 0.72
                ? 0.55 + (1.12 - 0.55) * (t / 0.72)
                : 1.12 - 0.12 * ((t - 0.72) / 0.28);
            node.setScale(scale, scale, 1);
        }
    }

    /**
     * 锁标「放大缩小摇晃」的秒表（每帧）。
     *
     * 只写**那一颗**锁的 `scale`（曲线在 `model/TerritoryLockShake`，末帧正好回到 1）；
     * 摇完删表，`applyHexLock` 的自愈那句就不用再为它让位。
     */
    private stepLockShakes(dt: number): void {
        if (this.lockShakes.size === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const [cellId, elapsed] of this.lockShakes) {
            const next = elapsed + step;
            const node = this.hexLocks.get(cellId)?.node;
            if (!node || !node.isValid) {
                this.lockShakes.delete(cellId);
                continue;
            }
            if (next >= TERRITORY_LOCK_SHAKE_SECONDS) {
                this.lockShakes.delete(cellId);
                node.setScale(1, 1, 1);
                continue;
            }
            this.lockShakes.set(cellId, next);
            const scale = territoryLockShakeScale(next);
            node.setScale(scale, scale, 1);
        }
    }

    // ============================================================
    // 「未解锁 → 可激活」的 1s 过渡
    // ============================================================
    /**
     * 起播一格的过渡：锁 `1 → 1.2 → 0`、价格 `0 → 1.15 → 1`，两段都是 1s、同时起手。
     *
     * 判据三条缺一不可（都由调用方 `syncStations` 在同一帧内给齐）：
     * ① 这一帧 `applyHexLock` 刚把锁摘掉（{@link lockVanishedCells}）；
     * ② 价格**真的出现了**（`isCondition`）—— 没有价可长就别演（例如这格已被别的途径解锁）；
     * ③ 站点视图已经存在 —— 价格那两颗节点长在它身上。
     *
     * 同一格已经在播就不重入（`set` 会把它拍回 0，表现为"卡在开头反复放大"）。
     */
    private startUnlockTransitionIfNeeded(cellId: number, priceVisible: boolean): void {
        if (!this.lockVanishedCells.delete(cellId)) return;
        if (!priceVisible) return;
        if (!this.stationViews.has(cellId)) return;
        // 过场里那一下「锁刚长出来」的弹跳还在跑 ⇒ 让位：两套曲线写的是同一颗节点的 `scale`。
        this.lockPops.delete(cellId);
        this.unlockTransitions.set(cellId, 0);
        this.applyUnlockTransitionFrame(cellId, 0);
    }

    /** 推进所有在播的过渡；没有在播的格子时开销只是一次长度判断。 */
    private stepUnlockTransitions(dt: number): void {
        if (this.unlockTransitions.size === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const [cellId, elapsed] of this.unlockTransitions) {
            const next = elapsed + step;
            if (next >= TERRITORY_UNLOCK_TRANSITION_SECONDS) {
                // 收工：锁缩到 0 并关节点，价格落回 1 并**留在** 1（别把过冲带进稳态）。
                this.unlockTransitions.delete(cellId);
                this.applyUnlockTransitionFrame(cellId, TERRITORY_UNLOCK_TRANSITION_SECONDS);
                continue;
            }
            this.unlockTransitions.set(cellId, next);
            this.applyUnlockTransitionFrame(cellId, next);
        }
    }

    /**
     * 写一格过渡的当前帧：锁那颗 `Sprite` 的缩放 + 站点的价格生成系数。
     *
     * 锁节点在锁消失时已被 `applyHexLock` 关掉，这里要**重新点亮**再缩 ——
     * 否则用户看到的还是"一下子就没了"，锁那半段完全白做。
     * 收尾帧（`elapsed ≥ 1s` ⇒ 曲线给 0）必须**先复位成 1 再关节点**：留一个
     * `scale = 0` 的隐藏节点，下一把锁（同一格）会以 0 尺寸长出来、肉眼等于"丢了"。
     */
    private applyUnlockTransitionFrame(cellId: number, elapsed: number): void {
        const lockScale = territoryUnlockLockScale(elapsed);
        const sprite = this.hexLocks.get(cellId);
        if (sprite && sprite.node.isValid) {
            if (lockScale > 0) {
                sprite.node.active = true;
                sprite.node.setScale(lockScale, lockScale, 1);
            } else {
                sprite.node.setScale(1, 1, 1);
                sprite.node.active = false;
            }
        }
        this.stationViews.get(cellId)?.setConditionSpawnScale(territoryUnlockPriceScale(elapsed));
    }

    // ============================================================
    // 「进战斗 / 匹配」整页过场：地图那半（地块缩小 + 变透明 + 云盖层）
    // ============================================================

    /** 准备并构建整屏云盖层（整页过场与切章转场共用全局单一转场层），缺失云帧或全局转场层时清空并返回 null。 */
    private ensureBattleCoverReady(): TerritoryBattleCover | null {
        if (!this.battleCover) {
            this.battleCover = new TerritoryBattleCover(this.battleCloudFrames);
        } else {
            this.battleCover.setFrames(this.battleCloudFrames);
        }
        const size = this.readCoverSize();
        if (!this.battleCover.build(size.width, size.height) || this.battleCover.count <= 0) {
            this.battleCover.clear();
            return null;
        }
        return this.battleCover;
    }

    /** 起演整页过场的地图收缩/淡出与云盖层，无法起演时返回 false（不锁输入、不置标记）。 */
    beginBattleIntro(): boolean {
        if (this.battleIntroActive) return true;
        if (this.chapterSwitchCoverOwned || this.chapterSwitchActive) return false;
        this.ensureOverlayHost();
        const center = this.mapCenterInOverlay();
        if (!center) return false;
        if (!this.chestCameraActive) this.captureChestCamera(center);
        if (!this.chestCameraActive) return false;
        if (!this.ensureBattleCoverReady()) {
            this.restoreChestCamera();
            return false;
        }
        this.battleApproach = null;
        this.battleIntroOrigin = center;
        this.battleIntroActive = true;
        this.syncInputLock();
        applyUiOpacity(this.battleIntroOpacity, 1);
        return true;
    }

    /** 写入单帧整页过场的镜头倍率、地图透明度与云盖层姿态。 */
    applyBattleIntro(fx: ITerritoryBattleIntroFx | null): void {
        if (!this.battleIntroActive || !fx) return;
        this.applyChestCamera(fx.cellScale, 0, this.battleIntroOrigin ?? undefined);
        applyUiOpacity(this.battleIntroOpacity, fx.cellOpacity);
        this.battleCover?.apply(fx.coverSpread, fx.coverOpacity, fx.coverRelease);
    }

    /** 推进过场云盖层的待机帧循环。 */
    stepBattleIntroCover(dt: number): void {
        if (!this.battleIntroActive) return;
        this.battleCover?.step(dt);
    }

    get battleIntroCoverStep(): number {
        const step = this.battleCover?.frameStep ?? -1;
        return step > 0 ? step : 0;
    }

    get battleIntroCoverSize(): { readonly width: number; readonly height: number } {
        return this.battleCover?.size ?? { width: 0, height: 0 };
    }

    /** 过场收工：复原 `MapLayer`、藏起云盖层，先归位镜头再解锁输入（幂等）。 */
    endBattleIntro(): void {
        if (!this.battleIntroActive) return;
        this.battleIntroActive = false;
        this.battleCover?.clear();
        applyUiOpacity(this.battleIntroOpacity, 1);
        this.battleIntroOrigin = null;
        this.restoreChestCamera();
        this.syncInputLock();
    }

    get isBattleIntroPlaying(): boolean {
        return this.battleIntroActive;
    }

    private captureChestCamera(origin: Vec3): void {
        this.scrollStop?.();
        this.cameraRig.capture(this.node, this.overlayTransform, origin);
    }

    private applyChestCamera(scale: number, focus: number, origin?: Vec3): void {
        this.cameraRig.apply(this.node, scale, focus, origin);
    }

    private restoreChestCamera(): void {
        this.cameraRig.restore(this.node);
        const deferred = this.deferredPaddingOffset;
        this.deferredPaddingOffset = null;
        if (deferred && this.lastRenderInput?.layout && this.scrollOffset
            && this.viewportWidth > 0 && this.viewportHeight > 0) {
            const offset = this.clampOffsetToExplored(territoryMapOffsetForPaddingChange({
                layout: this.lastRenderInput.layout,
                viewport: { width: this.viewportWidth, height: this.viewportHeight },
                offset: deferred.offset,
                fromPaddingBottom: deferred.fromBottom,
                fromPaddingTop: deferred.fromTop,
                toPaddingBottom: this.contentPaddingBottom,
                toPaddingTop: this.contentPaddingTop,
                zoom: this.mapZoom,
            }));
            this.scrollOffset(offset);
        }
        this.cameraRestored?.();
    }

    /**
     * 表演期间的输入锁（§4）。
     *
     * 两层一起关：
     * 1. **站点点击**：{@link onStationClick} 开头直接吞掉（避免连点再发一次解锁/领取请求）；
     * 2. **地图拖动**：通过 {@link scrollLock} 交给页面关 `ScrollView`（视图自己不认识滚动容器）。
     *
     * 用「标志位 + 一个回调」而不是 `node.active` 之类：锁只影响输入，地图与 UI 必须照常渲染。
     */
    private syncInputLock(): void {
        const locked = this.cameraBusyLocked || this.preludeLocked || this.chapterSwitchActive;
        if (this.inputLocked === locked) return;
        this.inputLocked = locked;
        this.scrollLock?.(locked);
    }

    /** 是否处于动画输入锁（页面/测试可读）。 */
    get isInputLocked(): boolean {
        return this.inputLocked;
    }

    /**
     * 「首次解锁直开」**前奏**期间的输入锁（地块生成 → 推镜，两条都不属于开箱那套 `cameraBusy`）。
     *
     * `update` 的收尾是「没有镜头动画在播就解锁」，前奏的地块生成阶段
     * 完全没有镜头动画 ⇒ 只靠 `setInputLocked(true)` 会被下一帧解掉，玩家能在过场盖上来之前
     * 再点一格、再发一条开战请求。这把锁让那段空窗也算"在演"。
     */
    setPreludeLock(locked: boolean): void {
        this.preludeLocked = locked === true;
        this.syncInputLock();
    }

    // ============================================================
    // 章节切换转场「镜头快速上移，把新章节居中」
    // ============================================================

    /**
     * 切章转场期间的输入锁（页面驱动）。
     *
     * 那把是「首次解锁直开」的语义，
     * 两者可能各自独立地开合；共用会让"前奏结束"顺手解掉转场的锁。
     *
     * 与 `update` 收尾的关系：`update` 是「没有镜头动画在播就解锁」，而转场期间
     * `cameraBusyLocked` 可能为假（云盖层不写 `MapLayer`）⇒ 必须在收尾判定里也认这把锁，
     * 否则玩家能在云还盖着的时候拖动地图。
     */
    setChapterSwitchActive(active: boolean): void {
        this.chapterSwitchActive = active === true;
        this.syncInputLock();
    }

    /**
     * 把整张地图沿 y 抬 `offset`（px，正数 = 往上；0 = 归位）。
     *
     * 表现「镜头快速上移」：世界往下走 = 镜头上移，新章从上方落进来。
     * 只写 `MapLayer` 的 position（与开箱 / 散场 / 推镜**同一个节点**），所以：
     * · 有别的镜头在演（`chestCameraActive`）时直接让位，绝不与它抢同一个位置；
     * · 基点在**第一次调用时**量一次，之后 `offset = 0` 就精确回到原位。
     *
     * 基点会随换章重测，别把它当常量：`MapLayer` 是 ScrollView 的 content，
     * 换章时 `syncGrid` → `resetChapterSwitchOffset()` 把基点清空，紧接着
     * `scrollToCell` 会把 content 滚到新章的起始格。揭幕段的第一帧再量一次，
     * 拿到的才是**新章**的真实位置 —— 不重测就会把地图拽回旧章的滚动位置。
     */
    setChapterSwitchOffset(offset: number): void {
        if (!this.node?.isValid || this.chestCameraActive) return;
        if (this.chapterSwitchRestY === null) this.chapterSwitchRestY = this.node.position.y;
        this.chapterSwitchOffsetY = Number.isFinite(offset) ? offset : 0;
        const position = this.node.position;
        this.node.setPosition(position.x, this.chapterSwitchRestY + this.chapterSwitchOffsetY, position.z);
    }

    /** 转场收工 / 被打断：把 `MapLayer` 放回原位（幂等，重复调不会把地图推走）。 */
    resetChapterSwitchOffset(): void {
        this.chapterSwitchOffsetY = 0;
        const rest = this.chapterSwitchRestY;
        this.chapterSwitchRestY = null;
        if (rest === null || !this.node?.isValid || this.chestCameraActive) return;
        const position = this.node.position;
        this.node.setPosition(position.x, rest, position.z);
    }

    /**
     * 切章转场**起手**：把云盖层建出来并盖满，但**不动**地图（不缩、不淡）。
     *
     * 与 {@link beginBattleIntro} 的区别只有这一点：那条是"进战斗"的过场，要顺手把地块
     * 缩小变透明；换章不需要 —— 旧图马上就要被整张换掉，缩它没有意义，而且会与
     * `syncGrid` 的归位抢同一套 scale。
     *
     * @returns `false` = 云美术没加载上 / 拿不到覆盖层 ⇒ **演不了**。
     * 调用方必须直接换章：宁可没有转场，也不要让一片空底色顶在屏幕上。
     */
    beginChapterSwitch(): boolean {
        if (this.chapterSwitchCoverOwned) return true;
        if (this.battleIntroActive || this.battleApproach !== null) return false;
        if (!this.ensureBattleCoverReady()) return false;
        this.chapterSwitchCoverOwned = true;
        this.setChapterSwitchActive(true);
        return true;
    }

    /** 写一帧切章转场的云（合拢与揭幕共用这一层，位置 / 淡出由页面按曲线喂进来）。 */
    applyChapterSwitchCover(spread: number, opacity: number, release: number = 0): void {
        if (!this.chapterSwitchCoverOwned) return;
        this.battleCover?.apply(spread, opacity, release);
    }

    /** 推进转场云的**待机循环**（只换帧、不动位置）：等新章加载那几秒画面不至于冻住。 */
    stepChapterSwitchCover(dt: number): void {
        if (!this.chapterSwitchCoverOwned) return;
        this.battleCover?.step(dt);
    }

    /** 转场收工：藏云、放回地图位置、解锁输入（幂等；加载失败 / 中途打断也走它）。 */
    endChapterSwitch(): void {
        this.chapterSwitchCoverOwned = false;
        this.battleCover?.clear();
        this.resetChapterSwitchOffset();
        this.setChapterSwitchActive(false);
    }

    /**
     * 新地块生成动画还要播多久（秒）；`0` = 没在播。
     *
     * 页面用它排「① 关卡地块生成 → ② 镜头推进 → ③ 云层过场」的第一段
     * （见 `MainTerritoryMap.stepBattlePrelude`）。
     */
    hexSpawnRemainingSeconds(): number {
        return this.hexSpawn.remainingSeconds();
    }

    /** 点击反馈：压一下被点的地块 + 绿色光圈 + 蓝色圆环（规格 §1）。 */
    playTapFeedback(cellId: number): void {
        const point = this.cellPointInOverlay(cellId);
        if (!point) return;
        this.tapFeedback?.play(point, this.hexNodes.get(cellId) ?? null);
    }

    /**
     * 注入 `shaders/hex-flip` 的 effect（页面在资源就绪后调一次）。
     * 取不到就整条翻格表现静默关闭 —— 地图照常渲染，只是点开随机格不播翻转。
     */
    setFlipEffect(effect: EffectAsset | null): void {
        this.hexFlip.setEffect(effect);
    }

    /**
     * 注入「未解锁云」的四套图（页面在资源就绪后调一次）。
     *
     * 云体和影子是**两张独立图**（美术层离线拆的，不是运行时切 rect —— 三版就是那么翻车的），
     * 具体字段见 `ITerritoryCloudFrames`。
     *
     * 全为空 ⇒ 整条表现关闭，地图照常渲染（只是没有云）。与领地其它美术同一降级口径。
     */
    setCloudFrames(frames: ITerritoryCloudFrames): void {
        this.clouds.setFrames(frames);
    }

    /**
     * 注入云海 effect（`shaders/territory-cloud-sea`，页面在资源就绪后调一次）。
     *
     * 缺它 ⇒ 整片云海不画（地块、建筑、UI 全部正常）——与领地其它美术同一降级口径。
     */
    setCloudEffect(effect: EffectAsset | null): void {
        this.clouds.setCloudEffect(effect);
    }

    /**
     * 注入过场云盖层的**待机五帧**（`cloud_idle_0..4`，页面在资源就绪后调一次）。
     *
     * 空数组 ⇒ 过场演不了（`beginBattleIntro` 返回 `false`，调用方退回推镜过场 / 直接跳转）：
     * 没有贴图的精灵画出来是透明的，"盖住地块"就不存在了。
     *
     * 已经建过层 ⇒ 直接把帧补写进去，不用等下一次过场（资源晚到也能救回来）。
     */
    setBattleCloudFrames(frames: readonly SpriteFrame[]): void {
        const validFrames: SpriteFrame[] = [];
        if (Array.isArray(frames)) {
            for (let i = 0; i < frames.length; i += 1) {
                if (frames[i]) validFrames.push(frames[i]);
            }
        }
        this.battleCloudFrames = validFrames;
        this.battleCover?.setFrames(this.battleCloudFrames);
    }

    /**
     * 镜头「在演」的总开关：开箱 / 散场 / 战斗过场 / 推镜。
     *
     * 四条时间轴写的是**同一个** `MapLayer` 的 scale / position，所以只留一个判定：
     * 谁还在播都不许还原镜头、也不许自动放开输入锁。
     */
    private get cameraBusyLocked(): boolean {
        return this.chestView?.isPlaying === true || this.clouds.dollyActive
            || this.battleIntroActive
            || this.battleApproach !== null
            || this.previewCinema !== null;
    }

    /**
     * 每帧推进翻格表现 + 补上「翻完才出现」的建筑；没有在播的格子时开销只是一次长度判断。
     *
     * 顺序不能换（判据钉的就是 `update` 第一句必须是 `hexFlip.step`）：
     * · 先 `step` ⇒ 本帧刚好播完的那一格，`isPlaying` 已经变成 false，
     * {@link resolveBuildingReveal} 同一帧就能补建筑（不会多等一帧）；
     * · 再补建筑 ⇒ 建筑与抖动的起点都落在「格子已经翻过来」之后。
     */
    update(dt: number): void {
        this.hexFlip.step(dt);
        // 页面级地形底图排在**第二句**：它要在滚动 / 推镜的每一帧都跟住 `MapBackground`，
        // 少跟一帧，视口底边那条带就会露出错位的半张地面。只写一层的世界变换，没有分配。
        // 之所以不放到第一句：`hexFlip.step` 的位置被既有守卫钉着（翻格起播的帧序判据），
        // 挤它一下就会让「同一帧里谁先写缩放」的断言失效。
        this.stepPageBackground();
        if (this.monsterPatrolView?.hasVisuals) {
            this.monsterPatrolView.step(Date.now());
        }
        // 「救救我！」气泡的间歇抖动（晃 0.3s + 停 3s）：静止段视图自己不写节点。
        if (this.rescueBubbleView?.hasVisuals) this.rescueBubbleView.step(dt);
        // 条件气泡的两段动效（第 186d 批）：解锁格飞来的地块小图标 → 落地后数字滚动。
        // 没有在飞的一枚、也没有在滚的数字时 `hasAnimations` 恒假，普通帧零开销。
        if (this.conditionBubbleView?.hasAnimations) this.conditionBubbleView.step(dt);
        // 两颗气泡的交替（巡逻宝箱 1-1）：只累加时钟 + 切 `active`，节点不重建、不分配。
        if (this.bubbleAlternates && dt > 0) {
            this.bubbleClock = (this.bubbleClock || 0) + dt;
            this.applyBubbleAlternation();
        }
        // 救援主角「从宝箱里跳出来」：只在那 0.46s 里写 scale，播完自己按回基准。
        if (this.rescueHeroView?.hasVisuals) this.rescueHeroView.step(dt);
        // 预告格卡牌形象（332 / 249）：与救援主角同一套「呼吸 10s ↔ 攻击 1 次」交替节奏，
        // 没有这一句就永远停在骨架自转的待机循环里。
        if (this.bonusCardView?.hasVisuals) this.bonusCardView.step(dt);
        // 起始格装饰模型（367 篮球少年）：`idleOnly` 只推进待机循环，不会切攻击段。
        if (this.startModelView?.hasVisuals) this.startModelView.step(dt);
        // 角色点击表情：只在 0.9s 展示窗口里写缩放 / 透明度，播完自动收起。
        if (this.characterEmoteView?.hasActive) this.characterEmoteView.step(dt);
        // 关卡空格首通奖励：光圈序列帧循环换帧（12fps，24 帧）。
        if (this.stageRewardView?.hasCells) this.stageRewardView.step(dt);
        // 新地块生成：与翻格同一帧序，排在 `hexFlip.step` 之后（同格撞车时翻格先写、
        // 这里再写会把缩放掰回生成曲线 —— 所以 `syncFlip` 起播时会 `stop` 掉同格的生成动画，
        // 走到这里就不存在两套缩放抢同一格的情况）。
        this.hexSpawn.step(dt);
        this.resolveBuildingReveal();
        // 未解锁云：待机换帧（每 tick 一批）+ 消散逐朵计时。它只动自己层里的云、不写任何格子
        // 节点，所以**故意排在「解除建筑待办」之后** —— 那条链路的判据钉着
        // 「两个 step 之后立刻 `resolveBuildingReveal`」（见 `territory-building-shake`），
        // 夹进去会把它掰成"晚一帧出建筑"。
        this.clouds.step(dt);
        // 海面波光：只写两层的材质 uniform（平铺倍数与 UV 偏移），既不碰任何节点变换、
        // 也不参与「建筑待办 / 翻格」那条链 ⇒ 排在云之后，纯视觉推进。
        this.seaWaves.step(dt);
        // 「关卡通过后地皮换色」同理排在 `resolveBuildingReveal` 之后（它只写两个临时子节点，
        // 不碰格根、也不参与建筑待办那条链），免得把「两个 step 之后立刻补建筑」掰成晚一帧。
        this.hexRecolor.step(dt);
        this.stepChestSpawnDelays(dt);
        // 虚影 → 实心建筑的 0.2s 淡出。只写虚影那颗 `Icon` 的 `UIOpacity`，
        // 不碰格根、也不参与「建筑待办」那条链 ⇒ 与 `clouds.step` 同一类，排在哪里都安全。
        this.stepGhostFade(dt);
        // 锁生成弹跳 / 虚影淡入：同样只写自己那一颗 `Sprite` 的缩放与透明度。
        this.stepLockPops(dt);
        // 点了被前置卡住的地块 ⇒ 那颗锁「放大缩小摇晃」（0.55s）。只写它自己的缩放。
        this.stepLockShakes(dt);
        // 「未解锁 → 可激活」的 1s 过渡（锁 1 → 1.2 → 0，价格 0 → 1.15 → 1）。
        // 排在 `stepLockPops` **之后**：起播时已经从 `lockPops` 里让位，这里只是把顺序钉死 ——
        // 万一同一格两套都还在（外力打断的中间态），本帧以过渡为准。
        this.stepUnlockTransitions(dt);
        // 「宝箱还没点我」的 1.5s 跳动（第 3 条）：只写**那一只**站点的
        // Icon 偏移，不碰格根、不参与建筑待办那条链，所以排在这里安全。
        this.stepChestHint(dt);
        // 「点击被前置挡住」指过去那一格的一次性整块抖（1.5s）。排在引导抖**之前**：
        // 同一帧里两边都写的话，让引导抖的采样最后落盘（它是常驻通道，优先级更高）。
        this.stepNoticeShake(dt);
        // 镜头居中那一格的「引导抖动」（抖 1.5s → 歇 4s → 再抖）。排在 `stepChestHint` 之后、
        // 但两支互不覆盖（宝箱跳动写 `chestHintOffsetY`，引导写 `guideChestOffsetY`）。
        this.stepGuideShake(dt);
        this.stepGains(dt);
        this.stepBursts(dt);
        // 随机格「飞向英雄按钮」：与喷发同一帧序推进，只写自己那几个图标节点。
        this.stepHeroFlights(dt);
        // 页面坐标系的两套表现：点击反馈（0.3s）与开箱表演（2.3~3.2s）。
        // 都是「时钟置 -1 即空闲」的池化契约，没在播时开销只是一次数值比较。
        this.tapFeedback?.step(dt);
        this.chestView?.step(dt);
        // 散场镜头：必须排在 `clouds.step` **之后** —— 拿到的才是这一帧的拉远程度
        // （排在前面 ⇒ 镜头比雾晚一帧，起淡那一帧画面是"已经淡了但还没拉远"）。
        this.stepCloudDolly();
        // 「首次解锁 ⇒ 自动进战斗」的推进（1.2s）。与开箱共用镜头基准，所以必须排在
        // `stepCloudDolly` 之后、`cameraBusy` 判定之前：本帧刚播完的话，下面一读就见不到它了。
        this.stepBattleApproach(dt);
        // 「预告首领关」过场（推镜 → 放开压住格 → 停 1s → 归位）。它写的是同一个 `MapLayer`，
        // 所以必须排在 `cameraBusy` 判定**之前**，且上面那几条镜头时间轴不可能与它同时在播
        // （`playBattleApproach` / `beginBattleIntro` 都各自有互斥判定）。
        this.stepPreviewCinema(dt);
        // 收尾只留一条路径：开箱 / 散场 / 战斗过场**共用同一套镜头基准**，谁还在播都不许还原 / 解锁。
        const cameraBusy = this.cameraBusyLocked;
        if (this.chestCameraActive && !cameraBusy) this.restoreChestCamera();
        // 开箱播完（或被 `stop()` 收掉）⇒ 立刻放开输入。放在 `step` 之后而不是 `onDone` 里：
        // `stop()` 不走 `onDone`，锁必须由「还在不在播」这个状态来释放，才不会有漏放的路径。
        // 前奏那把锁例外：它由页面在"生成 / 推镜"之间显式开关（`setPreludeLock`）。
        // 切章转场同理（`setChapterSwitchActive`）：云盖层不写 `MapLayer`，`cameraBusy` 判不出来。
        this.syncInputLock();
        // 表演结束 ⇒ 解开"摘掉地图宝箱"的标记（结算已经把进度改成已领取，格子自然不再画宝箱；
        // 若是被打断/降级导致没结算，这里也让宝箱回到格子上）。
        if (this.chestPlayingCell !== null && !this.chestView?.isPlaying) this.chestPlayingCell = null;
    }

    /**
     * 翻格播完 ⇒ 补上建筑 + 播一次生成抖动（row14）。
     *
     * 判据是「这一格的 `hexFlip` 里已经没有它了」，所以：
     * · 换章 / `reset()` 打断（`syncGrid` 会清空待办）不会留一个永远不出现的建筑；
     * · 格子被销毁 / 视图被回收时 `stationViews` 里已经查不到它 ⇒ 直接跳过。
     */
    private resolveBuildingReveal(): void {
        if (!this.pendingBuildingReveal.size) return;
        for (const cellId of this.pendingBuildingReveal) {
            const node = this.hexNodes.get(cellId);
            if (node && this.hexFlip.isPlaying(node)) continue;
            this.pendingBuildingReveal.delete(cellId);
            const content = this.pendingBuildingRender.get(cellId);
            this.pendingBuildingRender.delete(cellId);
            const view = this.stationViews.get(cellId);
            if (!view || !content) continue;
            view.render(content);
            // 建筑「生成」的那一下：与对局 `ZCHexView.playBuildingShake` 同一条脉冲（120%）。
            view.playBuildingShake();
        }
    }

    /**
     * 注入飘字要用的资源图标（银币 `resId 7` / 体力 `resId 9`）。
     *
     * 页面在资源就绪后调一次；取不到图只是那一条飘字没有图标（**数字照常升起**），
     * 不是整条表现关掉。
     */
    setGainIcons(frames: ReadonlyMap<number, SpriteFrame | null>): void {
        this.gainIcons = new Map(frames);
    }

    /**
     * 追加 / 覆盖**一枚**飘字图标（随机资源格的奖励 id 是动态的，不能只靠预载的两张）。
     *
     * 随机资源池发的是道具（图纸 / 蓝本…），`loadResourceGainIcons` 只预载了银币 / 体力两张，
     * 所以页面在喷之前必须把这一批的图标现取现塞进来 —— 否则粒子和飘字都是**空图**，
     * 看着就是"粒子没了，只剩奖励信息"（§3 的现场）。
     *
     * @param frame `null` = 这一枚确实没图（照常喷、照常飘数字，只是没有图标）。
     */
    setGainIcon(resId: number, frame: SpriteFrame | null): void {
        const id = Number(resId);
        if (!Number.isFinite(id)) return;
        this.gainIcons.set(id, frame ?? null);
    }

    /**
     * 在指定格子上方播放资源表现：格心喷发一组图标，图标与 +N 读数升起。
     *
     * 喷发原点取格节点位置加 HEX_GRID_CONTENT_LIFT；读数在其上方
     * TERRITORY_GAIN_START_LIFT_PX。合成读数额外抬高，避免与粒子重叠。
     * 多条奖励纵向错开，喷发只执行一次。
     *
     * @param entries 已筛选的钱包类奖励
     * @param readout 传入时只合成一条读数，否则每条奖励各一条
     * @returns `true` = 真的起播了。调用方靠它决定「演出窗口」要不要按动画时长等
     *          （格子挪出视口 / 没有可喷的资源 ⇒ `false`，窗口立刻还回去，别让引导层白等）。
     */
    playResourceGain(
        cellId: number,
        entries: readonly { resId: number; amount: number }[],
        readout?: ITerritoryGainReadout | null,
    ): boolean {
        if (!entries.length) return false;
        const hex = this.hexNodes.get(cellId);
        if (!hex) return false;
        const originX = hex.position.x;
        const originY = hex.position.y + HEX_GRID_CONTENT_LIFT;
        const baseY = originY + TERRITORY_GAIN_START_LIFT_PX;
        // 喷几颗看**这一批的总量**：小奖励稀疏、大奖励满喷。
        let total = 0;
        for (let i = 0; i < entries.length; i += 1) {
            const amt = Number(entries[i].amount);
            if (amt > 0) total += amt;
        }
        this.playGainBurst(originX, originY, entries, total);
        if (readout) {
            // 合成一条：**不叠加**，落在起点线上（`index = 0`），比逐条模式**再高 30px**
            // —— 那颗种族经验球比银币图大，落在 40px 会被自己喷出的粒子盖住。
            const view = this.acquireGain();
            view.node.setPosition(originX, originY + TERRITORY_GAIN_READOUT_LIFT_PX, 0);
            view.play(readout.frame ?? null, readout.amount);
            return true;
        }
        entries.forEach((entry, index) => {
            const view = this.acquireGain();
            // 起点必须先写：`play()` 以「节点当前 y」为基准，池化复用时不重设会越飘越高。
            view.node.setPosition(originX, baseY + index * TERRITORY_GAIN_STACK_GAP_PX, 0);
            view.play(this.gainIcons.get(entry.resId) ?? null, entry.amount);
        });
        return true;
    }

    /**
     * 播一次「喷发」：从 `(originX, originY)` 喷出若干资源图标（个数按奖励总量分级）。
     *
     * 图标按 `entries` **轮流取**（同时给银币 + 体力时两种图各喷一半）；
     * 取不到图（资源还没加载好）只是那颗粒子是空的 —— 与飘字「缺图仍照常升」同一口径，
     * **不是**把整条喷发关掉。
     *
     * @param total 这一批奖励的总数量 —— 决定喷几颗（`territoryBurstCountForTotal`）。
     */
    private playGainBurst(
        originX: number,
        originY: number,
        entries: readonly { resId: number }[],
        total: number,
    ): void {
        const frames = entries.map((entry) => this.gainIcons.get(entry.resId) ?? null);
        this.burstSeed = (this.burstSeed + 1) | 0;
        this.acquireBurst().play(originX, originY, this.burstSeed, frames, territoryBurstCountForTotal(total));
    }

    /** 取一条飘字：池里有就复用，没有才 instantiate。 */
    private acquireGain(): TerritoryResourceGainView {
        const reused = this.gainPool.pop();
        if (reused) {
            this.activeGains.push(reused);
            return reused;
        }
        const node = instantiate(this.gainPrefab);
        node.layer = this.gainLayer.layer;
        node.setParent(this.gainLayer);
        const view = node.getComponent(TerritoryResourceGainView);
        this.activeGains.push(view);
        return view;
    }

    /**
     * 取一喷粒子：池里有就复用，没有才 instantiate prefab。
     *
     * 挂在 `GainLayer` 的**第一个子节点**是顺序要求，不是随手写：子节点顺序 = 渲染顺序，
     * 喷出来的图标要画在「+N 读数」（`activeGains` 的节点，后建 ⇒ 排在后面）**之下**，
     * 否则粒子飞过读数时会把数字盖掉。
     */
    private acquireBurst(): TerritoryGainBurst {
        const reused = this.burstPool.pop();
        if (reused) {
            this.activeBursts.push(reused);
            return reused;
        }
        const root = instantiate(this.burstPrefab);
        root.layer = this.gainLayer.layer;
        root.setParent(this.gainLayer);
        root.setSiblingIndex(0);
        const burst = root.getComponent(TerritoryGainBurst);
        this.activeBursts.push(burst);
        return burst;
    }

    /** 逐帧推进飘字，播完回池（节点不销毁，`active=false`）。 */
    private stepGains(dt: number): void {
        if (this.activeGains.length === 0) return;
        for (let index = this.activeGains.length - 1; index >= 0; index -= 1) {
            const view = this.activeGains[index];
            if (view.step(dt)) continue;
            this.activeGains.splice(index, 1);
            this.gainPool.push(view);
        }
    }

    /**
     * 取一束飞行图标：池里有就复用，没有才 instantiate prefab。
     *
     * 节点树 / `Sprite` / `UIOpacity` 全在 `ui/territory/TerritoryHeroFlight` 里，
     * 代码不再 `new Node` 拼层级；挂在顶层宿主（`rewardFxLayer()`）下，与飞行终点同坐标系。
     */
    private acquireHeroFlight(layer: Node): TerritoryHeroFlight {
        return this.rewardFx.acquireFlight(layer, this.heroFlightPrefab);
    }

    /** 逐帧推进随机格飞行，放完回池（与 `stepBursts` 同一套）。 */
    private stepHeroFlights(dt: number): void {
        this.rewardFx.step(dt);
    }

    /** 换章 / 格子重建前收掉全部在飞的图标，免得飘在已经不存在的格子上。 */
    private resetHeroFlights(): void {
        this.rewardFx.reset();
    }

    /** 逐帧推进喷发粒子，放完回池（与 `stepGains` 同一套；两者时长不同、各走各的）。 */
    private stepBursts(dt: number): void {
        if (this.activeBursts.length === 0) return;
        for (let index = this.activeBursts.length - 1; index >= 0; index -= 1) {
            const burst = this.activeBursts[index];
            if (burst.step(dt)) continue;
            this.activeBursts.splice(index, 1);
            this.burstPool.push(burst);
        }
    }

    /** 立刻收掉全部在播的飘字与喷发（换章 / 格子重建时调，免得飘在已经不存在的格子上）。 */
    private resetGains(): void {
        for (const view of this.activeGains) {
            view.stop();
            this.gainPool.push(view);
        }
        this.activeGains.length = 0;
        for (const burst of this.activeBursts) {
            burst.stop();
            this.burstPool.push(burst);
        }
        this.activeBursts.length = 0;
        this.resetHeroFlights();
    }

    /**
     * 全量渲染：几何 + 站点。幂等，可每帧调用（但页面只在换章 / 进度变化时调）。
     *
     * **`syncFlip` 必须排在 `syncStations` 之前**（row14）：
     * 翻格那一帧「这一格要不要等翻转结束再出建筑」是由 `syncFlip` 决定的，
     * 排在后面的话站点会先用「已开启」的样子画一帧 —— 表现为建筑**闪一下就消失**
     * （下一帧才被隐藏、要等 0.7s 再长出来）。
     */
    renderMap(input: ITerritoryMapRenderInput): void {
        const previous = this.lastRenderInput;
        if (previous && (previous.chapterId !== input.chapterId || previous.layout !== input.layout)) {
            this.resetChapterPresentation();
        }
        this.lastRenderInput = input;
        // 「预告首领关」过场：起演判定必须排在**画格子之前** —— 它要先把这一批新披露的格压住，
        // 否则第一帧云就散了、地块就长完了，镜头再推过去只剩静态地形（见 `previewCinemaHold`）。
        this.armPreviewCinema(input);
        if (this.previewCinemaHold.size > 0) input = this.holdPreviewCinemaCells(input);
        this.syncContentSize(input.layout, input.map.rows, input.map.columns);
        this.syncBackground(input);
        this.syncGrid(input);
        this.syncFlip(input);
        // BOSS 待机形象：必须先于 `syncStations` —— 后者的编号气泡要读 BOSS 的**实测骨架高**
        // 才能抬到头顶（建筑已让位、没有帧可估）；晚一拍就会先按"没有建筑"把气泡压进胸腔一帧。
        // 建筑让位那一侧由 `stationRenderOf` 读同一份 `bossGuards`（+ prefab 是否存在）决定。
        // 描边材质与巡逻野怪共用同一份 `art.monsterOutlineMaterial`：站在图上的 BOSS 一定还没打穿，
        // 与「没挑战成功的巡逻怪」同一形式（压暗 + 红色放大副本，2026-12-08 第 158 批）。
        if (input.bossGuards?.length && input.art.monsterPrefabs) {
            this.bossGuardView ??= new TerritoryBossGuardView(this.stationIconLayer);
            this.bossGuardView.sync(input.layout, input.bossGuards,
                input.art.monsterPrefabs, input.art.monsterPrefabSizes,
                input.art.monsterOutlineMaterial ?? null);
        } else this.bossGuardView?.clear();
        this.syncStations(input);
        // 关卡空格首通奖励展示：未通过时地块之上画光圈 + 图标，通过那一拍撤掉并飞向角色 icon。
        this.syncStageRewards(input);
        if (input.monsterPatrols?.length && input.art.monsterPrefabs) {
            // 气泡单独放徽标层（`StationBadgeLayer`，与关卡编号气泡同层）：它压在怪物与地块之上，
            // 而且不会被怪物节点每帧的翻面 / 缩放带着镜像。
            this.monsterPatrolView ??= new TerritoryMonsterPatrolView(
                this.stationIconLayer, this.stationBadgeLayer, this.monsterBubblePrefab);
            this.monsterPatrolView.sync(input.map, input.layout, input.monsterPatrols,
                input.art.monsterPrefabs, Date.now(), {
                    redSkeletons: input.art.patrolRedSkeletons,
                    outlineMaterial: input.art.monsterOutlineMaterial ?? null,
                    prefabSizes: input.art.monsterPrefabSizes,
                    // 与地皮 / 红框同一份「整片通过」集合 ⇒ 胜利那一帧三者一起恢复原色。
                    clearedCells: input.patrolPassedCells ?? EMPTY_CELL_SET,
                    // 白对话气泡与装饰建筑说明气泡共用同一张米白底图（`decor_bubble`）。
                    bubbleFrame: input.art.decorationBubbleFrame ?? null,
                });
        } else this.monsterPatrolView?.clear();
        // 虚影排在站点之后：它只往自己那一层加 `Icon`，与站点视图互不覆盖；
        // 排最后是为了「这一帧谁是已激活」已经由 `syncStations` 落定（淡出判据读同一份进度）。
        this.syncGhosts(input);
        // 实心建筑和预告虚影都已按本帧尺寸摆好，云岸才能准确避让。
        this.syncClouds(input);
        // 救援主角排在**整个流程最后**：`addChild` 在末尾 ⇒ 压在关卡图标 / 宝箱模型与虚影之上
        //（用户口径「层级在关卡图标的上层」）。数据仍只认救援表（`monsterBoxRescue.cellId`）：
        // 解锁后站最新已通过主线关卡的承载格，通过新关卡时走过去（先等目的地地块动效播完）。
        if (input.rescueHeroes?.length && input.art.heroPrefabs) {
            this.rescueHeroView ??= this.createRescueHeroView();
            this.rescueHeroView.sync(input.layout, input.rescueHeroes,
                input.art.heroPrefabs, input.art.heroPrefabSizes,
                (cellId) => this.canRescueHeroStartMove(cellId));
            // 页面在开箱交棒时点过名的「跳出箱」：等主角真的站到地图上这一拍才起播。
            for (const cellId of this.rescueHeroPops) {
                if (!this.rescueHeroView.hasVisual(cellId)) continue;
                this.rescueHeroView.playPop(cellId);
                this.rescueHeroPops.delete(cellId);
            }
        } else this.rescueHeroView?.clear();
        // 预告格卡牌形象：与救援主角同一套骨架播放器（偏移 0）。排在救援主角之后，
        // 两者在不同格上，谁在上层由 addChild 顺序决定，这里只是把"新加的"压住旧站点节点。
        if (input.bonusCards?.length && input.art.heroPrefabs) {
            this.bonusCardView ??= new TerritoryChestRescueHeroView(this.stationIconLayer, 0);
            // 站模型格（332 / 249）**不展示宝箱，只展示模型**（2026-12-16 恢复）：
            // 模型从披露起就站格心，不再按 `owned` 闸等到领奖后才出现（否则未领奖时既无箱子也无模型）。
            this.bonusCardView.sync(input.layout, input.bonusCards,
                input.art.heroPrefabs, input.art.heroPrefabSizes);
        } else this.bonusCardView?.clear();
        // 起始格装饰模型（第 1 章 367 篮球少年 68030）：同一套骨架播放器，`idleOnly` 只播待机循环（持续呼吸）。
        if (input.startModel?.cardId && input.art.heroPrefabs) {
            this.startModelView ??= new TerritoryChestRescueHeroView(this.stationIconLayer, 0);
            this.startModelView.sync(input.layout, [{
                cellId: input.startModel.cellId,
                cardId: input.startModel.cardId,
                rescueCellId: 0,
                idleOnly: true,
                modelScale: TERRITORY_START_MODEL_SCALE,
            }], input.art.heroPrefabs, input.art.heroPrefabSizes);
        } else this.startModelView?.clear();
        // 267 女主笼子：排在上面三个角色视图之后 —— 它们每次 sync 都会把自己挪到末尾压住旧节点，
        // 这里再把笼子挪到末尾，笼子才恒压在女主之上（缺帧 / 女主不在 267 ⇒ 不画）。
        this.syncRescueCage(input);
        // 角色点击表情：蓝底框复用已通关 PVP 的 `pvp_clear_frame`，表情 icon 5 张（缺图只不播）。
        if (input.art.characterEmoteFrames?.length && input.art.pvpClearBubbleFrame) {
            this.characterEmoteView ??= new TerritoryCharacterEmoteView(this.stationBadgeLayer);
            this.characterEmoteView.setArt(input.art.pvpClearBubbleFrame, input.art.characterEmoteFrames);
        } else this.characterEmoteView?.clear();
        // 「救救我！」气泡与主角**互为补集**（还没通过 ⇒ 箱子喊人；通过 ⇒ 气泡收、人站出来）。
        // 挂徽标层（`StationBadgeLayer`）：压在宝箱之上，且不吃宝箱的缩放 / 抖动 / 开箱演出。
        // 底图与野怪那句、装饰建筑说明气泡共用同一张米白 `decor_bubble`。
        //
        // 2026-12-11 第 186 批起，它与条件气泡**交替展示**：先算出「两颗都挂」的格，
        // 两颗各自 sync 后立刻按相位互斥一次（否则第一帧两颗会同时在场）。
        const alternateCells = new Set<number>();
        if (input.rescueBubbles?.length && input.conditionBubbles?.length) {
            for (const bubble of input.conditionBubbles) {
                for (const rescue of input.rescueBubbles) {
                    if (rescue.cellId !== bubble.cellId) continue;
                    alternateCells.add(bubble.cellId);
                    break;
                }
            }
        }
        if (input.rescueBubbles?.length) {
            this.rescueBubbleView ??= new TerritoryChestRescueBubbleView(
                this.stationBadgeLayer, this.monsterBubblePrefab);
            this.rescueBubbleView.sync(input.layout, input.rescueBubbles,
                input.art.decorationBubbleFrame ?? null, alternateCells,
                // 与条件气泡同一把尺（模型可见顶 + 2px）：两颗在同一格交替，落点必须同源，
                // 否则切换那一拍会「跳一下」（2026-12-11 第 186c 批）。
                (cellId: number): number | null => this.cellModelTop(cellId));
        } else this.rescueBubbleView?.clear();
        // 锁住地块头顶的「解锁条件」气泡：与「救救我」同层（徽标层），锁标 / 宝箱虚影都在它下面。
        // 2026-12-11 第 186 批取代 182d 的九宫格进度条（「不要现在的进度条了」），
        // 第二轮又去掉进度底（「不要绿色的进度底了」）+ 数字统一「还差几格」；达成只画对号。
        // 三张图全由页面加载后传进来（prefab 里留空，不硬绑战斗分包的 uuid）。
        this.bubbleAlternation = input.bubbleAlternation ?? TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
        if (input.conditionBubbles?.length) {
            this.conditionBubbleView ??= new TerritoryConditionBubbleView(
                this.stationBadgeLayer, input.art.conditionBubblePrefab ?? null);
            // 「累计翻开数涨了没有」决定要不要补飞地块图标：解锁回包 → 写盘 → 派发 →
            // 重渲染之间可能隔几帧，所以起点（`unlockedFlightCells`）留在观察窗里等这一拍，
            // 数字没变就白飞 —— 只在真的涨了那一拍递过去。
            const openedNow = input.conditionBubbles[0]?.opened ?? 0;
            if (this.lastConditionOpened < 0) this.lastConditionOpened = openedNow;
            const openedGrew = openedNow > this.lastConditionOpened;
            // 关卡胜利通过：`victoryClaimCells` 只服务紧接的一次渲染（每次结算都重设）⇒ 天然是边沿。
            // 这一类激活**不改累计翻开数**，气泡数字持平，但玩家刚打完一关，
            // 气泡仍要接一枚粒子、被撞一下（见 `TerritoryConditionBubbleView.tryFly`）。
            const claimed = input.victoryClaimCells.length > 0;
            const activating = openedGrew || claimed;
            this.conditionBubbleView.sync(input.layout, input.conditionBubbles, {
                frame: input.art.chestBubbleFrame ?? null,
                // 「地块 icon」＝地皮图本身（`img_land_01`）的缩略，不另存一张小图。
                icon: input.art.tileCleared ?? null,
                check: input.art.conditionBubbleCheckFrame ?? null,
            }, alternateCells,
            // 落点跟着**每个模型自己的高度**走（2026-12-11 第 186c / 186f 批）：
            // `cellModelTop` 取「站点模型 / 救援主角 / 预告卡牌形象」三者最高的可见顶
            // （站点内部再认 `bubbleAnchor`、骨架 artboard、精灵帧、`Icon` 子树），
            // 条件气泡底边压在它上面 2px —— 不再写死 96.44（那样宝箱、BOSS、角色共用一条线，必歪）。
            (cellId: number): number | null => this.cellModelTop(cellId),
            // 2026-12-11 第 186d 批：激活一格 ⇒ 从那格飞一枚地块小图标到每颗气泡上。
            // 第 186e 批：解锁与「胜利通过」都算激活；多颗气泡各接一枚（起点按序号轮转）。
            activating ? this.unlockFlightCellsNow() : null);
            if (activating) {
                if (openedGrew) this.lastConditionOpened = openedNow;
                this.unlockedFlightCells.length = 0;
            }
        } else {
            this.conditionBubbleView?.clear();
            // 场上没有条件气泡 ⇒ 基线作废：下次出现时按"第一次见到"处理，不补飞。
            this.lastConditionOpened = -1;
        }
        this.bubbleAlternates = alternateCells.size > 0;
        this.applyBubbleAlternation();
    }

    /**
     * 这一格**模型可见顶**—— 条件气泡 / 「救救我」的唯一落点来源。
     *
     * 🔴 **量纲（`point.y` 口径，含 `HEX_GRID_CONTENT_LIFT`）**：气泡落在
     * `layout.points` 的原始 `y` 上（`TerritoryConditionBubbleView` / `…ChestRescueBubbleView`
     * 都是 `point.y + lift`），而站点模型画在 `cellCenter(point)` = `point.y + 12.5`。
     * 站点视图量的是「相对格心」，角色视图量的是「相对 `point.y`」（自己补了抬升）
     * ⇒ 两边直接 `Math.max` 会混用两把尺，站点那一侧恒低 `HEX_GRID_CONTENT_LIFT`，
     * 表现就是「气泡压在宝箱顶上一截」（用户 2026-12-11 第 186h 批截图：
     * `territory_monsterBox_L*` 系列仍被挡住）。这里统一补在站点项上。
     *
     * 同一格可能同时站着三样东西（2026-12-11 第 186f 批）：
     * ① 站点模型（宝箱 / 建筑 / BOSS / 预告虚影）；
     * ② 救援主角（`rescueHeroView`，站在宝箱右侧）；
     * ③ 预告格上的卡牌形象（`bonusCardView`，站格心）。
     *
     * 取三者**最高**的：角色比宝箱高一截时，只按宝箱量出来的顶会把气泡压在角色身上
     * （用户截图：对号气泡盖住了箱子/角色）。
     */
    /**
     * 关卡空格首通奖励展示：未通过且已露出的格子显示「光圈序列帧 + 图标」。
     *
     * 通过（`progress.isAreaPassed` 变真）那一拍从展示表消失 ⇒ 视图返回该格与图标帧，
     * 这里立刻复用 `playHeroRewardFlight` 让同一张图标飞向底栏角色 icon（与胜利地块生成同帧起播）。
     */
    private syncStageRewards(input: ITerritoryMapRenderInput): void {
        const art = input.art.stageRewardArt ?? null;
        if (!art) {
            this.stageRewardView?.setArt(null);
            return;
        }
        if (!this.stageRewardView && this.gridLayer?.parent) {
            // 城墙之下（§268）：战斗内城墙也压在资源/奖励图标之下、建筑之上。
            this.stageRewardView = new TerritoryStageRewardView(this.gridLayer.parent, this.battleWallLayer ?? this.gridLayer);
        }
        const view = this.stageRewardView;
        if (!view) return;
        view.setArt(art);
        const rewards = input.stageRewards ?? [];
        if (rewards.length === 0) {
            view.sync([], input.layout.points, () => false, () => false, () => false);
            return;
        }
        const revealed = new Set<number>(input.revealedCells);
        const progress = input.progress;
        const departed = view.sync(
            rewards,
            input.layout.points,
            (cellId) => revealed.has(cellId) && !progress.isAreaPassed(cellId),
            (cellId) => progress.isAreaPassed(cellId),
            // 关卡未解锁（含待激活未付银币）⇒ 图标 50%；激活 / 已占领后 100%（与 `isCellOpened` 同源）。
            (cellId) => !this.isCellOpened(cellId, input),
        );
        // 引导对话 / 弹窗优先级更高：占屏时这一拍先让路（纯表现，奖励已领取），
        // 记下离场图标的帧，等占屏解除后由页面补播同一段飞行（见 `playDeferredStageRewardFlights`）。
        if (input.rewardFlightBlocked === true) {
            for (let index = 0; index < departed.length; index += 1) {
                const entry = departed[index];
                if (!entry.frame) continue;
                if (this.deferredStageRewardFlights.length >= TERRITORY_STAGE_REWARD_DEFERRED_MAX) {
                    this.deferredStageRewardFlights.shift();
                }
                this.deferredStageRewardFlights.push(entry);
            }
            return;
        }
        for (let index = 0; index < departed.length; index += 1) this.playStageRewardFlight(departed[index]);
    }

    /** 首通奖励随关卡通过消失：用同帧图标起飞（`playHeroRewardFlight` 复用随机格飞行链路）。 */
    private playStageRewardFlight(entry: ITerritoryStageRewardDeparture): void {
        if (!entry.frame) return;
        this.playHeroRewardFlight(entry.cellId, [{ frame: entry.frame }]);
    }

    /** 是否有被引导 / 弹窗让路压下的首通奖励飞行待补播。 */
    hasDeferredStageRewardFlights(): boolean {
        return this.deferredStageRewardFlights.length > 0;
    }

    /**
     * 占屏解除后补播被让路压下的首通奖励飞行（仍走同一条 `playHeroRewardFlight` 链路）。
     * 纯表现：不重复发奖；补播失败（缺终点 / 缺图）直接丢弃。
     */
    playDeferredStageRewardFlights(): void {
        if (this.deferredStageRewardFlights.length === 0) return;
        const pending = this.deferredStageRewardFlights.splice(0, this.deferredStageRewardFlights.length);
        for (let index = 0; index < pending.length; index += 1) this.playStageRewardFlight(pending[index]);
    }

    private cellModelTop(cellId: number): number | null {
        const station = this.stationViews.get(cellId)?.modelTopOffset() ?? null;
        // 站点 / BOSS 量的是「相对格心」⇒ 补抬升换成 `point.y` 口径（见方法注释的🔴）。
        const stationTop = station === null ? null : station + HEX_GRID_CONTENT_LIFT;
        const heroTop = this.rescueHeroView?.modelTopOffset(cellId) ?? null;
        const cardTop = this.bonusCardView?.modelTopOffset(cellId) ?? null;
        const startTop = this.startModelView?.modelTopOffset(cellId) ?? null;
        let top = stationTop;
        if (heroTop !== null) top = top === null ? heroTop : Math.max(top, heroTop);
        if (cardTop !== null) top = top === null ? cardTop : Math.max(top, cardTop);
        if (startTop !== null) top = top === null ? startTop : Math.max(top, startTop);
        const cageTop = this.rescueCageTopFor(cellId);
        if (cageTop !== null) top = top === null ? cageTop : Math.max(top, cageTop);
        return top;
    }

    /**
     * 两颗气泡的交替相位：一个周期 = 「救救我」（默认 3s） + 条件气泡（默认 12s）。
     *
     * 只切 `node.active`，不重建节点 —— 所以每帧调也不会有分配；两个视图各自只处理
     * `alternate` 的那几格，所以「没有任何一格两颗都挂」时传什么都等于「全常驻」。
     */
    private applyBubbleAlternation(): void {
        const showRescue = territoryBubbleShowsRescue(
            this.bubbleClock || 0,
            this.bubbleAlternation ?? TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
        );
        this.rescueBubbleView?.applyAlternation(showRescue);
        this.conditionBubbleView?.applyAlternation(!showRescue);
    }

    /**
     * 「未解锁云」：**真实云层**（会消散、能回退）只给地图里配置过的格位盖，
     * 纯海面与已解锁格由迷雾场自己挖空，不再有额外的铺满层。
     *
     * 口径（*「地图编辑器那都没有随机格子，就不要云了，配置没有的地方」*）：
     * 有内容的格 = `sites` + `randomSites.candidateCells`（+ 起始格）这几格 —— 它们才会解锁、
     * 才需要"露出来时云消散"。
     * **"没有内容就不给云"不等于"整片留白"**。章节图 20×20 里只有 ~117 格
     * 有内容，剩下 280 多格以前既没真实云也不在铺满范围 ⇒ 地图上出现整条裸底图（截图红框）。
     * 现在那些空格由铺满层盖住，只是不参与消散。
     *
     * 判断「露没露出来」用 `input.revealedCells`（= `territoryRevealedCells`：
     * 已占领 / 已解锁 + 前沿可见格），**不是** `progress.isCellUnlocked` —— 后者只认
     * "服务端允许点"，与格子层 `node.active` 不同口径，用错会「格子没画、云已经散了」。
     */
    /**
     * 云层要用的「预告格」集合（见 `TerritoryCloudView.sync` 第 6 个参数）。
     *
     * 只在 `input.previewCells` **换了引用**时重建 Set：`renderMap` 里 `syncClouds` 只调一次，
     * 但状态每秒重建一次数组，逐帧 `new Set` 是白造的垃圾。
     */
    private resolvePreviewCellSet(input: ITerritoryMapRenderInput): ReadonlySet<number> {
        const source = input.previewCells ?? null;
        if (source === this.cloudPreviewCellsSource) return this.cloudPreviewCells;
        this.cloudPreviewCellsSource = source;
        if (!source || source.length === 0) {
            this.cloudPreviewCells = EMPTY_CELL_SET;
            return this.cloudPreviewCells;
        }
        this.cloudPreviewCells = new Set<number>(source);
        return this.cloudPreviewCells;
    }

    private syncClouds(input: ITerritoryMapRenderInput): void {
        const candidates = input.map.randomSites?.candidateCells.length ?? 0;
        const key = `${input.layout.points.size}|${input.map.sites.length}|${candidates}|${input.map.startCellId}`;
        if (key !== this.cloudCellsKey) {
            this.cloudCellsKey = key;
            this.cloudCells.length = 0;
            this.cloudCells.push(...territoryCloudCells(input.map, input.layout.points));
        }
        const revealed = new Set(input.revealedCells);
        // 云海已经是「一张迷雾场」：不再有「被地块包围的小洞」这套几何判定
        // （旧实现要把洞格搬到页面顶层压 UI，现在场里按格挖空，洞天然是雾里的一块空地）。
        // 散场镜头：先把「整张图入画」的倍率交给云层（它据此决定要不要演、演多远），
        // 再 sync —— 第四个参数是**激活探针**（见 `isCellActivated`）。
        this.clouds.setDollyFitScale(territoryCloudDollyFitScale(
            input.layout.width, input.layout.height, this.viewportWidth, this.viewportHeight));
        // 通关即整章散雾：`sync` 里的 `isMapCleared` 只在"全图都打通了"时成立，
        // 而新通关口径是「通过最后一个首领关卡」—— 剩下的异步据点 / 没打的普通关还盖着云，
        // 那时也得散，否则切章后玩家看不到这段演出。
        // 必须**排在 `sync` 之前**：`sync` 每帧都会重算"该不该有雾"，外力散掉的雾
        // 下一帧就被它按回退复原了（见 `TerritoryCloudView.setChapterCleared`）。
        // 也必须**每帧都写**（含 `false`）：两章布局键相同时 `syncGrid` 会早退、不重建云，
        // 粘住的旧标记会让新一章的雾一上来就是散的。
        // 第二个参数是"刚通关"这条**一次性边沿**：只有它才配演完整散场，切回已通过的
        // 章节时它是 `false` ⇒ 直接收掉（「通过的动画只有首次通关
        // 章节播放，切换章节后获取到通过状态也不用播放」）。
        // 挡云区要按「所有已揭示格」挖空：
        // `chapter_02` 起预告披露的是整关 footprint，那些格会画成地块却不在 `cloudCells` 里，
        // 只按 `cloudCells` 挖就会「云海压在地块上、没有固定间隔」。
        this.clouds.setKeepOutPoints(input.layout.points);
        this.clouds.setChapterCleared(input.chapterCleared, input.chapterClearPending);
        // 已通过格是 revealed 的子集，迷雾场统一挖空。
        this.cloudIcons.clear();
        const startIcon = this.startView?.cloudIconBounds;
        if (startIcon) this.cloudIcons.set(input.map.startCellId, startIcon);
        for (const [cellId, ghost] of this.ghostViews) {
            const icon = ghost.cloudIconBounds;
            if (icon) this.cloudIcons.set(cellId, icon);
        }
        for (const [cellId, station] of this.stationViews) {
            const icon = station.cloudIconBounds;
            if (icon) this.cloudIcons.set(cellId, icon);
        }
        this.clouds.sync(this.cloudCells, revealed, this.cloudIcons,
            (cellId) => this.isCellActivated(cellId, input), input.isInitialCellSync,
            // 预告格：整格挖空（外观 = 已解锁区）。过场压住的那批格此刻已从
            // `previewCells` 里剔掉 ⇒ 压格阶段云照旧盖着、地块也不画，两边一致。
            this.resolvePreviewCellSet(input));
    }

    /**
     * 整章云散**是否还在演**（页面据此把换图往后压一帧，别让 `syncGrid` 把它掐断）。
     *
     * 详见 `TerritoryCloudView.dismissing`：「SVG 合并之后，完成章节云层
     * 消散的动画没有了，重新找回」。
     */
    get chapterClearPlaying(): boolean {
        return this.clouds.dismissing;
    }

    /**
     * 「整片铺满雾该不该收工」的判据：**已激活**（不是"已露出"）。
     *
     * 与逐格消散（用 `revealed`）**故意不同源**：`revealed` 含「前沿随机候选格」
     * （看得见、还没花钱开）—— 拿它当收官判据会让雾在最后一格还没点时提前散掉
     * 「还未激活完全部地块，云层就消失了」。
     *
     * 三条都是**服务端确认过**的状态 ⇒ 判据不会死锁：
     * · `isCellUnlocked` 服务端允许点；
     * · `isOwned` 已占领；
     * · `isAreaPassed` 区域已通关（宝箱领完 / 关卡打完）。
     *
     * **不要用 `isCellPassed`**：宝箱要"领完"才算，`bonus` 根本不走 `isAreaPassed`
     * ⇒ 卡在最后一格永远收不了官。
     */
    private isCellActivated(cellId: number, input: ITerritoryMapRenderInput): boolean {
        if (cellId === input.map.startCellId) return true;
        const progress = input.progress;
        return progress.isCellUnlocked(cellId) || progress.isOwned(cellId) || progress.isAreaPassed(cellId);
    }

    /**
     * 页面注入：地图**视口**尺寸（px）—— 散场镜头靠它算「整张图入画」的倍率。
     *
     * 不猜、不从 prefab 反查：视口在页面那一侧（`MapScrollView`），视图只有 content。
     * 注入不了（单测 / 页面还没量）时倍率退化成 1 ⇒ 直接走淡出、不演镜头。
     */
    setViewportSize(width: number, height: number): void {
        this.viewportWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
        this.viewportHeight = Number.isFinite(height) ? Math.max(0, height) : 0;
    }

    // ============================================================
    // 相机缩放（第 126 批）
    // ============================================================

    /** 当前相机倍率（1 = 设计尺寸）。页面 `scrollToCell` 要把它带进偏移计算。 */
    get zoom(): number {
        return this.mapZoom;
    }

    /**
     * 设置相机倍率，返回 `true` = 真的变了（页面据此知道"这一下不是空操作"）。
     *
     * `anchor` 是**视口局部坐标**（原点居中、y 向上）：缩放前后让锚点底下那个地图点停住不动
     * （双指中点 / 鼠标位置）。不传就钉视口中心（复位 / 页面注入那两条用不到钉住）。
     *
     * 三件事的顺序不能换：
     * 1. 先按**缩放前**的内容层位置反解锚点底下的地图点（`readScrollOffset`）；
     * 2. 写内容层尺寸（`base × 新倍率`）+ 节点 scale —— `cc.ScrollView` 的可滚区间只看前者；
     * 3. 再请页面把内容层摆到算出来的偏移上（`scrollOffset`），把锚点钉回去。
     *
     * 开箱 / 推镜 / 过场正在写同一颗节点的 scale 时**不写 scale**（让位）：它们的基准里
     * 已经含着当时的倍率，收工会原样还回来；这一下只改内容层尺寸，等它们演完再对齐。
     */
    setMapZoom(zoom: number, anchor?: Readonly<{ x: number; y: number }>): boolean {
        const next = territoryMapClampZoom(zoom);
        const current = this.mapZoom;
        if (next === current) return false;
        const from = this.readScrollOffset();
        const base = this.contentBaseSize;
        this.mapZoom = next;
        this.writeZoomTransform();
        if (!base) return true;
        const offset = this.clampOffsetToExplored(territoryMapZoomPinnedOffset({
            content: base,
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            offset: from,
            anchor: anchor ?? { x: 0, y: 0 },
            fromZoom: current,
            toZoom: next,
        }));
        this.scrollOffset?.(offset);
        return true;
    }

    /** 当前已探索区域允许的相机滚动边界；章节已通关或未就绪时退全图 / null。 */
    exploredOffsetBounds(): ITerritoryCameraOffsetBounds | null {
        const input = this.lastRenderInput;
        if (!input?.layout || !input.map) return null;
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return null;
        return territoryExploredOffsetBounds({
            layout: input.layout,
            revealedCells: input.revealedCells,
            fallbackCellId: input.map.startCellId,
            chapterCleared: input.chapterCleared,
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            paddingBottom: this.contentPaddingBottom,
            paddingTop: this.contentPaddingTop,
            zoom: this.mapZoom,
        });
    }

    clampOffsetToExplored(offset: Readonly<{ x: number; y: number }>): { readonly x: number; readonly y: number } {
        const bounds = this.exploredOffsetBounds();
        if (!bounds) return { x: offset.x, y: offset.y };
        return clampTerritoryCameraOffset(offset, bounds);
    }

    /** 直接把内容层节点位置夹回已探索边界（供 ScrollView 滚动过程贴墙限位，不中断拖拽）。 */
    clampNodePositionToExplored(): boolean {
        if (this.chestCameraActive || this.battleIntroActive || this.chapterSwitchActive) return false;
        const node = this.node;
        const size = this.contentTransform?.contentSize;
        if (!node?.isValid || !size) return false;
        const bounds = this.exploredOffsetBounds();
        if (!bounds) return false;
        const current = this.readScrollOffset();
        if (isTerritoryOffsetWithinBounds(current, bounds)) return false;
        const clamped = clampTerritoryCameraOffset(current, bounds);
        const pos = territoryMapPositionOfOffset(
            clamped,
            size,
            { width: this.viewportWidth, height: this.viewportHeight },
        );
        node.setPosition(pos.x, pos.y, node.position.z);
        return true;
    }

    /** 目标格当前是否已经位于安全视口内（自动移镜前检查，已在视野内则只抖不拉）。 */
    isCellInSafeViewport(cellId: number): boolean {
        const input = this.lastRenderInput;
        if (!input?.layout || this.viewportWidth <= 0 || this.viewportHeight <= 0) return false;
        return isTerritoryCellInSafeViewport({
            layout: input.layout,
            cellId,
            offset: this.readScrollOffset(),
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            paddingBottom: this.contentPaddingBottom,
            paddingTop: this.contentPaddingTop,
            zoom: this.mapZoom,
        });
    }

    /** 回到设计尺寸（进页面 / 换章那一拍）。 */
    resetMapZoom(): boolean {
        return this.setMapZoom(TERRITORY_MAP_ZOOM_DEFAULT);
    }

    /**
     * 滚轮一格（桌面预览 / PC）。
     *
     * 增量口径（每次 `×(1 ± STEP)`）放在 model 的 `territoryMapWheelZoom` 里，页面只转发
     * `getScrollY()`：两个数各写一份，迟早一天两边对不上，而"哪边是对的"从表现上看不出来。
     */
    zoomByWheel(scrollDelta: number, anchor?: Readonly<{ x: number; y: number }>): boolean {
        return this.setMapZoom(territoryMapWheelZoom(this.mapZoom, scrollDelta), anchor);
    }

    /**
     * 当前相机滚动偏移（`ScrollView` 左上角口径，向右 / 向下为正）。
     *
     * 页面在进入战斗前快照相机位置（`ITerritoryMapCamera`），回城重建时据此恢复；
     * 与 `readScrollOffset` 同一口径，避免两处各算一份偏移。
     */
    readCameraOffset(): Readonly<{ x: number; y: number }> {
        return this.readScrollOffset();
    }

    /**
     * 内容层当前滚动偏移（`cc.ScrollView` 左上角口径，向右 / 向下为正）。
     *
     * 自己按 `MapLayer.position` 反算，不用 `ScrollView.getScrollOffset()`（后者 x 符号相反）。
     * 公式在 model 的 {@link territoryMapScrollOffsetOf} 里：`x = (内容宽 - 视口宽)/2 - pos.x`、
     * `y = pos.y + 内容高/2 - 视口高/2`（内容锚点居中，尺寸已含倍率）——
     * 必须与 `cc.ScrollView.scrollToOffset` 完全反解，否则缩放钉锚 / 留白补偿 / 回城恢复都会横向偏一个视口宽。
     */
    private readScrollOffset(): Readonly<{ x: number; y: number }> {
        const node = this.node;
        const size = this.contentTransform?.contentSize;
        if (!node || !size) return { x: 0, y: 0 };
        return territoryMapScrollOffsetOf(
            node.position,
            size,
            { width: this.viewportWidth, height: this.viewportHeight },
        );
    }

    private writeZoomTransform(): void {
        const node = this.node;
        if (!node?.isValid) return;
        const transform = this.contentTransform;
        const base = this.contentBaseSize;
        if (transform && base) {
            transform.setContentSize(base.width * this.mapZoom, base.height * this.mapZoom);
        }
        if (!this.chestCameraActive) node.setScale(this.mapZoom, this.mapZoom, 1);
    }

    /**
     * 推进「全解锁 ⇒ 镜头散场」（每帧调，排在 `clouds.step` 之后）。
     *
     * 镜头**复用宝箱那套基准**：`k: 1 → fit`（缩到整张图入画）、`f: 0 → 1`（把地图中心挪到屏幕正中），
     * 两条都用同一条 `zoom` 曲线插值 ⇒ 首末两帧都精确回到基准，不用单独记还原值。
     */
    private stepCloudDolly(): void {
        if (!this.clouds.dollyActive) {
            this.cloudDollyStarted = false;
            return;
        }
        if (!this.cloudDollyStarted) {
            const center = this.mapCenterInOverlay();
            if (!center) return;
            // 基准只量一次：开箱还在播时它的基准是动画中途量下来的，复用它会把地图永久停偏。
            if (!this.chestCameraActive) this.captureChestCamera(center);
            // 对焦点也只取一次：`mapCenterInOverlay` 量的是**当前世界位置**，镜头一动它每帧都在变，
            // 每帧重量就成了"追着自己跑"的反馈环。
            this.cloudDollyOrigin = center;
            this.syncInputLock();
            this.cloudDollyStarted = true;
        }
        const zoom = this.clouds.dollyZoom;
        const fit = this.clouds.dollyScale;
        this.applyChestCamera(1 + (fit - 1) * zoom, zoom, this.cloudDollyOrigin);
    }

    /**
     * 地图包围盒中心在**页面覆盖层坐标系**里的位置（散场镜头的对焦点）。
     *
     * `GridLayer` 的本地原点就是地图包围盒中心，加回内容层抬升量再换算到覆盖层。
     * 取不到时返回 `null`（⇒ 只演雾散、镜头不动）。
     */
    private mapCenterInOverlay(): Vec3 | null {
        const gridTransform = this.gridTransform;
        const overlayTransform = this.overlayTransform;
        if (!gridTransform?.isValid || !overlayTransform?.isValid) return null;
        const world = gridTransform.convertToWorldSpaceAR(Vec3.ZERO);
        const local = overlayTransform.convertToNodeSpaceAR(world);
        if (!local) return null;
        return new Vec3(local.x, local.y + HEX_GRID_CONTENT_LIFT, 0);
    }

    /**
     * 随机资源格「翻开」→ 播一次与对局同款的翻格。
     *
     * 触发靠 **diff**：新出现的「已开启」随机候选格就是本次翻开的格子。
     * 不依赖 Controller 多传一个「刚翻开」字段 —— 页面在这里只需要看最终进度，
     * 换章 / 重进页面也不会漏（首次只做快照，见 `hexFlipBootstrapped`）。
     */
    private syncFlip(input: ITerritoryMapRenderInput): void {
        const progress = input.progress;
        const candidates = input.map.randomSites?.candidateCells ?? [];
        if (!this.hexFlipBootstrapped || input.isInitialCellSync) {
            this.openedRandomCells.clear();
            for (const cellId of candidates) {
                if (progress.isCellUnlocked(cellId)) this.openedRandomCells.add(cellId);
            }
            this.hexFlipBootstrapped = true;
            return;
        }
        for (const cellId of candidates) {
            if (this.openedRandomCells.has(cellId) || !progress.isCellUnlocked(cellId)) continue;
            this.openedRandomCells.add(cellId);
            const node = this.hexNodes.get(cellId);
            const item = node ? this.hexGrid.itemOf(node) : null;
            if (!node || !item) continue;
            // 「旧 → 新」两张地皮一起给：点击这一帧 `paintHexes`（在本函数之前跑）已经把地皮
            // 换成新的了 —— 不传旧的就等于「从新地皮开始翻」，读不出「翻开」这件事。
            // 随机格未开启时是红台面（`tileLocked`，2026-12-16 第 252 批：未通过一律红），
            // 开启后 `passed` ⇒ 草地；「旧」必须与玩家点之前看到的一致（红），否则闪一帧玩家没见过的色。
            // 翻开成功才登记「建筑滞后」（row14）：没翻（没注入 effect）
            // 就不该让建筑跟着等，否则会变成「格子不动、建筑也不出来」。
            if (this.hexFlip.play(node, item, { from: input.art.tileLocked, to: input.art.tileCleared })) {
                // 同一格刚被判成「新生成」时，把淡入掐掉：翻格全程把格根缩放写死为 1，
                // 两层缩放会互相掰（而且翻格自带"新地皮放大填充"，淡入是多余的）。
                this.hexSpawn.stop(node);
                // 换色一起掐掉：「三方让位顺序 = 翻格 > 生成 > 换色」。翻格要靠格根地皮演
                // "旧 → 新"换脸，而换色正把格根地皮藏着 —— 两套一起跑必然是地皮一闪一闪。
                this.hexRecolor.stop(node);
                this.pendingBuildingReveal.add(cellId);
            }
        }
    }

    /**
     * 内容层尺寸 = 地图包围盒 + **底部 / 顶部**留白：`cc.ScrollView` 靠它算可滚范围。
     *
     * 留白不是装饰，是**可滚范围**：底部那截让相机能在贴到地图下边缘时继续往上滚，把底部那几排
     * 地块抬到【快速寻敌】按钮之上；顶部那截让第一排地块能被拖到 `TopHud`（个人信息框）下方。
     * 两份都是**页面注入的运行时值**（见 `setContentPaddingBottom` / `setContentPaddingTop`），
     * 缺省 300 / 0 只服务没注入的场景。
     * 格心坐标一个都不动，对齐靠 {@link applyContentShift} 的内容层偏移。
     */
    private syncContentSize(layout: ITerritoryMapLayout, rows: number, columns: number): void {
        const content = territoryMapContentSize(layout, this.contentPaddingBottom, this.contentPaddingTop);
        // 存**未缩放**的那份：倍率每次变化都要按它重新算一遍（存缩放后的值就还原不回去）。
        this.contentBaseSize = { width: content.width, height: content.height };
        // 尺寸与倍率一起写（`base × zoom` + 节点 scale），见 `writeZoomTransform`。
        this.writeZoomTransform();
        // 尺寸变了 ⇒ 偏移也要跟着重写：只 setContentSize 不重算的话，
        // 「先注入留白、再首次 sync」这一帧的偏移还是旧的（顶部会露出一条空底图）。
        this.applyContentShift();
    }

    /**
     * 底图：换帧 + 按「内容层尺寸」等比铺满。
     *
     * 尺寸要跟地图走，而不是撑满视口
     *
     * 背景在 `MapLayer`（= ScrollView 的 content）里，滑到底时内容会整体移出视口；
     * 若背景只按视口尺寸铺，滑到边缘就会露出空白。**按内容层铺**才能保证任意滚动位置下
     * 视口内始终是图（`content` 已经是「格心包围盒 + 一格图的外接尺寸 + 四周留白」，
     * 比格心范围大一整格图，刚好盖住边角那半格）。
     *
     * 必须用 `territoryMapContentSize` 而不是 `layout.width/height`：
     * 留白那 2×300px 也在内容层里，按包围盒铺就会在滚到底时露出上下两条空白。
     *
     * 等比 cover，不拉伸
     *
     * 底图是美术给的成品（如 `zdbg1` 1660×2916），非等比拉伸会把沙漠纹理压扁。
     * 取 `max(内容宽/图宽, 内容高/图高)` ⇒ 两边都不留白、比例不变，
     * 节点尺寸 = `图尺寸 × 该系数`（可超出内容层，超出部分被 `Mask` 裁掉，正是想要的）。
     */
    private syncBackground(input: ITerritoryMapRenderInput): void {
        // 波光两层：挂载与换美术都幂等，放在最前面 —— 底图缺帧时下面会提前 return，
        // 那时也要让「换章换掉 effect / tile」这件事生效。
        this.seaWaves.attach(this.mapBackground.node);
        this.seaWaves.applyArt(input.art.seaWaves);
        const frame = input.art.background;
        if (!frame) return;
        this.mapBackground.spriteFrame = frame;
        const { width: artWidth, height: artHeight } = frame.originalSize;
        // 图尺寸未就绪（0/NaN）时不要把节点写成 0×0 —— 那会让整块底图消失且不报错。
        if (!(artWidth > 0) || !(artHeight > 0)) return;
        const { width, height } = territoryMapContentSize(
            input.layout, this.contentPaddingBottom, this.contentPaddingTop);
        if (!(width > 0) || !(height > 0)) return;
        const scale = Math.max(width / artWidth, height / artHeight);
        this.mapBackground.node.getComponent(UITransform)
            .setContentSize(artWidth * scale, artHeight * scale);
        // 波光与底图**同尺寸**：小一圈就会在滚到边缘时露一条「没有波光的海」。
        this.seaWaves.sync(artWidth * scale, artHeight * scale);
        this.rebuildPageBackground(frame, artWidth * scale, artHeight * scale);
    }

    // ============================================================
    // 页面级地形底图（视口 Mask 之外那一条「直接露出地图」）
    // ============================================================

    /**
     * 重建页面底图的铺贴块（帧 / 底图尺寸 / 页面尺寸任一变了才重建）。
     *
     * 每块尺寸 = 底图 cover 后的尺寸（与 `MapBackground` 逐像素同大），逐块按
     * {@link territoryPageBackgroundTiles} 落点、**逐行错缝**——竖缝不连成一条直线。
     *
     * 覆盖率按「底图世界缩放 = 1」算：镜头拉远（`k ≥ 1`）只会让底图更大，不会露底，
     * 所以不用随缩放重建那十几块节点。
     */
    private rebuildPageBackground(frame: SpriteFrame, tileWidth: number, tileHeight: number): void {
        const page = this.pageTransform?.isValid ? this.pageTransform.node : null;
        const pageSize = this.pageTransform?.contentSize;
        if (!page || !pageSize) return;
        const pageWidth = Number.isFinite(pageSize.width) ? pageSize.width : 0;
        const pageHeight = Number.isFinite(pageSize.height) ? pageSize.height : 0;
        if (!(pageWidth > 0) || !(pageHeight > 0)) return;
        const key = `${frame.uuid}|${Math.round(tileWidth)}|${Math.round(tileHeight)}|`
            + `${Math.round(pageWidth)}|${Math.round(pageHeight)}`;
        if (key === this.pageBackgroundKey && this.pageBackgroundNode?.isValid && this.pageBackgroundSprites.length > 0) return;
        const tiles = territoryPageBackgroundTiles(pageWidth, pageHeight, tileWidth, tileHeight);
        if (tiles.length === 0) return;
        this.pageBackgroundKey = key;
        if (!this.pageBackgroundNode?.isValid) {
            const existing = typeof page.getChildByName === 'function'
                ? page.getChildByName(TERRITORY_PAGE_BACKGROUND_NODE)
                : null;
            if (existing?.isValid) {
                this.pageBackgroundNode = existing;
            } else {
                const layer = new Node(TERRITORY_PAGE_BACKGROUND_NODE);
                layer.layer = page.layer;
                page.insertChild(layer, 0);
                this.pageBackgroundNode = layer;
            }
            this.pageBackgroundSprites.length = 0;
        }
        const layer = this.pageBackgroundNode;
        if (!layer?.isValid) return;
        const tileTemplate = this.pageBackgroundTileTemplate?.isValid ? this.pageBackgroundTileTemplate : null;
        for (let index = 0; index < tiles.length; index += 1) {
            let tile = this.pageBackgroundSprites[index];
            if (!tile?.sprite?.isValid) {
                let node: Node;
                let transform: UITransform | null;
                let sprite: Sprite;
                if (tileTemplate) {
                    node = instantiate(tileTemplate);
                    node.name = 'PageBackgroundTile';
                    node.layer = layer.layer;
                    transform = node.getComponent(UITransform);
                    sprite = node.getComponent(Sprite)!;
                    layer.addChild(node);
                } else {
                    node = new Node('PageBackgroundTile');
                    node.layer = page.layer;
                    transform = node.addComponent(UITransform);
                    sprite = node.addComponent(Sprite);
                    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                    sprite.type = Sprite.Type.SIMPLE;
                    sprite.trim = false;
                    layer.addChild(node);
                }
                transform?.setContentSize(tileWidth, tileHeight);
                tile = { sprite, transform };
                this.pageBackgroundSprites[index] = tile;
            }
            tile.sprite.node.active = true;
            tile.sprite.spriteFrame = frame;
            tile.transform?.setContentSize(tileWidth, tileHeight);
            tile.sprite.node.setPosition(tiles[index].x, tiles[index].y, 0);
        }
        // 上一轮多出来的块藏起来（换较小的底图/页面时块数会变少）。
        for (let index = tiles.length; index < this.pageBackgroundSprites.length; index += 1) {
            const tile = this.pageBackgroundSprites[index];
            if (tile?.sprite?.isValid) tile.sprite.node.active = false;
        }
        this.stepPageBackground();
    }

    /**
     * 每帧把页面底图摆到与 `MapBackground` **完全重合**（同世界位置 + 同世界缩放）。
     *
     * 这就是"无缝"的全部秘密：视口里看到的是 `MapBackground`，视口外看到的是这一份，
     * 两者世界变换一致 ⇒ 视口 Mask 的那条边看不出来。滚动 / 推镜都不用单独接线。
     */
    private stepPageBackground(): void {
        const layer = this.pageBackgroundNode;
        const background = this.mapBackground;
        if (!layer?.isValid || !background?.node.isValid) return;
        const position = background.node.worldPosition;
        // 三数值重载：帧循环里不 new Vec3。
        layer.setWorldPosition(position.x, position.y, position.z);
        const scale = background.node.worldScale;
        layer.setWorldScale(scale.x, scale.y, scale.z);
    }

    /**
     * 六边格：按 cellId diff 复用节点。
     *
     * 几何只在**布局本身变了**的时候需要重算 —— 判据用 `layout` 的指纹（格子数 + 包围盒），
     * 而不是 `map.id`：换章节时地图 id 一定会变，但两张行列数相同的图几何完全一样，
     * 按 id 判会白重建一遍（旧实现每秒 `destroyAllChildren` 已经是极端，这里至少不做无用功）。
     * 章节之间行列数常常不同，交界处会有一批新格子与一批废弃格子；diff 只动差异部分，
     * 重叠的 cellId 连节点实例都保持不变。
     */
    private resetChapterPresentation(): void {
        // 章节快照和动画状态按 cellId 保存，切章后这个编号会指向另一格。
        this.hexFlip.reset();
        // 海面波光：底图都换了，漂到哪儿没有继承意义 ⇒ 归零重新开始。
        this.seaWaves.reset();
        // 生成动画同理：格子节点要重建，按压缩放 / 半透明留在旧节点上会「烂掉一格」；
        // 快照一并作废 ⇒ 新图首帧只做快照，不会把整张图当成"刚生成"。
        this.hexSpawn.reset();
        // 换色同理：两个临时层留在旧节点上会「烂掉一格」（藏起来的格根地皮也不会自己回来）；
        // 破冰标志一并作废 ⇒ 新图首帧只做快照，不会把整张图当成"刚通关"。
        this.hexRecolor.reset();
        this.recolorBootstrapped = false;
        // 旧章地图云清空；切章转场的云盖由页面驱动，继续盖到新章就绪。
        this.clouds.reset();
        this.cloudCells.length = 0;
        this.cloudIcons.clear();
        this.cloudCellsKey = '';
        this.cloudPreviewCells = EMPTY_CELL_SET;
        this.cloudPreviewCellsSource = null;
        this.revealedSnapshot.clear();
        this.unlockedSnapshot.clear();
        this.spawnBootstrapped = false;
        this.cachedMapSites = null;
        this.cachedSiteByCell.clear();
        this.cachedCandidateSource = undefined;
        this.cachedCandidateCells.clear();
        this.cachedRevealedSource = null;
        this.cachedRevealedCells.clear();
        this.stationSeen.clear();
        this.cachedOpenableSource = null;
        this.cachedOpenableCells.clear();
        this.cachedPendingSource = null;
        this.cachedPendingCells.clear();
        this.cachedFixedPendingSource = null;
        this.cachedFixedPendingCells.clear();
        this.resetGains();
        // 「预告首领关」过场同理：被压住的格、镜头基准、已看快照都要作废，否则新图首帧会
        // 带着旧图的"压住集合"渲染（表现为新章前几格永久不出现）。
        this.cancelPreviewCinema();
        this.clearGhosts();
        for (const lock of this.hexLocks.values()) lock.node.active = false;
        // 战斗城墙按本章格子位置重算：旧章的摆放缓存与可见碎片全部作废（同一帧的 `paintHexes` 会重建）。
        this.clearBattleWalls();
        this.monsterPatrolView?.clear();
        this.bossGuardView?.clear();
        this.rescueHeroView?.clear();
        this.bonusCardView?.clear();
        this.startModelView?.clear();
        this.clearRescueCage();
        this.characterEmoteView?.clear();
        this.stageRewardView?.clear();
        this.deferredStageRewardFlights.length = 0;
        this.rescueHeroPops.clear();
        this.rescueBubbleView?.clear();
        this.conditionBubbleView?.clear();
        this.bubbleAlternates = false;
        this.bubbleClock = 0;
        // 第 186d 批的「刚解锁格」与累计数基线一起作废：换章后整图都从锁变亮，那不是玩家解锁。
        this.unlockedFlightCells.length = 0;
        this.lastConditionOpened = -1;
        // 整页过场同理（云盖层是真的盖住整屏，不作废会一直挡着新章节）。
        this.endBattleIntro();
        this.stopChestPlay();
        // 换章 ⇒ 引导抖动的目标格指向的是**旧图**的编号（同一编号在新图是另一格），
        // 必须收干净；页面在新章滚完镜头后会重新设一个。
        this.clearGuideShake();
        // 网格被重建 ⇒ 上一条转场留下的位移没有意义了（新图要按自己的基准摆）。
        // 转场本身在 `renderAll` **之后**才重新写偏移，所以这里归零不会打架。
        this.resetChapterSwitchOffset();
        this.tapFeedback?.stop();
        this.openedRandomCells.clear();
        this.hexFlipBootstrapped = false;
        // 宝箱「刚生成」的快照同理作废：换章后新图上**本来**就摆着宝箱的格子不算「刚生成」，
        // 不清会把它们全当成新增、一格抖一下。
        this.chestCells.clear();
        this.stationsReady = false;
        // 还没抖的宝箱排队也作废（格子节点会被重建，留着会抖到别人身上）。
        this.chestSpawnDelay.clear();
        // 在跳的宝箱提示同理：换章后站点视图会被销毁/复用，留在半空的偏移与"气泡抑制"
        // 会挂到新图上同名 cellId 的那一格（症状：某只宝箱一直浮着、气泡永远不出现）。
        this.clearChestHint();
        // 在摇的锁同理：换章后 `hexLocks` 会被重建/复用，留着的秒表会去写别人那颗锁的缩放。
        this.lockShakes.clear();
        // 待办建筑跟着作废：格子节点会被重建，留着会让新图上的同名格「永远等一个不会播完的翻转」。
        this.pendingBuildingReveal.clear();
        this.pendingBuildingRender.clear();
    }

    private syncGrid(input: ITerritoryMapRenderInput): void {
        if (input.layout === this.gridLayout) {
            this.paintHexes(input);
            return;
        }
        this.gridLayout = input.layout;
        const seen = this.hexGrid.syncLayout(
            this.gridLayer,
            this.hexPrefab,
            input.layout.points,
            input.layout.paintOrder,
            {
                isFlipPlaying: (node) => this.hexFlip.isPlaying(node),
                resetFlip: () => this.hexFlip.reset(),
                stopRecolor: (node) => this.hexRecolor.stop(node),
                stopSpawn: (node) => this.hexSpawn.stop(node),
            },
        );
        // 锁标住在独立的 `HexLockLayer` 里，不会跟着格子节点一起销毁 —— 单独清。
        // 本轮没露出来（`seen` 里有、只是 `active = false`）的格要留着节点，别当淘汰。
        for (const [cellId, sprite] of this.hexLocks) {
            if (seen.has(cellId)) continue;
            this.hexLocks.delete(cellId);
            // 这颗锁被淘汰 ⇒ 摇晃秒表作废（留着的会去写一个已销毁的节点）。
            this.lockShakes.delete(cellId);
            sprite.node.destroy();
        }
        this.paintHexes(input);
    }

    /**
     * 格心 → **格内内容的视觉中心**（= 2.5D 地皮的可见台面中心）。
     *
     * 改回 `y + HEX_GRID_CONTENT_LIFT`（此前按「建筑坐标 == 格子节点坐标」
     * 的字面口径做过恒等映射，结果视觉偏下）。
     *
     * 恒等映射看起来是「不居中」
     *
     * 地块底图 `img_land_01_gray` 是 **130×119 的 2.5D 立体图**，但**可见台面只有上面一块**：
     * 逐行扫 alpha 实测台面亮面占 **y = 2 ~ 91**（高 90px，正好等于 `HEX_GRID_FACE_HEIGHT`），
     * 下面 28px 是侧壁。而 `Sprite` 锚点在**整图中心 y = 59**
     * ⇒ 台面中心（46.5）比锚点高 **12.5px** —— 正是 `HEX_GRID_CONTENT_LIFT` 的值。
     *
     * 所以：建筑摆在锚点（恒等映射）上，就比「人眼看到的格子中心」低 12.5px。
     * 截图逐格实测偏差 **13 ~ 23 美术px** = 这 12.5 恒定项 + 逐图 trim 偏移
     * （后者由 `TerritoryStationView.applyIconPlacement` 抵消）。
     *
     * **格子节点本身的位置不动**（`syncGrid` 仍是 `setPosition(point.x, point.y, 0)`）——
     * 那是蜂窝几何的一部分（行距 90 / 列距 92.25 都以它为准），偏移的只有「格内内容」。
     * 判据见 `tests/territory-cell-center-align.test.ts`。
     */
    private cellCenter(point: ITerritoryMapPoint): ITerritoryMapPoint {
        return { x: point.x, y: point.y + HEX_GRID_CONTENT_LIFT };
    }

    // ───────── 引导光圈用的只读查询（不改任何渲染状态） ─────────

    /** 已建出来的格子 id（按渲染顺序）。引导按「第一个还没拥有的」挑焦点。 */
    getCellIds(): readonly number[] {
        return Array.from(this.hexNodes.keys());
    }

    /** 引导跟随真实格节点，位置与缩放仍由地图唯一维护。 */
    getGuideCellNode(cellId: number): Node | null {
        return this.hexNodes.get(cellId) ?? null;
    }

    /**
     * 某格的关卡编号气泡节点（`1-1`）；没站点 / 气泡还没建 / 当前不显示 ⇒ `null`。
     *
     * 只给引导用：气泡挂在 `StationBadgeLayer`（不是地块的子节点），光圈要把它一起囊括，
     * 必须单独拿到这个节点并与地块做并集高亮。
     */
    getLevelBubbleNode(cellId: number): Node | null {
        return this.stationViews.get(cellId)?.getLevelBubbleNode() ?? null;
    }

    /**
     * 某格头顶当前在显示的全部讲话气泡节点（关卡编号 / 「救救我！」/「解锁条件」）。
     *
     * 三者都挂在 `StationBadgeLayer`，与地块不是父子；引导光圈要把它们**一起并进包围盒**，
     * 否则六边形描边会直接横穿气泡（2026-12-18 用户截图：6-1 的橙色框压在「救救我！」上）。
     * 救援与条件气泡同格交替显示，只收录 `activeInHierarchy` 的那颗，避免拿隐藏气泡撑大光圈。
     */
    getGuideBubbleNodes(cellId: number): readonly Node[] {
        const nodes: Node[] = [];
        const level = this.getLevelBubbleNode(cellId);
        if (level) nodes.push(level);
        const rescue = this.rescueBubbleView?.getBubbleNode(cellId) ?? null;
        if (rescue && rescue.activeInHierarchy) nodes.push(rescue);
        const condition = this.conditionBubbleView?.getBubbleNode(cellId) ?? null;
        if (condition && condition.activeInHierarchy) nodes.push(condition);
        return nodes;
    }

    /**
     * 某格的世界坐标；这格还没建出来（不在本屏 / 被裁剪）⇒ `null`。
     *
     * 只读：不创建节点、不改渲染状态。引导光圈靠它叠到地块上。
     */
    getCellWorldPosition(cellId: number): Vec3 | null {
        const node = this.hexNodes.get(cellId);
        if (!node || !node.isValid) return null;
        // 必须先刷世界矩阵：地图是分帧建格的，刚 create 出来的节点 `_worldMatrix` 还是脏的，
        // 直接读 `worldPosition` 会拿到**内容层局部坐标**（实测过：算出来的光圈位置是
        // (-646, 1424)，整个跑到屏幕外）。`updateWorldTransform()` 会把父链一起算到位。
        node.updateWorldTransform();
        return node.worldPosition.clone();
    }

    private resolveSiteByCell(sites: readonly TerritorySite[]): Map<number, TerritorySite> {
        if (this.cachedMapSites !== sites) {
            this.cachedMapSites = sites;
            this.cachedSiteByCell.clear();
            for (let i = 0; i < sites.length; i += 1) {
                const site = sites[i];
                this.cachedSiteByCell.set(site.cellId, site);
            }
        }
        return this.cachedSiteByCell;
    }

    private resolveCandidateCells(candidateSource: readonly number[] | undefined): Set<number> {
        if (this.cachedCandidateSource !== candidateSource) {
            this.cachedCandidateSource = candidateSource;
            this.cachedCandidateCells.clear();
            if (candidateSource) {
                for (let i = 0; i < candidateSource.length; i += 1) {
                    this.cachedCandidateCells.add(candidateSource[i]);
                }
            }
        }
        return this.cachedCandidateCells;
    }

    private resolveRevealedCells(revealedCells: readonly number[]): Set<number> {
        if (this.cachedRevealedSource !== revealedCells) {
            this.cachedRevealedSource = revealedCells;
            this.cachedRevealedCells.clear();
            for (let i = 0; i < revealedCells.length; i += 1) {
                this.cachedRevealedCells.add(revealedCells[i]);
            }
        }
        return this.cachedRevealedCells;
    }

    private resolveOpenableCells(cells: readonly number[]): ReadonlySet<number> {
        if (this.cachedOpenableSource !== cells) {
            this.cachedOpenableSource = cells;
            this.cachedOpenableCells.clear();
            for (let i = 0; i < cells.length; i += 1) {
                this.cachedOpenableCells.add(cells[i]);
            }
        }
        return this.cachedOpenableCells;
    }

    private resolvePendingCells(cells: readonly number[]): ReadonlySet<number> {
        if (this.cachedPendingSource !== cells) {
            this.cachedPendingSource = cells;
            this.cachedPendingCells.clear();
            for (let i = 0; i < cells.length; i += 1) {
                this.cachedPendingCells.add(cells[i]);
            }
        }
        return this.cachedPendingCells;
    }

    private resolveFixedPendingCells(cells: readonly number[] | undefined): ReadonlySet<number> {
        if (!cells || cells.length === 0) return EMPTY_CELL_SET;
        if (this.cachedFixedPendingSource !== cells) {
            this.cachedFixedPendingSource = cells;
            this.cachedFixedPendingCells.clear();
            for (let i = 0; i < cells.length; i += 1) {
                this.cachedFixedPendingCells.add(cells[i]);
            }
        }
        return this.cachedFixedPendingCells;
    }

    /**
     * 格子**地皮 + 格面框**：按 cellId 状态选地皮、叠一张框。幂等，可重复调用。
     *
     * · **地皮**五档（2026-12-14 第 209 批美术交齐三张同构 128×126 地皮；
     * 2026-12-16 加主线连接路橙色 `tileRoad` = `img_land_04`）——
     * **被前置卡住** ⇒ `tileGray`（`img_land_03` 灰地皮，**最优先**）/
     * **主线连接路格** ⇒ `tileRoad`（`img_land_04` 橙色，缺图退回草地）/
     * 已通关 / 已领取 / 已开启（`passed`）⇒ `tileCleared`（`img_land_01` 草地）/
     * 其余（已解锁未通关、可激活的随机资源格 / 固定资源格 / 关卡·首领·异步·巡逻、中立空地）⇒
     * `tileLocked`（`img_land_02` 红）。
     * 2026-12-16 第 252 批：随机格可激活时也回红台面 —— 只有 `passed` 后才是草地
     * （第 212 批「可激活的随机格即绿」只在 250~251 批之间保留过，现已作废）。
     * 原先的「一张灰图 + 三色 tint（已占领绿 / 有站点金 / 中立米）」整体删除：成品美术图自带明暗，
     * 再乘色会发脏，状态改由「哪张地皮 + 哪个框」表达。
     * · **格面框**表达「这里要花银币 / 这里有东西可打」：
     * **需要银币激活**（前置满足、没花钱，这一格正显示「银币 icon + 数字」）⇒ **红 `frame_01`**，
     * 与关卡地块一致（2026-12-14 第 201 批；原先是「一块素橙台面」，读起来像荒地）；
     * **已解锁未通关** ⇒ 站点类型决定用哪张（首领 `frame_01` 红 / 普通关卡**同样用 `frame_01` 红**
     * （原 `frame_03` 紫）/ 异步关卡 2026-12-14 起也是 `frame_01` 红（原 `frame_02` 橙）/
     * 宝箱 `fram_02` 蓝）。
     * 需求原文后半句「**通关了，fram 要去掉，用 img_land_01**」就是这里的 `passed ⇒ 不叠框`。
     * 🔴 第 212 批只动**地皮**：资源格可激活时是「绿台面 + 红 `frame_01`」，
     * 框层口径一个字没改（红框＝这里要花银币，与站点类型无关）。
     * · **「被前置卡住」** ⇒ 换 `tileGray` 灰地皮、**不叠任何框**：
     * 2026-12-02 那轮美术只给格面（126×95），灰曾压在框层（`frame_04`）；本次给了带侧壁的
     * 完整灰地皮，灰回到地皮层。灰格与邻居同高同厚度，比一层覆盖图干净。
     */
    private nodeLockInput: ITerritoryMapRenderInput | null = null;
    private nodeLockCells: ReadonlySet<number> = EMPTY_CELL_SET;

    private resolveNodeLockCells(input: ITerritoryMapRenderInput): ReadonlySet<number> {
        if (this.nodeLockInput !== input) {
            this.nodeLockCells = territoryNodeLockCells(input.map.sites, input.lockBlockedCells);
            this.nodeLockInput = input;
        }
        return this.nodeLockCells;
    }

    private paintHexes(input: ITerritoryMapRenderInput): void {
        const revealed = this.resolveRevealedCells(input.revealedCells);
        const siteByCell = this.resolveSiteByCell(input.map.sites);
        const candidateCells = this.resolveCandidateCells(input.map.randomSites?.candidateCells);
        const lockFrame = input.art.lockIcon;
        // 锁只挂在「被前置卡住」的格上（前置没打通 / 前置宝箱没点开 / 随机格四周没开）。
        // 不拿 `siteOpenableCells` 反推：那份含「银币/体力够不够」，会把缺钱也画成锁。
        // 一个节点**只画一处 UI、就在承载格上**（「如果是未解锁，整个关卡节点
        // 就只有建筑虚影上显示锁住的 icon；如果是可激活，就只有建筑虚影显示银币和数值，
        // 不会出现锁和银币同时存在」）⇒ 组内任一格被卡住，锁都收敛到承载格，空地不画。
        // 战斗节点承载格 = 配 `buildingId` 的格；2026-11-20 起巡逻野怪片区承载格 =
        // 配 `patrolId` 的格（§3.48），两者都由 `territoryNodeCarrierByCell` 给出。
        const lockCells = this.resolveNodeLockCells(input);
        // 「压灰」用的是**逐格**口径，不是上面那份"一个节点一把锁"的收敛集合：
        // 7 格的首领节点只有承载格画锁，但这 7 格都得灰 —— 只灰一格会读成"这格特殊"。
        // 还要铺开 `footprint`：`chapter_02` 起「一关 = 一块 5~10 格的 footprint」，模型只把
        // 锚点格列进 `lockBlockedCells`，不铺开的话整片里只有那一格变灰（其余仍是橙色台面）。
        const blockedCells = new Set<number>(input.lockBlockedCells ?? []);
        for (const site of input.map.sites) {
            if (!blockedCells.has(site.cellId)) continue;
            for (const cell of site.footprint ?? []) blockedCells.add(cell);
        }
        // 同一关卡节点（同 configId 的战斗站点组）的地块要**一起换状态色**：组内任一格
        // 被前置卡住 ⇒ 整片一起灰，解锁那帧也一起换回颜色。`chapter_01` 的 1-1 是
        // 「327 + 328 两个单格站点共用一个 configId」，只铺 footprint 补不到这种兄弟格。
        for (const cell of territoryNodeGreyCells(input.map.sites, blockedCells)) {
            blockedCells.add(cell);
        }
        // 地皮与外框状态判据统一对齐到节点承载格，当前地块节点仍绑定其自身 cellId。
        const stateCellByCell = territoryNodeStateCellByCell(input.map.sites);
        // 巡逻区是「同 battleId 整片共享通关」，逐格 `isOwned` 只能绿掉占点那一格。
        const patrolPassedCells = input.patrolPassedCells ?? EMPTY_CELL_SET;
        const mainRoadCells = input.mainRoadCells ?? EMPTY_CELL_SET;
        const recolors: ITerritoryHexRecolorPending[] = [];
        const battleWallGroups = this.resolveBattleWallGroups(input.map.sites);
        const battleWallCells: number[] = [];
        for (const [cellId, node] of this.hexNodes) {
            node.active = revealed.has(cellId);
            if (!node.active) {
                const lock = this.hexLocks.get(cellId);
                if (lock) lock.node.active = false;
                this.lockPops.delete(cellId);
                this.lockShakes.delete(cellId);
                this.unlockTransitions.delete(cellId);
                continue;
            }
            // `?.`：渲染输入的 `layout` 在「只测地皮/框」的用例里是缺的（它们不关心坐标）。
            const point = input.layout?.points?.get(cellId);
            // 节点内的地块统一用**代表格**的进度判状态：同一片 1-1 不许一格灰一格褐、
            // 也不许红框只挂在其中一格上。节点外的格子仍是自己（get 不到 ⇒ 退化为 cellId）。
            const stateCellId = stateCellByCell.get(cellId) ?? cellId;
            const passed = this.isCellPassed(stateCellId, input, siteByCell, candidateCells, patrolPassedCells);
            // 这一格是不是「被前置卡住」，两套口径**同源判定、分别取集合**（见两个函数的注释）：
            // · `lockCell`：锁标画在哪（节点收敛到承载格）；
            // · `greyCell`：地皮置灰到哪些格（逐格，整片都灰）。
            const lockCell = this.isHexLockCell(cellId, input, passed, lockCells);
            const greyCell = this.isStructurallyBlocked(stateCellId, input, passed)
                && blockedCells.has(cellId);
            // 战斗城墙（§268/§269）：围**未通过**的战斗格 —— 红格与前置卡住的灰格都围
            // （灰格同样带战斗配置 id、同样是还没打通的战斗地块）；同片内格整片状态一致 ⇒
            // 通过后这里不再收集，城墙随下一拍渲染消失。
            if (!passed && battleWallGroups.has(cellId)) battleWallCells.push(cellId);
            // 未解锁格：格面正中一枚锁（露出来但还没开的格才有它，见 `isHexLockCell`）。
            // 锁住在独立的 `HexLockLayer` 上（不是格子子节点）—— 否则会被建筑/价格/编号压住。
            // 锁美术缺失时整支不显示，此时地皮**照样置灰**：灰表达的是"这格被卡住"，
            // 不依赖那张图在不在（美术缺失也不该让状态从画面上消失）。
            this.applyHexLock(cellId, lockCell && !!lockFrame && !!point, lockFrame, point);
            // 地皮：被前置卡住 ⇒ 灰地皮（最优先，卡住的格连价格都不显示）；
            // 主线连接路（起点 + 已通过主线关卡 + 1 格宽连接路）⇒ 橙色 `tileRoad`（缺图退回草地）；
            // 通关（`passed`，含领完 / 开完 / 随机格已开启）⇒ 草地；
            // 其余（已解锁未通关 / 可激活的随机格·固定资源格·关卡·首领·异步·巡逻 / 中立空地）⇒ 红台面。
            // 2026-12-16 第 252 批：随机格也改回「未通过红台面」，只有 `passed` 后才给草地
            // （此前第 212 批「可激活的随机格即绿」已作废）。
            // 可激活这一档**不叠任何框**（§205）：红就是红、绿就是绿，状态只由地皮颜色表达。
            // 「重新加载颜色」不再需要额外的换色动作：前置一满足 `greyCell` 就变假，
            // 地皮同一帧换回自己那一档（通过 ⇒ 草地，其余 ⇒ 红台面）—— 那一拍的换色动效由
            // `shouldRecolor` / `hexRecolor` 播（旧地皮缩小淡出、新地皮放大淡入，与地块生成同一套）。
            const nextFrame = greyCell
                ? input.art.tileGray ?? input.art.tileLocked
                : mainRoadCells.has(cellId)
                    ? input.art.tileRoad ?? input.art.tileCleared
                    : passed
                        ? input.art.tileCleared
                        : input.art.tileLocked;
            const item = this.hexGrid.itemOf(node);
            // 换色判据要的是「**写之前**那一帧」—— `applyTileFrame` 一写就没有可 diff 的东西了。
            const fromFrame = item?.groundFrame ?? null;
            const recoloring = !input.isInitialCellSync && this.shouldRecolor(cellId, node, fromFrame, nextFrame);
            this.applyTileFrame(node, nextFrame);
            if (this.hexRecolor.isPlaying(node)) {
                this.hexRecolor.hideGround(node, item);
            }
            if (recoloring) {
                recolors.push({
                    cellId,
                    node,
                    from: fromFrame,
                    to: nextFrame,
                    x: point?.x ?? 0,
                    y: point?.y ?? 0,
                });
            }
            // 框写到当前格，但「叠不叠、叠哪张」按节点代表格判 ⇒ footprint 格、
            // 非建筑兄弟格都跟着承载格一起出现 / 消失红色 `frame_01`。
            // 「被前置卡住」优先：整片灰**地皮**（逐格判，一个节点只有承载格画锁，但整片都得灰）。
            // 2026-12-14 第 209 批：灰回到地皮层（`tileGray`）后，卡住的格**一格框都不叠** ——
            // 红框压在灰地皮上读成「这里能打」，与"被卡住"直接矛盾。
            const frame = greyCell
                ? null
                : this.hexFrameOf(stateCellId, input, siteByCell, passed);
            this.applyHexFrame(cellId, frame);
        }
        this.syncHexRecolor(recolors);
        // 破冰：**首帧只做快照**（进页面 / 换章时整图的地皮帧都会"从 null 变成正式帧"）。
        this.recolorBootstrapped = true;
        this.syncHexSpawn(input, revealed);
        this.syncBattleWalls(input, battleWallCells);
    }

    /**
     * 这一格要不要显示「未解锁」锁标（蓝湖新版大地图）。
     *
     * 锁表达的是「**被条件卡住、打不开**」，不是「还没开」、更不是「钱不够」。判据：
     * ① 露出来了（`paintHexes` 循环本就只走 revealed）；
     * ② 没通关（`passed` ⇒ 草地，压锁会读成「又被锁回去」）；
     * ③ 没解锁 / 没占领；
     * ④ 在 `lockBlockedCells` 里 —— 前置没打通（配图那种「PVP 关卡通关后解锁」）
     * 或随机格四周没有已开格。
     *
     * **不许**拿「可开启集合取反」当判据：`siteOpenableCells` / `randomResourceOpenableCells`
     * 含银币/体力，取反 ⇒ 缺钱就整图上锁「随机格子能点的也上锁了」。
     * 也不按「有没有内容」过滤：带建筑、带银币价格的被卡住格同样叠锁。
     * 锁标帧缺失（美术没交 / 进包失败）⇒ 整支不显示，只留泥土台面；不要退回别的图。
     */
    private isHexLockCell(
        cellId: number,
        input: ITerritoryMapRenderInput,
        passed: boolean,
        lockCells: ReadonlySet<number>,
    ): boolean {
        if (!lockCells.has(cellId)) return false;
        return this.isStructurallyBlocked(cellId, input, passed);
    }

    /**
     * 「这一格被前置卡住、打不开」的**逐格**判据（锁标与地皮置灰的共同底座）。
     *
     * 三条与 `lockBlockedCells` 无关的排除，缺一条都会误判：
     * · `passed` ⇒ 已经通关，只是被条件集合残留（草地块压锁会读成"又被锁回去"）；
     * · `pending` ⇒ 请求在途，服务端还没确认，"锁"只是暂时的；
     * · 已解锁 / 已占领 ⇒ 已经开了，锁与灰都该收。
     *
     * 只判「这一格」本身，**不碰节点收敛** —— 收不收敛是调用方的事（锁标收敛到承载格、
     * 地皮置灰逐格全灰，见 `paintHexes` 里那两句注释）。
     */
    private isStructurallyBlocked(cellId: number, input: ITerritoryMapRenderInput, passed: boolean): boolean {
        if (passed) return false;
        // `pending` 的格是在请求里（loading），不是锁着 —— 模型那一份还没被服务端确认。
        if (input.pendingRandomResourceCells && this.resolvePendingCells(input.pendingRandomResourceCells).has(cellId)) {
            return false;
        }
        if (this.resolveFixedPendingCells(input.pendingFixedResourceCells).has(cellId)) return false;
        return !input.progress.isCellUnlocked(cellId) && !input.progress.isOwned(cellId);
    }

    /** 战斗片归属表（按 `sites` 引用缓存：同一章 / 同一进度下反复 `paintHexes` 不重算）。 */
    private resolveBattleWallGroups(sites: readonly TerritorySite[]): ReadonlyMap<number, string> {
        if (this.battleWallGroupSites !== sites) {
            this.battleWallGroupSites = sites;
            this.battleWallGroupByCell = territoryBattleWallGroupByCell(sites);
        }
        return this.battleWallGroupByCell;
    }

    /** 清空城墙绘制缓存（换章 / 销毁）。 */
    private clearBattleWallCache(): void {
        this.battleWallLayout = null;
        this.battleWallCellsKey = '';
        this.battleWallFramesRef = null;
        this.battleWallGroupSites = null;
        this.battleWallGroupByCell = new Map();
    }

    /** 隐藏全部城墙碎片并作废缓存（下一拍 `paintHexes` 按新布局 / 新状态重画）。 */
    private clearBattleWalls(): void {
        for (const sprite of this.battleWallSprites) {
            if (sprite.node?.isValid) sprite.node.active = false;
        }
        this.clearBattleWallCache();
    }

    /**
     * 懒建战斗城墙层：`MapLayer` 的子节点，插在 `GridLayer` 之后、`StationIconLayer` **之前**。
     *
     * 对齐战斗内 `ZCGameBoard` 的层级（`HexLayer → OutlineLayer → PermanentWallLayer → … → BuildingOverlay`）：
     * 墙压在所有地块之上、建筑 / 宝箱 / 怪物 / 编号之下；且在 `MapLayer` 内 ⇒ 随地图缩放、
     * 内容层留白平移（`applyContentShift`）与云层遮罩一起走。
     */
    private ensureBattleWallLayer(): Node | null {
        if (this.battleWallLayer?.isValid) return this.battleWallLayer;
        const parent = this.gridLayer?.parent;
        if (!parent) return null;
        let layer = parent.getChildByName(TERRITORY_BATTLE_WALL_LAYER);
        if (!layer) {
            layer = new Node(TERRITORY_BATTLE_WALL_LAYER);
            layer.layer = this.gridLayer.layer;
            // 首次渲染已应用留白偏移，懒建的图层要立即跟地块层对齐。
            layer.setPosition(0, this.gridLayer.position.y, 0);
            layer.setParent(parent);
            layer.addComponent(UITransform);
            // 新节点 append 在末尾（index 最大）⇒ 挪到 StationIconLayer 当前下标 = 插在它前面。
            const above = this.stationIconLayer;
            if (above && above.parent === parent) layer.setSiblingIndex(above.getSiblingIndex());
            else layer.setSiblingIndex(this.gridLayer.getSiblingIndex() + 1);
        }
        this.battleWallLayer = layer;
        return layer;
    }

    private createBattleWallSprite(layer: Node): Sprite {
        const node = new Node(TERRITORY_BATTLE_WALL_PIECE);
        node.layer = layer.layer;
        node.addComponent(UITransform);
        layer.addChild(node);
        const sprite = node.addComponent(Sprite);
        // 与战斗 `ZCWallRenderer` 同口径：CUSTOM 尺寸按「碎片原尺寸 / 3」写，trim=false 不裁透明边。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        return sprite;
    }

    /**
     * 同步战斗地块城墙（幂等，可每次 `paintHexes` 调）。
     *
     * `cells` = `paintHexes` 收集的红色战斗格（已揭示 / 未通过 / 未被前置卡灰 / 属于带战斗配置 id 的战斗片）。
     * 缓存键 = 布局引用 + 排序后的格集合 + 碎片帧表引用：`paintHexes` 每秒全量重走，
     * 状态没变直接跳过；通关变绿 / 换章 / 美术换表才重算摆放。
     */
    private syncBattleWalls(input: ITerritoryMapRenderInput, cells: readonly number[]): void {
        const frames = input.art.battleWallFrames ?? null;
        const sorted = cells.length > 1 ? [...cells].sort((a, b) => a - b) : cells;
        const cellsKey = sorted.join(',');
        if (this.battleWallLayout === input.layout && this.battleWallCellsKey === cellsKey
            && this.battleWallFramesRef === frames) return;
        this.battleWallLayout = input.layout;
        this.battleWallCellsKey = cellsKey;
        this.battleWallFramesRef = frames;
        if (!frames || frames.size === 0 || sorted.length === 0) {
            for (const sprite of this.battleWallSprites) {
                if (sprite.node.active) sprite.node.active = false;
            }
            return;
        }
        const placements = territoryBattleWallPlacements({
            cells: sorted,
            groupByCell: this.battleWallGroupByCell,
            layout: input.layout,
            rows: input.map.rows,
            columns: input.map.columns,
        });
        if (!placements.length) {
            for (const sprite of this.battleWallSprites) {
                if (sprite.node.active) sprite.node.active = false;
            }
            return;
        }
        const layer = this.ensureBattleWallLayer();
        if (!layer) return;
        let used = 0;
        for (const placement of placements) {
            const frame = frames.get(placement.part) ?? null;
            if (!frame) continue;
            const sprite = this.battleWallSprites[used] ?? this.createBattleWallSprite(layer);
            this.battleWallSprites[used] = sprite;
            if (sprite.node.parent !== layer) sprite.node.setParent(layer);
            sprite.node.active = true;
            // 按摆放表顺序排 sibling：y 大的先画、小的后画（与战斗内同一画家序）。
            sprite.node.setSiblingIndex(used);
            sprite.node.setPosition(placement.x, placement.y, 0);
            if (sprite.spriteFrame !== frame) {
                sprite.spriteFrame = frame;
                const size = frame.originalSize;
                if (size && size.width > 0 && size.height > 0) {
                    sprite.node.getComponent(UITransform)?.setContentSize(
                        size.width / TERRITORY_BATTLE_WALL_ART_DENSITY,
                        size.height / TERRITORY_BATTLE_WALL_ART_DENSITY,
                    );
                }
            }
            used += 1;
        }
        for (let index = used; index < this.battleWallSprites.length; index += 1) {
            const sprite = this.battleWallSprites[index];
            if (sprite.node.active) sprite.node.active = false;
        }
    }

    /**
     * 懒建锁标层：`MapLayer` 的子节点，插在 `StationBadgeLayer`（气泡层）**之前**。
     *
     * `MapLayer` 的兄弟顺序是
     * `GridLayer → StationIconLayer → StationGhostLayer → StationCaptionLayer → StationTextLayer → StationBadgeLayer → HexLockLayer → StationHitLayer`，
     * 挂在格子里会被建筑图、银币数字、关卡编号整片压住 ⇒ 只剩空地上看得见锁。
     *
     * 「锁的 UI 层级要在**宝箱气泡 UI 的下层**」。原先插在 `StationHitLayer`
     * 之前（= 压住气泡），锁定格自己那颗气泡（宝箱的「体力 icon + 数量」、关卡编号）会被锁啃掉一块。
     * 现在落位「**价格之上、气泡之下**」：
     * · 仍压在 `StationCaptionLayer`（银币底条）/ `StationTextLayer`（数字）之上 ——
     * §3.31 那 1s 过渡的前半段就是靠它挡住还没长好的价格；
     * · 但气泡层（`StationBadgeLayer`）永远压得住锁，气泡的尖角/尾巴不会被切。
     *
     * 只在第一次建的时候排一次序 —— 反复 `setSiblingIndex` 会因为基准节点自己也在挪而漂移。
     */
    private ensureHexLockLayer(): Node | null {
        if (this.hexLockLayer?.isValid) return this.hexLockLayer;
        const parent = this.gridLayer.parent;
        if (!parent) return null;
        let layer = parent.getChildByName(TERRITORY_HEX_LOCK_LAYER);
        if (!layer) {
            layer = new Node(TERRITORY_HEX_LOCK_LAYER);
            layer.layer = this.gridLayer.layer;
            // 首次渲染已应用留白偏移，懒建的图层要立即跟地块层对齐。
            layer.setPosition(0, this.gridLayer.position.y, 0);
            layer.setParent(parent);
            layer.addComponent(UITransform);
            // 新节点 append 在末尾（index 最大）⇒ 挪到气泡层当前下标 = 插在它前面（= 在气泡下层）。
            // 气泡层缺失时退回命中层之前（宁可按老口径压在内容上，也不能没有锁）。
            const above = this.stationBadgeLayer ?? this.stationHitLayer;
            if (above && above.parent === parent) layer.setSiblingIndex(above.getSiblingIndex());
        }
        this.hexLockLayer = layer;
        return layer;
    }

    /**
     * 写一格锁标的显隐 / 位置 / 帧。幂等，可重复调用。
     *
     * @param point 格心（`layout.points` 里的格根坐标，不是台面中心）
     */
    private applyHexLock(
        cellId: number,
        show: boolean,
        frame: SpriteFrame | null,
        point: ITerritoryMapPoint | undefined,
    ): void {
        let sprite = this.hexLocks.get(cellId);
        if (!show || !frame || !point) {
            // 锁要摘了 / 这一帧不画 ⇒ 摇晃就地收掉并复位缩放（否则池化复用后下一把锁以小尺寸长出来）。
            this.stopLockShake(cellId);
            if (sprite && sprite.node.active) {
                // 「锁消失」正在演这一格的退场（1s：1 → 1.2 → 0）：**不许**在这里掐掉，
                // 收尾（缩到 0 再关节点）由 `stepUnlockTransitions` 负责。
                // `paintHexes` 每秒全量走一遍，不挡这一下就会让消失的锁闪回一帧再消失。
                if (this.unlockTransitions.has(cellId)) return;
                sprite.node.active = false;
                // 上一帧还看得见、这一帧摘掉 ⇒ 「未解锁 → 可激活」。记下来给同一帧的
                // `syncStations` 起播过渡（它比本函数晚，见 `lockVanishedCells`）。
                this.lockVanishedCells.add(cellId);
            }
            return;
        }
        const layer = this.ensureHexLockLayer();
        if (!layer) return;
        let createdNow = false;
        if (!sprite) {
            const lockTemplate = this.hexLockTemplate?.isValid ? this.hexLockTemplate : null;
            if (lockTemplate) {
                const node = instantiate(lockTemplate);
                node.name = `Lock_${cellId}`;
                node.layer = layer.layer;
                node.setParent(layer);
                sprite = node.getComponent(Sprite)!;
            } else {
                const node = new Node(`Lock_${cellId}`);
                node.layer = layer.layer;
                node.setParent(layer);
                node.addComponent(UITransform);
                const created = node.addComponent(Sprite);
                // `RAW`：31×43 按帧原样显示，别写死宽高（换图不用改代码）。
                created.trim = false;
                created.sizeMode = Sprite.SizeMode.RAW;
                sprite = created;
            }
            this.hexLocks.set(cellId, sprite);
            createdNow = true;
        }
        if (sprite.node.parent !== layer) sprite.node.setParent(layer);
        // 「刚出现」= 这一帧才建出来，或上一帧还是关着的（这个函数每帧都会对每格走一遍）。
        // 必须带上 `createdNow`：`new Node` 默认 `active = true`，只看 active 会把
        // 「第一次长出来的锁」判成"早就有了" ⇒ 过场里那一下弹跳永远不播。
        const appearing = createdNow || !sprite.node.active;
        sprite.node.active = true;
        // 又锁回去了（前置被退回 / 换章重算）：半路的退场就地收掉 —— 否则两套曲线会抢这一颗
        // 节点的 `scale`（下面那句自愈只在"没在播"时才把缩放掰回 1，会被过渡反复覆盖）。
        if (this.unlockTransitions.delete(cellId)) this.stationViews.get(cellId)?.setConditionSpawnScale(1);
        // 与格面框同轴：2.5D 台面的视觉中心（格根 + `HEX_GRID_CONTENT_LIFT`），不是格根。
        sprite.node.setPosition(point.x, point.y + HEX_GRID_CONTENT_LIFT, 0);
        sprite.spriteFrame = frame;
        // 「预告首领关」过场放开的那一帧：锁跟着弹出来（0.55 → 1.12 → 1，0.2s），
        // 与虚影淡入同一时刻起手（原文「建筑虚影和锁同时生成动画」）。
        if (appearing && this.previewCinemaRevealPending) {
            this.lockPops.set(cellId, 0);
            sprite.node.setScale(0.55, 0.55, 1);
        } else if (!this.lockPops.has(cellId) && !this.lockShakes.has(cellId) && sprite.node.scale.x !== 1) {
            // 自愈：弹跳 / 摇晃演到一半被打断（换章 / 视图复用）时，别把这颗锁永远留在缩放态。
            sprite.node.setScale(1, 1, 1);
        }
    }

    /**
     * 这一格要不要播「换色」。
     *
     * 判据 = 地皮**帧 → 帧**真的变了，且这一格上一帧就看得见，且没被翻格 / 生成接管。
     *
     * 刻意**不用** `passed` 翻转：「通关」在四类格上的口径各不相同（起始格 / 随机资源格 /
     * 宝箱 / 战斗站点，见 {@link isCellPassed}），而"地皮换了"是它们的共同结果 ——
     * 只要从泥块变草地就该放这段。
     * 两张帧都要非空：美术刚加载完的那一帧是「null → 正式帧」，那是**整屏误判**的经典来源。
     */
    private shouldRecolor(
        cellId: number,
        node: Node,
        fromFrame: SpriteFrame | null,
        nextFrame: SpriteFrame | null,
    ): boolean {
        if (!this.recolorBootstrapped) return false;
        // 已经在播的格子不重入（`paintHexes` 每秒全量走一遍，而一段换色要 0.36s）。
        if (this.hexRecolor.isPlaying(node)) return false;
        return !!fromFrame && !!nextFrame
            && fromFrame !== nextFrame
            && this.revealedSnapshot.has(cellId)
            && !this.hexFlip.isPlaying(node)
            && !this.hexSpawn.isPlaying(node);
    }

    /**
     * 把本帧攒下的格子**整批**起播。
     *
     * 错峰要按这一批的**簇心**排（见 `territoryHexRecolorDelays`）——
     * 循环里一格一格播就只能按 `hexNodes` 的扫描顺序，屏幕上读成毫无方向的乱序闪烁。
     */
    private syncHexRecolor(pending: readonly ITerritoryHexRecolorPending[]): void {
        if (pending.length === 0) return;
        const delays = territoryHexRecolorDelays(pending);
        for (const entry of pending) {
            this.hexRecolor.play(
                entry.node,
                entry.from,
                entry.to,
                delays.get(entry.cellId) ?? 0,
                this.hexGrid.itemOf(entry.node),
            );
        }
        // 写完帧要**同帧再藏一次**格根地皮：`applyTileFrame` 刚把满尺寸的新地皮写回格根、
        // 并把 `enabled` 置回 true，而换色正把格根地皮藏着 —— 不补这一下，每秒一次的重绘
        // 都会在"长大的新地皮"底下闪出一帧满尺寸的新地皮，读作"闪一下再长"。
        for (const entry of pending) {
            const node = entry.node;
            if (this.hexRecolor.isPlaying(node)) this.hexRecolor.hideGround(node, this.hexGrid.itemOf(node));
        }
    }

    /**
     * 「新地块生成」：本帧**新出现**的格子整批进场。
     *
     * 两条触发（加第二条）
     *
     * | 来源 | 判据 | 场景 |
     * | :-- | :-- | :-- |
     * | 新露出 | `revealed` 里上一帧没有 | 解锁一片新区域 / 云散开 |
     * | **新解锁** | `isCellUnlocked` 这一帧才变 true | 点锁着的关卡格花银币解锁|
     *
     * 第二条不能用第一条代替：`revealed` 本来就含「前沿看得见、还没花钱开」的格子，
     * 关卡格从「锁着（银币 + 数字）」变「已解锁（关卡建筑）」时**前后都在 `revealed` 里**
     * ⇒ 露出集合的 diff 恒为 0，外观直接换、没有过渡，读作"点了一下什么都没发生"。
     *
     * 必须排在 `paintHexes` 的末尾、且**在 `syncFlip` 之前**（`renderMap` 的调用顺序）：
     * · 末尾 ⇒ 格子的 `active` 已经置好，`play` 写起手帧时节点是可见的；
     * · 在 `syncFlip` 之前 ⇒ 同格如果紧接着要翻格（随机资源格），`syncFlip` 里的
     * `hexSpawn.stop()` 能立刻掐掉这层淡入（翻格自己有"新地皮放大填充"，两层叠一起会糊）。
     */
    private syncHexSpawn(input: ITerritoryMapRenderInput, revealed: ReadonlySet<number>): void {
        const progress = input.progress;
        if (!this.spawnBootstrapped || input.isInitialCellSync) {
            this.revealedSnapshot.clear();
            for (const cellId of revealed) this.revealedSnapshot.add(cellId);
            this.unlockedSnapshot.clear();
            for (const cellId of revealed) {
                if (progress.isCellUnlocked(cellId)) this.unlockedSnapshot.add(cellId);
            }
            this.spawnBootstrapped = true;
            // 首帧 / 换章整图都"从锁变亮"，那不是玩家解锁 ⇒ 别给条件气泡补飞图标。
            this.unlockedFlightCells.length = 0;
            return;
        }
        // ① 先攒「本帧要进场的格」：新露出 ∪ 新解锁，去重。
        const entered = new Set<number>();
        for (const cellId of revealed) {
            if (!this.revealedSnapshot.has(cellId)) entered.add(cellId);
        }
        // 新解锁：这一帧才变 true 的格子（解锁前就已露出 ⇒ 上面那条看不见）。
        for (const cellId of revealed) {
            if (!progress.isCellUnlocked(cellId) || this.unlockedSnapshot.has(cellId)) continue;
            entered.add(cellId);
            this.noteUnlockedForFlight(cellId);
        }
        // 关卡胜利通过收进来的格（2026-12-11 第 186e 批）：它们早就在 `revealed` 里、
        // 也早就解锁了，进不了上面两条 diff —— 但同样是「激活」，
        // 条件气泡一样要接一枚地块图标（用户口径「各类关卡胜利通过」也纳入）。
        for (const cellId of input.victoryClaimCells) this.noteUnlockedForFlight(cellId);
        // ② 再过滤成可播的节点
        const fresh: { cellId: number; x: number; y: number; node: Node }[] = [];
        for (const cellId of entered) {
            const node = this.hexNodes.get(cellId);
            if (!node) continue;
            // 正在翻的格子让给翻格（那条动画自带"新地皮从格心放大"）。
            if (this.hexFlip.isPlaying(node)) continue;
            const point = input.layout.points.get(cellId);
            fresh.push({ cellId, node, x: point?.x ?? 0, y: point?.y ?? 0 });
        }
        this.revealedSnapshot.clear();
        for (const cellId of revealed) this.revealedSnapshot.add(cellId);
        this.unlockedSnapshot.clear();
        for (const cellId of revealed) {
            if (progress.isCellUnlocked(cellId)) this.unlockedSnapshot.add(cellId);
        }
        if (fresh.length === 0) return;
        // 「胜利通过」那一批用**更重**的节奏档：
        // 同一批里只要有一格是打完关卡收进来的，整批都按胜利档走 —— 混着播反而没有节拍。
        const celebrate = input.victoryClaimCells;
        const timing = fresh.some((cell) => celebrate.includes(cell.cellId))
            ? TERRITORY_HEX_SPAWN_VICTORY_TIMING : TERRITORY_HEX_SPAWN_TIMING;
        // 错峰只在**这一批**内部算（簇心 = 这批新格的包围盒中心），与场上其它格子无关。
        const delays = territoryHexSpawnDelays(fresh, timing.stagger, timing.staggerMax);
        for (const cell of fresh) {
            // 地形节点自己会淡（`UIOpacity` 挂在格节点上，子节点跟着淡）；
            // 站点那四块在别的层里，只能靠回调把同一档透明度递过去。
            this.hexSpawn.play(
                cell.node,
                delays.get(cell.cellId) ?? 0,
                (opacity) => this.stationViews.get(cell.cellId)?.setSpawnOpacity(opacity),
                timing,
                this.hexGrid.itemOf(cell.node),
            );
        }
    }

    /**
     * 记下「这一帧刚激活」的格（条件气泡要补飞一枚地块图标）。
     *
     * 激活 = 银币解锁（固定格 / 随机格）或关卡胜利通过收地，两类都走这里。
     * 同一格不重复记（`unlockedSnapshot` 的 diff 本来也不会重来，这里是双保险）；
     * 观察窗从**最后一格**算起 ⇒ 同片区域一次解锁 2~3 格时，先记的那几格仍然有效。
     */
    private noteUnlockedForFlight(cellId: number): void {
        if (this.unlockedFlightCells.includes(cellId)) return;
        this.unlockedFlightCells.push(cellId);
        this.unlockedFlightAt = Date.now();
    }

    /**
     * 这一拍可以递给条件气泡的「刚解锁格」。
     *
     * 解锁回包 → 写盘 → 钱包刷新 → 状态派发 → 重渲染之间会隔几帧，所以不能当帧就扔；
     * 超过 {@link TERRITORY_UNLOCK_FLIGHT_WINDOW_MS} 还没人消费（场上没有条件气泡 /
     * 那颗气泡随解锁一起消失了）就丢掉，免得很久以后点开别的东西凭空飞一枚。
     */
    private unlockFlightCellsNow(): readonly number[] {
        if (this.unlockedFlightCells.length === 0) return this.unlockedFlightCells;
        if (Date.now() - this.unlockedFlightAt > TERRITORY_UNLOCK_FLIGHT_WINDOW_MS) {
            this.unlockedFlightCells.length = 0;
        }
        return this.unlockedFlightCells;
    }

    /**
     * 这一格**是否已通关 / 已占领**（决定用草地块还是泥土块）。
     *
     * 四类格的「通关」口径**各不相同**，别用一条 `isOwned` 打天下：
     * · 起始格 —— 永远算通关（我方基地）；
     * · 随机资源格（`randomSites.candidateCells`）—— 银币开启即算（开出来就是我的资源建筑）；
     * · 巡逻宝箱（patrolChest）—— patrolPassedCells（同组任一格占点即整片通过）；
     * · 宝箱（fixedResource）—— isOwned（领完即算）；
     * · 战斗站点（`stage` / `boss` / `asyncPvp`）—— **`isAreaPassed`**（区域口径：
     * 同 `configId` 的 327/328 任一通关整片都算，与 `stationRenderOf` 同源）。
     */
    private isCellPassed(
        cellId: number,
        input: ITerritoryMapRenderInput,
        siteByCell: ReadonlyMap<number, TerritorySite>,
        candidateCells: ReadonlySet<number>,
        patrolPassedCells: ReadonlySet<number>,
    ): boolean {
        if (cellId === input.map.startCellId) return true;
        if (candidateCells.has(cellId)) return input.progress.isCellUnlocked(cellId);
        // 整片巡逻区一起换：打完只绿一格、其余还挂红框就是「地块没和关卡一致」。
        // 放在站点查询之前，footprint 格（siteByCell 里查不到站点）也能吃到这份收敛。
        if (patrolPassedCells.has(cellId)) return true;
        const site = siteByCell.get(cellId);
        if (!site || isTerritoryChestSite(site)) return input.progress.isOwned(cellId);
        return input.progress.isAreaPassed(cellId);
    }

    /**
     * 这一格「是不是已经开了」—— `isCellUnlocked || isOwned`，**只写这一份**。
     *
     * 格面框（「已解锁未通关」那一档）与站点视图（`stationRenderOf` 的 `isOpened`）两处判据必须同源：
     * 任一处漂移就会出现「框说能打、站点不显示」且零报错。
     * （地皮自 2026-12-16 第 252 批起只认 `passed` 给草地，不再用 `isCellOpened` 判绿色。）
     */
    private isCellOpened(cellId: number, input: ITerritoryMapRenderInput): boolean {
        return input.progress.isCellUnlocked(cellId) || input.progress.isOwned(cellId);
    }

    /**
     * 这一格要不要叠框、叠哪张；`null` = 不叠。
     *
     * 🔴 2026-12-14 第 216 批用户：「所有地块可激活都不叠加颜色，红就是红，绿就是绿」——
     * **可激活那一档（前置满足、没花钱、正显示「银币 icon + 数字」）一律不叠框**，
     * 状态只由地皮颜色表达（未通过 / 可激活红台面，通过后草地）。原先那一档统一压红 `frame_01`
     * （2026-12-14 第 201 批），与「红就是红、绿就是绿」口径冲突，已撤。
     *
     * 🔴 2026-12-18：红框全撤（`TERRITORY_SITE_FRAME` 清空）——「已解锁未通关」也不再叠 `frame_01`，
     * 与「待激活」一格不叠的纯红 `img_land_02` 统一（用户：两个红色地块不一样，统一用待激活样式）。
     * 其余历史口径保留说明：
     *
     * · **已解锁未通关** ⇒ 2026-12-18 起同样**不叠框**（纯红台面 = 待激活样式）。历史：首领 / 普通关卡 /
     *   异步 / 巡逻曾叠红 `frame_01`（2026-12-14 第 201 批、第 216 批只撤「可激活」那一档）。
     * · **已通关** ⇒ 不叠（原文「通关了 fram 要去掉」）；**被前置卡住** ⇒ 由 `paintHexes` 压灰地皮，
     *   根本走不到这里（灰格一格框都不叠）。
     * · **可激活**（未开过）⇒ 不叠框（第 216 批「红就是红、绿就是绿」），状态只由地皮颜色表达。
     * · **固定资源宝箱** ⇒ 不叠蓝框（2026-12-16 第 253 批，蓝罩会把红台染成灰蓝）。
     *
     * 「已解锁」沿用地皮那套的老判据 `isCellUnlocked || isOwned`（`isCellOpened`），与
     * `stationRenderOf` 的 `isOpened` 同口径 —— 两处一旦漂移就会出现「地皮说能打、框没出来」且零报错。
     *
     * 随机资源格（`candidateCells`）**没有站点**，`siteByCell` 查不到：它们没开过时同样不叠框
     * （可激活 ⇒ 红台面说话；2026-12-16 第 252 批起不再变绿），开过之后由 `passed` 直接给草地。
     */
    private hexFrameOf(
        cellId: number,
        input: ITerritoryMapRenderInput,
        siteByCell: ReadonlyMap<number, TerritorySite>,
        passed: boolean,
    ): SpriteFrame | null {
        if (passed) return null;
        const opened = this.isCellOpened(cellId, input);
        // 可激活（没开过、正显示银币价格）⇒ 一格框都不叠（第 216 批）：状态由地皮颜色表达。
        if (!opened) return null;
        const site = siteByCell.get(cellId);
        if (!site) return null;
        const key = TERRITORY_SITE_FRAME[site.type];
        return key ? input.art[key] : null;
    }

    /**
     * 写格子的地皮帧（**唯一写入口**），并把节点尺寸对齐到帧的画布尺寸。
     *
     * 尺寸要跟帧走，而不是钉死 `HEX_GRID_IMAGE_*`
     *
     * 两张地皮是 **128×126**（2026-12-02 换图，原 126×117），而设计常量是 130×119。差 2% 看着无所谓，
     * 但**格面框（`frame_*.png`，126×95）是按实际格面画的**：底图被 CUSTOM 拉到 130×119 时
     * 格面渲染成 ~129px 宽，框只有 126 ⇒ 框明显缩在格子中间、与地皮边缘错开。
     * 让节点尺寸 == `frame.originalSize`（1:1 像素映射、零拉伸）后格面 ≈ 126px、框 126px，贴合。
     *
     * **格子站位（列距 92.25 / 行距 90）不由节点尺寸决定**，所以改尺寸不动布局几何、
     * 也不动 `cellCenter` 的落点口径。帧缺失时退回设计值，不写 0×0（那会让整格消失且不报错）。
     */
    private applyTileFrame(node: Node, frame: SpriteFrame | null): void {
        this.hexGrid.applyTileFrame(node, frame);
    }

    /**
     * 写格面框的帧（**唯一写入口**）；`null` ⇒ 整个框节点收起。
     *
     * 尺寸同样按帧 1:1（现美术 126×95），落点由 `createHex` 固定在 `HEX_GRID_CONTENT_LIFT`
     * —— 与建筑图标同轴，框的六边形中心就落在格面中心上。
     * 2026-12-14 第 209 批起「被前置卡住」走地皮（`tileGray`），这一层不再承载灰面。
     */
    private applyHexFrame(cellId: number, frame: SpriteFrame | null): void {
        this.hexGrid.applyHexFrame(cellId, frame);
    }

    /**
     * 站点视图**追赶**「新地块生成」的当前进度。
     *
     * `renderMap` 的顺序是「格子 → 翻格 → 站点」：新格子的站点视图是在**同一次 render 的后半段**
     * 才 `render` 出来的，它错过了 `hexSpawn.play()` 那一次起手帧 ⇒ 不补这一下，
     * 站点图标/银币数字会先以全不透明闪一帧，下一帧才跟地块一起淡入。
     */
    private applyHexSpawnFade(cellId: number, view: TerritoryStationView): void {
        const node = this.hexNodes.get(cellId);
        if (!node) return;
        const opacity = this.hexSpawn.opacityOf(node);
        if (opacity !== null) view.setSpawnOpacity(opacity);
    }

    /** 站点：按 cellId diff 复用，逐个全量赋值（同一章内每秒都会走一遍）。 */
    private syncStations(input: ITerritoryMapRenderInput): void {
        const revealed = this.resolveRevealedCells(input.revealedCells);
        // 上锁的格不显示解锁条件（银币图标 + 数量）：锁已经说明「被卡住」，
        // 再挂一条价格会读成「交钱就能开」，与锁自相矛盾（
        // 「上锁下方的银币与字就不要显示了」）。
        // 与 `paintHexes` 同源（同一份收敛结果）：锁与价格**互斥** ——
        // 组内任一格被卡住 ⇒ 锁落在承载格 ⇒ 承载格的价格整条摘掉，绝不会"锁 + 银币"并排。
        const lockCells = this.resolveNodeLockCells(input);
        // 候选格循环里要按 cellId 多次判断，先各建一次 Set，避免逐格线性 includes。
        const openableCells = this.resolveOpenableCells(input.randomResourceOpenableCells);
        const pendingCells = this.resolvePendingCells(input.pendingRandomResourceCells);
        const hasPending = pendingCells.size > 0;
        const stageBuildingsByCell = new Map<number, number>();
        for (const cell of input.stageBuildings ?? []) stageBuildingsByCell.set(cell.cellId, cell.buildingId);
        // 首轮只做快照、不播任何「刚生成」的动效（见 `syncChestSpawnView`）。
        const firstPass = !this.stationsReady || input.isInitialCellSync;
        if (input.isInitialCellSync) this.lockVanishedCells.clear();
        const startPoint = input.layout.points.get(input.map.startCellId);
        if (startPoint) {
            const view = this.ensureStartView();
            const startCenter = this.cellCenter(startPoint);
            view.setMapPosition(startCenter.x, startCenter.y, 0);
            view.render({
                site: null,
                // 起始格装饰模型（第 1 章 367 篮球少年）：模型取得到就替掉原来的基地帧，别两套叠着画。
                icon: input.startModel?.cardId && input.art.heroPrefabs?.has(input.startModel.cardId)
                    ? null
                    : input.art.start,
                caption: '',
                tint: TERRITORY_COLORS.owned,
                badge: '',
                interactive: false,
            });
        }
        const seen = this.stationSeen;
        seen.clear();
        // 需求 第 2 条：同屏多个宝箱**只留一个气泡**（解锁 id 最大的那只）。
        // 每轮渲染先算一次再分发 —— 判据在 model 里（纯函数），这里只做一次全图遍历，O(sites)。
        const chestHintCell = territoryChestHintCell(input.map.sites, input.progress, input.revealedCells);
        // 已通过关卡里只留最新一关的蓝色编号气泡（其余已通过关卡收起）；每轮算一次，不逐格重扫。
        const latestPassedStageLevelId = territoryLatestPassedStageLevelId(
            input.map.sites, input.stageByCell, input.progress,
        );
        // 一个节点只在一块地上长 UI：同 `configId` 的战斗站点组收敛到配了 `buildingId`
        // 的格；2026-11-20 起同 `site.id` 的巡逻野怪片区收敛到配了 `patrolId` 的格。
        // 进集合的格**任何状态都不画**（价格 / 编号 / 建筑 / 锁），但照样可点、照常解锁；
        // 见 `stationRenderOf` 的 muted 早退与 `model/TerritoryNodeUI` 头注释。
        const mutedCells = territoryNodeMutedCells(input.map.sites);
        for (const site of input.map.sites) {
            if (!revealed.has(site.cellId)) continue;
            const point = input.layout.points.get(site.cellId);
            if (!point) continue;
            seen.add(site.cellId);
            const view = this.stationViews.get(site.cellId) ?? this.createStation(site);
            const center = this.cellCenter(point);
            view.setMapPosition(center.x, center.y, 0);
            // 建筑体量倍率（表「模型大小」）在这里统一补：stationRenderOf 有 5 个 return 分支，
            // 逐个加字段容易漏；包一层只动一个点，且 site 本来就在手边。
            // 关卡空格展示建筑（`firstPassBuildingShow`）：不走 muted 空内容，按装饰建筑口径渲染，
            // 且与此格是否通过无关（通过后保留；奖励展示位已在 `stageRewards` 里剔除并消失）。
            const stageBuildingId = stageBuildingsByCell.get(site.cellId);
            const base = stageBuildingId !== undefined
                ? stageBuildingStationRenderOf(site, stageBuildingId, input, !hasPending)
                : stationRenderOf(site, input, chestHintCell, mutedCells, latestPassedStageLevelId);
            const performing = this.chestPlayingCell === site.cellId;
            // 上锁的格把「银币图标 + 数量」整条摘掉（`isCondition = false` ⇒ 视图把
            // `captionSprite` 与 `captionLabel` 两个节点都关掉，见 `TerritoryStationView.render`）。
            // 锁 + 价格并排会读成「交钱就能开」，与锁的语义矛盾。
            const locked = lockCells.has(site.cellId);
            // BOSS 关承载格：建筑让位给 BOSS ⇒ 没有帧可估气泡高度，改交**实测可见顶端**
            // （`TerritoryBossGuardView` 按骨架 artboard 的 `y / height` 算，脚底对齐 / 居中两种都覆盖；
            // 第 157 批取代「骨架总高的一半」；第 160 批再修掉「读 prefab 里那份复制来的旧 UITransform」⇒
            // 之前顶端只到半身，气泡压在 BOSS 身上）。
            // 这一格以外的站点恒 0 ⇒ 视图走原来的「按建筑帧估高」，一个字节都不变。
            const bossTop = this.bossGuardView?.topOf(site.cellId) ?? 0;
            const content = stageBuildingId !== undefined ? base : {
                ...base,
                interactive: base.interactive && !hasPending,
                iconScale: base.iconScale ?? buildScaleOf(site, input.art),
                // 四棵棕榈（69010~69013）走「底边对齐格心」而不是居中 —— 与 `iconScale` 同源
                // 判据（`site.buildingId` 在地图 JSON 里是**字符串**，必须 `Number(...)`）。
                // 判定函数从 `TerritoryStationView` 引入，白名单只留一份（这里抄 id 会口径分裂）。
                bottomAnchor: territoryUsesBottomAnchor(Number(site.buildingId)),
                // 归一系数按可见宽还是可见高：警示牌（69004）是细高的，按宽归一会把屏上高推到
                // 139px（格面 90）⇒ 上下各压掉半格。白名单在 `model/TerritoryBuildingVariant`。
                iconHeightFit: territoryBuildingHeightFit(Number(site.buildingId)),
                // 逐图纵向微调（地图像素）：与随机格**同一张表**（`model/TerritoryBuildingLift`），
                // 据点帐篷 69004 在这里要上移 15px。`buildingId` 是字符串 ⇒ 先 `Number(...)`，
                // 不归一就永远查不到（表现为「配了数但没挪」，零报错）。
                // 气泡锚点同源读这个字段（`applyLevelBubblePosition` 的 `top`）⇒ 建筑抬多少、编号抬多少。
                iconLift: territoryBuildingLift(Number(site.buildingId)),
                // 开箱表演期间摘掉地图上那只（见 `chestPlayingCell`：不摘会在收尾淡出时透出来）。
                icon: performing ? null : base.icon,
                ...(bossTop > 0 ? { levelBubbleAnchorHeight: bossTop } : {}),
                isCondition: locked ? false : base.isCondition,
            };
            // 「未解锁 → 可激活」：这一帧锁刚被摘掉、价格刚长出来 ⇒ 起播 1s 过渡。
            // 必须排在 `view.render` **之前**：视图先把系数记下来，随后那次
            // `applyCaptionPlacement` 才会按它摆（否则第一帧是全尺寸闪一下再缩回去）。
            this.startUnlockTransitionIfNeeded(site.cellId, content.isCondition === true);
            view.render(content);
            // 站点比格节点晚一拍建出来 ⇒ 补写一次当前的生成进度，免得先以全不透明闪一帧。
            this.applyHexSpawnFade(site.cellId, view);
            // 固定资源格的「生成宝箱」反馈要按 diff 判（§1）。
            this.syncChestSpawnView(site, content, firstPass);
        }
        for (const cellId of input.map.randomSites?.candidateCells ?? []) {
            if (!revealed.has(cellId)) continue;
            const point = input.layout.points.get(cellId);
            if (!point || seen.has(cellId)) continue;
            seen.add(cellId);
            const isOpened = input.progress.isCellUnlocked(cellId);
            const isOpenable = openableCells.has(cellId);
            const isPending = pendingCells.has(cellId);
            const target = { kind: TerritoryRandomResourceTarget.RandomResource, cellId };
            const view = this.stationViews.get(cellId) ?? this.createStation(target);
            const center = this.cellCenter(point);
            view.setMapPosition(center.x, center.y, 0);
            // 建筑图**逐格**取：`randomSites.buildingIds[cellId]` 才是这一格配的建筑。
            // 键要 `Number(...)`：表里 `buildId` 是数字、地图 JSON 里是**字符串**（`"69006"`），
            // 不归一就是永远查不到、静默退回默认图 —— 表现为「配了 id 但外观没变」，零报错。
            const buildingId = Number(input.map.randomSites?.buildingIds?.[cellId] ?? '');
            const openedFrame = isOpened && Number.isFinite(buildingId)
                ? input.art.buildFrames?.get(buildingId) ?? null
                : null;
            // 原地割草机（`69023`）：这一格开了才播，未解锁 / 查不到图时照旧。
            const mowerIdle = openedFrame !== null && Number.isFinite(buildingId)
                && isTerritoryIdleMowerBuilding(buildingId);
            // 点击弹的说明气泡（推土机 / 添加门 / 放大门）：文案在 `build` 表的「气泡文案」列，
            // 只有「已开启 + 表里配了」才给。底图复用「已通关蓝胶囊」——与关卡编号气泡同一张图，
            // 不另存一份；没配文案的格子连底图都不给，保证与引入气泡之前逐像素一致。
            const bubbleText = openedFrame && Number.isFinite(buildingId)
                ? input.art.buildBubbles?.get(buildingId) ?? ''
                : '';
            // 与站点格同一条口径：银币数字红 = 银币确实不够 / 这格开不了且原因不是体力。
            const randomShort = territoryUnlockShortfall(input.wallet, {
                silverCost: input.map.randomSites?.triggerSilver ?? 0,
                staminaCost: input.map.defaults?.staminaCost ?? 0,
            });
            const randomSilverRed = !isOpened && (randomShort.silver || (!isOpenable && !randomShort.stamina));
            // 上锁的随机格同样摘掉「银币图标 + 数量」（与站点格同一条口径）。
            const lockedRandom = lockCells.has(cellId);
            // 四棵装饰树（69010~69013）不再「一格一棵」：同一张图在格内散落 1~3 棵、大小
            // 0.95~1.1 随机，落点 / 颗数全部由 `cellId` 的确定性噪声给（见
            // `model/TerritoryDecorationScatter`）。`icon` 照传 —— 视图拿它当几何尺子
            // 与气泡锚点帧，只是它自己那张 `Sprite` 会被关掉。
            const scatter = openedFrame && Number.isFinite(buildingId) && territoryUsesScatteredTree(buildingId)
                ? territoryDecorationTrees(cellId)
                : null;
            const content: ITerritoryStationRender = {
                site: isOpened || isPending ? null : target,
                // 没配 buildingId（或查不到帧）⇒ **不给建筑图**，只留绿色地块表现已开启。
                icon: openedFrame,
                scatter,
                iconScale: isOpened && Number.isFinite(buildingId)
                    ? input.art.buildScales?.get(buildingId) ?? 1
                    : 1,
                // 与站点路同一条判定：`buildingId` 可能是 `undefined`（这一格没配建筑）⇒ 先挡非有限值，
                // 否则 `undefined` 会一路传进白名单判定。
                bottomAnchor: Number.isFinite(buildingId) && territoryUsesBottomAnchor(buildingId),
                // 与站点路同一个口径（细高图按可见高归一）：随机资源格也可能开出 69004 那类图。
                iconHeightFit: Number.isFinite(buildingId) && territoryBuildingHeightFit(buildingId),
                // 逐图纵向微调（地图像素）：只有「已开启 + 有这张图 + 表里配了数」才给，
                // 其余一律 0 —— 缺省 0 与引入本机制之前逐像素一致，池化复用时也会被每帧改写。
                iconLift: openedFrame && Number.isFinite(buildingId)
                    ? territoryBuildingLift(buildingId)
                    : 0,
                // 序列帧建筑（篝火 `69009`）：命中 `seriesBuildings` 就把预制体交给视图，
                // `icon` 仍传静态帧 —— 它退居**几何尺子**（缩放 / trim 偏移），画的是预制体实例。
                // 未解锁 / 预制体没加载到 ⇒ null ⇒ 这一格照旧只画静态图（不空、不裂）。
                seriesPrefab: openedFrame && Number.isFinite(buildingId)
                    ? input.art.seriesBuildings?.get(buildingId) ?? null
                    : null,
                // 「点一次播几轮」只有**装饰格**才给（木马玩具 `69006` = 2 轮 8 帧）。
                // 这里可以给，是因为随机资源格开出来后 `site` 恒为 `null`、`interactive` 恒 `false`
                // —— 没有业务可派发，点击只喂给玩具（见 `TerritoryStationView.handleClick`）。
                seriesTapLoops: openedFrame && Number.isFinite(buildingId)
                    ? territorySeriesBuildingTapLoops(buildingId)
                    : 0,
                // 原地割草机（69023）：每 15s 前 3s 原地抖动 + 浓烟飘起，后 12s 冷却。
                ...(mowerIdle ? {
                    mowerIdle: true,
                    mowerSmokeFrames: input.art.mowerSmokeFrames ?? null,
                } : {}),
                bubbleText,
                levelBubbleFrame: bubbleText !== '' ? input.art.levelBubbleFrame ?? null : null,
                // 说明气泡自己的**米白底图**（2026-12-03）。与上面那张蓝胶囊同尺寸、同形状，
                // 换的只是「点了才弹」那一句的底色；查不到图 ⇒ 视图回落蓝胶囊（不会没气泡）。
                decorationBubbleFrame: bubbleText !== '' ? input.art.decorationBubbleFrame ?? null : null,
                isCondition: !isOpened && !lockedRandom,
                isLoading: isPending,
                conditionIcon: input.art.randomSilverIcon,
                conditionTextColor: randomSilverRed
                    ? TERRITORY_COLORS.randomConditionText : TERRITORY_COLORS.randomAvailableText,
                caption: isOpened || lockedRandom ? ''
                    : isPending ? ''
                        : String(input.map.randomSites?.triggerSilver ?? 0),
                // 随机格只展示银币图标与银币数量；开启后用绿色地块/建筑表达状态，不再叠加文字。
                // 没配buildingId 的开启格也是这个绿地块 —— 这是「没有建筑」的表现，
                // 不是漏画（漏画的症状是残留未开启时的银币条件样式）。
                tint: isOpened ? TERRITORY_COLORS.cleared
                    : isOpenable ? TERRITORY_COLORS.gold : TERRITORY_COLORS.locked,
                badge: '',
                interactive: !isOpened && !hasPending,
            };
            // 随机资源格与站点格同一条口径：锁刚摘掉 + 价格刚出现 ⇒ 起播 1s 过渡。
            this.startUnlockTransitionIfNeeded(cellId, content.isCondition === true);
            if (this.pendingBuildingReveal.has(cellId)) {
                // 需求 row14：**建筑展示滞后到地块翻转结束**。
                // 数据上这一格已经是「已开启」，但地皮正在翻 ⇒ 先整站不显示，
                // 等 `resolveBuildingReveal` 在翻转播完那一帧再把这同一份 content 交回去。
                // 必须存下**这一份**：解除待办发生在 `update`，那时算不出 content。
                this.pendingBuildingRender.set(cellId, content);
                view.render({ ...content, hidden: true });
            } else {
                view.render(content);
            }
            // 同上：随机格也会是新露出的格子，补写一次当前的生成进度。
            this.applyHexSpawnFade(cellId, view);
        }
        for (const [cellId, view] of this.stationViews) {
            if (seen.has(cellId)) continue;
            this.stationViews.delete(cellId);
            view.dispose();
            view.node.destroy();
        }
        // 首轮快照到此为止：从下一轮起「上一轮有没有宝箱」才有意义。
        this.stationsReady = true;
        // 本帧的「锁刚被摘掉」到此消费完（站点格 + 随机格两条路都走过了）。
        // 必须清：`paintHexes` 只对**露出来**的格调 `applyHexLock`，没露出/被跳过的格
        // 永远等不到本帧的第二次写入，留着就会把一份过期判据叠到下一次渲染上。
        this.lockVanishedCells.clear();
    }

    /**
     * 「建筑虚影」：把**提前披露**的关卡（见 `ITerritoryMapRenderInput.previewCells`）画成 35% 的透明建筑。
     *
     * 三态与虚影的关系（定）
     *
     * | 状态 | 地块 | 锁 | 价格 | 虚影 |
     * | :--- | :--- | :--- | :--- | :--- |
     * | 未解锁（前置没满足） | ✔（灰图） | ✔（`HexLockLayer`，压价格、压不住气泡） | ✘（`locked` 时被摘掉） | ✔ |
     * | 可激活（前置满足、没花钱） | ✔ | ✘ | ✔ | ✔（压住价格） |
     * | 已激活（花了银币） | ✔ | ✘ | ✘ | ✘（换实心建筑，0.2s 淡出） |
     *
     * **虚影不是第四种状态**：锁 / 价格 / 编号全部照旧由 `stationRenderOf` 与锁标层决定，
     * 这里只往更高的一层多画一颗 `Icon`。所以「提前披露不影响状态展示」是结构上成立的，
     * 不靠两套判据对齐。
     *
     * 只在**带建筑**的那一格画
     *
     * 一关可能占 2~11 格，但只有一格配了 `buildingId`（`stationIconOf` 对
     * 没配 `buildingId` 的 stage/boss **返回 null**，那是 定下的口径）。
     * 披露的是整关 footprint「不然大建筑会有错位」，画虚影的只有这一格。
     */
    private syncGhosts(input: ITerritoryMapRenderInput): void {
        this.ghosts.sync(input, (site, syncInput, point) => this.renderGhost(site, syncInput, point));
    }

    private renderGhost(site: TerritorySite, input: ITerritoryMapRenderInput, point: ITerritoryMapPoint): boolean {
        if (bossGuardOf(input, site.cellId)) return false;
        // 预告披露中的巡逻宝箱：站点那层已经画了**实心**的真模型（`stationRenderOf` 的未解锁分支），
        // 虚影再画一只就是「箱子叠箱子」。判据与那边同源，别在这里另抄一遍。
        if (territoryPatrolChestPreview(site, input.previewCells)) return false;
        const host: ITerritoryGhostLayerHost = {
            stationPrefab: this.stationPrefab,
            stationIconLayer: this.stationIconLayer,
            stationCaptionLayer: this.stationCaptionLayer,
            stationBadgeLayer: this.stationBadgeLayer,
            gridLayer: this.gridLayer,
            cloudRoot: this.cloudRoot,
            ghostLayer: this.stationGhostLayer,
            ghostShell: this.stationGhostShell,
            previewCinemaRevealPending: this.previewCinemaRevealPending,
            cellCenter: this.cellCenter,
        };
        return this.ghosts.renderGhost(site, input, point, host);
    }

    /** 虚影淡出：0.2s 内 0.35 → 0，扣完就销毁。事件循环里扣时间，不建 tween（与全工程一致）。 */
    private stepGhostFade(dt: number): void {
        this.ghosts.stepFade(dt);
    }

    /** 收掉一颗虚影（`dispose` 负责散落在外层的那几颗节点，`node.destroy()` 才是根）。 */
    private dropGhost(cellId: number): void {
        this.ghosts.drop(cellId);
    }

    private clearGhosts(): void {
        this.ghosts.clear();
    }

    /**
     * 宝箱格（固定资源据点 / 巡逻宝箱）生成宝箱时的抖动反馈。
     *
     * 只处理宝箱格，且仅当这一轮渲染有宝箱图、上一轮没有时触发。
     * 首轮不播，避免进页面或换章时整屏宝箱同时抖动。
     * 动效复用装饰建筑的脉冲实现。
     */
    private syncChestSpawnView(
        site: TerritorySite,
        content: ITerritoryStationRender,
        firstPass: boolean,
    ): void {
        if (!isTerritoryChestSite(site)) {
            this.chestCells.delete(site.cellId);
            return;
        }
        // 这一格正在演开箱：宝箱图是我们自己摘掉的（≠ 真的没了），快照不动，免得演完又抖一次。
        if (this.chestPlayingCell === site.cellId) return;
        // 还在等翻格 ⇒ 这一轮根本看不见它，先不记快照，等可见那一轮再判（否则抖动会被吞掉）。
        if (content.hidden) return;
        const hasChest = content.icon !== null && content.icon !== undefined;
        const had = this.chestCells.has(site.cellId);
        if (hasChest) this.chestCells.add(site.cellId);
        else this.chestCells.delete(site.cellId);
        if (firstPass || !hasChest || had) return;
        // 不立刻抖：排进延迟表，由 `stepChestSpawnDelays` 在 `update` 里扣到 0 再播
        // （宝箱要比地块那一下稍晚，见 `CHEST_SPAWN_SHAKE_DELAY_SECONDS`）。
        this.chestSpawnDelay.set(site.cellId, CHEST_SPAWN_SHAKE_DELAY_SECONDS);
    }

    /**
     * 推进「宝箱生成抖动」的延迟队列（每帧扣时间，扣到 0 的那一帧播脉冲）。
     *
     * 一次性队列：播完即删，同一格不会被抖第二次（下一次抖动由 `syncChestSpawnView` 重新排）。
     */
    private stepChestSpawnDelays(dt: number): void {
        if (!this.chestSpawnDelay.size) return;
        for (const [cellId, remain] of this.chestSpawnDelay) {
            const next = remain - dt;
            if (next > 0) {
                this.chestSpawnDelay.set(cellId, next);
                continue;
            }
            this.chestSpawnDelay.delete(cellId);
            // 格子可能已经被换章销毁 / 领取后站点被复用 ⇒ 查不到就跳过，不补播。
            this.stationViews.get(cellId)?.playBuildingShake();
        }
    }

    /**
     * 点某一格 ⇒ 看看它是不是**卡在一只没领的宝箱后面**，是就让那只宝箱原地跳 1.5s（第 3 条）。
     *
     * 判据全在 `TerritoryChestHint.territoryPrerequisiteChestCell`
     *
     * 那一格的前置格（`unlock.requiredCells`）里「已激活未领取」的固定宝箱 —— 与
     * `stationRenderOf` 里「前置宝箱未领取 ⇒ 银币数字染红」**同源**，不在这里另写一套。
     *
     * 三条守卫
     *
     * ① 这一格**自己还没开**：已经解锁/已拥有的格子，前置宝箱领没领都不再挡路，跳了是误导；
     * ② 拿不到站点视图（池化里刚好被回收）⇒ 不播 —— 没有节点可跳，硬留一个计时器只会在
     * 1.5s 后对着空气收尾；
     * ③ 同一只宝箱连点 ⇒ **重新起跳**（`elapsed` 归零）。这是"催一次"而不是"排队播 N 次"：
     * 玩家连点两下想看的是同一个提示，排 3 秒的队只会比第一遍更烦。
     */
    private playChestHint(cellId: number): void {
        const input = this.lastRenderInput;
        if (!input) return;
        if (input.progress.isCellUnlocked(cellId) || input.progress.isOwned(cellId)) return;
        const sites = input.map?.sites ?? [];
        let site: TerritorySite | null = null;
        for (let i = 0; i < sites.length; i += 1) {
            if (sites[i].cellId === cellId) {
                site = sites[i];
                break;
            }
        }
        if (!site) return;
        const chestCell = territoryPrerequisiteChestCell(site, sites, input.progress);
        if (chestCell === null) return;
        this.startChestHint(chestCell);
    }

    /**
     * 让**指定那一只**宝箱原地跳 1.5s（动画期间把它自己的气泡藏起来）。
     *
     * 两个入口共用：①点击被「前置宝箱」挡住的格子（`playChestHint` 自己定位是哪一只）；
     * ②点击被前置挡住后镜头指到的那一格正好是宝箱（`playCellNotice`）。
     * 跳法必须是同一支曲线，否则玩家会看到"两种不同的东西在跳"。
     */
    private startChestHint(chestCell: number): void {
        const view = this.stationViews?.get(chestCell) ?? null;
        if (!view) return;
        // 上一只（换目标）先收干净：偏移归零 + 气泡解禁，否则它会停在半空且气泡再也不回来。
        if (this.chestHint && this.chestHint.cellId !== chestCell) this.clearChestHint();
        this.chestHint = { cellId: chestCell, elapsed: 0 };
        // 动画期间藏气泡（原文）。 走视图的**开关**而不是直接关节点：
        // 站点每秒被 `syncStations` 重画一次，直接关节点会在下一轮刷新时被重新打开。
        view.setHintBubbleSuppressed(true);
        view.setChestHintOffset(territoryChestHintBounceOffset(0));
    }

    /**
     * 推进「宝箱跳动」的秒表（每帧）。
     *
     * 1.5s 到点 ⇒ **一条路径收尾**：偏移写 0（曲线末端本来就是 0，这里只是兜住浮点残差）、
     * 解开气泡抑制、清掉计时器。收尾只留这一条路，才不会有"跳完气泡再也回不来"的漏放 —
     * 被打断的路径（换章 / `stop`）走 {@link clearChestHint}，做的是同一件事。
     */
    private stepChestHint(dt: number): void {
        const hint = this.chestHint;
        if (!hint) return;
        hint.elapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (hint.elapsed >= TERRITORY_CHEST_HINT_SECONDS) {
            this.clearChestHint();
            return;
        }
        const view = this.stationViews.get(hint.cellId);
        if (!view) return;
        // 每帧重新按一次抑制开关（内部是「值没变就直接返回」）：站点是池化复用的，
        // 1.5s 内若这一格刚好被回收重建，新视图默认不抑制 ⇒ 气泡会在动画中途冒出来。
        view.setHintBubbleSuppressed(true);
        view.setChestHintOffset(territoryChestHintBounceOffset(hint.elapsed));
    }

    /** 收掉在播的锁摇晃（缩放复位）。没在播时是一次空调用。 */
    private stopLockShake(cellId: number): void {
        if (!this.lockShakes.delete(cellId)) return;
        const node = this.hexLocks.get(cellId)?.node;
        if (node?.isValid) node.setScale(1, 1, 1);
    }

    // ============================================================
    // 引导抖动（镜头居中的那一格，第 102 批）
    // ============================================================

    /**
     * 设置「镜头居中的那一格」的引导抖动目标（页面每滚一次镜头就调一次）。
     *
     * 同一时刻**只有一个**目标：需求原话「只有居中的那个才有引导抖动动画，其他的不播」。
     * 同目标重复设置不重起表 —— 否则页面每秒重设一次就会永远停在第一帧。
     *
     * @param cellId 目标格；`null` = 收掉（换章 / 回城停在一格不该抖的格子上）
     * @param mode   {@link TERRITORY_GUIDE_SHAKE_MODE}；`null` = 这一格不该抖
     */
    setGuideShakeTarget(cellId: number | null, mode: TERRITORY_GUIDE_SHAKE_MODE | null): void {
        // 入参归一：`undefined` / NaN 一律当"没有目标"（沙盒与老调用方会传半截参数）。
        const id = typeof cellId === 'number' && Number.isFinite(cellId) ? cellId : null;
        const nextMode = mode ?? null;
        if (id === null || nextMode === null) {
            this.clearGuideShake();
            return;
        }
        if (this.guideShakeCellId === id && this.guideShakeMode === nextMode) return;
        this.clearGuideShake();
        this.guideShakeCellId = id;
        this.guideShakeMode = nextMode;
        // 新目标从"抖"开始（用户要的是进页面那一下的指路，不是先等 4s）。
        this.guideShakeClock = 0;
    }

    /**
     * 收掉引导抖动：**三条通道全部归零**，然后清目标。
     *
     * 必须三条都归零、且用视图的 setter（内部判等，值没变直接返回）：
     * 站点的 `Icon` / 气泡 / 格根都还留着上一次的偏移，只清目标的话
     * 那一格会"定在抖到一半的位置上"（且零报错）。
     */
    private clearGuideShake(): void {
        // `?? null` 把 `undefined` 也收进来：裸对象夹具（`Object.create(原型)` / 只 override
        // 几个方法的桩）上这些字段根本没初始化，`undefined === null` 为 false 会一路走到
        // `stationViews.get` 上炸「Cannot read properties of undefined」。
        // 顺带收掉前置提示的一次性抖动：两者写同一批通道，引导这边一归零，
        // 那边再按自己的秒表写就会把偏移又顶回去（"抖到一半又动起来"）。
        this.clearNoticeShake();
        const cellId = this.guideShakeCellId ?? null;
        this.guideShakeCellId = null;
        this.guideShakeMode = null;
        this.guideShakeClock = 0;
        if (cellId === null) return;
        // 站点的三条通道逐个归零；节点被回收（`stationViews` 里没有）就跳过那一条。
        this.stationViews?.get(cellId)?.setGuideShift(0, 0);
        this.stationViews?.get(cellId)?.setGuideBubbleScale(1);
        this.stationViews?.get(cellId)?.setGuideChestOffsetY(0);
        this.resetGuideHex(cellId);
    }

    /** 把地块节点搬回**布局给的基准点**（`syncGrid` 写的就是这个坐标）。 */
    private resetGuideHex(cellId: number): void {
        const node = this.hexNodes.get(cellId);
        if (!node || !node.isValid) return;
        const point = this.gridLayout?.points.get(cellId);
        if (!point) return;
        const current = node.position;
        if (current && current.x === point.x && current.y === point.y) return;
        node.setPosition(point.x, point.y, 0);
    }

    /**
     * 推进引导抖动（每帧）：抖 1.5s → 歇 4s → 再抖，见 `model/TerritoryGuideShake`。
     *
     * 间歇期也要往下走（三个通道写 0 / 1），否则收尾那一帧之后偏移会留在最后的采样值上。
     * 视图的 setter 都做了判等 ⇒ 歇着的时候每帧只是一次数值比较，不标脏。
     *
     * 地块节点那一支跳过正在播翻格的格子：翻格自己会写 `y`（抬起再落回），两条一起写就是
     * 位置被打架（`restore` 会把偏移抹掉，看起来像"抖到一半突然卡住"）。
     */
    private stepGuideShake(dt: number): void {
        const cellId = this.guideShakeCellId ?? null;
        const mode = this.guideShakeMode ?? null;
        if (cellId === null || mode === null) return;
        this.guideShakeClock += Number.isFinite(dt) && dt > 0 ? dt : 0;
        const elapsed = territoryGuideShakeElapsed(this.guideShakeClock);
        // `?.`：与 `clearGuideShake` 同口径，裸对象夹具上 `stationViews` 可能是 `undefined`。
        const view = this.stationViews?.get(cellId) ?? null;
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.LevelBubble) {
            view?.setGuideBubbleScale(territoryGuideBubbleScale(elapsed));
            return;
        }
        // 整块那一支：随机格（未打开）与待激活的关卡承载格（第 117 批）共用 ——
        // 两者身上都是「地块 + 银币 icon + 数字」，抖的东西完全一样，没必要写第二份。
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.RandomTile
            || mode === TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile) {
            this.applyTileShake(
                cellId,
                territoryGuideTileOffsetX(elapsed),
                territoryGuideOffsetY(elapsed),
            );
            return;
        }
        // `ActivatableChest`（第 154 批）：待激活宝箱只有「宝箱图 + 银币价」那块条件标注可指，
        // 且这一族**没有 `Icon`**（未解锁不画实心建筑）⇒ 不能走下面那条 `setGuideChestOffsetY`。
        // 只跳不抖：X 恒 0，纵向复用宝箱那支 3 跳曲线；六边格节点**不动**（跳的是 UI，不是地皮）。
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest) {
            view?.setGuideShift(0, territoryGuideOffsetY(elapsed));
            return;
        }
        // `chest`：宝箱原地跳，只走 `Icon` 的 Y。
        view?.setGuideChestOffsetY(territoryGuideOffsetY(elapsed));
    }

    /**
     * 把「整块抖」的一帧写下去：站点各层（`setGuideShift`）+ 六边格节点坐标。
     *
     * 两条抖动（引导 / 前置提示）共用这一段，别再各写一份偏移公式 ——
     * 那是同一个"整块"的两个入口，公式一旦分叉就会一个抖 X、一个抖 Y。
     *
     * 格根那一支跳过正在播翻格的格子：翻格自己会写 `y`（抬起再落回），
     * 两条一起写就是位置打架（`restore` 会把偏移抹掉，看起来像"抖到一半突然卡住"）。
     */
    private applyTileShake(cellId: number, offsetX: number, offsetY: number): void {
        const view = this.stationViews?.get(cellId) ?? null;
        view?.setGuideShift(offsetX, offsetY);
        const hex = this.hexNodes.get(cellId);
        const point = this.gridLayout?.points.get(cellId);
        if (hex && hex.isValid && point && !this.hexFlip.isPlaying(hex)) {
            const current = hex.position;
            const x = point.x + offsetX;
            const y = point.y + offsetY;
            if (!current || current.x !== x || current.y !== y) hex.setPosition(x, y, 0);
        }
    }

    /**
     * 「就是这一格卡住你」的一次性提示抖动（2026-12-07 需求）：
     * 点击被前置挡住 ⇒ 页面把镜头挪到前置格之后调这里。
     *
     * 三种落法，按优先级：
     *
     * ① 这一格**已经由引导抖接管**（`scrollToCell` 刚按七档挂过：关卡→气泡、宝箱→跳、
     *    随机格/待激活→整块）⇒ 什么都不做。同一批通道不许两套曲线抢；
     * ② 前置格是**宝箱** ⇒ 走「宝箱还没点我」那条原地跳（与点击宝箱挡路时同一支）；
     * ③ 其余（最常见：前置格还没解锁，不属于七档、引导抖挂不上）⇒ 整块抖一次 1.5s。
     *
     * 没有节点可写（池化刚好回收 / 这一格根本不在图里）⇒ 静默跳过，不留一个对着空气收尾的秒表。
     */
    playCellNotice(cellId: number): void {
        if (!Number.isInteger(cellId) || cellId < 0) return;
        const input = this.lastRenderInput;
        if (!input?.map) return;
        if (this.guideShakeCellId === cellId) return;
        let site: TerritorySite | null = null;
        const sites = input.map.sites ?? [];
        for (let i = 0; i < sites.length; i += 1) {
            if (sites[i].cellId === cellId) { site = sites[i]; break; }
        }
        if (site && isTerritoryChestSite(site)) {
            this.startChestHint(site.cellId);
            return;
        }
        if (!this.stationViews?.get(cellId) && !this.hexNodes.get(cellId)) return;
        // 上一格还在抖就先归零（连点两个不同前置格时，不能让两块地同时偏着）。
        this.clearNoticeShake();
        this.noticeShake = { cellId, elapsed: 0 };
        this.applyTileShake(cellId, 0, 0);
    }

    /** 收掉一次性提示抖动（偏移归零）。没在播时是一次空调用。 */
    private clearNoticeShake(): void {
        const notice = this.noticeShake ?? null;
        if (notice === null) return;
        this.noticeShake = null;
        this.applyTileShake(notice.cellId, 0, 0);
    }

    /**
     * 推进「前置提示」的一次性抖动（每帧）。
     *
     * 曲线直接借引导抖动的整块那支（1.5s、横向 `sin` 衰减 + 纵向 3 跳）⇒
     * 两个入口抖出来是同一个手感，不会一个"嗡嗡抖"一个"跳三下"。
     * 中途被引导抖接管同一格 ⇒ 立刻收（同一批通道，谁后写谁赢，不让两套曲线互相掰）。
     */
    private stepNoticeShake(dt: number): void {
        const notice = this.noticeShake ?? null;
        if (notice === null) return;
        if (this.guideShakeCellId === notice.cellId) { this.clearNoticeShake(); return; }
        notice.elapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (notice.elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS) { this.clearNoticeShake(); return; }
        this.applyTileShake(
            notice.cellId,
            territoryGuideTileOffsetX(notice.elapsed),
            territoryGuideOffsetY(notice.elapsed),
        );
    }

    /**
     * 点中被前置卡住的地块 ⇒ 让**它的锁**摇一摇（用户 2026-11-30 第 2 条）。
     *
     * 定位顺序（都是"这一格身上真实存在的那颗锁"，不猜）：
     * ① 这一格自己有没有锁（承载格）；
     * ② 没有 ⇒ 找**同一站点 footprint** 里那颗锁（一关 = 一片 5~10 格时，
     *    锁只画在承载格上，玩家点的是同片的兄弟格）。
     *
     * @returns `true` = 真起了摇（调用方据此判定"这一格是锁住的"，不再给按压/变色反馈）。
     *
     * 两条让位：正在播「锁消失」过渡（`unlockTransitions`）说明它已经在解了，摇反而是错信号；
     * 生成弹跳（`lockPops`）与本条写同一颗节点的 `scale`，起播时清掉前者。
     */
    private playLockShake(cellId: number): boolean {
        const lockCell = this.lockShownCellFor(cellId);
        if (lockCell === null) return false;
        if (this.unlockTransitions.has(lockCell)) return false;
        this.lockPops.delete(lockCell);
        // 连点同一颗锁 ⇒ **重新摇**（不是排队摇 N 次），与宝箱跳动同口径。
        this.lockShakes.set(lockCell, 0);
        const node = this.hexLocks.get(lockCell)?.node;
        if (node?.isValid) node.setScale(territoryLockShakeScale(0), territoryLockShakeScale(0), 1);
        return true;
    }

    /** 这一格（或它所在站点的承载格）身上那颗**亮着的**锁；没有则 `null`。 */
    private lockShownCellFor(cellId: number): number | null {
        if (this.isLockShownOn(cellId)) return cellId;
        const sites = this.lastRenderInput?.map?.sites ?? [];
        for (let i = 0; i < sites.length; i += 1) {
            const site = sites[i];
            if (site.cellId !== cellId && !site.footprint.includes(cellId)) continue;
            if (this.isLockShownOn(site.cellId)) return site.cellId;
            for (let j = 0; j < site.footprint.length; j += 1) {
                const cell = site.footprint[j];
                if (this.isLockShownOn(cell)) return cell;
            }
        }
        return null;
    }

    private isLockShownOn(cellId: number): boolean {
        return this.hexLocks.get(cellId)?.node.active === true;
    }

    /** 收掉在播的宝箱跳动（偏移归零 + 气泡解禁）。没在播时是一次空调用。 */
    private clearChestHint(): void {
        const hint = this.chestHint;
        if (!hint) return;
        this.chestHint = null;
        const view = this.stationViews.get(hint.cellId);
        if (!view) return;
        view.setChestHintOffset(0);
        view.setHintBubbleSuppressed(false);
    }

    private createStation(site: TerritoryStationTarget): TerritoryStationView {
        const node = instantiate(this.stationPrefab);
        node.layer = this.stationHitLayer.layer;
        node.setParent(this.stationHitLayer);
        node.name = 'kind' in site ? `RandomResource_${site.cellId}` : `Site_${site.id}`;
        // 视图在 prefab 上（`TerritoryStation.prefab` 挂了 `TerritoryStationView`）。
        const view = node.getComponent(TerritoryStationView);
        view.initialize(this.getStationLayers());
        // 站点点击不再逐节点挂监听：全局订阅 `STATION_TAP` 一次（见 `onEnable`）。
        this.stationViews.set(site.cellId, view);
        return view;
    }

    /**
     * 把点到的「关卡归属格」（静置兄弟站点）换回它的节点承载格站点。
     *
     * 归属格自身不挂 UI（建筑 / 锁 / 编号都在承载格上），且关卡链装配只保证承载格那份
     * 真实前置（如前置宝箱）有效；按归属格自己的站点走会拿错前置、被服务端拒（642
     * 「前置地块未解锁」）且锁摇 / 宝箱跳都找不到节点。随机格与非归属格原样返回。
     */
    private resolveTapSite(target: TerritoryStationTarget): TerritoryStationTarget {
        if ('kind' in target) return target;
        const sites = this.lastRenderInput?.map?.sites ?? [];
        const cellId = territoryNodeTapCell(sites, target.cellId);
        if (cellId === null) return target;
        for (let i = 0; i < sites.length; i += 1) {
            if (sites[i].cellId === cellId) return sites[i];
        }
        return target;
    }

    /** 由当前地图审核站点点击，再派发对应意图。 */
    private readonly onStationClick = (event: { readonly target: TerritoryStationTarget | null }): void => {
        // 表演期间的输入锁：直接吞掉（连点会再发一次解锁/领取请求，且动画位置会被刷新打断）。
        if (this.inputLocked) return;
        const target = event.target;
        if (target === null) return;
        // 「关卡归属格」（同关卡节点里没建筑的静置兄弟格）按节点承载格处理，与点击本体地块
        // 走同一条锁摇 / 前置宝箱跳 / 意图链路：它们自己不挂 UI，真实前置与锁都在承载格上。
        const site = this.resolveTapSite(target);
        // 点到站着的角色 / 预告卡牌形象 ⇒ 随机弹一枚表情（照小游戏「戳角色」的反馈）。
        // 不吞事件：该格的解锁 / 详情 / 领奖流程照旧走（用户只要求「点击时随机播放表情」）。
        this.playCharacterEmote(site.cellId);
        // 点击反馈必须在**转发之前**播：页面收到事件会发请求，请求期间有全屏 loading 遮挡，
        // 反馈若排在后面就永远被挡住（等于没做）—— 规格要求「按下 0.1s 内看到反馈」。
        //
        // 被前置卡住的地块走**另一套**（用户 2026-11-30）：
        // 「现在会变色，还会逐个跳动」⇒ 不再给「按压 + 绿色光圈」那套变色反馈，
        // 改成 ① 锁 icon 放大缩小摇晃（`playLockShake`）② 只让**对应的那只前置宝箱**跳
        // （`playChestHint` 内部按 `territoryPrerequisiteChestCell` 定位，全图只有一格在跳）。
        if (this.playLockShake(site.cellId)) {
            this.playChestHint(site.cellId);
        } else {
            this.playTapFeedback(site.cellId);
            // 需求 第 3 条：这一格若卡在「已激活未领取」的前置宝箱后面 ⇒ 让那只宝箱
            // 原地跳 1.5s 催玩家去点它。排在反馈之后、转发之前：转发会弹全屏 loading，提示要在这之前起播。
            this.playChestHint(site.cellId);
        }
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'kind' in site ? TerritoryIntent.RandomTap : TerritoryIntent.SiteTap, cellId: site.cellId } });
    };

    /**
     * 点到站着的角色（救援主角 / 预告格卡牌形象）⇒ 在其可见顶上方播一枚随机表情。
     *
     * 两处模型（`rescueHeroView` / `bonusCardView`）各自只按「当前站着的格」回答锚点
     * （`modelTopAnchor`，含主角的横向偏移）；没有角色 / 没有表情图 / 输入锁定时静默不播。
     * @returns 这一下有没有真的弹出一枚表情。
     */
    private playCharacterEmote(cellId: number): boolean {
        const view = this.characterEmoteView;
        if (!view) return false;
        if (!this.characterEmoteAnchor(cellId)) return false;
        return view.play(() => this.characterEmoteAnchor(cellId));
    }

    private characterEmoteAnchor(cellId: number): { readonly x: number; readonly y: number } | null {
        return this.rescueHeroView?.modelTopAnchor(cellId)
            ?? this.bonusCardView?.modelTopAnchor(cellId)
            ?? this.startModelView?.modelTopAnchor(cellId)
            ?? this.bossGuardView?.modelTopAnchor(cellId)
            ?? this.monsterPatrolView?.modelTopAnchor(cellId)
            ?? null;
    }

    /** 起始格：唯一的固定实例（不可点、不池化），首次渲染时建。 */
    private ensureStartView(): TerritoryStationView {
        if (this.startView?.isValid) return this.startView;
        const node = instantiate(this.stationPrefab);
        node.layer = this.stationHitLayer.layer;
        node.setParent(this.stationHitLayer);
        node.name = 'Start';
        const view = node.getComponent(TerritoryStationView);
        view.initialize(this.getStationLayers(), false);
        this.startView = view;
        return view;
    }

    private getStationLayers(): ITerritoryStationLayers {
        if (this.stationLayers) return this.stationLayers;
        // 气泡带点击入口，必须高于相邻站点的透明命中区，否则点编号会选中上一行的关卡。
        const hitIndex = this.stationHitLayer.getSiblingIndex();
        if (this.stationBadgeLayer.getSiblingIndex() < hitIndex) this.stationBadgeLayer.setSiblingIndex(hitIndex);
        this.stationLayers = {
            icon: this.stationIconLayer,
            caption: this.stationCaptionLayer,
            text: this.stationTextLayer,
            badge: this.stationBadgeLayer,
            hit: this.stationHitLayer,
        };
        return this.stationLayers;
    }
}
