import {
    _decorator,
    Component,
    EffectAsset, Node,
    Prefab,
    ScrollView,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec2,
    Vec3,
    view,
    Widget
} from 'cc';
import type { EventMouse, EventTouch } from 'cc';
import type { AssetService } from '../../core/asset/AssetService';
import { CARD_LEVEL_UP_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE, ICON_TABLE } from '../../core/config/TableNames';
import { HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../core/hex/HexGridLayout';
import type { GameContext } from '../../core/runtime/GameContext';
import { GameRoute } from '../../core/runtime/GameRoute';
import { FW } from '../../framework/FW';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import type { IControllerResources } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import { RefUtil } from '../../framework/ref/RefUtil';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupManager } from '../../framework/ui/PopupManager';
import {
    FRAME_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    spriteFramePath,
    spriteFramePathOf,
    TERRITORY_CHEST_ART_ROOT,
    TERRITORY_CLOUD_ART_ROOT,
    TERRITORY_RANDOM_GAIN_READOUT_ART,
} from '../ArtPaths';
import { HeadArt } from '../HeadArt';
import { createIconArtResolver, type IconRow } from '../HeadArtModel';
import { GAME_AUDIO } from '../ResConst';
import { ZC_BATTLE_TYPE_CHAPTER } from '../battle/BattleStartModel';
import { LoadingPopup } from '../common/LoadingPopup';
import {
    resBarCellOfRefId,
    resBarIconSpritePath,
    type IItemRefRow,
    type IResPropertyRow,
} from '../common/ResTypes';
import { TabButton } from '../common/TabButton';
import {
    rewardFxIconPathOf,
    rewardFxIconQueryOf,
    type IFxCardLevelUpRow,
    type IRewardFxIconQuery,
} from '../common/RewardFxArt';
import type { IMatchingEntryParams } from '../matching/MatchTypes';
import type {
    ITerritoryDetailState,
    ITerritoryLevelInfoContent,
    ITerritoryLevelTipContent,
    ITerritoryMonsterBoxDetail,
    ITerritoryNavigateBattlePayload,
    ITerritoryPlayerStageContent, ITerritoryRewardPresentation, ITerritorySetBusyPayload, ITerritoryShowRewardsPayload,
    ITerritoryShowTipPayload
} from '../territory/application/TerritoryEvents';
import { COMMON_TEXTS } from '../common/CommonTexts';
import {
    TERRITORY_BATTLE_PRELUDE_APPROACH_SECONDS,
    territoryBattlePreludeApproachSettled,
    territoryBattlePreludeSpawnSettled,
} from '../territory/view/TerritoryBattleApproach';
import {
    TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS,
    TERRITORY_BATTLE_INTRO_RESTORE_FALLBACK_SECONDS,
    TerritoryBattleIntroDir,
    TerritoryBattleIntroPhase,
    stepTerritoryBattleIntro,
    territoryBattleIntroOutFxAt,
    territoryBattleIntroPushPx,
    type ITerritoryBattleIntroFx,
    type ITerritoryBattleIntroTimeline,
} from '../territory/view/TerritoryBattleIntro';
import {
    TerritoryChapterSwitchPhase,
    stepTerritoryChapterSwitch,
    territoryChapterSwitchRise,
    territoryChapterSwitchWanted,
    type ITerritoryChapterSwitchState,
} from '../territory/view/TerritoryChapterSwitch';
import { TERRITORY_CHEST_OPEN_FRAMES } from '../territory/view/TerritoryChestAnimation';
import { TERRITORY_CHEST_TIER, territoryChestTierOfRewards } from '../territory/model/TerritoryChestTier';
import {
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
    TERRITORY_MONSTER_BOX_SETTLE_TIER_ART,
    TERRITORY_MONSTER_BOX_SETTLE_TRACK_ART,
    type ITerritoryMonsterBoxSettleReadout,
} from '../territory/model/TerritoryMonsterBoxSettle';
import type { ITerritoryGrantedReward } from '../territory/model/TerritoryGrantedReward';
import { isTerritoryActivatableChest, territoryDefaultCameraCell, territoryHomeFocusCell } from '../territory/model/TerritoryHomeFocus';
import {
    TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS,
    type TERRITORY_GUIDE_SHAKE_MODE,
    territoryGuideAdvance,
    territoryGuideShakeModeOf,
} from '../territory/model/TerritoryGuideShake';
import type {
    ITerritoryHeroProgressSource,
    ITerritoryRewardDelta,
} from '../territory/view/TerritoryHeroReward';
import {
    isTerritoryHeroRewardResId,
    territoryHeroBadgeFrameName,
    territoryHeroFlightCountOf,
    territoryHeroFlightTotalSeconds,
} from '../territory/view/TerritoryHeroReward';
import type {
    TerritoryIdleRewardGain,
} from '../territory/model/TerritoryIdleReward';
import type { ITerritoryMapLayout } from '../territory/model/TerritoryMapLayout';
import {
    TERRITORY_MAP_BOTTOM_INSET,
    TERRITORY_MAP_SCROLL_SECONDS,
    territoryMapContentPaddingBottom,
    territoryMapContentPaddingTop,
    territoryMapContentSize,
    territoryMapOffsetForCell,
    territoryMapOffsetForPoint,
} from '../territory/model/TerritoryMapLayout';
import {
    TERRITORY_MAP_ZOOM_DEFAULT,
    territoryMapCameraOffset,
    territoryMapClampZoom,
    type ITerritoryMapCamera,
} from '../territory/model/TerritoryMapZoom';
import { territoryMonsterBoxArtPath } from '../territory/model/TerritoryMonsterBoxSpec';
import { TERRITORY_MONSTER_BOX_DIAMOND_RES_ID } from '../territory/model/TerritoryMonsterBoxDetail';
import {
    splitTerritoryRewards,
    TERRITORY_GAIN_SECONDS,
    TERRITORY_SILVER_RES_ID,
    TERRITORY_STAMINA_RES_ID,
    territoryBurstCountForTotal,
    territoryBurstTotalSeconds,
} from '../territory/view/TerritoryResourceGain';
import type { ITerritorySaveOwner } from '../territory/model/TerritorySaveStore';
import { TerritoryDetailCoordinator } from '../territory/presentation/TerritoryDetailCoordinator';
import { type IBigMapPlayerLevelContent, BigMapPlayerLevelPanel } from '../territory/view/BigMapPlayerLevelPanel';
import {
    acquireIntroHud,
    applyIntroHud,
    releaseIntroHud,
    type ITerritoryBattleIntroHud,
} from '../territory/view/TerritoryBattleIntroHud';
import type { ITerritoryChestIconEntry } from '../territory/view/TerritoryChestView';
import { TerritoryMapView } from '../territory/view/TerritoryMapView';
import { type ITerritoryMonsterBoxContent, TerritoryMonsterBoxPanel } from '../territory/view/TerritoryMonsterBoxPanel';
import { HERO_FRAGMENT_BADGE_PREFAB, HeroFragmentBadge, type HeroFragmentBadgeFrames } from './HeroFragmentBadge';
import { type ILevelInfoContent, LevelInfoPanel } from './LevelInfoPanel';
import { type ILevelTipContent, type ILevelTipEnemy, LevelTipPanel } from './LevelTipPanel';
import {
    TerritoryUiEvent, TerritoryViewEvent,
    type ITerritoryCommandEvent,
    type ITerritoryRenderEvent,
    type TerritoryIntentEvent
} from '../territory/application/TerritoryEvents';
import { guideMapFocusCells, isGuideRescueLevelFallback, isTerritoryChestActionable, type ITerritoryRenderState } from '../territory/application/TerritoryViewState';
// 救援宝箱的「感谢你的解救」是**旁支引导步**（`guideStep.triggerType=event`），
// 由业务侧点名播放；与详情弹窗里那句 D19 是同一个入口。
import { isGuideEventStepPlayed, requestGuideEventStep } from '../guide/application/GuideEvents';
// 点击链路探针：把「点击 → 意图 → 控制器 → 引导判定」串成一条 `[guide-click]` 日志。
import { guideClickTrace } from '../guide/application/GuideClickProbe';
// 关卡预告引导：1-5 的地块虚影第一次出现时，镜头拉高圈进「章节地图 ↔ BOSS 关」再播一句
// （旁支步 10-2 / 台词组 D18）；演完推近回默认相机格（见 `territoryDefaultCameraCell`）。
import {
    PREVIEW_GUIDE_DIALOG,
    PREVIEW_GUIDE_LEVEL_ID,
    previewGuideAnchorCell,
    previewGuideFrame,
} from './TerritoryPreviewGuideConfig';
import {
    loadTerritoryPatrolChestAura,
    loadTerritorySeriesBuilding,
    type ITerritoryBattleArt,
} from '../territory/application/TerritoryPageAssets';
import { territoryMonsterBoxAuraKey, type TerritoryMonsterBoxAuraKey } from '../territory/model/TerritoryMonsterBoxAura';
import { territorySeriesBuildingPrefabPath } from '../territory/model/TerritorySeriesBuilding';
import { type TerritoryMapConfig, type TerritorySite, TERRITORY_SITE_TYPE } from '../territory/model/TerritoryMapConfig';
import { territoryNodeMutedCells } from '../territory/model/TerritoryNodeUI';
import { CHEST_EVENTS } from './ChestEvents';

import { TerritoryIntent, TerritoryModelOutput, TerritoryViewCommand } from '../territory/application/TerritoryEvents';
const { ccclass, property } = _decorator;
/** 宿主页面与底部导航注入的 HUD 引用（全部预绑定于 prefab，避免运行时树遍历）。 */
export interface ITerritoryHostHudRefs {
    readonly topHudTransform: UITransform | null;
    readonly bottomInsetTransforms: readonly (UITransform | null)[];
    readonly introTargets: readonly { readonly opacity: UIOpacity; readonly dir: TerritoryBattleIntroDir }[];
    readonly bottomNav: Node | null;
    readonly navBarOpacity: UIOpacity | null;
    readonly rewardFxRoot: Node | null;
    readonly heroTab: TabButton | null;
}

const CHEST_PRESENTATION_WATCHDOG_MS = 8000;
const CHEST_HANDOFF_SETTLE_MS = 100;
const CHEST_SETTLE_PLAY_ATTEMPTS = 6;
const CHEST_SETTLE_PLAY_RETRY_MS = 150;
const GAIN_PRESENTATION_SETTLE_MS = 120;
const TERRITORY_BUSY_SHOW_DELAY = 0.2;
const EMPTY_GUIDE_EXTRA: readonly Node[] = [];

type ITerritoryBattleIntroNav =
    | { readonly route: 'battle'; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly route: 'matching'; readonly entry: IMatchingEntryParams };

interface IBattleIntroState extends ITerritoryBattleIntroTimeline {
    nav: ITerritoryBattleIntroNav | null;
    ready: boolean;
    hud: ITerritoryBattleIntroHud[];
    pushPx: number;
}

/**
 * 「冒险」页 Passive View：只做生命周期、接线与渲染编排；状态 / 流程 / 规则在 application 层，操作经 Intent 派发。
 * 六边格渲染归 TerritoryMapView，章节加载 / 存档归 loader 与 adapter。
 */
@ccclass('MainTerritoryMap')
export class MainTerritoryMap extends Component {
    @property({ type: ScrollView, group: '节点引用', tooltip: 'MapScrollView：地图滚动容器（视口裁剪 + 惯性回弹）' })
    mapScrollView: ScrollView = null!;

    @property({ type: TerritoryMapView, group: '节点引用', tooltip: 'MapScrollView 的内容层（六边格 / 连线 / 站点）' })
    mapView: TerritoryMapView = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'MainTerritoryMap 根节点 UITransform' })
    pageTransform: UITransform = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'MapViewport 的 UITransform' })
    viewportTransform: UITransform = null!;

    @property({ type: Widget, group: '节点引用', tooltip: 'MapViewport 的 Widget：引导隐藏底栏时扩展全屏底边距' })
    viewportWidget: Widget = null!;

    private hostHudRefs: ITerritoryHostHudRefs | null = null;

    setHostHudRefs(refs: ITerritoryHostHudRefs | null): void {
        this.hostHudRefs = refs;
    }

    /** 「玩家关卡」弹窗是否开着，供主界面的【快速寻敌】遮罩读取。 */
    get playerStageOpen(): boolean {
        return PopupManager.inst.get(BigMapPlayerLevelPanel)?.isPopupOpen === true;
    }

    /** 敌军头像按路径缓存（`pvpCard.headIcon` 是路径，不是 resId）。 */
    private readonly levelTipIcons = new Map<string, SpriteFrame | null>();
    private levelTipRevision = 0;
    private levelTipVisible = false;

    private _detailCoordinator: TerritoryDetailCoordinator | null = null;
    private get detailCoordinator(): TerritoryDetailCoordinator {
        if (!this._detailCoordinator && typeof TerritoryDetailCoordinator === 'function') {
            const self = this;
            this._detailCoordinator = new TerritoryDetailCoordinator({
                get isValid() { return self.isValid; },
                get assets() { return self.assets; },
                get staminaIcon() { return self.staminaIcon; },
                get state() { return self.state; },
                refRows: <T>(table: string) => self.refRows<T>(table),
            });
        }
        return this._detailCoordinator!;
    }
    /**
     * 「关卡界面」主按钮的费用图标（体力）。
     * 随飘字那批资源一起加载（已取 `图标_体力`）；`null` = 没加载到，弹窗只藏图标、数字照常。
     */
    private staminaIcon: SpriteFrame | null = null;
    /** 巡逻宝箱详情：模型图（按等级 1~4）与消耗图标（银币/金币）；缺图只让对应块不显示，不阻断弹窗。 */
    private monsterBoxChestIcons = new Map<number, SpriteFrame>();
    private monsterBoxSilverCostIcon: SpriteFrame | null = null;
    private monsterBoxGoldCostIcon: SpriteFrame | null = null;
    /**
     * 巡逻宝箱「守护怪」头像（`monsterCard.headIcon` 是 icon 表 key）。
     * 查不到也记 `null`，否则每帧状态发布都会重试同一批 key。
     */
    private readonly monsterBoxGuardIcons = new Map<string, SpriteFrame | null>();
    private state: ITerritoryRenderState | null = null;
    /**
     * 本章按需加载的序列帧美术。
     *
     * 页面装配只给静态图（兼几何尺子 + 兜底）；地图拿到 `state` 后按实际宝箱等级 /
     * `buildingId` 补这两张表，再以覆盖件形式交给 `TerritoryMapView`。没出现的章节
     * 不会为「本章用不到的 3/4 级光环、篝火、木马」付显存。
     */
    private readonly lazyAuraPrefabs = new Map<TerritoryMonsterBoxAuraKey, Prefab>();
    private readonly lazyAuraLoading = new Set<TerritoryMonsterBoxAuraKey>();
    private readonly lazySeriesPrefabs = new Map<number, Prefab>();
    private readonly lazySeriesLoading = new Set<number>();
    /**
     * 玩家本人头像（与左上角玩家卡同源）：未通关 PVP 气泡复用；等级由 {@link playerProfileSource} 注入。
     * 取不到时气泡退回「PVP」文字胶囊。
     */
    private playerPortrait: SpriteFrame | null = null;
    private playerAvatarId = '';
    /** 头像异步代次：快速换头像时旧请求回来不许覆盖新图。 */
    private playerPortraitRevision = 0;
    /**
     * 组合层注入的玩家资料（头像 id + 等级）：头像走 `HeadArt`，等级给 PVP 角标。
     * 页面不订阅 `CmdRole`，角色变化由组合层调 {@link refreshPlayerBubble} 补帧。
     */
    private playerProfileSource: (() => { readonly avatarId: string; readonly level: number }) | null = null;
    /**
     * 起始格「章节」气泡现在该不该出现（open 表 refId=712，激活 1-9 才放开）。
     *
     * `null` = 还不知道（表没热 / 组合层没推）⇒ 按**可见**处理：宁可多看一秒气泡，
     * 也别把已经打到 1-9 的玩家入口藏掉（与 `MainFeatureAccess` 的「宁多显示」同口径）。
     * 组合层在挂载时与每次锁态刷新（1 秒节流）推一次，见 `MainPageComposition`。
     */
    private chapterEntryVisible: boolean | null = null;
    private lastRenderedChapter = -1;
    /**
     * 上一帧的「换图」被压住了（整章云散还在演）。
     *
     * 通关那一刻模型立刻换章，而 `syncGrid` 换章第一件事是 `clouds.reset()`，云散会被掐掉；
     * 所以把「换图」压到演出演完，模型不用等，只是页面先不画。
     */
    private chapterSwapPending = false;
    /**
     * 「这一章刚首次通关」的一次性编排信号：模型通关即 `advanceCompletedChapter()`，
     * 页面要先压住换图、等整章云散演完才接切换转场。
     * 记的是意图而非动画状态：同章内 `chapterCleared` false→true 也认。
     */
    private chapterClearFollowup = false;
    /** 首通自动推进的「旧章 → 新章」：云散演完那一刻拿它起切换转场。 */
    private chapterClearSwitch: { readonly from: number; readonly to: number } | null = null;
    /** 上一次真正画出来那一帧的通关电平（只用于同章内的 false→true 边沿）。 */
    private lastRenderedChapterCleared = false;
    /**
     * 章节切换转场（`null` = 没在演）：玩家点章节按钮由模型 `chapterSwitch` 起；
     * 首通自动推进由 {@link chapterClearSwitch} 在云散演完后补起。
     */
    private chapterSwitch: ITerritoryChapterSwitchState | null = null;
    private focusCell: { readonly chapterId: number; readonly cellId: number } | null = null;
    /** 战斗返回要恢复的相机位置（单次消费；来自回城参数，见 {@link setReturnCamera}）。 */
    private returnCamera: ITerritoryMapCamera | null = null;
    /**
     * 开战请求在途时先采下的相机位置。
     *
     * `busyBattle` 会先起整页过场（`startBattleIntro` 会写 `MapLayer`），等到 `Navigate`
     * 回包再量就已经是演出中的位置；所以在这条 busy 信号刚到、过场还没起手时采一次。
     */
    private pendingBattleCamera: ITerritoryMapCamera | null = null;
    /**
     * 页面视角的「正在播放引导抖动的那一格」（第 104 批）。
     *
     * 与视图里的 `guideShakeCellId` **不是同一份**：视图那份会被开箱 / 换章 / 收目标清掉，
     * 而「这一格做完了没有」只在状态刷新时由页面判 —— 视图清掉了，页面仍要知道刚才抖的是谁，
     * 才能接着把镜头挪到下一格。
     */
    private guideCell: number | null = null;
    /**
     * 页面视角的「正在抖的那一格现在播的是哪种形态」（第 117 批）。
     *
     * 必须记：待激活的关卡格被买下来之后，主角还是这一格（{@link guideCell} 不变），
     * 但形态要从「整块抖」换成「编号气泡抖」。只比格子号的话永远换不过去
     * —— 那颗价格 icon 已经变成编号气泡，抖的却还是整块。
     */
    private guideMode: TERRITORY_GUIDE_SHAKE_MODE | null = null;
    /**
     * 「上一个引导格做完了 ⇒ 镜头该挪到这一格」的排队值（`null` = 没排队）。
     *
     * 只排队不立刻挪：开箱表演 / 云散 / 转场都在写地图节点，`scrollToOffset` 会把它们的落点带走。
     * 由 `update` 里的 {@link stepGuideAdvance} 等演出空下来再执行。
     */
    private guidePendingCell: number | null = null;
    /**
     * 排队里的「还要等多久才挪」（秒）。只有「打赢回城」那条路会给延迟（见
     * `TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS`）：先让玩家看清这一格打下来了。
     */
    private guidePendingDelay = 0;
    /**
     * 上一轮渲染见过的「待激活宝箱」格（`前置满足 + 没付钱 + 有宝箱 UI`）。
     *
     * 只用来判**边沿**：这一轮比上一轮**多出来**的格 = 刚刚才变可激活的前置宝箱，
     * 该把镜头带过去（第 154 批，见 {@link syncActivatableChests}）。
     * 每轮整体换一份新的，别原地 `clear()` —— 边沿比较要读上一轮那份。
     */
    private activatableChests: ReadonlySet<number> = new Set<number>();
    /**
     * 这份边沿表是不是已经有基线（进页面 / 换章的第一拍只记不报）。
     *
     * 与 `stationsReady` / `chestEntryGateSettled` 同一条理由：第一次看到一片地图时
     * 所有「待激活宝箱」都是"新出现"的，报出去就是镜头一进页面就乱飞。
     */
    private activatableChestsTracked = false;
    /** 首次完整绘制后报告 presented，组合层据此确认首屏就绪。 */
    private firstReadyNotified = false;
    /** 切去其他主城 tab 保活挂起中：暂缓重绘，切回领地时再按脏标记补画。 */
    private suspended = false;
    private renderDirtyWhileSuspended = false;
    private controllerResources: IControllerResources = null;
    private get assets(): AssetService { return this.controllerResources.assets; }
    private get sessionAssets(): GameContext['sessionAssets'] { return this.controllerResources.sessionAssets; }
    private battleReady: Promise<unknown> | null = null;
    /**
     * 「进战斗 / 匹配」整页过场（`null` = 没在演）。
     * 三段：`out`（UI 推出 + 地块隐藏 + 云合拢）→ `hold`（云静止，等回包）→ `in`（云散）。
     * 时间轴与曲线在 `view/TerritoryBattleIntro`；本页只扣 dt 换段、写 HUD 位移 / 透明度、把 fx 交给地图。
     *
     * HUD 基准位置只在开演那一刻量一次：`Widget` 会改 position，每帧重量会越推越远。
     */
    private battleIntro: IBattleIntroState | null = null;
    /**
     * 跳转已发出、页面还没销毁时留的「现场」（`null` = 没有欠账）。
     * `in` 播完就跳转，但页面要等预加载完才销毁，这段时间故意不还原（还原会整片闪回）；
     * 留一份现场挂兜底定时器，真没跳走就还回去。
     */
    private battleIntroLeftover: { hud: ITerritoryBattleIntroHud[] } | null = null;
    /** 整页云层过场是否正在盖屏（`TerritoryUiEvent.BattleCover` 的去重状态，引导层据此收层）。 */
    private battleCoverShown = false;
    /**
     * 上一次 `busyBattle` 被过场接管、没有真的弹全屏 loading。
     * 起演时不 `LoadingPopup.show`（它在最上层会盖住过场），收尾用这个标志配掉，避免多减一次引用计数。
     */
    private battleBusyHiddenLoading = false;
    /**
     * `busy` 的待显示层：`pending` = 延迟窗口内（快请求回来就作废），`shown` = 已计入引用计数（收尾必须 hide）。
     * 队列恒为 `[pending..., shown...]`：一旦有层真弹出，后续立刻同步弹出，否则会 hide 没 show 过的。
     */
    private readonly busyLayers: Array<'pending' | 'shown'> = [];
    /** 延迟显示定时器（`scheduleOnce` 不给句柄，存回调自身用来去重 / 显式取消）。 */
    private busyShowTimer: (() => void) | null = null;
    /** 最近一次 `busy=true` 的文案：攒着的那几层一起显示时用它。 */
    private busyText = '';
    /** `canvas-resize` 只挂一次（页面复用时不重复累积回调）。 */
    private mapInsetResizeBound = false;
    /** 正在主动对齐视口 Widget：抑制同帧 `SIZE_CHANGED` 重入重算留白。 */
    private syncingViewportAlignment = false;
    /** HUD 仍在入场动画中时延后重测留白的次数计数。 */
    private insetRetryCount = 0;

    // ---- 相机缩放（滚轮 + 双指捏合）：机制与战斗内同一档，四个数只在 `model/TerritoryMapZoom` ----
    /** 五条 capture 监听是否已挂（重复 `onLoad` 不许挂第二份）。 */
    private mapZoomBound = false;
    /** 正在双指捏合：`ScrollView` 要关掉，别让两指被读成"拖 + 跳"。 */
    private mapZoomPinching = false;
    /** 落指那一刻的两指间距与倍率（比例式缩放，不会累积误差）。 */
    private pinchStartDistance = 0;
    private pinchStartZoom = 1;
    /**
     * 演出锁（开箱表演 / 过场 / 推镜）：与捏合**合成一个开关**，见 {@link applyMapScrollEnabled}。
     *
     * 原来 `scrollLock` 回调直接写 `enabled` —— 那样"演出结束解锁"那一拍会把捏合中的滚动
     * 又打开（手指还在屏上，拖拽与缩放抢同一颗节点）。
     */
    private mapScrollLocked = false;
    /**
     * 换算 UI 坐标 → 视口局部坐标的临时向量（懒建）。
     *
     * 🔴 不能在字段初始化时 `new Vec3()`：`test` 的沙盒 `cc` 桩里没有 `Vec3`，
     * 字段初值在**构造期**执行 ⇒ 整个页面类加载失败（几十条用例一起红）。
     */
    private zoomAnchorScratch: Vec3 | null = null;
    private viewportBottomBase = Number.NaN;
    private viewportFullBleed = false;
    /**
     * 开箱资源图标：`resId → 帧`（`null` = 查不到）。
     * 按需加载 + 永久缓存：`resId` 由服务端回，配置期无法穷举；一次开箱 3~5 种。
     */
    private readonly rewardIcons = new Map<number, SpriteFrame | null>();
    /**
     * **动画**用的奖励图标：`resId → 帧`，与 {@link rewardIcons} 分开两份，**不许合并**。
     *
     * 两份的口径不同（见 `common/RewardFxArt`）：`rewardIcons` 是「这个 resId 自己的图」
     * （碎片满级徽标 `playHeroBadges` 要具体头像、弹窗内细分也走那条），
     * 这里是「动画只认颜色」的归一图 —— 种族经验一律 `种族经验球_随机`、
     * 卡牌碎片一律 `卡牌碎片_绿/蓝/紫/金`。
     *
     * 🔴 随机格（{@link playCellGains}）与固定格（{@link runChestOpening}）的喷发 / 飞出图标
     * **同走这一份** —— 这正是「两边 icon 必须一致」的落点，别在任一条路上改回 `rewardIcons`。
     */
    private readonly fxIcons = new Map<number, SpriteFrame | null>();
    /**
     * 动画归一的判据（`item` + `cardLevelUp` 两张表算一次，整批奖励共用）。
     *
     * 存 Promise：一次开箱 3~5 种资源并发取图，只有第一次真读表；任一表取不到 ⇒ `null`，
     * 归一化整体退化成「不改」（动画照常按各自原图播，纯表现绝不阻断发奖）。
     */
    private fxIconQueryPending: Promise<IRewardFxIconQuery | null> | null = null;
    /**
     * 归一图按**路径**缓存：多个 resId 会落到同一张（4 个种族的经验都是 `种族经验球_随机`、
     * 同品阶碎片是同一张）—— 按 resId 缓存会让同一张图被 `assets.load` 十几次。
     */
    private readonly fxArtFrames = new Map<string, Promise<SpriteFrame | null>>();
    /**
     * 表名 → 取表 Promise（`roleProperty` / `item`）。只存 Promise，并发取图搭同一趟车。
     */
    private readonly refTableCache = new Map<string, Promise<readonly unknown[]>>();
    /**
     * 随机格读数统一图标（`种族经验球_随机`）的加载 Promise；存 Promise 避免同格连点重复加载。
     */
    private readoutIconPending: Promise<SpriteFrame | null> | null = null;

    /**
     * 英雄碎片进度徽标的数据源，由 `MainPageComposition` 注入。
     * 页面只认接口，卡库 / 背包 / 排序权重在组合层（领地不反向依赖 `app/card`）；`null` = 不播徽标。
     */
    private heroProgressSource: ITerritoryHeroProgressSource | null = null;
    /** 底栏英雄按钮上方的徽标（惰性创建，页面销毁时 dispose）。 */
    private heroBadge: HeroFragmentBadge | null = null;
    /** 品级卡框图：键 = `common_img_pzk_0N`，`null` = 这一档加载失败（记住，不反复重试）。 */
    private readonly heroBadgeCardFrames = new Map<string, SpriteFrame | null>();

    /** 组合层注入英雄进度查询；纯表现能力，不接也不影响任何玩法。 */
    setHeroProgressSource(source: ITerritoryHeroProgressSource | null): void {
        this.heroProgressSource = source;
    }

    /**
     * 组合层在挂载前交付展示资源；`_saveOwner` 按契约收下（`entry.saveOwner`），本视图不消费，
     * 存档归属随 `pve` 下发，页面不再另存一份。
     */
    initialize(resources: IControllerResources, _saveOwner: ITerritorySaveOwner | null = null): void {
        this.controllerResources = resources;
        EventMgr.instance.on(TerritoryViewEvent.Render, this.onRender, this);
        EventMgr.instance.on(TerritoryViewEvent.Command, this.onCommand, this);
        // 点开宝箱那一下就要把引导遮罩关掉（奖励回包比这一下晚一个往返，见 `onChestTapIntent`）。
        EventMgr.instance.on(TerritoryUiEvent.Intent, this.onChestTapIntent, this);
        void this.loadHexFlipEffect();
        void this.loadResourceGainIcons();
        void this.loadChestArt();
        void this.loadMonsterBoxArt();
        void this.loadCloudArt();
    }

    /**
     * 组合层注入玩家资料（头像 id + 等级）。
     * 页面只认这份纯数据，不读 `CmdRole`（`tests/territory-mvc-boundary.test.ts` 的边界）；
     * 注入后立即取一次头像，取到再补画一帧。
     */
    setPlayerProfileSource(source: () => { readonly avatarId: string; readonly level: number }): void {
        this.playerProfileSource = source;
        void this.refreshPlayerBubble();
    }

    /** 角色缓存变化（换头像 / 升级）：重取头像并补画一帧（等级角标要跟上）。 */
    refreshPlayerBubble(): void {
        void this.loadPlayerPortrait();
    }

    /**
     * 起始格「章节」气泡的显隐（组合层按 open 表 refId=712 推，见 `ChapterEntryGate`）。
     *
     * 变了就补画一帧：`scheduleOnce(..., 0)` 是**下一帧**再画 —— 本方法多数时候是在
     * `TerritoryViewEvent.Render` 的处理里被调的，当场再 `renderAll()` 会重入渲染。
     */
    setChapterEntryVisible(visible: boolean): void {
        if (this.chapterEntryVisible === visible) return;
        this.chapterEntryVisible = visible;
        if (this.isValid) this.scheduleOnce(() => this.renderAll());
    }

    /**
     * 玩家头像（与左上角玩家卡同源）：资源在 `icons/head`，由 `HeadArt` 统一查缓存。
     * 只有换头像才重新取图；等级不缓存，`renderMap` 现读注入源。取不到 ⇒ `null`，气泡退回文字胶囊。
     */
    private async loadPlayerPortrait(): Promise<void> {
        const avatarId = this.playerProfileSource?.().avatarId ?? '';
        const needsLoad = avatarId !== this.playerAvatarId || (!this.playerPortrait && avatarId && avatarId !== '0');
        if (needsLoad) {
            this.playerAvatarId = avatarId;
            const revision = ++this.playerPortraitRevision;
            let frame: SpriteFrame | null = null;
            if (avatarId && avatarId !== '0') {
                try {
                    // 走页面资源作用域（同 `MainResBar` 的头像加载口径），别直调 resources.load。
                    frame = await HeadArt.loadHeadFrame(avatarId, (name, root) =>
                        this.assets.load(spriteFramePath(root, name), SpriteFrame));
                } catch {
                    frame = null;
                }
            }
            if (!this.isValid || revision !== this.playerPortraitRevision) return;
            this.playerPortrait = frame;
        }
        if (this.isValid && this.state) this.renderAll();
    }

    /**
     * 云的三组图（image/territory/cloud/）+ 云海 effect。
     *
     * 2026-12-15 起云海主体是 **Shader 画的一张场**（`shaders/territory-cloud-sea`），
     * 不再平铺 `cloud_body_*` / `cloud_shadow_*`：这里只还需要
     * · `cloud_body_0` —— 过场云盖层（`setBattleCloudFrames` 的轮换池）；
     * · `cloud_dissolve_body_0..1` / `cloud_dissolve_shadow_0..1` —— 解锁时的炸开环。
     * effect 取不到 ⇒ 整片云海不画（地块 / 建筑照常），只 warn 不阻断。
     */
    private async loadCloudArt(): Promise<void> {
        const groups = {
            body: 'cloud_body_',
            dissolveBody: 'cloud_dissolve_body_',
            dissolveShadow: 'cloud_dissolve_shadow_',
        } as const;
        const runtimeNames = [
            'cloud_body_0',
            'cloud_dissolve_body_0',
            'cloud_dissolve_body_1',
            'cloud_dissolve_shadow_0',
            'cloud_dissolve_shadow_1',
        ];
        const [frames, effect] = await Promise.all([
            this.loadCloudFrames(runtimeNames),
            this.assets.load('shaders/territory-cloud-sea', EffectAsset).catch(() => null),
        ]);
        if (!this.isValid) return;
        const pick = (prefix: string): SpriteFrame[] => frames
            .filter((frame) => frame.name.startsWith(prefix))
            .sort((a, b) => a.name.localeCompare(b.name));
        const body = pick(groups.body);
        if (!effect) {
            console.warn('[MainTerritoryMap] 云海 effect 缺失（shaders/territory-cloud-sea），'
                + '章节地图不盖云；若是刚加的 effect，请在资源管理器里刷新一次让编辑器导入');
        }
        this.mapView.setCloudEffect(effect ?? null);
        this.mapView.setCloudFrames({
            dissolveBody: pick(groups.dissolveBody),
            dissolveShadow: pick(groups.dissolveShadow),
        });
        // 战斗云盖那层把帧当**轮换池**（`frames[(phase + step) % count]`）——
        // 多喂四张缺瓣图，战斗开场就会飘出"被切掉一角"的云。只给它第 0 张。
        this.mapView.setBattleCloudFrames(body.slice(0, 1));
    }

    /** 按名字并行取云帧（单张失败只丢那一张，不废掉整组）。 */
    private async loadCloudFrames(names: readonly string[]): Promise<SpriteFrame[]> {
        const loaded = await Promise.all(names.map((name) =>
            this.assets.load(spriteFramePath(TERRITORY_CLOUD_ART_ROOT, name), SpriteFrame)
                .catch(() => null)));
        return loaded.filter((frame): frame is SpriteFrame => !!frame?.name);
    }

    /**
     * 飘字要用的两张资源图标（银币 resId 7 / 体力 resId 9）。
     * 与翻格资源分开 try：缺图只让飘字没图标，不废掉翻格表现。
     */
    private async loadResourceGainIcons(): Promise<void> {
        const names = new Map<number, string>([
            [TERRITORY_SILVER_RES_ID, '图标_铜币'],
            [TERRITORY_STAMINA_RES_ID, '图标_体力'],
        ]);
        const frames = new Map<number, SpriteFrame | null>();
        await Promise.all(Array.from(names, async ([resId, name]) => {
            try {
                frames.set(resId, await this.assets.load(
                    spriteFramePath(RESOURCE_ICON_ART_ROOT, name), SpriteFrame));
            } catch {
                frames.set(resId, null);
            }
        }));
        if (!this.isValid) return;
        this.mapView.setGainIcons(frames);
        this.staminaIcon = frames.get(TERRITORY_STAMINA_RES_ID) ?? null;
        // 「玩家关卡」弹窗两颗按钮的费用图标是**体力**（不是银币），与「关卡界面」主按钮同一枚图。
        const openedPlayerStage = PopupManager.inst.get(BigMapPlayerLevelPanel);
        if (openedPlayerStage) openedPlayerStage.setCostIcon(this.staminaIcon);
        // 「关卡界面」主按钮写的是体力消耗 ⇒ 存一份给 `levelInfoContentOf`；图标晚到时已开着的
        // 关卡界面要重贴一次，否则会留着 prefab 的硬币占位图。
        const info = this.state?.detail.levelInfo;
        const opened = PopupManager.inst.get(LevelInfoPanel);
        if (info && opened) opened.applyContent(this.levelInfoContentOf(info));
    }

    /**
     * 开箱动画的宝箱美术：补帧序列 `image/territory/chest/chest_seq_0 … 5`。
     * 第 0 张闭合（地图格上那只发光箱子），最后一张开盖；中间帧由 `tools/gen_chest_open_frames.py` 离线烘焙，
     * 视图只按 `territoryChestOpenFrame` 取帧，运行时不合成图像。
     *
     * 降级都不阻断：缺中间帧就用手上的；一张都没有 ⇒ 只没有箱体（光效 / 图标 / 飘字 / 奖励照常），并 warn。
     */
    private async loadChestArt(): Promise<void> {
        const names = Array.from(
            { length: TERRITORY_CHEST_OPEN_FRAMES },
            (_, index) => `chest_seq_${index}`,
        );
        const loaded = await Promise.all(names.map(async (name) => {
            try {
                return await this.assets.load(spriteFramePath(TERRITORY_CHEST_ART_ROOT, name), SpriteFrame);
            } catch {
                return null;
            }
        }));
        if (!this.isValid) return;
        const frames = loaded.map((frame) => frame ?? null);
        if (!frames.some((frame) => frame !== null)) {
            console.warn('[MainTerritoryMap] 宝箱补帧序列缺失（image/territory/chest/chest_seq_0…'
                + `${TERRITORY_CHEST_OPEN_FRAMES - 1}），只播光效；若是刚加的图，`
                + '请在资源管理器里刷新一次让编辑器导入');
        }
        this.mapView.setChestArt(frames);
        // 巡逻宝箱结算读条的**底槽**：直接借战斗掉落宝箱那条进度条的底（用户口径
        // 「样式使用战斗掉落宝箱的绿色进度」）。缺它只是没有槽底（填充与文字照画）。
        try {
            const track = await this.assets.load(
                spriteFramePathOf(TERRITORY_MONSTER_BOX_SETTLE_TRACK_ART),
                SpriteFrame,
            );
            if (this.isValid) this.mapView.setSettleBarArt(track);
        } catch {
            console.warn('[MainTerritoryMap] 读条底槽缺失：'
                + TERRITORY_MONSTER_BOX_SETTLE_TRACK_ART
                + ' —— 巡逻宝箱结算只有填充与文字，没有槽底');
        }
        // 读条档位**四档艺术字**（不错 / 运气爆棚 / 欧皇 / 超级大奖）：每张独立降级，
        // 缺哪档只是那一档不显图（进度条与百分比照常），不阻断开箱表演。
        const tierArt = await Promise.all(
            Object.values(TERRITORY_MONSTER_BOX_SETTLE_TIER).map(async (tier) => {
                try {
                    const frame = await this.assets.load(
                        spriteFramePathOf(TERRITORY_MONSTER_BOX_SETTLE_TIER_ART[tier]),
                        SpriteFrame,
                    );
                    return [tier, frame ?? null] as const;
                } catch {
                    return [tier, null] as const;
                }
            }),
        );
        if (!this.isValid) return;
        const tierFrames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> = {};
        const missingTierArt: string[] = [];
        for (const [tier, frame] of tierArt) {
            tierFrames[tier] = frame;
            if (!frame) missingTierArt.push(TERRITORY_MONSTER_BOX_SETTLE_TIER_ART[tier]);
        }
        if (missingTierArt.length > 0) {
            console.warn('[MainTerritoryMap] 读条档位艺术字缺失：' + missingTierArt.join('、')
                + ' —— 对应档位不显图；若是刚加的图，请在资源管理器里刷新一次让编辑器导入');
        }
        this.mapView.setSettleTierArt(tierFrames);
    }

    /**
     * 领地翻格表现要用的透视材质 —— 与对局**同一份** `shaders/hex-flip`。
     *
     * 走 `AssetService`（不在 view 里直调 `resources.load`）。取不到只是不播翻转
     * （地图照常渲染、奖励照常发放），所以失败**静默**：不提示、不阻断进入页面。
     *
     * 底光序列帧（`image/effects/hex_ground_glow`）只服务对局：领地碎裂全程 `tileLift = 0`
     * ⇒ 强度恒 `0`，这条通道永远不亮；2026-12-07 起不再加载（省一整目录 SpriteFrame）。
     */
    private async loadHexFlipEffect(): Promise<void> {
        try {
            const effect = await this.assets.load('shaders/hex-flip', EffectAsset);
            if (!this.isValid) return;
            this.mapView.setFlipEffect(effect ?? null);
        } catch {
            // 透视材质缺失：降级成等比压扁（`TerritoryHexFlip` 自己回退）。
        }
    }

    onLoad(): void {
        // 业务弹窗走 `PopupBase`（`PopupManager` 负责层级栈、遮罩、点击空白关闭、
        // 尺寸拉伸），页面**不实例化、不撑尺寸**，只在需要时 open / applyContent / close。
        //   · 感叹号 → `LEVEL_TIP_OPEN`，打开提示时下层关卡界面自动收 `onCover`；
        //   · 提示关闭只派发 `LEVEL_TIP_CLOSE`（不连带下面的关卡界面）。

        // 留白必须在 `initialize` **之前**注入：内容层偏移（(bottom − top)/2）在它里面写第一次。
        // 视口底边先定下来：底栏已被引导收起时这里就要补到屏幕底（视口高度变了，留白才量得准）。
        this.syncViewportForBottomNav();
        this.alignViewportLayout();
        this.syncMapInsets();
        this.bindMapInsetResize();
        // 首帧 Widget / MainHudLayout 可能在 onEnable / AFTER_UPDATE 后才落定，下一帧补验一次留白与视口。
        this.scheduleOnce?.(this.remapMapInsets, 0);
        this.mapView.initialize();
        // 救援主角「跳出箱」播完 ⇒ 接「感谢你的解救，我会加入你的队伍」那句旁支引导（D15）。
        // 判据（这一格配了哪句台词）只看救援表，页面不写死台词组。
        this.mapView.setRescueHeroPopSettledHandler((cellId) => this.playRescueAfterDialog(cellId));
        // 开箱表演挂在页面坐标上、地图是 ScrollView 的 content：播放时拖地图会让宝箱与地块错位，表演期间锁滚动。
        // 关 `ScrollView.enabled` 会一并摘掉拖拽监听，比改 `vertical/horizontal` 干净。
        // 🔴 这里只记状态、不直接写 `enabled`：开关是「演出锁 ∪ 捏合」的合成（见
        //    `applyMapScrollEnabled`），直接写会在"演出结束解锁"那一拍把捏合中的滚动又打开。
        this.mapView.scrollLock = (locked) => {
            this.mapScrollLocked = locked === true;
            this.applyMapScrollEnabled();
        };
        // 缩放要改滚动容器的内容层尺寸与偏移：视图算出落点、页面落到容器上
        // （视图不认识 `ScrollView`，与 `scrollLock` 同一个理由）。
        this.mapView.scrollOffset = (offset) => {
            if (!this.mapScrollView?.isValid) return;
            this.mapScrollView.stopAutoScroll();
            this.mapScrollView.scrollToOffset(new Vec2(offset.x, offset.y), 0);
        };
        this.bindMapZoomInput();

        if (!this.controllerResources) {
            throw new Error('[MainTerritoryMap] 页面挂载前必须注入展示资源');
        }
        // 防御：章节若在 onLoad 前已就绪（如重进复用），立即补一次完整绘制。
        EventMgr.instance.emit(TerritoryUiEvent.Ready);
    }

    /** 宿主在挂载前传入返回地块，首个就绪画面消费一次。 */
    setFocusCell(chapterId: number, cellId: number): void {
        this.focusCell = { chapterId, cellId };
    }

    /** 宿主在挂载前传入战斗返回的相机位置，首个就绪画面消费一次。 */
    setReturnCamera(camera: ITerritoryMapCamera): void {
        this.returnCamera = camera;
    }

    /** 切去其他主城页签时挂起领地页：收掉领地专属弹窗、手势锁与开箱演出，隐藏期间暂缓重绘。 */
    suspendForTabSwitch(): void {
        if (this.suspended) return;
        this.suspended = true;
        this.mapZoomPinching = false;
        this.pinchStartDistance = 0;
        this.applyMapScrollEnabled();
        this.mapScrollView?.stopAutoScroll?.();
        // 挂起后整页节点 `active = false`：开箱 / 推镜镜头不会自己收尾（`update` 停跑），
        // 留在半路会把切回时的镜头带偏 ⇒ 挂起这一拍直接收掉并归位。
        this.mapView?.stopChestPerformances?.();
        // 挂起前排队的「挪到下一格」作废：切回按默认相机落位，不让旧队列把镜头再拽走。
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        this.endChestPresentation();
        this.closePopup(LevelTipPanel);
        PopupManager.inst.closeByClass(BigMapPlayerLevelPanel);
        this.closeDetailPopups();
    }

    /** 从其他主城页签切回领地页：对齐视口、同步留白与滚动边界，若隐藏期间状态变脏则补画一帧。 */
    resumeFromTabSwitch(): void {
        if (!this.suspended) return;
        this.suspended = false;
        this.insetRetryCount = 0;
        this.mapZoomPinching = false;
        this.pinchStartDistance = 0;
        this.applyMapScrollEnabled();
        // 切回激活节点时 ScrollView.onEnable 会重新挂上滚轮监听，需再次摘除。
        this.detachMapScrollWheel();
        this.syncViewportForBottomNav();
        this.alignViewportLayout();
        this.syncMapInsets();
        this.reconcileScrollViewBounds();
        this.scheduleOnce?.(this.remapMapInsets, 0);
        this.resetCameraForTabReturn();
        if (this.renderDirtyWhileSuspended) {
            this.renderDirtyWhileSuspended = false;
            this.renderAll();
        }
    }

    /**
     * 从其他主城页签切回领地页：镜头落回默认相机位置（§246）。
     *
     * 合并 SVN 后领地母页保活（`ResumePage → resumeTerritoryPage`），不再走 `renderAll` 的
     * `resetScroll` 分支：挂起期间的开箱镜头残留、不可见页面上收到的 `FocusCell` 命令、
     * 以及补画那一帧都会把镜头留在半路（切回时停在云海 / 偏移一大截）。这里按「进页面 /
     * 换章」同一口径复位倍率并瞬时落位到 `territoryDefaultCameraCell`；`renderDirtyWhileSuspended`
     * 的补画排在后面，那帧里新排的可激活宝箱 / 引导推进仍由 `update` 正常落实。
     */
    private resetCameraForTabReturn(): void {
        const state = this.state;
        const layout = state?.layout;
        if (!state?.ready || !state.map || !state.progress || !layout) return;
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return;
        this.focusCell = null;
        this.returnCamera = null;
        this.mapView?.stopChestPerformances?.();
        this.mapScrollView?.stopAutoScroll?.();
        this.mapView?.resetMapZoom();
        const cellId = territoryDefaultCameraCell(
            state.map.sites, state.stageByCell, state.progress, state.map.startCellId);
        this.scrollToCell(cellId, layout, 0, 0);
    }

    onDestroy(): void {
        // 徽标挂在 `BottomNav`（页面外层的兄弟节点），不会随本页子节点自动销毁 ⇒ 必须手动收。
        this.heroBadge?.dispose();
        this.heroBadge = null;
        this.heroProgressSource = null;
        EventMgr.instance.emit(TerritoryUiEvent.Disposed);
        // 「等流程接手」的订阅必须自己摘：它是挂在全局 ProcedureManager 上的，
        // 页面都没了还留着，下一次别的流程切换失败会回调到一个死节点上。
        this.stopBattleSwitchWatch();
        // 页面没了就把演出窗口交还（计时器也不会再往一个死页面上挂回调）。
        // 引导层若已随页面一起拆掉，它自己的监听早就摘了，这一发是空转。
        this.endChestPresentation();
        this.setBattleCoverShown(false);
        this.closePopup(LevelTipPanel);
        // 弹窗由全局管理器托管，销毁领地页时也要取消尚在加载的玩家关卡弹窗。
        PopupManager.inst.closeByClass(BigMapPlayerLevelPanel);
        this.closeDetailPopups();
        EventMgr.instance.offTarget(this);
        this.battleReady = null;
        // `view` 是全局单例，不摘会随页面复用累积回调（每次进来多跑一次重量）。
        view?.off?.('canvas-resize', this.onCanvasResize, this);
        this.mapInsetResizeBound = false;
        // 缩放输入先解：那颗节点随后才随页面销毁，别留一份指向死页面的回调。
        // （`scrollOffset` 端口由视图自己的 `onDestroy` 置空 —— 页面在销毁时不许再碰 `mapView`。）
        this.unbindMapZoomInput();
        // 这里不再对子节点调 `off(...)`：`Node._onPreDestroyBase()` 先销毁子节点、
        // 再跑本函数，节点销毁时 EventTarget 已释放，监听不泄漏；引擎这版 `Node.off` 不判空，
        // 手动摘必抛。同族规则见 docs/AI架构与代码规范.md §7.2。
        // 本页弹出去的 loading 层必须还回去：定时器随组件销毁自动清，但已经 `show` 过的
        // 那几层挂在 `LoadingPopup` 的全局引用计数上。正常链路（`Disposed` → Model dispose
        // → `busy=false`）已经把队列消费空，这里兜的是「回包没到页面就没了」。
        this.busyShowTimer = null;
        for (const layer of this.busyLayers) if (layer === 'shown') LoadingPopup.hide();
        this.busyLayers.length = 0;
    }

    // ============================================================
    // 渲染（Passive View：幂等全量赋值，不读上一次状态）
    // ============================================================

    private sendIntent(intent: TerritoryIntentEvent): void {
        // 探针④：地图视图真的收到了点击并发出意图。
        // 有 `touch` 没有这条 ⇒ 节点没吃到（被别的接收层盖住）；有这条没有 `controller` ⇒ 事件没送达。
        if (intent.kind === TerritoryIntent.SiteTap || intent.kind === TerritoryIntent.RandomTap) {
            guideClickTrace('intent', { kind: intent.kind, cell: intent.cellId });
        }
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent });
    }

    private onRender(event: ITerritoryRenderEvent): void {
        this.state = event.state;
        this.ensureLazyTerritoryArt(event.state);
        if (this.suspended) {
            this.renderDirtyWhileSuspended = true;
            return;
        }
        this.renderAll();
    }

    /**
     * 只为**本章实际会出现**的序列帧美术发起加载。
     *
     * · 光环：`state.monsterBoxes` 是服务端权威等级；只有 3/4 级才需要对应档。
     * · 序列帧建筑：扫固定站点 + 随机据点的 `buildingId`，只加载清单里命中的 id。
     *
     * 已缓存 / 正在加载的档直接跳过；完成后再 `renderAll()` 一次，让目标格从静态图切到动画。
     */
    private ensureLazyTerritoryArt(state: ITerritoryRenderState): void {
        if (!state.ready || !state.map) return;
        for (const box of state.monsterBoxes) {
            const key = territoryMonsterBoxAuraKey(box.lv);
            if (key) this.requestLazyAura(key);
        }
        for (const buildId of this.seriesBuildingIdsOf(state.map)) {
            this.requestLazySeries(buildId);
        }
    }

    private seriesBuildingIdsOf(map: TerritoryMapConfig): ReadonlySet<number> {
        const ids = new Set<number>();
        const add = (raw: string | undefined): void => {
            const buildId = Number(raw);
            if (Number.isFinite(buildId) && territorySeriesBuildingPrefabPath(buildId)) ids.add(buildId);
        };
        for (const site of map.sites) add(site.buildingId);
        for (const buildId of Object.values(map.randomSites?.buildingIds ?? {})) add(buildId);
        return ids;
    }

    private requestLazyAura(key: TerritoryMonsterBoxAuraKey): void {
        if (this.lazyAuraPrefabs.has(key) || this.lazyAuraLoading.has(key)) return;
        this.lazyAuraLoading.add(key);
        void loadTerritoryPatrolChestAura(this.assets, key, true).then((prefab) => {
            this.lazyAuraLoading.delete(key);
            if (!prefab || !this.isValid) return;
            this.lazyAuraPrefabs.set(key, prefab);
            if (this.state) this.renderAll();
        });
    }

    private requestLazySeries(buildId: number): void {
        if (this.lazySeriesPrefabs.has(buildId) || this.lazySeriesLoading.has(buildId)) return;
        this.lazySeriesLoading.add(buildId);
        void loadTerritorySeriesBuilding(this.assets, buildId).then((prefab) => {
            this.lazySeriesLoading.delete(buildId);
            if (!prefab || !this.isValid) return;
            this.lazySeriesPrefabs.set(buildId, prefab);
            if (this.state) this.renderAll();
        });
    }

    /** 页面给的美术包 + 本章懒加载补进来的两档序列帧；没有补件时原对象直出，不额外分配。 */
    private lazyArtOf(base: ITerritoryBattleArt): ITerritoryBattleArt {
        if (!this.lazyAuraPrefabs.size && !this.lazySeriesPrefabs.size) return base;
        const patrolChestAuras = new Map(base.patrolChestAuras ?? []);
        for (const [key, prefab] of this.lazyAuraPrefabs) patrolChestAuras.set(key, prefab);
        const seriesBuildings = new Map(base.seriesBuildings ?? []);
        for (const [buildId, prefab] of this.lazySeriesPrefabs) seriesBuildings.set(buildId, prefab);
        return { ...base, patrolChestAuras, seriesBuildings };
    }

    private onCommand(event: ITerritoryCommandEvent): void {
        const command = event.command;
        switch (command.kind) {
            case TerritoryViewCommand.Navigate: this.battleReady = command.ready ?? null; this.onNavigateToBattle(command.payload); break;
            case TerritoryModelOutput.Tip: this.onShowTip(command.payload); break;
            case TerritoryModelOutput.Rewards: this.onShowRewards(command.payload); break;
            case TerritoryModelOutput.Busy: this.onSetBusy(command.payload); break;
            case TerritoryViewCommand.PrepareBattle: this.sessionAssets.pauseWarmup?.(); break;
            case TerritoryViewCommand.FocusCell:
                // 领地页保活挂起（切去其他主城页签）期间收到的镜头命令不许在不可见页面上滚
                // （`ScrollView` 的视口 / 边界还没按恢复那拍对齐，滚出来的偏移是错的，恢复后镜头就偏了）。
                if (this.suspended) break;
                if (this.state) {
                    // 关卡预告演出期间镜头归演出所有：回城那一下先不抢（用户 12-09：
                    // 台词刚出来，镜头就被拽回战果格）。排队与提示照旧 —— 镜头等演出结束再走。
                    if (!this.previewGuideCameraHeld) this.scrollToCell(command.cellId, this.state.layout);
                    // 回城 / 引导指定的这一格：打赢了就接着指路下一格（第 104 批）。
                    this.queueVictoryAdvance(command.cellId);
                    // 点击被前置挡住 ⇒ 到位后再给这一格一次「就是你卡在这里」的抖动
                    // （前置格还没解锁时不属于七档、`scrollToCell` 挂不上引导抖，靠这条兜住）。
                    // 必须排在 `scrollToCell` **之后**：那一下已经按七档挂过，视图据此让位。
                    if (command.notice && this.mapView) this.mapView.playCellNotice(command.cellId);
                }
                break;
            // 翻开地块类主线任务的「前往」：镜头挪到「下一格待解锁的地块」，到位后让那一格抖一下。
            case TerritoryViewCommand.FocusNextUnlock: if (!this.suspended) this.focusNextUnlockCell(); break;
            // 玩家点了章节按钮（含章节选择弹窗里回到已通过的章节）⇒ 播「镜头上移、新章居中」。
            case TerritoryModelOutput.ChapterSwitch: this.beginChapterSwitch(command.fromChapterId, command.toChapterId); break;
        }
    }

    /**
     * 「翻开地块」类主线任务点「前往」⇒ 镜头落到七档选出的「接下来该做的那一格」。
     *
     * 选点与「打赢之后挪下一格」同一个纯函数、同一份渲染态（含随机格候选）。
     * 🔴 「进页面落点」**不再**走这里：那一拍固定回初始视角（章节建筑居中，见 `renderAll`），
     * 否则从别的界面切回来页面重建，镜头会被拽到远处那一格上，读起来就是画面一跳（用户 12-09）。
     * 这里**只挪镜头 + 抖一下**：`scrollToCell` 收口会按档位挂引导抖（关卡→气泡、待激活→整块），
     * `playCellNotice` 只兜那些挂不上引导抖的档（如保底的初始建筑）。
     */
    private focusNextUnlockCell(): void {
        const state = this.state;
        if (!state?.map || !state.progress) return;
        const { cellId } = territoryHomeFocusCell({
            map: state.map,
            progress: state.progress,
            stageByCell: state.stageByCell,
            randomResourceOpenableCells: state.randomResourceOpenableCells,
        });
        this.scrollToCell(cellId, state.layout);
        this.mapView?.playCellNotice(cellId);
    }

    private onNavigateToBattle(payload: ITerritoryNavigateBattlePayload): void {
        // 有效回包已被 Controller 接受，此时关闭详情不会作废在途开战请求。
        // 弹窗挂在全局 PopupManager 下，必须在战斗流程接手时主动收起。
        this.closePopup(LevelTipPanel);
        this.closeDetailPopups();
        // 一次开战只跳一次：过场 / 前奏已经拿到去向之后再来一条 navigate
        // （服务端推送 / 迟到回包）一律丢弃。
        // 别把「过场是否已经起演」当这道判据：`onSetBusy` 在**开战请求在途**时
        //    就起演了整页过场，回包后本该交给过场的那条 navigate 会被一起吞掉
        //    ⇒ 过场 `hold` 等不到 nav、3s 后判取消；而会话资源照常加载完（日志停在
        //    「[BattleLoading] 首帧资源准备完成」），玩家却永远进不了战斗、全程零报错。
        //    症状是「首次解锁直开那一波能进，之后重复挑战 / 下一关都进不去」。
        if (this.battleIntro?.nav || this.battlePrelude) return;
        payload = this.attachTerritoryCamera(payload);
        // 首次解锁直开（`approach`）：「① 关卡地块生成 → ② 镜头推进 + 提示条 → ③ 云层过场」。
        //    这条分支必须排在 `startBattleIntro()` **之前** ——
        //    云一旦先盖上来，前两段就全在云后面演，玩家什么都看不见。
        if (payload.approach) {
            this.beginBattlePrelude(payload);
            return;
        }
        // 过场已经开演（请求在途时由 `busy` 起的手）⇒ 交给它，回包就是"可以走了"的信号。
        if (this.battleIntro) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        // 手按开战这条没有在途请求 ⇒ 就地开演（`out` 0.55s 后自己进 `in`，不等任何人）。
        if (this.startBattleIntro()) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        // 云盖层建不出来（云美术没加载上 / 拿不到地图中心）⇒ 没有过场可播，直接走。
        this.commitBattleNav({ route: 'battle', payload });
    }

    /**
     * 把进入战斗前的相机位置挂到本次战斗导航载荷上（随 pve 带进对局、再由回城参数带回）。
     *
     * 2026-12-16 用户：「点击任意【关卡】【据点】【巡逻野怪】进入战斗，从战斗场景返回领地时，
     * 要保留进入战斗前的相机位置，不要直接返回初始的相机位置」。
     */
    private attachTerritoryCamera(payload: ITerritoryNavigateBattlePayload): ITerritoryNavigateBattlePayload {
        const camera = this.pendingBattleCamera ?? this.captureTerritoryCamera();
        this.pendingBattleCamera = null;
        if (!camera) return payload;
        return { ...payload, pve: { ...payload.pve, territoryCamera: camera } };
    }

    /** 采样当前地图相机位置（章节 + 倍率 + 滚动偏移）；地图未就绪返回 `null`。 */
    private captureTerritoryCamera(): ITerritoryMapCamera | null {
        const state = this.state;
        const mapView = this.mapView;
        if (!state?.map || !mapView?.isValid) return null;
        const offset = mapView.readCameraOffset();
        return {
            chapterId: state.chapterId,
            zoom: mapView.zoom,
            offsetX: offset.x,
            offsetY: offset.y,
        };
    }

    /**
     * 「首次解锁直开」的前奏：先播地块生成，再推镜 + 战斗提示条，最后云层过渡。
     * 不能一 busy 就盖云：地块生成会被云挡住，推镜与提示条也会被顶掉；云留到最后接「云散开露出战场」。
     */
    private battlePrelude: {
        stage: 'spawn' | 'approach';
        elapsed: number;
        payload: ITerritoryNavigateBattlePayload;
        /** 宽限期里**见过**地块生成在播（见过就必须等它播完）。 */
        seenSpawn: boolean;
    } | null = null;

    // ============================================================
    // 章节切换转场
    // ============================================================

    /**
     * 起演「镜头上移、新章居中」的切章转场：只有玩家点章节按钮才走，通关后自动推进不发。
     * 演不了（云美术没加载 / 正在整页过场）就什么都不做：模型已换章，页面照常换图，只是少这段动画。
     */
    private beginChapterSwitch(fromChapterId: number, toChapterId: number, deferRender = false): void {
        if (!territoryChapterSwitchWanted(fromChapterId, toChapterId)) return;
        if (!this.mapView.isValid) return;
        if (this.chapterSwitch) return;
        // 手动切章一到，旧的首通待播标记作废（去向由这次点击说了算）。
        this.chapterClearFollowup = false;
        if (!this.mapView.beginChapterSwitch()) return;
        const [, height] = this.battleIntroViewport();
        this.chapterSwitch = {
            from: fromChapterId,
            to: toChapterId,
            // 先走相机（云还没出来），再合拢 ——。
            phase: TerritoryChapterSwitchPhase.Lead,
            elapsed: 0,
            rise: territoryChapterSwitchRise(height),
            deferRender,
        };
        // 第一帧就写：lead(0) = 云在画面外、地图未动，读作无缝起手。
        this.stepChapterSwitch(0);
    }

    /** 转场每帧推进（`update` 里调；时间轴在 `TerritoryChapterSwitch`，这里只执行副作用）。 */
    private stepChapterSwitch(step: number): void {
        const transition = this.chapterSwitch;
        if (!transition) return;
        // 云在等新章的那几秒也不能冻住（`cloud_idle_*` 待机循环，只换帧不动位置）。
        this.mapView.stepChapterSwitchCover(step);
        const state = this.state;
        const result = stepTerritoryChapterSwitch(
            transition,
            step,
            this.lastRenderedChapter,
            state?.ready === true,
            state?.chapterId ?? 0,
        );
        if (result.mapOffsetY !== null) this.mapView.setChapterSwitchOffset(result.mapOffsetY);
        if (result.coverFx) {
            this.mapView.applyChapterSwitchCover(
                result.coverFx.coverSpread,
                result.coverOpacity,
                result.coverRelease,
            );
        }
        if (!result.endReason) return;
        if (result.endReason === 'timeout') console.warn('[ChapterSwitch] 等新章节加载超时，直接收场');
        this.endChapterSwitch();
    }

    /** 转场收工（正常播完 / 加载失败 / 页面被销毁都走它，幂等）。 */
    private endChapterSwitch(): void {
        this.chapterSwitch = null;
        this.mapView.endChapterSwitch();
    }

    private beginBattlePrelude(payload: ITerritoryNavigateBattlePayload): void {
        // 极端并发：别的开战请求（同屏另一格）已经把云盖上来了、整页过场正在演。
        //    前两段这时候补不了（云已经挡住画面），但也**绝不能干等** —— 过场的 `hold`
        //    在等 `nav`，这里不交出去就要硬等到 `HOLD_MAX` 3s 然后判取消、把界面还回去，
        //    玩家等于点了一下没进去。 ⇒ 直接把去向交给它，让它自己散场。
        if (this.battleIntro) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        if (this.battlePrelude) return;
        // 弹窗先关（与整页过场同一口径：「先关闭弹窗，再播放过场动画」）。
        this.closeBattleIntroPopups();
        // 前奏两段都不许再点：推镜自己会锁输入，地块生成那 0.7s 没有镜头动画，
        // 地块生成阶段尚无镜头动画，由前奏状态持有输入锁。
        this.mapView?.setPreludeLock(true);
        this.battlePrelude = { stage: 'spawn', elapsed: 0, payload, seenSpawn: false };
    }

    /** 前奏每帧推进；它跑的时候整页过场还没开演（`battleIntro` 为空）。 */
    private stepBattlePrelude(
        prelude: NonNullable<typeof this.battlePrelude>,
        step: number,
    ): void {
        const mapView = this.mapView;
        prelude.elapsed += step;
        if (prelude.stage === 'spawn') {
            // ① 等这一批新地块播完（`0` = 没在播：宽限期过了就认"这一局没有新地块"）。
            const remaining = mapView?.hexSpawnRemainingSeconds() ?? 0;
            if (remaining > 0) prelude.seenSpawn = true;
            if (!territoryBattlePreludeSpawnSettled(prelude.elapsed, remaining, prelude.seenSpawn)) return;
            // ② 镜头推进 + 「遭遇敌人，即将开始战斗」提示条（同一刻起）。
            prelude.stage = 'approach';
            prelude.elapsed = 0;
            FW.showTip(COMMON_TEXTS.territoryBattleApproach);
            const started = mapView?.playBattleApproach(prelude.payload.pve.territoryCellId) ?? false;
            // 播不了（格子不在视口 / 覆盖层没建）⇒ 不白等 1.2 秒，直接进第三段。
            if (!started) prelude.elapsed = TERRITORY_BATTLE_PRELUDE_APPROACH_SECONDS;
            return;
        }
        // ② → ③ 的交界必须确认推镜**已经收尾**：它和云写的是同一个 `MapLayer`，
        // 推镜还没还原就去量基准，云会盖在一张被放大过的地图上。
        if (!territoryBattlePreludeApproachSettled(prelude.elapsed, mapView?.isBattleApproachPlaying ?? false)) return;
        // ③ 云层过场（原来 `onNavigateToBattle` 里那条路，顺序没变，只是被推迟到这里）。
        const nav: ITerritoryBattleIntroNav = { route: 'battle', payload: prelude.payload };
        this.battlePrelude = null;
        // 前奏这把锁交给过场：`beginBattleIntro` 起演后由镜头状态接管输入锁。
        this.mapView?.setPreludeLock(false);
        if (this.startBattleIntro()) {
            this.releaseBattleIntro(nav);
            return;
        }
        // 云美术没加载上 ⇒ 没有过场可播。推镜已经播过了，直接走。
        this.commitBattleNav(nav);
    }

    /** 真正把玩家交给流程（过场前后都走这一条，保证只有一处 `ProcedureManager.navigate`）。 */
    /** 是否把云交接给下一个页面：只有领地普通关（去匹配页、底下铺同一屏云）；塔防 / boss 与宝箱栏 PVP 都自己散场。 */
    private isCoverHandover(nav: ITerritoryBattleIntroNav): boolean {
        return nav.route === 'battle' && nav.payload.pve.mode === 'match' && !!nav.payload.battleParams;
    }

    private commitBattleNav(nav: ITerritoryBattleIntroNav): void {
        // 宝箱匹配：没有战报 payload、也没有要移交的预加载，直接进匹配页。
        if (nav.route === 'matching') {
            ProcedureManager.navigate(GameRoute.Matching, nav.entry);
        } else if (nav.payload.pve.mode === 'match' && nav.payload.battleParams) {
            // 普通关（`mode = match`）先进**匹配界面**，开战请求由匹配页发，领地只把 `battleParams` 交出去。
            //
            // `pve` 必须原样捎上：匹配页自己不认识它，只在跳战场时透传
            // （见 `MatchingComposition.mount` 的 `navigate` 包装）。没有它，战斗页拿不到
            // 波次 / 敌阵 / `territorySaveOwner` ⇒ 打完这一关也不回写领地进度。
            ProcedureManager.navigate(GameRoute.Matching, {
                battleType: ZC_BATTLE_TYPE_CHAPTER,
                battleParams: nav.payload.battleParams,
                pve: nav.payload.pve,
                // 待机步进带过去，匹配页那层云接着同一拍循环 —— 不带的话切过去整屏云会"换一次脸"。
                coverStep: this.mapView.battleIntroCoverStep ?? 0,
                // 视口尺寸也要带：领地这边量的是地图视口，和 `view.getVisibleSize()` 不一定相等。
                coverViewport: this.mapView.battleIntroCoverSize,
            });
        } else {
            // 首领关（`mode = defence`，塔防类）不经过匹配，直进战场。
            EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.EnterBattle, payload: nav.payload } });
        }
        // 订阅必须在 `navigate` **之后**（同一帧）：`changeProcedure` 开头会
        //    `cancelPendingSwitch()`，那一下会把**上一次**切换的失败同步播给所有订阅者 ——
        //    先订阅就会把它误读成本次失败，白白把过场收掉。
        this.watchBattleSwitch();
    }

    /** 「已发出跳转、等流程接手」阶段的订阅句柄（`null` = 没在等）。 */
    private battleSwitchWatch: (() => void) | null = null;

    /**
     * 盯住流程切换的落定结果：navigate 只是排上，真正切走要等预加载。
     * 失败必须当场还原主界面并提示，不能只剩一条日志让玩家长时间停在过场里。
     */
    private watchBattleSwitch(): void {
        this.stopBattleSwitchWatch();
        this.battleSwitchWatch = ProcedureManager.onSwitchSettled((entered) => {
            this.stopBattleSwitchWatch();
            if (entered) {
                // 真的切走了：主界面马上会被 `onLeave` 卸掉，留个兜底定时器反而可能在
                // 交接的空档把 UI 弹回来，先把它作废。
                this.battleIntroLeftover = null;
                return;
            }
            // 预加载失败 / 被别的切换顶掉 / 路由没注册 —— 这一局是进不去了。
            this.failBattleIntro('战斗流程没有接手（预加载失败或被其他切换顶掉）');
        });
    }

    private stopBattleSwitchWatch(): void {
        this.battleSwitchWatch?.();
        this.battleSwitchWatch = null;
    }

    /**
     * 战斗页没起来：复位 HUD / 地块 / 云、放开输入锁，并 cancelBattleStart
     * （否则 startingBattle 会让「开始战斗」变死按钮），同时提示玩家。
     */
    private failBattleIntro(reason: string): void {
        console.warn(`[BattleIntro] ${reason}，退回领地界面`);
        // 兜底定时器那条路进来时订阅还挂着，这里一并摘掉（幂等）。
        this.stopBattleSwitchWatch();
        this.pendingBattleCamera = null;
        // 前奏（地块生成 / 推镜）里失败也要收干净：它那把输入锁不是过场那把。
        this.abortBattlePrelude();
        // 两种时机都要兜住：`in` 段还没播完（`battleIntro` 还在），或者已经交给
        // `abandonBattleIntro`（只剩 `battleIntroLeftover`）。HUD 句柄必须原样传回去，
        // 否则被推出去的底栏 / 顶栏永远回不来。
        const hud = this.battleIntro?.hud ?? this.battleIntroLeftover?.hud ?? [];
        this.battleIntro = null;
        this.battleIntroLeftover = null;
        this.restoreBattleIntroScene(hud);
        this.sendIntent({ kind: TerritoryIntent.CancelBattleStart });
        FW.showTip(COMMON_TEXTS.territoryBattleEnterFailed);
    }

    private onShowTip(payload: ITerritoryShowTipPayload): void {
        // 前奏里收到提示 ⇒ 这条开战链路已经断了（服务端拒绝 / 资源不足），别让地块生成
        // 和推镜继续演下去，直接把画面还给玩家。
        if (this.battlePrelude) this.abortBattlePrelude();
        // 过场还盖着整屏、输入也锁着 ⇒ 此刻的提示只可能来自这条开战链路
        // （资源不足 / 被服务端拒绝）。没有"反向过场"这种少见路径要演，直接复位放开玩家。
        if (this.battleIntro && !this.battleIntro.navigated) this.finishBattleIntro();
        if (this.pendingBattleCamera) this.pendingBattleCamera = null;
        FW.showTip(payload.text);
    }

    /** 丢掉前奏状态并放开那把输入锁（失败 / 被打断时用；幂等）。 */
    private abortBattlePrelude(): void {
        if (!this.battlePrelude) return;
        this.battlePrelude = null;
        this.mapView?.setPreludeLock(false);
    }

    private onShowRewards(payload: ITerritoryShowRewardsPayload): void {
        this.presentRewards(payload.rewards, payload.originCellId, payload.options);
    }

    private onSetBusy(payload: ITerritorySetBusyPayload): void {
        // 写请求在途 = 全屏 loading（引用计数，多层只显一具遮罩）。
        // 它**不再承担防连点**：真防线是 Model 的入口闸（一条写请求在途就整片不受理），
        // 遮罩只负责「让玩家知道在等」。所以快请求可以不弹，见下面的延迟窗口。
        if (payload.busy) {
            // 进战斗前的相机位置先采下来：下面 `startBattleIntro` 一起演就会动 `MapLayer`。
            if (payload.text === COMMON_TEXTS.territoryBusyBattle) {
                this.pendingBattleCamera = this.captureTerritoryCamera();
            }
            // 「开战校验」这条请求在途 ⇒ 先把整页过场演起来：雾合拢后静止等回包。
            // 按文案认这条请求：`busyBattle` 只在 model 层的 `startBattle` / `unlockThenStartBattle` 里出现。
            //
            // 但「首次解锁直开」那一路例外（`payload.approach`）：它回包后要先播
            // 「① 关卡地块生成 → ② 镜头推进 + 提示条 → ③ 云层过场」，
            // 云必须留到最后 —— 这里盖上去，前两段就全在云后面演了。
            if (payload.text === COMMON_TEXTS.territoryBusyBattle && payload.approach !== true && this.startBattleIntro()) {
                // 过场接手了就不再叠全屏 loading（弹窗层在最上面）：
                //    它会把 `out`（UI 推出 + 雾合拢）和 `hold`（静止等回包）整段盖掉，
                //    玩家只看得见最后那点雾散 —— 等于过场白做。遮罩原本干的"挡连点"这件事，
                //    过场已通过镜头状态接管输入锁（`beginBattleIntro` 里）。
                this.battleBusyHiddenLoading = true;
                return;
            }
            if (payload.text !== undefined) this.busyText = payload.text;
            // 遮罩已经亮着 ⇒ 这一层立刻同步弹出：延迟它会让收尾 hide 一层没 show 过的，
            // 全局引用计数少 1，下一次 `hide` 就把别人的遮罩一起撤掉。
            if (this.busyLayers.includes('shown')) {
                this.busyLayers.push('shown');
                LoadingPopup.show(payload.text);
                return;
            }
            // 快请求不闪遮罩：先攒一层，`TERRITORY_BUSY_SHOW_DELAY` 到点才真弹。
            this.busyLayers.push('pending');
            if (this.busyShowTimer) return;
            const timer = (): void => {
                this.busyShowTimer = null;
                this.flushBusyLayers();
            };
            this.busyShowTimer = timer;
            this.scheduleOnce(timer, TERRITORY_BUSY_SHOW_DELAY);
            return;
        }
        // 上一次 `busyBattle` 由过场接管、**没真的 show** ⇒ 这一次也不许 hide：
        // `LoadingPopup` 是全局引用计数，多减一次会把别的请求的遮罩提前撤掉。
        if (this.battleBusyHiddenLoading) {
            this.battleBusyHiddenLoading = false;
            return;
        }
        // 只对**真的弹过**的那一层 hide；还在延迟窗口里的直接作废（快请求全程无感）。
        if (this.busyLayers.shift() === 'shown') LoadingPopup.hide();
    }

    /** 延迟窗口到点：把攒着的层一起显示（每层 show 一次，收尾才配得平）。 */
    private flushBusyLayers(): void {
        let layers = 0;
        for (let index = 0; index < this.busyLayers.length; index++) {
            if (this.busyLayers[index] !== 'pending') continue;
            this.busyLayers[index] = 'shown';
            layers += 1;
        }
        for (let index = 0; index < layers; index++) LoadingPopup.show(this.busyText);
    }

    // ============================================================
    // 「进战斗 / 匹配」整页过场
    // ============================================================

    update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        // 英雄碎片徽标也排在所有早退之前，否则一次转场就能把整串队列卡住。
        this.heroBadge?.step(step);
        // 底栏被引导收起 ⇒ 视口补到屏幕底。同样排在所有早退之前：整页过场 / 战斗前奏期间
        // 也得跟得住（引导正是在那些段落里收底栏的）。
        this.syncViewportForBottomNav();
        // ① 整章云散演完 ⇒ 补画压住的那一帧新章（排在早退之前，换图不能被过场分支跳过）。
        if (this.chapterSwapPending) {
            // ①-a 整章云散（章节通过动画）还在演 ⇒ 一帧都不许动地图。
            if (this.mapView?.chapterClearPlaying) return;
            const followup = this.chapterClearSwitch;
            if (followup) {
                // ①-b 云散演完 ⇒ 接着起「相机上移、新章居中」的切换转场。
                this.chapterClearSwitch = null;
                this.beginChapterSwitch(followup.from, followup.to, true);
                if (!this.chapterSwitch) {
                    // 云美术没加载 / 整页过场占着 ⇒ 演不了就直接换章，绝不把玩家卡在旧图。
                    this.chapterSwapPending = false;
                    this.renderAll();
                    if (!this.isValid) return;
                }
                // 演得了 ⇒ 保持 chapterSwapPending，等 cover 走完由下面统一补画新章。
            } else if (!this.chapterSwitch?.deferRender) {
                // ①-c 普通换章（云散演完 / 没在演）：照旧补画。
                this.chapterSwapPending = false;
                this.renderAll();
                if (!this.isValid) return;
            }
        }
        // ② 切章转场（玩家点的 / 首通补起的）。它自己要靠新章画上来才能揭幕，所以排在①之后。
        if (this.chapterSwitch) {
            this.stepChapterSwitch(step);
            if (!this.isValid) return;
            const running = this.chapterSwitch;
            // 云已经盖满（cover 走完进 wait）⇒ 把压住的那一帧新章画上来，下一帧就能揭幕。
            if (running?.deferRender && this.chapterSwapPending
                && (running.phase === TerritoryChapterSwitchPhase.Wait
                    || running.phase === TerritoryChapterSwitchPhase.Reveal)) {
                running.deferRender = false;
                this.chapterSwapPending = false;
                this.renderAll();
                if (!this.isValid) return;
            }
        }
        // ③ 兜底：转场被超时 / 打断收掉了，压住的新章也必须补画，不能永远停在旧章。
        if (this.chapterSwapPending && !this.chapterSwitch) {
            this.chapterSwapPending = false;
            this.renderAll();
            if (!this.isValid) return;
        }
        // ③.5 上一个引导格做完了 ⇒ 镜头挪到下一个（第 104 批）。
        // 排在①②③之后：那三段正在换章 / 盖云，挪镜头会把它们的落点带走；
        // 它自己也会再挡一遍过场（前奏 / 云盖 / 开箱 / 云散），所以这段时间只是原地等。
        this.stepGuideAdvance(step);
        if (!this.isValid) return;
        // 「首次解锁直开」的前奏（地块生成 → 推镜 → 盖云）排在整页过场之前：
        // 它跑的时候 `battleIntro` 还没建，两段不会同时写 `MapLayer`。
        const prelude = this.battlePrelude;
        if (prelude) {
            this.stepBattlePrelude(prelude, step);
            return;
        }
        const intro = this.battleIntro;
        if (!intro) return;
        // 云盖层的待机循环**三段都要推**（尤其 `hold`：位置不动、云在呼吸）。
        this.mapView.stepBattleIntroCover(step);
        const nav = intro.nav;
        const result = stepTerritoryBattleIntro(intro, step, {
            hasNav: nav !== null,
            isHandover: nav !== null && this.isCoverHandover(nav),
            ready: intro.ready,
        });
        if (result.fx) this.writeBattleIntroFx(result.fx);
        if (result.handover) {
            if (nav) this.commitBattleNav(nav);
            this.abandonBattleIntro();
            return;
        }
        if (nav && result.shouldNavigate) {
            this.commitBattleNav(nav);
            if (!this.isValid) return;
        }
        if (result.timedOutReady) {
            // 超时不判失败：照样散、照样跳，让战场页自己显示加载态 —— 取消反而会把已扣的资源白扣。
            console.warn(`[BattleIntro] 等目标页资源超过 ${TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS}s，先散场`);
        }
        if (result.timedOutHold) this.finishBattleIntro();
        if (!result.finished) return;
        // 已经交给战斗流程 ⇒ 不把主界面弹回来（预加载可能还要几十帧），只留兜底还原。
        if (intro.navigated) this.abandonBattleIntro();
        else this.finishBattleIntro();
    }

    /**
     * 开演整页过场。
     *
     * @returns `true` = 已经开演（或本来就在演）；`false` = 演不了，
     *          调用方应退回推镜过场或直接跳转 —— 绝不能让云盖住一个不动的画面。
     */
    private startBattleIntro(): boolean {
        if (this.battleIntro) return true;
        const mapView = this.mapView;
        if (!mapView || !mapView.isValid) return false;
        // 地图那半先起手（它会量基准、锁输入、建雾盖层）；失败就整个过场不做。
        if (!mapView.beginBattleIntro()) return false;
        // 从弹窗走过场：**先关弹窗，再起演**，否则 `out`（UI 推出 + 雾合拢）整段都在弹窗后面。
        // 关弹窗放在 `beginBattleIntro()` **之后**：播不了时别白关玩家正在看的弹窗。
        this.closeBattleIntroPopups();
        this.battleIntro = {
            phase: TerritoryBattleIntroPhase.Out,
            elapsed: 0,
            held: 0,
            nav: null,
            ready: true,
            waited: 0,
            navigated: false,
            hud: this.collectBattleIntroHud(),
            pushPx: territoryBattleIntroPushPx(...this.battleIntroViewport()),
        };
        this.writeBattleIntroFx(territoryBattleIntroOutFxAt(0));
        // 云层一起演就让引导层收掉：光圈 / 手指 / 气泡留在云上会盖住转场（用户 2026-12-16）。
        this.setBattleCoverShown(true);
        return true;
    }

    /** 云层过场窗口开关（去重后广播）；引导层据此在云层起演 / 收尾时隐藏 / 恢复。 */
    private setBattleCoverShown(playing: boolean): void {
        if (this.battleCoverShown === playing) return;
        this.battleCoverShown = playing;
        EventMgr.instance.emit(TerritoryUiEvent.BattleCover, { playing });
    }

    /**
     * 关掉挡在过场前的三个弹窗（关卡界面 / 关卡提示 / 玩家关卡面板）：三个入口都汇到 startBattleIntro，
     * 这里关一次就全覆盖。PopupManager.close 同步出栈，同一帧读作「先关窗、再起演」。
     */
    private closeBattleIntroPopups(): void {
        // 顺序是硬要求：**先说明「这是程序关的」，再关** —— 否则 `onClose` 会发 `closeDetail`，
        // model 默认解释成「玩家放弃了这一格」⇒ 交互号变更 ⇒ 在途开战回包被判过期 ⇒ 过场干等超时。
        // 症状：回包日志打出来了，人却没进战斗。
        this.sendIntent({ kind: TerritoryIntent.KeepBattleRequest });
        this.closePopup(LevelInfoPanel);
        this.closePopup(LevelTipPanel);
        PopupManager.inst.closeByClass(TerritoryMonsterBoxPanel);
        this.closePopup(BigMapPlayerLevelPanel);
    }

    /**
     * 宝箱栏「战斗」格（→ 匹配）也走整页过场：这条没有在途请求，起演时就记下去向，out 播完直接进 in。
     * @returns true = 已交给过场，调用方不许再 navigate；false = 播不了，调用方直接跳转
     */
    playMatchingIntro(entry: IMatchingEntryParams): boolean {
        if (this.battleIntro) return true;
        if (this.chapterSwitch || this.chapterSwapPending || this.chapterClearSwitch) return false;
        if (!this.startBattleIntro()) return false;
        this.releaseBattleIntro({ route: 'matching', entry });
        return true;
    }

    /**
     * 服务器回包 / 本地跳转确定 ⇒ 交给过场。
     *
     * 在 `out` 段到达时**不打断**它（雾还没盖住就散开，等于什么也没发生），只在 `hold` 段切 `in`。
     */
    private releaseBattleIntro(nav: ITerritoryBattleIntroNav): void {
        const intro = this.battleIntro;
        if (!intro || intro.nav) return;
        intro.nav = nav;
        intro.ready = this.awaitBattleIntroAssets(intro, nav);
    }

    /**
     * 目标页资源没好就先别散场。
     *
     * @returns `true` = 不用等，可以立刻进 `in`
     */
    private awaitBattleIntroAssets(
        intro: IBattleIntroState,
        nav: ITerritoryBattleIntroNav,
    ): boolean {
        // 匹配页自己 preload（`MatchingController.createSession`），页面这边拿不到它的 promise；
        // 它只加载一个 prefab + 几张图标，不铺战场那 5 秒的美术，按"不用等"处理。
        if (nav.route !== 'battle') return true;
        const ready = this.battleReady;
        if (!ready) return true;
        // 成败都算"等完了"：失败时流程切换会自己报错，`watchBattleSwitch` 那边收尾。
        void ready.then(() => undefined, () => undefined).then(() => {
            if (this.battleIntro === intro) intro.ready = true;
        });
        return false;
    }

    /**
     * 收工 / 取消：HUD 与地图一次性复位、放开输入锁，并复位 model 侧的 startingBattle
     * （否则「开始战斗」会变死按钮）。被拒这条路不做反向过场。
     */
    private finishBattleIntro(): void {
        const intro = this.battleIntro;
        this.battleIntro = null;
        this.battleIntroLeftover = null;
        if (intro) this.restoreBattleIntroScene(intro.hud);
        else this.restoreBattleIntroScene([]);
        this.sendIntent({ kind: TerritoryIntent.CancelBattleStart });
    }

    /**
     * 跳转已发、in 段播完：不还原画面，只留现场 + 兜底定时器。
     * 预加载未完成时复位会让主界面闪回来一下；主路径是 watchBattleSwitch 的落定回调，
     * 定时器只兜「连落定信号都没收到」。
     */
    private abandonBattleIntro(): void {
        const intro = this.battleIntro;
        if (!intro) return;
        this.battleIntro = null;
        this.battleIntroLeftover = { hud: intro.hud };
        this.scheduleOnce(() => {
            if (!this.battleIntroLeftover) return;
            this.failBattleIntro(`等了 ${TERRITORY_BATTLE_INTRO_RESTORE_FALLBACK_SECONDS} 秒仍没等到流程切换落定`);
        }, TERRITORY_BATTLE_INTRO_RESTORE_FALLBACK_SECONDS);
    }

    /** 把 HUD 摆回开演前的位置 / 透明度，并收掉地图那半（地块倍率、不透明度、云盖层、输入锁）。 */
    private restoreBattleIntroScene(hud: readonly ITerritoryBattleIntroHud[]): void {
        for (const handle of hud) releaseIntroHud(handle);
        if (this.mapView.isValid) this.mapView.endBattleIntro();
        this.setBattleCoverShown(false);
    }

    /** 写一帧：HUD 沿各自方向位移 + 淡出，并把同一帧交给地图（地块 / 云盖层）。 */
    private writeBattleIntroFx(fx: ITerritoryBattleIntroFx): void {
        const intro = this.battleIntro;
        if (!intro) return;
        const distance = intro.pushPx * fx.uiPush;
        for (const handle of intro.hud) applyIntroHud(handle, distance, fx.uiOpacity);
        if (this.mapView.isValid) this.mapView.applyBattleIntro(fx);
    }

    /** 点名要推出去的 HUD（由宿主页在 prefab 里绑好，量基准后交给位移）。 */
    private collectBattleIntroHud(): ITerritoryBattleIntroHud[] {
        const out: ITerritoryBattleIntroHud[] = [];
        const targets = this.hostHudRefs?.introTargets;
        if (!targets) return out;
        for (const target of targets) {
            if (!target.opacity.isValid || !target.opacity.node.activeInHierarchy) continue;
            out.push(acquireIntroHud(target.opacity, target.dir));
        }
        return out;
    }

    private battleIntroViewport(): [number, number] {
        const size = this.pageTransform?.isValid ? this.pageTransform.contentSize : null;
        if (size && size.width > 0 && size.height > 0) return [size.width, size.height];
        const visible = view.getVisibleSize();
        return [visible?.width ?? 0, visible?.height ?? 0];
    }

    private renderAll(): void {
        if (this.suspended) {
            this.renderDirtyWhileSuspended = true;
            return;
        }
        const state = this.state;
        if (!state || !state.ready || !state.map || !state.progress) return;
        // 整章云散还在演 ⇒ 这一帧**先别换图**：模型通关后立刻换章，而 `syncGrid` 换章第一件事是
        // `clouds.reset()` + `restoreChestCamera()`，云散 1.1s 拉远 + 2.0s 逐朵淡会被掐在第一帧。
        // `state` 已是新章也没关系：地图保持旧章不动，演完再画。转场（玩家点切章）例外。
        const chapterChanged = state.chapterId !== this.lastRenderedChapter;
        // 首通编排：`chapterClearPending` 是模型给的一次性边沿，SVN 合并可能把它冲掉
        // （症状「章节通关动画丢失」）⇒ 同一章内 `chapterCleared` false→true 也认首通；
        // 换章进来的那一帧不算（切回已通过章节不许演）。
        const firstClearEdge = state.chapterCleared && !this.lastRenderedChapterCleared
            && !chapterChanged;
        const clearSignal = state.chapterClearPending || firstClearEdge;
        if (clearSignal && state.chapterCleared) this.chapterClearFollowup = true;
        if (chapterChanged && !this.chapterSwitch) {
            if (this.chapterClearFollowup) {
                // 首通自动推进：把换图压住，update 里先演完云散、再起切换转场。
                this.chapterClearFollowup = false;
                this.chapterClearSwitch = { from: this.lastRenderedChapter, to: state.chapterId };
                this.chapterSwapPending = true;
                return;
            }
            // 非首通的换章也要让整章云散演完（旧口径，`syncGrid` 会 reset 掉云）。
            if (this.mapView?.chapterClearPlaying) {
                this.chapterSwapPending = true;
                return;
            }
        }
        // 切换转场正在合拢：新章早已加载完，云还没盖满时不许画（否则 lead 段露新图）。
        if (chapterChanged && this.chapterSwitch?.deferRender
            && (this.chapterSwitch.phase === TerritoryChapterSwitchPhase.Lead
                || this.chapterSwitch.phase === TerritoryChapterSwitchPhase.Cover)) {
            this.chapterSwapPending = true;
            return;
        }
        // 首次成功渲染即通知宿主首屏就绪（一次性，之后切章不再触发）。
        if (!this.firstReadyNotified) {
            this.firstReadyNotified = true;
            EventMgr.instance.emit(TerritoryViewEvent.Presented);
        }
        // 数据就绪即挂 tick（进入页面/切章后只需一次；加载中 state.ready=false 不会走到这里）。
        const resetScroll = state.chapterId !== this.lastRenderedChapter;
        if (resetScroll) {
            // 首帧渲染 / 换章前同步一次真实视口与留白，避免渲染与初始滚屏仍使用 onLoad 对齐前的旧值。
            this.alignViewportLayout();
            this.syncMapInsets();
            this.guideFocusCell = null;
            // 换章 / 进页面：引导格与排队都由下面那一次 `scrollToCell` 重新定，先清干净
            // （不然会拿旧章的格子去判"做完了没有"）。
            this.guideCell = null;
            this.guideMode = null;
            this.guidePendingCell = null;
            this.guidePendingDelay = 0;
            // 换章后旧的"推过镜"标记作废：那是上一章的演出，别让它回位到新章。
            this.previewGuideCameraPushed = false;
            this.previewGuideCameraHeld = false;
            this.previewGuideStepShown = false;
        }
        this.lastRenderedChapter = state.chapterId;
        this.lastRenderedChapterCleared = state.chapterCleared;

        this.mapView.renderMap({
            chapterId: state.chapterId,
            isInitialCellSync: state.isInitialCellSync,
            // 起始格「章节」气泡的显示闸（open 表 refId=712）：没到 1-9 气泡不出现、也点不开章节弹窗。
            chapterEntryVisible: this.chapterEntryVisible !== false,
            map: state.map,
            layout: state.layout,
            art: this.lazyArtOf(state.art),
            // 未通关 PVP 气泡复用左上角玩家卡的头像与等级：头像由页面按注入源异步取，
            // 等级每帧现读注入源（升级后由组合层调 `refreshPlayerBubble` 补一帧）。
            playerPortrait: this.playerPortrait,
            playerLevel: this.playerProfileSource?.().level ?? 0,
            monsterPatrols: state.monsterPatrols,
            // BOSS 关未通过 ⇒ 承载格站的是关卡表里的 BOSS（spine 待机），建筑图让位；
            // 与 `stationStates` 同一拍，通关后两边一起切回建筑。
            bossGuards: state.bossGuards,
            // 救援格通过后常驻的主角（第 1 章只有 267 那一格）：站在宝箱旁播待机、压在宝箱上层。
            // 与 `stationStates` 同一拍 —— 不是每个巡逻宝箱都有。
            rescueHeroes: state.rescueHeroes,
            // 还没通过时箱顶那声「救救我！」：与 `rescueHeroes` 互为补集，同一份表（cellId + bubbleText）。
            // 漏传这一行 ⇒ 视图永远走 `clear()`，气泡一个都不建（12-08 的错象）。
            rescueBubbles: state.rescueBubbles,
            // 巡逻宝箱怪「未挑战成功」与关卡地块同形：
            // 红框 / 地皮 / 怪物暗色红描边共用的那份「整片已通过」集合。
            patrolPassedCells: state.patrolPassedCells,
            // 主线连接路（初始点 + 已通过主线关卡 10001 起 + 连接路）⇒ 橙色 `img_land_04` 地皮。
            mainRoadCells: state.mainRoadCells,
            // 「解锁的额外条件：累计翻开地块数」：2026-12-11 第 186 批由九宫格进度条换成
            // 水滴气泡（地块 icon + 数字 + 绿色水线，达成只画对号）。漏传 ⇒ 视图整层 clear()，
            // 锁住的宝箱格上就只剩锁、看不出还差多少。
            conditionBubbles: state.conditionBubbles,
            // 巡逻宝箱 1-1 的「救救我」与条件气泡交替节奏（3 秒 / 12 秒），缺省走模型默认。
            bubbleAlternation: state.bubbleAlternation,
            // 预告格上的卡牌形象（332 分裂菇 / 249 水手菇）：数据来自预告表 `previewCardId`。
            bonusCards: state.bonusCards,
            progress: state.progress,
            revealedCells: state.revealedCells,
            // 提前披露的格：视图据此给还没激活的关卡建筑画 35% 虚影。
            // 这些格**已经含在** `revealedCells` 里，这份只是"哪几格要画虚影"。
            previewCells: state.previewCells,
            siteOpenableCells: state.siteOpenableCells,
            stationStates: state.stationStates,
            // 锁标只认「结构性阻塞」（前置没打通 / 随机格四周没开），见 `ITerritoryViewState.lockBlockedCells`。
            lockBlockedCells: state.lockBlockedCells,
            stageByCell: state.stageByCell,
            // 关卡空格上的首通奖励展示（图标 + 光圈序列帧）：数据来自 `levelFirstPassReward.firstPassRewardShow`。
            stageRewards: state.stageRewards ?? [],
            randomResourceOpenableCells: state.randomResourceOpenableCells,
            pendingRandomResourceCells: state.pendingRandomResourceCells,
            pendingFixedResourceCells: state.pendingFixedResourceCells,
            // 「胜利通过」收进来的那几格 ⇒ 地图上的进场动画走更重的节奏档。
            victoryClaimCells: state.victoryClaimCells,
            // 钱包 ⇒ 判「银币 / 体力数字要不要染红」。
            wallet: state.wallet,
            // 通关 ⇒ 整章云散（：通关口径改成"最后一个首领"后，
            // 老判据「全图都打通了」可能永远不成立，得由状态显式告诉地图）。
            chapterCleared: state.chapterCleared,
            // 只给**首次通关**演的那一拍（一次性边沿）：切回已通过的章节时它是 false，
            // 地图只把雾收掉、不重演。
            // 合并后的电平边沿兜底与模型边沿一起喂给地图（二者都只认「首次通关」）。
            chapterClearPending: clearSignal,
        });
        // 1-5 的地块虚影**刚**出现那一拍：镜头推过去 + 播一句（旁支引导 10-2）。
        this.armPreviewGuide(state);
        if (resetScroll) {
            const focus = this.focusCell;
            this.focusCell = null;
            const returnCamera = this.returnCamera ?? null;
            this.returnCamera = null;
            // 进页面 / 换章 / 从其他界面切回的第一拍：镜头落到**默认相机位置**。
            //   ① 外部显式指定的返回格（战斗回城 / 快速寻敌跳转）优先，章节号对得上才算数；
            //   ② 否则回 `territoryDefaultCameraCell`（2026-12-17 用户口径）：本章最新一个
            //      「已解锁未通过」的关卡承载格；没有就退最近 1 个已通过的关卡；再没有才回
            //      原来的第一关/起始格 —— 与预告引导演完回位（`restorePreviewGuideCamera`）同一格、同一个倍率。
            // 🔴 仍不按 `territoryHomeFocusCell` 的七档去追「接下来该做的那一格」：
            //    七档只服务两条**主动**路径：`focusNextUnlockCell`（主任务「前往」）与
            //    `stepGuideAdvance`（打赢 / 做完挪下一格）。
            // 「居中」不在这里算：`scrollToCell` 内部走 `territoryMapOffsetForCell`，
            // 留白与内容层同源（`contentPaddingBottom/Top`），不会出现"居中了但偏一截"。
            // `renderAll` 已经守住 `state.map && state.progress`，这两个在这里一定是对象。
            const cellId = focus && focus.chapterId === state.chapterId
                ? focus.cellId
                : territoryDefaultCameraCell(
                    state.map.sites, state.stageByCell, state.progress, state.map.startCellId);
            // 这一拍**瞬时落位**（时长 0），不走平滑，两种情形各有一条硬理由：
            //   · 进页面 / 换章：页面刚出现（换章还盖着转场），从原点滑过几屏会读成"镜头乱跑"；
            //   · 战斗回城：紧接着 `emitChestDropFlight` 要量格心世界坐标当宝箱起飞点，
            //     镜头还在动就会量到半路（`cellWorldPoint` 读的是 content 的当前世界变换）。
            // 「挪到下一个地块」的平滑在 `focusCell` 命令与 `stepGuideAdvance` 那两处。
            // 换章 / 进页面：新章的内容层尺寸与留白都变了，带着旧倍率落位会偏（居中偏一截）。
            // 必须排在 `scrollToCell` **之前**：那一读就要拿倍率算偏移。
            if (returnCamera && returnCamera.chapterId === state.chapterId) {
                // 战斗返回：恢复进战斗前的倍率与偏移，不再居中战果格、也不排队“打赢挪下一格”。
                this.restoreTerritoryCamera(returnCamera);
            } else {
                this.mapView.resetMapZoom();
                this.scrollToCell(cellId, state.layout, 0, 0);
                // 回城落在战果格上：这一格打完之后就不再是"接下来该做的事"（第 104 批）。
                // 不停表也不当帧走 —— 交给 `stepGuideAdvance` 先停 1.2s（让收地 / 换色演完）再挪。
                if (focus && focus.chapterId === state.chapterId) this.queueVictoryAdvance(cellId);
            }
        }
        // 状态变了 ⇒ 复核「还在抖的那一格」是否已经做完（第 104 批）。
        // 必须排在 `resetScroll` 那一段**之后**：那一拍的目标刚由 `scrollToCell` 定下，
        // 这一句只做"复核"，不会跟它抢。不刷新的帧不跑（只在状态刷新那一刻看一次）。
        if (!resetScroll) this.syncGuideAdvance(state);
        // 前置宝箱刚变可激活 ⇒ 镜头带过去 + 挂「宝箱跳动」（第 154 批）。
        // 排在 `syncGuideAdvance` **之后**：那一段可能刚把「下一格」排好队，这里按优先级
        // 决定要不要压掉它（前置宝箱可激活 = 唯一能推进的那一步，见方法内注释）。
        this.syncActivatableChests(state, resetScroll);
        // 战斗胜利回城的那一拍：把「这局打赢的格心」交给主界面去演掉落宝箱。
        // 必须排在 `scrollToCell` **之后**：回城会立刻把镜头滚到战斗格，`scrollToOffset(0)`
        // 之前量到的世界坐标是旧镜头下的，起飞点会整段漂移。
        this.emitChestDropFlight(state.victoryBattleCells, state.map.sites);
        this.renderDetail(state.detail);
    }

    /**
     * 恢复进入战斗前的相机位置（倍率 + 滚动偏移）。
     *
     * 只写倍率与滚动容器，不碰 `scrollToCell`：不挂引导抖动、不排队挪镜 ——
     * 用户要的是「回来后仍停在进战斗前看到的那一屏」。偏移按当前内容层 / 视口夹紧，
     * 避免窗口尺寸变化或章节数据差异把镜头推到空白处。
     */
    private restoreTerritoryCamera(camera: ITerritoryMapCamera): void {
        const state = this.state;
        const mapView = this.mapView;
        const scroll = this.mapScrollView;
        const viewport = this.viewportTransform;
        if (!state?.layout || !mapView?.isValid || !scroll?.isValid || !viewport?.isValid) return;
        const zoom = territoryMapClampZoom(camera.zoom);
        mapView.setMapZoom(zoom);
        const content = territoryMapContentSize(
            state.layout,
            mapView.contentPaddingBottom,
            mapView.contentPaddingTop,
        );
        const offset = territoryMapCameraOffset(
            { zoom, offsetX: camera.offsetX, offsetY: camera.offsetY },
            content,
            viewport.contentSize,
        );
        scroll.stopAutoScroll();
        scroll.scrollToOffset(new Vec2(offset.x, offset.y), 0);
    }

    /**
     * 异步 PVP 战斗结束 → 掉落宝箱起飞点（一次性边沿）。
     * 认 victoryBattleCells（结算存档落的边沿），不认「有没有新收地」；
     * 白名单只认 asyncPvp：塔防 / 普通关也带 pve 上下文，不能蹭宝箱动画。
     * 页面只给格子，坐标换算 / 建节点在视图层；格心取不到时 origin = null，由 MainPage 退回默认起飞点。
     */
    private emitChestDropFlight(
        claimCells: readonly number[] | null | undefined,
        sites: readonly TerritorySite[] | null | undefined,
    ): void {
        // 老快照 / 测试夹具里这两个字段可能整个没带 ⇒ 空军一律跳过，不许带崩整页渲染。
        if (!claimCells?.length) return;
        const cells = sites ?? [];
        const pvpCell = claimCells.find((cellId) => cells.some(
            (site) => site.cellId === cellId && site.type === TERRITORY_SITE_TYPE.AsyncPvp));
        if (pvpCell === undefined) {
            // 排查锚点：塔防 / 普通关回城走这一行是**正常**的；异步 PVP 打赢也走这里
            // ⇒ 那一格的 `type` 没配成 `asyncPvp`（配表问题，不是表现问题）。
            console.info(`[ChestDrop] 回城边沿：格 ${claimCells.join('/')} 不是异步 PVP 据点，不播宝箱飞行`);
            return;
        }
        const cellId = pvpCell;
        const origin = this.mapView?.cellWorldPoint(cellId) ?? null;
        // 排查「宝箱没飞」：这一行出现 ⇒ 模型的边沿到了、事件发了；一行都没有 ⇒ 问题在模型侧。
        if (origin) {
            console.info(`[ChestDrop] 回城边沿：格 ${cellId}，起点 (${Math.round(origin.x)}, ${Math.round(origin.y)})`);
        } else {
            console.warn(`[ChestDrop] 回城边沿：格 ${cellId} 量不到世界坐标，主界面改用兜底起飞点`);
        }
        EventMgr.instance.emit(CHEST_EVENTS.DROP_FLIGHT, {
            origin: origin ? { x: origin.x, y: origin.y } : null,
            cellId,
        });
    }

    /**
     * 巡逻宝箱详情用图：image/territory/buildings/territory_monsterBox_L1..4 + 银币图标。
     * 缺图不阻断（只不画宝箱，弹窗照开）；加载完若弹窗还开着，补刷一次内容。
     */
    private async loadMonsterBoxArt(): Promise<void> {
        const chests = new Map<number, SpriteFrame>();
        for (let lv = 1; lv <= 4; lv += 1) {
            try {
                chests.set(lv, await this.assets.load(territoryMonsterBoxArtPath(lv), SpriteFrame));
            } catch {
                // 缺图 ⇒ 该等级不画模型
            }
        }
        let silverCost: SpriteFrame | null = null;
        try {
            silverCost = await this.assets.load(spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_铜币'), SpriteFrame);
        } catch {
            silverCost = null;
        }
        let goldCost: SpriteFrame | null = null;
        try {
            goldCost = await this.assets.load(spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_幻灵玉'), SpriteFrame);
        } catch {
            goldCost = null;
        }
        if (!this.isValid) return;
        this.monsterBoxChestIcons = chests;
        this.monsterBoxSilverCostIcon = silverCost;
        this.monsterBoxGoldCostIcon = goldCost;
        const opened = PopupManager.inst.get(TerritoryMonsterBoxPanel);
        const detail = this.state?.detail.monsterBox;
        if (opened && detail) opened.applyContent(this.monsterBoxContentOf(detail));
    }

    /** Model 的纯数据 → 面板内容（这里只补图标；缺的字段由面板自己收起来）。 */
    private monsterBoxContentOf(detail: ITerritoryMonsterBoxDetail): ITerritoryMonsterBoxContent {
        return this.detailCoordinator
            ? this.detailCoordinator.monsterBoxContentOf(
                detail,
                this.monsterBoxChestIcons,
                this.monsterBoxSilverCostIcon,
                this.monsterBoxGoldCostIcon,
            )
            : {
                cellId: detail.cellId,
                title: detail.title,
                lv: detail.lv,
                maxLv: detail.maxLv,
                chestIcon: this.monsterBoxChestIcons.get(detail.lv) ?? null,
                guards: [],
                rewards: [],
                upgradeCost: detail.upgradeCost,
                costIcon: null,
                goldUpgrade: detail.costResId === TERRITORY_MONSTER_BOX_DIAMOND_RES_ID,
                successRate: detail.successRate,
                failCount: detail.failCount,
                failLimit: detail.failLimit,
                battleCaption: detail.battleCaption,
                battleEnabled: detail.battleEnabled,
                upgradeCaption: detail.upgradeCaption,
                footerText: detail.footerText,
                upgrading: detail.upgrading,
                upgradeProgress: detail.upgradeProgress,
                upgradeAttempt: detail.upgradeAttempt,
                whiteMaskMaterial: this.state?.art?.monsterOutlineMaterial ?? null,
            };
    }

    /**
     * 关掉据点详情类弹窗（巡逻宝箱 / 关卡信息 / 玩家关卡），可排除当前正打开的那个。
     * 巡逻宝箱走「巡逻宝箱」、异步据点走「玩家关卡」、关卡 / 首领走「关卡界面」；其它格子只留左侧 info 区。
     */
    private closeDetailPopups(except?: typeof PopupBase): void {
        this.detailCoordinator?.closeDetailPopups(except);
    }

    private renderDetail(detail: ITerritoryDetailState): void {
        this.detailCoordinator?.renderDetail(
            detail,
            this.monsterBoxChestIcons,
            this.monsterBoxSilverCostIcon,
            this.monsterBoxGoldCostIcon,
        );
    }

    private renderMonsterBox(detail: ITerritoryMonsterBoxDetail): void {
        const opened = PopupManager.inst.get(TerritoryMonsterBoxPanel);
        if (opened) {
            opened.applyContent(this.monsterBoxContentOf(detail));
            void this.prefillMonsterBoxGuardIcons(detail);
            return;
        }
        void TerritoryMonsterBoxPanel.open({ userData: this.monsterBoxContentOf(detail) }).then((panel) => {
            if (!this.isValid || !panel?.isPopupOpen) return;
            // 预制体加载期间收到的快照可能和首次打开共用同一个 Promise。
            const latest = this.state?.detail.monsterBox;
            if (latest) panel.applyContent(this.monsterBoxContentOf(latest));
            this.prefillMonsterBoxGuardIcons(latest ?? detail);
        });
    }

    private async prefillMonsterBoxGuardIcons(detail: ITerritoryMonsterBoxDetail): Promise<void> {
        await this.detailCoordinator?.prefillMonsterBoxGuardIcons(
            detail,
            this.monsterBoxChestIcons,
            this.monsterBoxSilverCostIcon,
            this.monsterBoxGoldCostIcon,
        );
    }

    /** 关掉某个 popup（没开就什么都不做；`get` 只查栈，已关的返回 `null`）。 */
    private closePopup<T extends PopupBase>(cls: new () => T): void {
        PopupManager.inst.get(cls)?.close();
    }

    /**
     * 关卡界面：委托协调器分发与异步补图。
     */
    private renderLevelInfo(content: ITerritoryLevelInfoContent): void {
        this.detailCoordinator?.renderLevelInfo(content);
    }

    /** 关卡提示：`null` = 收起（关掉提示不影响下面的关卡界面）。 */
    private renderLevelTip(content: ITerritoryLevelTipContent | null): void {
        const revision = ++this.levelTipRevision;
        this.levelTipVisible = content !== null;
        if (!content) {
            this.closePopup(LevelTipPanel);
            return;
        }
        const opened = PopupManager.inst.get(LevelTipPanel);
        if (opened) {
            opened.applyContent(this.levelTipContentOf(content));
            void this.prefillLevelTipIcons(content, revision);
            return;
        }
        void LevelTipPanel.open({ userData: this.levelTipContentOf(content) }).then((panel) => {
            if (!this.isValid || !panel) return;
            if (revision !== this.levelTipRevision) {
                if (!this.levelTipVisible) panel.close();
                return;
            }
            // 同类弹窗并发打开时，始终以最新关卡内容覆盖
            panel.applyContent(this.levelTipContentOf(content));
            void this.prefillLevelTipIcons(content, revision);
        });
    }

    /** 已开着就换内容，没开就打开（`userData` 走 `onOpen` 渲染）。 */
    private showPopupContent(cls: typeof PopupBase, userData: unknown): void {
        const opened = PopupManager.inst.get(cls);
        if (opened) {
            (opened as unknown as { applyContent(data: unknown): void }).applyContent(userData);
            return;
        }
        void cls.open({ userData });
    }

    private levelInfoContentOf(content: ITerritoryLevelInfoContent): ILevelInfoContent {
        return this.detailCoordinator?.levelInfoContentOf(content) ?? {
            levelId: content.levelId,
            title: content.title,
            hasTip: content.hasTip,
            objective: content.objective,
            occupy: content.occupy,
            drops: content.drops.map((drop) => ({ resId: drop.resId, amount: drop.amount })),
            recommend: content.recommend,
            fightCaption: content.fightCaption,
            fightEnabled: content.fightEnabled,
            staminaCost: content.staminaCost,
            staminaIcon: this.staminaIcon,
        };
    }

    private levelTipContentOf(content: ITerritoryLevelTipContent): ILevelTipContent {
        return {
            title: content.title,
            enemies: content.enemies.map((enemy): ILevelTipEnemy => ({
                icon: (this.levelTipIcons.get(enemy.headIcon) as SpriteFrame) ?? null,
                name: enemy.name,
                description: enemy.description,
            })),
            description: content.description,
        };
    }

    /** 补敌军头像（`headIcon`：图标名或直路径，两种都由 `HeadArt` 解析）。 */
    private async prefillLevelTipIcons(content: ITerritoryLevelTipContent, revision = this.levelTipRevision): Promise<void> {
        const missing = content.enemies
            .map((enemy) => enemy.headIcon)
            .filter((path) => path !== '' && !this.levelTipIcons.has(path));
        if (missing.length === 0) return;
        const resolver = createIconArtResolver(await this.refRows<IconRow>(ICON_TABLE));
        if (!this.isValid || revision !== this.levelTipRevision) return;
        await Promise.all(missing.map(async (path) => {
            const target = resolver.resolve(path);
            if (!target) {
                console.warn(`[LevelTipPanel] 找不到敌军头像配置：${path}`);
                return;
            }
            try {
                const frame = await this.assets.load(spriteFramePath(target.root, target.art), SpriteFrame);
                if (this.isValid && frame.isValid) this.levelTipIcons.set(path, frame);
            } catch (error) {
                console.warn(`[LevelTipPanel] 敌军头像加载失败：${path}`, error);
            }
        }));
        if (!this.isValid || revision !== this.levelTipRevision) return;
        const opened = PopupManager.inst.get(LevelTipPanel);
        if (!opened) return;
        opened.applyContent(this.levelTipContentOf(content), true);
    }

    /** 玩家关卡弹窗：先用缓存帧开一次（同步），缺图的异步补齐后再刷新。 */
    private renderPlayerStage(content: ITerritoryPlayerStageContent): void {
        this.detailCoordinator?.renderPlayerStage(content);
    }

    private playerStageContentOf(content: ITerritoryPlayerStageContent): IBigMapPlayerLevelContent {
        return this.detailCoordinator?.playerStageContentOf(content) ?? {
            title: content.title,
            description: content.description,
            chests: content.chests,
            scoutCost: content.scoutCost,
            fightCost: content.fightCost,
            fightCaption: content.fightCaption,
            fightEnabled: content.fightEnabled,
            staminaIcon: this.staminaIcon,
        };
    }

    /**
     * 把镜头滚到某一格（居中 + 挂引导抖动）。
     *
     * @param seconds 滚动时长；0 = 瞬时落位。默认走 {@link TERRITORY_MAP_SCROLL_SECONDS}
     *   （引擎缓动），只有"进页面 / 换章 / 回城"三处显式传 0，理由见那个常量。
     */
    private scrollToCell(
        cellId: number,
        layout: ITerritoryMapLayout,
        retry = 0,
        seconds = TERRITORY_MAP_SCROLL_SECONDS,
    ): void {
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return;
        const size = viewport.contentSize;
        // 两份留白必须与内容层**同源**：`territoryMapOffsetForCell` 用它们算可滚上限，
        //    少传就等于按「没留白」算 —— 跳过去会停在半路（差的那截滚不到）。
        const offset = territoryMapOffsetForCell(layout, cellId, size, {
                paddingBottom: this.mapView?.contentPaddingBottom,
                paddingTop: this.mapView?.contentPaddingTop,
                // 缩放后内容层尺寸与格心坐标都按倍率放大 ⇒ 不传倍率，"挪到下一格"会停在半路
                // （可滚上限也按未缩放的内容层算）。
                zoom: this.mapView?.zoom,
        });
        this.mapScrollView.stopAutoScroll();
        // 第二参是**时长**（不是速度档）：原来恒传 0 ⇒ 一帧之内换画面，就是用户说的「跳过去」。
        // 第三参 `attenuated` 打开引擎自带的缓入缓出，别改成 false（匀速起停会有"顿一下"）。
        this.mapScrollView.scrollToOffset(new Vec2(offset.x, offset.y), seconds, true);
        // 镜头停在这一格 ⇒ 给这一格挂「引导抖动」（第 102 批）。
        // 只有这一处：**镜头居中**是唯一触发条件（需求「只有居中的那个才有引导抖动动画」），
        // 所以放在滚动的收口处，进页面 / 换章 / 快速寻敌 / 回城四条路径自动一致。
        this.applyGuideShakeTarget(cellId);
        // 首屏 Widget 可能尚未撑开视口；组件调度随销毁取消，换章后丢弃旧布局。
        if ((size.width <= 0 || size.height <= 0) && retry < 3) {
            this.scheduleOnce(() => {
                // 沿用同一档时长：首屏补滚多半是"瞬时落位"那几条路径，别补出一段滑行。
                if (this.state?.layout === layout) this.scrollToCell(cellId, layout, retry + 1, seconds);
            }, 0);
        }
    }

    // ============================================================
    // 相机缩放（滚轮 + 双指捏合）：机制与战斗内同一档
    //
    // 判定与曲线都在 `model/TerritoryMapZoom`（四个数只有一份），视图负责写内容层尺寸 +
    // 节点 scale + 锚点钉住，这里只负责**接手势**与**开关滚动容器**。
    // ============================================================

    /**
     * 在视口节点（= `ScrollView` 所在节点）上挂五条 capture 监听。
     *
     * 🔴 必须挂在这颗节点上：触摸事件按「**最深且有监听**」派发（`pointer-event-dispatcher`
     * 命中即 break），`ScrollView` 就挂在这里 ⇒ 挂到页面根上**收不到**。
     * `useCapture = true` 与 `ScrollView` 自己一致；`target === node` 时 capture 与 target
     * 两段都会跑，所以一次挂全五条就够。
     */
    private bindMapZoomInput(): void {
        if (this.mapZoomBound) return;
        const node = this.mapScrollView?.node;
        if (!node?.isValid) return;
        this.mapZoomBound = true;
        node.on(Node.EventType.TOUCH_START, this.onMapZoomTouchStart, this, true);
        node.on(Node.EventType.TOUCH_MOVE, this.onMapZoomTouchMove, this, true);
        node.on(Node.EventType.TOUCH_END, this.onMapZoomTouchEnd, this, true);
        node.on(Node.EventType.TOUCH_CANCEL, this.onMapZoomTouchEnd, this, true);
        node.on(Node.EventType.MOUSE_WHEEL, this.onMapZoomWheel, this, true);
        this.detachMapScrollWheel();
    }

    private unbindMapZoomInput(): void {
        if (!this.mapZoomBound) return;
        this.mapZoomBound = false;
        const node = this.mapScrollView?.node;
        if (!node?.isValid) return;
        node.off(Node.EventType.TOUCH_START, this.onMapZoomTouchStart, this, true);
        node.off(Node.EventType.TOUCH_MOVE, this.onMapZoomTouchMove, this, true);
        node.off(Node.EventType.TOUCH_END, this.onMapZoomTouchEnd, this, true);
        node.off(Node.EventType.TOUCH_CANCEL, this.onMapZoomTouchEnd, this, true);
        node.off(Node.EventType.MOUSE_WHEEL, this.onMapZoomWheel, this, true);
    }

    /**
     * 摘掉 `ScrollView` 自带的滚轮监听。
     *
     * 它把滚轮当「上下滚 0.1 格」，与缩放同时开就是"滚一格 = 又缩又滚"。引擎没有公开开关，
     * 只能精确 `off` 那一条。**延一帧**：页面 `onLoad` 早于子节点 `onEnable`，
     * `ScrollView` 在 `onEnable` 才注册监听，当场摘会摘个空。
     * 取不到（引擎改名 / 版本变了）⇒ 静默降级：滚轮退化成"缩放 + 轻微滚动"，双指不受影响。
     */
    private detachMapScrollWheel(): void {
        this.scheduleOnce(() => {
            const scroll = this.mapScrollView;
            if (!scroll?.isValid) return;
            const handler = (scroll as unknown as { _onMouseWheel?: unknown })._onMouseWheel;
            if (typeof handler !== 'function') return;
            scroll.node.off(Node.EventType.MOUSE_WHEEL, handler as never, scroll, true);
        }, 0);
    }

    /** 能不能接缩放输入：视图可用、状态就绪、且不在演出锁里（开箱 / 推镜正写同一颗节点）。 */
    private canZoomMap(): boolean {
        return !!this.mapView?.isValid && !!this.state && !this.mapScrollLocked;
    }

    /**
     * 滚动开关 = 演出锁 ∪ 捏合。
     *
     * 只写一个布尔会在"演出结束解锁"那一拍把捏合中的滚动又打开（手指还在屏上，
     * 拖拽与缩放抢同一颗节点）。`enabled = false` 会 `onDisable` 卸载 `ScrollView` 的监听，
     * 所以捏合期间两指不会被读成"拖 + 跳"；抬到只剩一根手指就恢复。
     */
    private applyMapScrollEnabled(): void {
        const scroll = this.mapScrollView;
        if (!scroll?.isValid) return;
        const enabled = !this.mapScrollLocked && !this.mapZoomPinching;
        if (scroll.enabled === enabled) return;
        scroll.enabled = enabled;
    }

    private onMapZoomTouchStart(event: EventTouch): void {
        if (!this.canZoomMap()) return;
        if (this.mapTouchCount(event) >= 2 && !this.mapZoomPinching) this.beginMapPinch(event);
    }

    private onMapZoomTouchMove(event: EventTouch): void {
        if (!this.canZoomMap()) return;
        // 第二根手指的 `TOUCH_START` 可能被站点按钮吞掉 ⇒ 发现"≥2 且还没开始捏"时
        // 拿这一帧当参照、本帧不缩放（同战斗侧 `stepPinch` 的兜底）。
        if (!this.mapZoomPinching) {
            if (this.mapTouchCount(event) >= 2) this.beginMapPinch(event);
            return;
        }
        const touches = event.getAllTouches();
        const distance = this.mapTouchDistance(touches);
        if (!(distance > 0) || !(this.pinchStartDistance > 0)) return;
        // 比例式：`落指倍率 × (当前指间距 / 落指间距)`，不会把前几帧的误差累积进来。
        const target = this.pinchStartZoom * (distance / this.pinchStartDistance);
        this.mapView.setMapZoom(target, this.mapViewportLocal(this.mapTouchMidpoint(touches)));
    }

    private onMapZoomTouchEnd(event: EventTouch): void {
        if (!this.mapZoomPinching) return;
        if (this.mapTouchCount(event) < 2) this.endMapPinch();
    }

    private beginMapPinch(event: EventTouch): void {
        const touches = event.getAllTouches();
        const distance = this.mapTouchDistance(touches);
        if (!(distance > 0)) return;
        this.pinchStartDistance = distance;
        this.pinchStartZoom = this.mapView.zoom;
        this.mapZoomPinching = true;
        this.applyMapScrollEnabled();
    }

    private endMapPinch(): void {
        this.mapZoomPinching = false;
        this.pinchStartDistance = 0;
        this.applyMapScrollEnabled();
    }

    /** 触点个数。`getAllTouches` 而不是 `getTouches`：后者只报这一帧有变动的触点。 */
    private mapTouchCount(event: EventTouch): number {
        const touches = event.getAllTouches?.() ?? [];
        return touches.length || 1;
    }

    private mapTouchDistance(touches: readonly { getUILocation(): Vec2 }[]): number {
        if (touches.length < 2) return 0;
        const a = touches[0].getUILocation();
        const b = touches[1].getUILocation();
        return Math.hypot(a.x - b.x, a.y - b.y);
    }

    private mapTouchMidpoint(touches: readonly { getUILocation(): Vec2 }[]): Vec2 {
        const a = touches[0].getUILocation();
        const b = touches[1].getUILocation();
        return new Vec2((a.x + b.x) / 2, (a.y + b.y) / 2);
    }

    /** UI 世界坐标 → 视口局部坐标（缩放锚点定位）。 */
    private mapViewportLocal(uiPoint: Readonly<{ x: number; y: number }>): Readonly<{ x: number; y: number }> | undefined {
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return undefined;
        const scratch = this.zoomAnchorScratch ?? (this.zoomAnchorScratch = new Vec3());
        scratch.set(uiPoint.x, uiPoint.y, 0);
        const local = viewport.convertToNodeSpaceAR(scratch);
        return local ? { x: local.x, y: local.y } : undefined;
    }

    /** 鼠标是否落在地图视口内。 */
    private isInsideMapViewport(event: EventMouse): boolean {
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return false;
        const size = viewport.contentSize;
        if (!size || size.width <= 0 || size.height <= 0) return false;
        const local = this.mapViewportLocal(event.getUILocation());
        if (!local) return false;
        return Math.abs(local.x) <= size.width / 2 && Math.abs(local.y) <= size.height / 2;
    }

    private onMapZoomWheel(event: EventMouse): void {
        if (!this.canZoomMap()) return;
        const delta = event.getScrollY();
        if (!Number.isFinite(delta) || delta === 0) return;
        if (!this.isInsideMapViewport(event)) return;
        this.mapView.zoomByWheel(delta, this.mapViewportLocal(event.getUILocation()));
    }

    /**
     * 镜头停稳在 `cellId` 之后，决定这一格要不要「引导抖动」、抖哪一种形态。
     *
     * 判据全部在 `model/TerritoryGuideShake`（与「进领地镜头落点」同源，见
     * `territoryHomeFocusTierOf`）：待激活的关卡格（前置满足、还没花银币）⇒ 整块位移；
     * 未通过的关卡 ⇒ 抖编号气泡；未打开的随机格 ⇒ 整块位移；未打开的固定宝箱 ⇒ 宝箱原地跳；
     * **其余格一律不抖**（异步据点 / 巡逻野怪 / 已通过 / 初始建筑）。
     *
     * 回城那一趟会自动落到"不抖"：刚打完的格子 `isAreaPassed` 为真 ⇒ 不在候选里。
     */
    private applyGuideShakeTarget(cellId: number): void {
        const mapView = this.mapView;
        if (!mapView) return;
        const state = this.state;
        const mode = state && state.map && state.progress
            ? territoryGuideShakeModeOf({
                map: state.map,
                progress: state.progress,
                stageByCell: state.stageByCell,
                randomResourceOpenableCells: state.randomResourceOpenableCells,
            }, cellId)
            : null;
        // 页面自己也留一份「正在抖哪一格、播的哪种形态」（第 104 / 117 批）：视图那边开箱 / 换章
        // 会把它清掉，但"这一格做完了没有 / 形态换没换"只有页面能在状态刷新时判 ——
        // 两边各记一份，语义不同。
        this.guideCell = mode === null ? null : cellId;
        this.guideMode = mode;
        // 目标已由别的入口定下（快速寻敌 / 回城 / 换章）⇒ 排队中的"挪到下一格"作废。
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        mapView.setGuideShakeTarget(mode === null ? null : cellId, mode);
    }

    /**
     * 状态一刷新就复核「还在抖的那一格」（第 104 批）。
     *
     * 用户原话：「**当地块改变状态之后，就不再播放引导抖动动画，切换下一个地块播放，同时自动挪动**」。
     * 开箱（随机格 / 固定宝箱变已领取）、通关（关卡变已通过）、收地都会让它的判据**当场**失效。
     *
     * 两件事分开做，理由见 `model/TerritoryGuideShake.territoryGuideAdvance`：
     *
     * - **停**：立刻调 `setGuideShakeTarget(null, null)`。让玩家看着一件已经做完的事继续抖是纯错；
     * - **挪**：只排队（`guidePendingCell`），由 {@link stepGuideAdvance} 等演出空下来再挪 ——
     *   开箱表演 / 云散 / 转场都在写同一批节点，这时候 `scrollToOffset` 会把它们的落点全带走。
     *
     * 不每帧算：只在 `renderAll`（状态刷新）那一刻看一眼。还该抖就**别挪镜头**；
     * 形态没变时**连表都不许重起**（否则每刷新一次动画就回到第一帧），
     * 形态变了（待激活的关卡格刚被买下来：整块抖 → 编号气泡抖）才原地重挂一次 ——
     * 那一下重起表正是想要的：新形态从第一帧开始。
     */
    private syncGuideAdvance(state: ITerritoryRenderState): void {
        const cellId = this.guideCell;
        if (cellId === null) return;
        const mapView = this.mapView;
        if (!mapView || !state.map || !state.progress) return;
        const step = territoryGuideAdvance({
            map: state.map,
            progress: state.progress,
            stageByCell: state.stageByCell,
            randomResourceOpenableCells: state.randomResourceOpenableCells,
        }, cellId);
        if (step.mode !== null) {
            // 还是该抖的这一格：形态换代就原地重挂（格子不换，所以镜头也不动）。
            if (step.mode !== this.guideMode) {
                this.guideMode = step.mode;
                mapView.setGuideShakeTarget(cellId, step.mode);
            }
            return;
        }
        mapView.setGuideShakeTarget(null, null);
        this.guideCell = null;
        this.guideMode = null;
        if (step.nextCellId !== null) this.guidePendingCell = step.nextCellId;
    }

    /**
     * 「前置宝箱刚变可激活」⇒ 把镜头带过去（第 154 批）。
     *
     * 用户原话：「前置宝箱可激活时 UI 也跳动提示（伴随镜头移动）」。
     *
     * ## 判据只认边沿
     *
     * 这一格**上一轮**还锁着（或被前置卡着 / 还没披露），**这一轮**变成
     * 「前置满足、界面上摆着宝箱图 + 银币价、还没付钱」。判据与七档里的
     * `ActivatableChest` 逐条同源（`isTerritoryChestSite` + 未解锁未领取 + 非前置卡住 + 有 UI），
     * 只是这里不看档位排序 —— 那一份在镜头落点与抖动形态里各用一次。
     *
     * ## 为什么进页面 / 换章只记不挪
     *
     * 第一拍所有待激活宝箱都是"新出现"的，报出去就是镜头一进页面乱飞；而且那一拍的落点
     * 已经由 `renderAll` 的 `resetScroll` 定死成初始视角（章节建筑居中，2026-12-09 起不再按七档），
     * 再补一次就是刚落地又被拽走。所以 `resetScroll` 那一拍只建基线（同 `stationsReady` 的口径）。
     *
     * ## 为什么只排队
     *
     * 发现新目标的这一帧很可能正在演开箱 / 云散 / 转场，`scrollToOffset` 会把那些演出的
     * 落点全带走 ⇒ 交给 `stepGuideAdvance` 等演出空下来再挪（与"打赢挪下一格"同一条路）。
     * 到位之后 `scrollToCell` 内的 `applyGuideShakeTarget` 会按档位挂上
     * `ActivatableChest` 形态，那一段「跳 1.5s → 歇 4s」的循环不用这里再管。
     */
    private syncActivatableChests(state: ITerritoryRenderState, resetScroll: boolean): void {
        const map = state.map;
        const progress = state.progress;
        if (!map || !progress) return;
        const sites = map.sites ?? [];
        const next = new Set<number>();
        if (sites.length > 0) {
            // 判据只有一份：`isTerritoryActivatableChest`（宝箱 + 非静默 + 未解锁 + 非前置卡住），
            // 与下面那段「该挂哪种抖动形态」同源 —— 两边各写一份迟早出现「镜头指过去了但不跳」。
            const muted = territoryNodeMutedCells(sites);
            const revealed = state.revealedCells ?? [];
            for (let i = 0; i < sites.length; i++) {
                const site = sites[i];
                if (!isTerritoryActivatableChest(progress, site, muted)) continue;
                // 还没披露的格没有节点可指（提前披露的虚影除外，那是另一条通道）。
                if (revealed.indexOf(site.cellId) < 0) continue;
                next.add(site.cellId);
            }
        }
        const previous = this.activatableChests;
        this.activatableChests = next;
        if (resetScroll || !this.activatableChestsTracked) {
            // 基线：这一拍只记不报（见方法头）。
            this.activatableChestsTracked = true;
            return;
        }
        let target = -1;
        for (const cellId of next) {
            if (previous.has(cellId)) continue;
            if (target < 0 || cellId < target) target = cellId;
        }
        if (target < 0) return;
        // 镜头已经停在这一格 ⇒ 不重复排（再滚一次只会把玩家刚拖开的镜头拽回来）。
        if (this.guideCell === target) return;
        // 位置优先级：**可以压掉已排队的目标**。前置宝箱刚变可激活意味着「这一步不做，
        // 后面一格都推进不了」，比"打完这一关该看下一关"更硬；留着旧队列会让提示永远迟到一步。
        // 但**不动 `guidePendingDelay`**：打赢回城那条路要留 1.2s 让玩家看清战果，
        // 这一下只改目标不改停留时长（延时为 0 时它就是 0，不会被这里续命）。
        this.guidePendingCell = target;
    }

    /**
     * 「这一格刚打赢」⇒ 排队把镜头挪到下一个该做的地方（第 104 批）。
     *
     * 只认 `state.victoryBattleCells` 里点名的格：撤退 / 打输 / 只是点进去看一眼，都不该把镜头带走
     * —— §105 那条「回城停在战果格」在**没赢**的时候照旧成立。
     *
     * 只排队不立刻挪，而且比"开箱那条路"多等一个
     * {@link TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS}：收地动画（地皮换色 / 建筑冒出来 / 宝箱起飞）
     * 就在这一格上演，镜头立刻走等于把战果演出掐掉。
     */
    private queueVictoryAdvance(cellId: number): void {
        const state = this.state;
        const mapView = this.mapView;
        if (!state || !mapView || !state.map || !state.progress) return;
        const claims = state.victoryBattleCells;
        if (!claims || claims.indexOf(cellId) < 0) return;
        const step = territoryGuideAdvance({
            map: state.map,
            progress: state.progress,
            stageByCell: state.stageByCell,
            randomResourceOpenableCells: state.randomResourceOpenableCells,
        }, cellId);
        // 还该抖（比如打的是异步据点，它本来就不抖）或没有下一格 ⇒ 原地不动。
        // `guideMode` 与这一刻的形态不会打架：这一拍的 `scrollToCell` 刚按战果格的**当前状态**
        // 挂过一次（`applyGuideShakeTarget`），打赢之后它通常已经落到"不抖"。
        if (step.keepShaking || step.nextCellId === null) return;
        mapView.setGuideShakeTarget(null, null);
        this.guideCell = null;
        this.guideMode = null;
        this.guidePendingCell = step.nextCellId;
        this.guidePendingDelay = TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS;
    }

    /**
     * 把镜头挪到「下一个该抖的格」（`update` 每帧调，演出没空下来就原地等）。
     *
     * 四条"别动"的口子，都是正在写地图节点 / 正盖着屏幕的段落：换章转场（含云散压住的新章）、
     * 进战斗过场（前奏 + 云盖）、开箱表演、整章云散。等它们演完的下一帧自然会挪过去
     * —— 排队值不清，所以**不会漏**，玩家看到的只是"演完再走"。
     */
    private stepGuideAdvance(dt: number): void {
        const cellId = this.guidePendingCell;
        if (cellId === null) return;
        const state = this.state;
        const mapView = this.mapView;
        if (!state || !mapView || !state.layout) return;
        if (this.chapterSwapPending || this.chapterSwitch || this.chapterClearSwitch) return;
        if (this.battlePrelude || this.battleIntro) return;
        if (mapView.isChestPlaying || mapView.chapterClearPlaying) return;
        // 关卡预告演出期间镜头归演出所有：排着的「下一格」等它演完再走，否则推过去的镜头
        // 会在 1.2s 后被这一句顶回战果格（用户 12-09：boss 关卡没居中就开始对话）。
        if (this.previewGuideCameraHeld) return;
        // 打赢回城那条路先站住：让收地 / 换色 / 宝箱起飞演完再走（开箱那条路延迟是 0）。
        if (this.guidePendingDelay > 0) {
            const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
            this.guidePendingDelay = Math.max(0, this.guidePendingDelay - step);
            return;
        }
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        // 走同一个 `scrollToCell`：居中、留白、以及"到了就把抖动挂给这一格"全都在里面。
        this.scrollToCell(cellId, state.layout);
    }

    /** 顶部 HUD 底边到视口顶边的距离（世界包围盒相减，不受中间节点缩放锚点影响）。 */
    private topHudBottom(viewport: UITransform): number {
        const hud = this.hostHudRefs?.topHudTransform;
        if (!hud?.isValid) return 0;
        const hudBox = hud.getBoundingBoxToWorld();
        const viewportBox = viewport?.getBoundingBoxToWorld();
        if (!hudBox || !viewportBox) return 0;
        const distance = viewportBox.yMax - hudBox.yMin;
        return Number.isFinite(distance) ? Math.max(0, distance) : 0;
    }

    /** 底部挂件上沿到视口底边的距离；量不到返回 null，调用方退到 TERRITORY_MAP_BOTTOM_INSET。 */
    private bottomHudInset(viewport: UITransform): number | null {
        const hosts = this.hostHudRefs?.bottomInsetTransforms;
        const viewportBox = viewport?.getBoundingBoxToWorld();
        if (!hosts || !viewportBox) return null;
        let top: number | null = null;
        for (const transform of hosts) {
            if (!transform?.isValid) continue;
            const box = transform.getBoundingBoxToWorld();
            top = top === null ? box.yMax : Math.max(top, box.yMax);
        }
        if (top === null) return null;
        const inset = top - viewportBox.yMin;
        return Number.isFinite(inset) ? Math.max(0, inset) : null;
    }

    /**
     * 量上下两条基准线并注入地图视图：顶部留白看 TopHud 底边，底部看挂件上沿，两者不能合并
     * （都拿顶部反算会让底部留出近 951px 纯云）。顺带把视口尺寸交给视图算全解锁镜头的倍率。
     *
     * 先注入视口尺寸再改留白：留白变化时视图要按最新视口反算滚动偏移，保证画面零跳动。
     * HUD 正在播入场/过场位移时（Widget 被临时关闭）跳过覆盖留白，延后待落位再补测。
     */
    private syncMapInsets(): void {
        if (!this.mapScrollView?.isValid || !this.mapView?.isValid) return;
        const viewport = this.viewportTransform;
        if (!viewport) return;
        this.mapView.setViewportSize(viewport.width, viewport.height);
        if (this.isHostHudAnimating()) {
            this.scheduleInsetRetry();
            return;
        }
        this.insetRetryCount = 0;
        const hudBottom = this.topHudBottom(viewport);
        // `?? 兜底`：宿主页结构变了也要有一条可信的底线（0 会让底排被挂件压住）。
        const bottomInset = this.bottomHudInset(viewport) ?? TERRITORY_MAP_BOTTOM_INSET;
        this.mapView.setContentPaddingBottom(
            territoryMapContentPaddingBottom(viewport.height, bottomInset));
        this.mapView.setContentPaddingTop(territoryMapContentPaddingTop(hudBottom));
    }

    /** 宿主页 HUD 是否正被入场或战斗过场临时接管位移（此时世界包围盒不是静止落点）。 */
    private isHostHudAnimating(): boolean {
        if (this.battleIntro) return true;
        const topNode = this.hostHudRefs?.topHudTransform?.node;
        const topWidget = topNode?.isValid ? topNode.getComponent?.(Widget) : null;
        return !!topWidget?.isValid && topWidget.enabled === false;
    }

    /** 入场期间延后重测留白，待 HUD Widget 交还落位后自动补齐。 */
    private scheduleInsetRetry(): void {
        if (this.insetRetryCount >= 20) return;
        this.insetRetryCount += 1;
        this.scheduleOnce?.(this.remapMapInsets, 0.15);
    }

    /** 主动对齐视口 Widget 及其祖先链，避免 onLoad / 切回保活页时读到未撑开的旧尺寸。 */
    private alignViewportLayout(): void {
        const widget = this.viewportWidget;
        if (!widget?.isValid || widget.enabled === false) return;
        this.syncingViewportAlignment = true;
        try {
            widget.updateAlignment();
        } finally {
            this.syncingViewportAlignment = false;
        }
    }

    /** 刷新 ScrollView 边界缓存，确保切回激活后可滚范围与当前视口/内容层一致。 */
    private reconcileScrollViewBounds(): void {
        const scroll = this.mapScrollView as (ScrollView & { _calculateBoundary?: () => void }) | null;
        if (!scroll?.isValid) return;
        scroll.stopAutoScroll?.();
        scroll._calculateBoundary?.();
    }

    /** 底栏隐藏时把视口扩展到屏幕底；仅改高度，不重算留白以防地图偏移跳变。 */
    private syncViewportForBottomNav(): void {
        const scroll = this.mapScrollView;
        if (!scroll?.isValid) return;
        const nav = this.resolveBottomNav();
        const hidden = !!nav && !nav.activeInHierarchy;
        if (hidden === this.viewportFullBleed) return;
        const widget = this.viewportWidget;
        if (!widget?.isValid) return;
        if (!Number.isFinite(this.viewportBottomBase)) this.viewportBottomBase = widget.bottom;
        const base = Number.isFinite(this.viewportBottomBase) ? this.viewportBottomBase : 0;
        this.viewportFullBleed = hidden;
        widget.bottom = hidden ? 0 : base;
        this.syncingViewportAlignment = true;
        try {
            widget.updateAlignment();
        } finally {
            this.syncingViewportAlignment = false;
        }
        const transform = this.viewportTransform;
        if (transform?.isValid) this.mapView?.setViewportSize(transform.width, transform.height);
        (scroll as unknown as { _calculateBoundary?: () => void })._calculateBoundary?.();
    }

    /** 底栏节点（`MainTabHost.navBar`，由宿主页注入）。 */
    private resolveBottomNav(): Node | null {
        const nav = this.hostHudRefs?.bottomNav;
        return nav?.isValid ? nav : null;
    }

    /** 订阅屏幕与视口尺寸变化：首帧 Widget 撑开、长屏安全区或窗口变化都要同步留白与视口。 */
    private bindMapInsetResize(): void {
        if (this.mapInsetResizeBound) return;
        if (!this.mapScrollView?.isValid || !this.mapView?.isValid) return;
        this.mapInsetResizeBound = true;
        view?.on?.('canvas-resize', this.onCanvasResize, this);
        this.viewportTransform?.node?.on?.(Node.EventType.SIZE_CHANGED, this.onViewportSizeChanged, this);
    }

    /** 视口尺寸变化（长屏首帧 Widget 撑开等）：先同步视口尺寸，下一帧重测留白。 */
    private onViewportSizeChanged(): void {
        if (this.syncingViewportAlignment || this.suspended) return;
        const viewport = this.viewportTransform;
        if (viewport?.isValid) this.mapView?.setViewportSize(viewport.width, viewport.height);
        this.scheduleOnce?.(this.remapMapInsets, 0);
    }

    /**
     * 屏幕变化 ⇒ **延一帧**再重量：`MainHudLayout` 也在同一个事件里排 TopHud 的 Widget，
     * 两个组件的执行顺序不保证，同帧量到的可能还是旧底边。
     */
    private onCanvasResize(): void {
        this.scheduleOnce(this.remapMapInsets, 0);
    }

    private remapMapInsets(): void {
        if (this.suspended) return;
        this.alignViewportLayout();
        this.syncMapInsets();
    }

    /**
     * 发奖反馈：带来源格（资源点宝箱）先播开箱再结算；随机格就地喷资源；挂机产出直接飘字 / 弹窗。
     * 「是不是宝箱」由来源决定，「开多大箱」由数量决定，两件事各判各的，否则挂机攒多了也会放全屏镜头。
     * 开箱播完再弹奖励窗，钱包类此时不再叠 +N。
     */
    private guideFocusKey = '';
    private guideFocusCell: number | null = null;
    /**
     * 关卡预告引导（`10-2`）的「上一次看到 1-5 承载格」记录。
     *
     * `0` = 还没见过。用它认「页内从无到有」那条边沿：`previewCells` 每帧都是全量集合，
     * 只有和前一轮比才能知道是不是**刚**披露的。
     */
    private previewGuideAnchor = 0;
    /** 本会话是否已经请求过这一句。`GuideProgress.playedEvents` 才是跨会话的"只播一次"。 */
    private previewGuideRequested = false;
    /**
     * 这一次预告演出是否**真的推过镜**（推过才需要回位）。
     *
     * 🔴 只记「推过」，不记「玩家点开前停在哪」。回位目标是**章节建筑居中**
     * （起始格 `startCellId`，见 {@link restorePreviewGuideCamera}）：
     * 用户 12-09「引导结束，回到初始的相机位置应该是章节建筑居中的位置」。
     * 记旧偏移会在玩家本来就停在半路 / 贴着边时把镜头留在那个怪位置。
     */
    private previewGuideCameraPushed = false;
    /**
     * 旁支演出期间「镜头归演出所有」：为真时别的路径不许挪镜头。
     *
     * 用户 12-09 第三次反馈的现场：台词已经出来了，镜头却停在 1-1 —— 推镜被同一拍的
     * `FocusCell`（回城）或 1.2s 后排队落实的「挪到下一格」顶掉了。这段窗口里镜头是演出的道具：
     * 推镜前立起来（`armPreviewGuide`）、旁支步真正上屏时再立一次（`holdPreviewGuideCamera`）、
     * 演出结束由 `restorePreviewGuideCamera` 还回去。
     */
    private previewGuideCameraHeld = false;
    /**
     * 这一句预告（`D18`）的**旁支步是否已经上屏**。
     *
     * 和 {@link previewGuideCameraPushed} 一起圈出「推了镜、台词还没出来」这段窗口（约 0.35s，
     * 等 `TERRITORY_MAP_SCROLL_SECONDS` 的缓动收尾）。引导层要在这段窗口里先别画主链那一步
     * （见 {@link isPreviewGuidePending}）—— 否则进领地首帧会先把卡牌升级（`5-x`）的台词刷出来，
     * 等 `D18` 上来再顶掉（用户 12-10「出预告之前先闪一下卡牌升级的对话」）。
     */
    private previewGuideStepShown = false;
    /**
     * 关卡预告的**诊断探针**（控制台过滤 `preview-guide`）上一次打过的整行。
     *
     * 这条链每一环都可能静默失败：1-5 没被披露 / 锚点算不出来 / 存档里已经播过 /
     * 本会话已经请求过 / 推镜时视口还没撑开。现场只看到「预告没出来」，无从下手，
     * 所以每个早退点打一条**去重**的单行日志（同一状态只打一次，不刷屏）。
     * 风格同 `[guide-click]`；留着不碍事，命中频率是「一次进页面一条」级别。
     */
    private previewGuideTraceKey = '';
    /** 领地宝箱「演出窗口」的兜底计时器（回包丢了也要把引导层还回去，见 `openChestPresentation`）。 */
    private chestPresentationWatchdog: ReturnType<typeof setTimeout> | null = null;
    /** 粒子动画播完到交棒的那一拍缓冲（见 `CHEST_HANDOFF_SETTLE_MS`）。 */
    private chestHandOffTimer: ReturnType<typeof setTimeout> | null = null;
    /**
     * 随机格喷射演出的收窗计时（见 `presentRewards` 的 `{ chest: false }` 分支）。
     *
     * 这条路上没有任何弹窗接棒，窗口得由「动画时长」自己关 —— 否则喷发还没演完，
     * 引导层就醒过来把 8-1 的光圈和台词压上去。
     */
    private gainPresentationTimer: ReturnType<typeof setTimeout> | null = null;

    /**
     * 引导焦点格：按候选顺序取第一个可见格（顺序由 guideMapFocusCells 排好）。
     * 不能按「离屏幕中心最近」挑：连续两步会指向同一格，手指看起来没反应。
     * 同一焦点键内保持已选格不变，避免布局抖动时呼吸光圈来回跳。
     */
    getGuideFocusNode(focusNode: string): Node | null {
        const state = this.state;
        const view = this.mapView;
        const viewport = this.viewportTransform;
        if (!state || !view || !viewport?.isValid) return null;
        const candidates = guideMapFocusCells(focusNode, state);
        const previousCell = this.guideFocusKey === focusNode ? this.guideFocusCell : null;
        this.guideFocusKey = focusNode;
        this.guideFocusCell = null;
        const visible = (cellId: number): Node | null => {
            const node = view.getGuideCellNode(cellId);
            if (!node || !this.isGuideCellVisible(cellId, node)) return null;
            return node;
        };
        // 同一焦点键内先认已选格：首帧 Widget / 初始定位还没落定时，
        // 每帧重挑会让呼吸光圈来回跳。
        // 🔴 只认**仍在当前候选里**的旧格：同一焦点键的候选会随业务状态整体换目标
        // （`6-1` 的 `Map/Chest_Rescue`：1-1 未通关时回退指 1-1 关卡格，通关后候选回到
        // 救援宝箱 267）。旧格还可见就继续认，会让手指永远停在 1-1 上、不衔接到宝箱。
        if (previousCell !== null && candidates.includes(previousCell)) {
            const node = visible(previousCell);
            if (node) {
                this.guideFocusCell = previousCell;
                return node;
            }
        }
        // 其余情况**按候选顺序取第一个可见的**（顺序即语义，见 `guideMapFocusCells`）。
        for (const cellId of candidates) {
            const node = visible(cellId);
            if (!node) continue;
            this.guideFocusCell = cellId;
            return node;
        }
        return null;
    }

    /**
     * 引导焦点键此刻是不是「救援宝箱的前置关卡未通关、焦点格改指前置关卡格」。
     *
     * 与 {@link getGuideFocusNode} 的候选口径同源：返回 true 时光圈/手指落在关卡格上，
     * 气泡文案由组合层/视图换成「点击关卡」（用户 2026-12-15：1-1 未通过时气泡还写
     * 「点击打开宝箱」）。
     */
    isGuideFocusLevelFallback(focusNode: string): boolean {
        const state = this.state;
        return !!state && isGuideRescueLevelFallback(focusNode, state);
    }

    /**
     * 关卡预告的链路探针（见 {@link previewGuideTraceKey}）。同一整行只打一次。
     */
    private tracePreviewGuide(stage: string,
        fields: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): void {
        const parts: string[] = [];
        for (const key of Object.keys(fields)) {
            const value = fields[key];
            if (value === undefined || value === null || value === '') continue;
            parts.push(`${key}=${value}`);
        }
        const line = `[preview-guide] ${stage}${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
        if (line === this.previewGuideTraceKey) return;
        this.previewGuideTraceKey = line;
        console.log(line);
    }

    /**
     * 关卡预告引导：目标关（1-5）的承载格第一次进入 `previewCells` 时，把镜头推过去并请求播一句。
     *
     * 时机天然对上需求 —— `territoryPreview` 表里 1-5（`previewId=2`）的前置是 `previewId 7`（第 1 章第 2 关
     * 10002，2026-12-10 由 1-1 挪到 1-2），所以这一格只在「打完 1-2 回地图」那一拍才被披露，
     * 正好是玩家第一次看到它的时候；清 1-1 那一拍衔接的是卡牌升级引导，两者不重叠。
     *
     * 🔴 「推镜」与「请求播」必须绑死：只要这句要播（`playedEventSteps` 里还没有），镜头就得先拉到
     * 「章节建筑 ↔ BOSS 关」都在画面里的取景（`previewGuideFrame`）。
     * 上一版给「进页面 / 换章第一拍」（`isInitialCellSync`）开了「只播不推」的口子，
     * 而回城重建页面恰好就是那一拍 ⇒ 预告永远播在首页焦点格上（用户 12-09 第二次反馈的截图）。
     * 那个口子已经删掉：跨会话只播一次由 `playedEventSteps` 保证，所以「页面自己乱动」最多一次。
     *
     * 跨会话的「只播一次」由 `GuideProgress.playedEventSteps` 负责（见上面的早退）；
     * 本会话只请求一次（`previewGuideRequested`），重复调用不会重播。
     */
    private armPreviewGuide(state: ITerritoryRenderState): void {
        const previewCells = state.previewCells;
        if (!previewCells || previewCells.length === 0) return;
        const anchor = previewGuideAnchorCell(
            previewCells, state.stageByCell, PREVIEW_GUIDE_LEVEL_ID, state.map?.sites,
        );
        if (!(anchor > 0)) {
            // 1-5 的格在 `previewCells` 里、却挑不出承载格：`stageByCell` 没这一关（关卡表 / 地图
            // configId 对不上）—— 这是「预告没出来」最容易被误判成「引导坏了」的一种。
            this.tracePreviewGuide('anchor-missing', {
                cells: previewCells.length, level: PREVIEW_GUIDE_LEVEL_ID,
            });
            return;
        }
        if (anchor === this.previewGuideAnchor) return;
        // 🔴 「只播一次」的判据必须在**动镜头之前**：这句是旁支步，播过就记进存档
        // `playedEventSteps`，但每次登录仍会走到这里。先推镜、再被 `enterEvent` 挡回来，
        // 现场就是「镜头被拽到 BOSS 格、晃一下又弹回去」—— 用户 12-09 说的「每次登录都播」。
        // 查询口未绑定（引导还没启动）时返回 false，照常往下走，不会误吞第一次。
        if (isGuideEventStepPlayed(PREVIEW_GUIDE_DIALOG)) {
            this.tracePreviewGuide('played-before', { anchor, dialog: PREVIEW_GUIDE_DIALOG });
            this.previewGuideAnchor = anchor;
            this.previewGuideRequested = true;
            return;
        }
        this.previewGuideAnchor = anchor;
        if (this.previewGuideRequested) {
            this.tracePreviewGuide('already-requested', { anchor });
            return;
        }
        this.previewGuideRequested = true;
        // 记下「这次推过镜」，播完要滚回**章节建筑居中**（`restorePreviewGuideCamera`）；
        // 同时把镜头占住，别的路径这一段别抢（见 `previewGuideCameraHeld`）。
        this.previewGuideCameraPushed = true;
        this.previewGuideCameraHeld = true;
        // 新的一次演出：台词还没上屏（`isPreviewGuidePending` 靠它和 `pushed` 圈窗口）。
        this.previewGuideStepShown = false;
        this.tracePreviewGuide('push', { anchor, cells: previewCells.length });
        // 🔴 推镜必须**排到下一帧**，不能当场滚 —— 同一帧稍后还有两处会写镜头：
        //   · `resetScroll`（进页面 / 换章）先 `resetMapZoom()` 再用**新倍率**把镜头瞬时落到
        //     首页焦点格（`scrollToCell(cellId, layout, 0, 0)`）。当场滚的话偏移是按旧倍率算的，
        //     紧接着又被这一下顶掉，现场就是「镜头根本没动」；
        //   · `syncGuideAdvance` / `syncActivatableChests` 排的「下一格」由 `update` 里落实。
        // 晚一帧再做，这两条都已经落定，我们是最后一个写镜头的。
        this.scheduleOnce(() => this.startPreviewGuideCamera(anchor), 0);
    }

    /**
     * 预告演出的推镜那一拍：**拉高**到「章节建筑 ↔ BOSS 关」都进画面的倍率，
     * 再把两格连线的中点摆到屏幕正中；滑到位之后才请求播那一步。
     *
     * 单独拆出来是因为它必须晚一帧跑（理由见 `armPreviewGuide`），而「等镜头滑到位再开口」
     * 又要再等 `TERRITORY_MAP_SCROLL_SECONDS`：立刻播的现场就是「镜头还在滑、台词已经出来了」，
     * 看着像没对准（用户 12-08 第 1 条）。多等的那一点点是缓动收尾：最后几帧仍在写 offset。
     *
     * @param cellId BOSS 关的锚点格；取景框由 `previewGuideFrame` 按「章节建筑 ↔ 它」现算。
     */
    private startPreviewGuideCamera(cellId: number, retry = 0): void {
        const state = this.state;
        const viewport = this.viewportTransform;
        const scrollView = this.mapScrollView;
        // 这一拍刚好换章 / 页面重画过 ⇒ 旧锚点作废，连「推过镜」的标记一起撤：
        // 演出不会发生，不能留个「演出中」把「挪到下一格」一直挡着。
        if (!this.previewGuideCameraPushed || !state?.layout || !state.map
            || !viewport?.isValid || !scrollView?.isValid) {
            this.tracePreviewGuide('camera-aborted', { reason: 'state' });
            this.previewGuideCameraPushed = false;
            this.previewGuideCameraHeld = false;
            return;
        }
        const size = viewport.contentSize;
        // 首屏 Widget 还没撑开视口 ⇒ 取景框算不出来，下一帧再试（口径同 `scrollToCell`）。
        if (size.width <= 0 || size.height <= 0) {
            if (retry < 3) this.scheduleOnce(() => this.startPreviewGuideCamera(cellId, retry + 1), 0);
            else {
                this.tracePreviewGuide('camera-aborted', { reason: 'viewport' });
                this.previewGuideCameraPushed = false;
                this.previewGuideCameraHeld = false;
            }
            return;
        }
        const frame = previewGuideFrame(state.layout, state.map.startCellId, cellId, size);
        if (!frame) {
            // 布局里缺这两格（换章中途 / 老夹具）⇒ 退回「滚到 BOSS 格」的老口径，至少别把镜头扔到原点。
            this.scrollToCell(cellId, state.layout);
        } else {
            // 先换倍率（拉高），再按**新倍率**算偏移 —— 顺序反了会用旧倍率算可滚上限，停在半路。
            this.mapView?.setMapZoom(frame.zoom);
            // 里层 `setMapZoom` 已经把内容层摆了一次（钉视口中心）；这一次把它挪到两格中点。
            const offset = territoryMapOffsetForPoint(state.layout, frame, size, {
                // 中点就是**屏幕中心**：不加 `TERRITORY_MAP_VIEW_LIFT`（那是"停在中心偏上"）。
                lift: 0,
                paddingBottom: this.mapView?.contentPaddingBottom,
                paddingTop: this.mapView?.contentPaddingTop,
                zoom: this.mapView?.zoom ?? frame.zoom,
            });
            scrollView.stopAutoScroll();
            scrollView.scrollToOffset(new Vec2(offset.x, offset.y), TERRITORY_MAP_SCROLL_SECONDS, true);
            // BOSS 那一格照样挂上引导抖动（取景框是斜的，得让玩家知道看哪一格）。
            this.applyGuideShakeTarget(cellId);
        }
        this.scheduleOnce(() => {
            if (this.previewGuideRequested) {
                this.tracePreviewGuide('request', { dialog: PREVIEW_GUIDE_DIALOG, cell: cellId });
                requestGuideEventStep(PREVIEW_GUIDE_DIALOG);
            } else {
                this.tracePreviewGuide('request-skipped', { dialog: PREVIEW_GUIDE_DIALOG });
            }
        }, TERRITORY_MAP_SCROLL_SECONDS + 0.05);
    }

    /**
     * 这一拍是否「正等着播关卡预告」——引导层据此**先别画主链那一步**。
     *
     * 🔴 为什么不能只看 `previewGuideCameraPushed`：`TerritoryViewEvent.Presented` 是
     * `renderMap` **之前**发的（首屏就绪那一句），而 `armPreviewGuide` 在 `renderMap` **之后**
     * （它要拿这一帧的 `previewCells` 才算得出取景）。所以「进领地首帧那次重画」发生时，
     * 推镜标记还是 false —— 只看它就把这一拍漏掉了，卡牌升级的台词照旧先闪一下。
     * 这里补一段**业务事实预判**：目标关（1-5）已被提前披露、这句旁支没播过、本次还没请求过。
     *
     * 三条「不该压」的早退，缺一条都会把主链步永久压住：
     * · 已经上屏（`previewGuideStepShown`）⇒ 演出正常进行中，旁支自己会画；
     * · 本会话已经请求过（`previewGuideRequested`）却没上屏 ⇒ 那次没播成（被 `playedEventSteps`
     *   挡回 / 取景算不出来），此刻再压就没人来解，主链得照常画；
     * · 这一格已经认过（`previewGuideAnchor`）⇒ 同一次进页面不会重复播。
     */
    isPreviewGuidePending(): boolean {
        if (this.previewGuideStepShown) return false;
        if (this.previewGuideCameraPushed) return true;
        if (this.previewGuideRequested) return false;
        const state = this.state;
        const previewCells = state?.previewCells;
        if (!state?.map || !previewCells || previewCells.length === 0) return false;
        const anchor = previewGuideAnchorCell(
            previewCells, state.stageByCell, PREVIEW_GUIDE_LEVEL_ID, state.map.sites,
        );
        if (!(anchor > 0) || anchor === this.previewGuideAnchor) return false;
        return !isGuideEventStepPlayed(PREVIEW_GUIDE_DIALOG);
    }

    /**
     * 旁支演出要上屏了 ⇒ 这一段镜头归演出所有（`GuideComposition` 在 `enterEvent` 成功后调）。
     *
     * 和 {@link restorePreviewGuideCamera} 成对：那条负责「还镜头 + 回位」，这条负责「占镜头」。
     * 只占不推 —— 推镜仍然只在 `armPreviewGuide` 里做，别的旁支（救援 `D19`）没有推镜动作，
     * 这里只是保证它说话的时候镜头不会被「挪到下一格」拽走。
     */
    holdPreviewGuideCamera(): void {
        this.previewGuideCameraHeld = true;
        this.previewGuideStepShown = true;
    }

    /**
     * 关卡预告演出结束：**推近**回设计倍率，把镜头送回**默认相机格居中**
     * （`GuideComposition` 在旁支步播完时调；默认相机见 `territoryDefaultCameraCell`）。
     *
     * 只对「真的拉过镜头」的那次演出生效（{@link previewGuideCameraPushed} 为假就是空操作）——
     * 重进领地 / 换章那一拍本来就没动镜头，这里也不该把镜头从玩家当前格拽走。
     *
     * 🔴 回位是「默认相机格居中 + 推近」，不是演出前的旧偏移（记旧偏移等于把玩家点开预告前
     * 恰好停的位置原样还回去）。2026-12-17 起默认相机格由 `territoryDefaultCameraCell` 定：
     * 本章最新已解锁未通过关卡，没有则最近已通过关卡。
     *
     * 走 `territoryMapOffsetForCell` 现算 + `scrollToOffset` 而不是 `scrollToCell`：
     * 算法必须与「居中」同源（缺 `padding*` / `zoom` 会停在半路），但不能顺手给这一格
     * 挂上引导抖动 —— 默认相机格不是这一步的引导目标。
     */
    restorePreviewGuideCamera(): void {
        // 镜头还给常规路径（排队中的「下一格」与回城落点从这一帧起可以生效）。
        // 必须排在下面那个早退**之前**：请求被 `playedEventSteps` 挡回来时这里也会被调到，
        // 而那时 `previewGuideCameraPushed` 可能已经被 `startPreviewGuideCamera` 撤掉了。
        this.previewGuideCameraHeld = false;
        this.previewGuideStepShown = false;
        if (!this.previewGuideCameraPushed) return;
        this.previewGuideCameraPushed = false;
        const state = this.state;
        const viewport = this.viewportTransform;
        const scrollView = this.mapScrollView;
        if (!state?.map || !viewport?.isValid || !scrollView?.isValid) return;
        const size = viewport.contentSize;
        // 首屏 Widget 还没撑开视口 ⇒ 算不出可滚上限，这一拍不动镜头（比滚到原点好）。
        if (size.width <= 0 || size.height <= 0) return;
        // 推近：预告是拉高的取景，回来必须复位，否则整张图一直停在远景。
        // 复位要排在算偏移**之前** —— 偏移里的可滚上限按倍率算。
        this.mapView?.setMapZoom(TERRITORY_MAP_ZOOM_DEFAULT);
        const cellId = territoryDefaultCameraCell(
            state.map.sites, state.stageByCell, state.progress, state.map.startCellId);
        const offset = territoryMapOffsetForCell(state.layout, cellId, size, {
            paddingBottom: this.mapView?.contentPaddingBottom,
            paddingTop: this.mapView?.contentPaddingTop,
            zoom: this.mapView?.zoom,
        });
        scrollView.stopAutoScroll();
        scrollView.scrollToOffset(new Vec2(offset.x, offset.y), TERRITORY_MAP_SCROLL_SECONDS, true);
    }

    /**
     * 这一格是否**整个**落在视口里（`getGuideFocusNode` 与 `ensureGuideFocusVisible` 共用一份口径）。
     *
     * 边界按「半个格面」收：贴边的那半格光圈会被裁掉，看起来像没对准。
     * `node` 允许由调用方传入（那里刚查过一次），省掉一次 `getGuideCellNode`。
     */
    private isGuideCellVisible(cellId: number, node?: Node | null): boolean {
        const view = this.mapView;
        const viewport = this.viewportTransform;
        if (!view || !viewport?.isValid) return false;
        const target = node !== undefined ? node : view.getGuideCellNode(cellId);
        if (!target || !target.activeInHierarchy) return false;
        const local = new Vec3();
        viewport.convertToNodeSpaceAR(target.worldPosition, local);
        return Math.abs(local.x) <= viewport.width / 2 - HEX_GRID_FACE_WIDTH / 2
            && Math.abs(local.y) <= viewport.height / 2 - HEX_GRID_FACE_HEIGHT / 2;
    }

    /**
     * 引导焦点在屏幕外 ⇒ 把镜头挪过去。
     *
     * 「首次看到 1-5 的地块虚影」那一步（`guideStep 4-7`）只播一句对话、不要求点格子，
     * 但玩家得**看得见**那一格，台词才落得上。而引导自己不会滚地图：`getGuideFocusNode`
     * 只挑「当前可见」的格，看不见就返回 null ⇒ 光圈解析不出来，只剩一句没头没尾的话。
     *
     * 已经在视野内就不动 —— 玩家自己拖走镜头后，不该被这一步每帧拽回来。
     */
    ensureGuideFocusVisible(focusNode: string): void {
        const state = this.state;
        if (!state?.map || !state.layout) return;
        const candidates = guideMapFocusCells(focusNode, state);
        if (candidates.length === 0) return;
        for (const cellId of candidates) {
            if (this.isGuideCellVisible(cellId)) return;
        }
        this.scrollToCell(candidates[0], state.layout);
    }

    /**
     * 焦点要一起圈进来的附加节点（挂在 `StationBadgeLayer`，与地块不是父子关系）：
     * 关卡格子的编号气泡、救援宝箱的「救救我！」/「解锁条件」气泡。
     * 必须在 getGuideFocusNode 之后调（那时才定下 guideFocusCell）。
     */
    getGuideFocusExtraNodes(focusNode: string): readonly Node[] {
        const levelFocus = /^Map\/Level_\d+$/.test(focusNode);
        if (!levelFocus && focusNode !== 'Map/Chest_Rescue') return EMPTY_GUIDE_EXTRA;
        const cellId = this.guideFocusCell;
        if (cellId === null) return EMPTY_GUIDE_EXTRA;
        // 6-1 救援宝箱：气泡一并进光圈包围盒（2026-12-18 用户截图：橙色六边形描边横穿「救救我！」）。
        // 走 `getGuideBubbleNodes` 一次收齐（含前置未通关回退到关卡格时的「1-1」编号气泡）。
        if (focusNode === 'Map/Chest_Rescue') {
            const bubbles = this.mapView?.getGuideBubbleNodes(cellId) ?? EMPTY_GUIDE_EXTRA;
            return bubbles.length > 0 ? bubbles : EMPTY_GUIDE_EXTRA;
        }
        const bubble = this.mapView?.getLevelBubbleNode(cellId) ?? null;
        return bubble ? [bubble] : EMPTY_GUIDE_EXTRA;
    }

    private presentRewards(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId?: number | null,
        presentation?: ITerritoryRewardPresentation,
    ): void {
        // 奖励到了 ⇒ 兜底计时器收掉：后面每个分支自己负责把「演出窗口」关干净。
        this.cancelChestPresentationWatchdog();
        // 上一批喷射演出的收窗计时也一并作废：它会比这一批早到点，提前把窗口关掉。
        this.cancelGainPresentationTimer();
        if (!rewards.length) {
            this.endChestPresentation();
            return;
        }
        // 任何来源的领奖都查一次「本次新达成可升级」的英雄。徽标是纯表现且挂在底栏（比覆盖层更外层），
        // 放在所有分流之前 ⇒ 随机格 / 固定格 / 银币宝箱 / 挂机弹窗四条路都覆盖，也不会被开箱表演盖住。
        void this.playHeroBadges(rewards);
        const cellId = originCellId ?? null;
        // 挂机征收（`{ popup: true }`）：服务端发什么就弹什么 —— 产出常常只有银币 / 体力，
        // 走默认分流会被剥去飘字、一个弹窗都不出。
        if (presentation?.popup === true) {
            // 窗口要**先开、且不能在这里关**：`FW.ShowReward` 到弹窗 `enabled` 之间隔着
            //    几帧 prefab 加载，这期间若把窗口关掉，引导层会立刻拿回 2-3 的
            //    `Dim` + 铺满屏 `Blocker` —— 奖励弹窗随后在它**下面**弹出来，收下按钮
            //    永远点不动。
            //    收尾交给 `ShowRewardPage` 的生命周期：它 `enabled` 时接管窗口，
            //    关掉后组合层才把引导层放回来。弹窗没起来时由兜底计时器收窗。
            this.openChestPresentation();
            FW.ShowReward(rewards.map((reward) => ({
                resId: reward.resId,
                number: reward.amount,
            })) as unknown as CmdGoods[], presentation.chest === false ? { soundKey: GAME_AUDIO.randomTile } : undefined);
            return;
        }
        // 随机资源格：**不播开箱、也不弹奖励窗**，直接在格子上喷资源。
        // 由 Controller 指定（`{ chest: false }`），页面不自己判格子类型 —— 那是玩法口径。
        //
        // 窗口要**盖住整段喷射动画**：7-1 翻地之后紧跟着
        //    就是 8-1（整条引导的最后一步），喷发 / 飘字 / 英雄飞还在天上飞时若按老口径立刻
        //    收窗，引导层一醒，8-1 的光圈和台词就整个压在粒子上。收窗时刻由 `playCellGains`
        //    按「这一批到底演了多久」算出来（`holdGainPresentation`），不再固定在这里关。
        if (presentation?.chest === false) {
            this.openChestPresentation();
            void this.playCellGains(rewards, cellId)
                .catch((error) => {
                    console.warn('[MainTerritoryMap] 随机格喷射演出异常，直接收窗', error);
                    return 0;
                })
                .then((holdMs) => this.holdGainPresentation(holdMs));
            return;
        }
        // 银币宝箱（coinBox）用独立打开动画，不复用 chest_seq；奖励当场结算、绝不挂动画回调；
        // 这次没有飞出图标带 +N，suppressGain = false 让银币照常飘字。
        const tier = cellId !== null && cellId >= 0 ? territoryChestTierOfRewards(rewards) : null;
        if (tier) {
            const key = tier === TERRITORY_CHEST_TIER.Weak ? GAME_AUDIO.largeFixedTile : GAME_AUDIO.smallFixedTile;
            void AudioMgr.instance.playSound(key, this.controllerResources.scope);
        }
        if (presentation?.silverChest === true) {
            if (cellId !== null && cellId >= 0) this.mapView.playSilverChestOpen(cellId);
            this.settleRewards(rewards, cellId);
            this.endChestPresentation();
            return;
        }
        if (!tier) {
            this.settleRewards(rewards, cellId);
            this.endChestPresentation();
            return;
        }
        // 领地宝箱 ⇒ ① 地图上的**开箱粒子动画**（`chest_seq_*` 三档）
        //           ② 交组合层：橙卡英雄页（卡牌 id 升序）→ ③ 统一「获得奖励」弹窗。
        // 窗口**不在这里关**：动画、英雄页、奖励窗都还在里面，收尾在链路的终点。
        // 巡逻宝箱（`monsterBoxSettle`）走**同一条链路**，只是多叠一条结算读条 ——
        // 「动画和固定格奖励一致」指的就是同一个 `presentChestRewards`。
        this.presentChestRewards(rewards, cellId, tier, presentation?.monsterBoxSettle,
            presentation?.shards === true);
    }

    /**
     * 「翻出来的宝箱被点开」立刻关引导遮罩：不能等奖励到账（passCell 是异步回包），
     * 否则遮罩与动画不同步。只认「已翻出、还没领」那一下，翻地不关。
     */
    private readonly onChestTapIntent = (event: { readonly intent?: TerritoryIntentEvent }): void => {
        const intent = event?.intent;
        // 随机格是「喷资源」那一路（不播开箱动画），不归这里管。
        if (!intent || intent.kind !== TerritoryIntent.SiteTap) return;
        const state = this.state;
        const progress = state?.progress;
        if (!state || !progress) return;
        // 必须限定在**宝箱**上：关卡格 / 已通关资源格也都是「已解锁未拥有」，
        //    放过去就会在点它们时把引导层藏起来等一次永远不会来的开箱（5-1 点关卡格踩过）。
        if (!isTerritoryChestActionable(state, intent.cellId)) return;
        // 只要第二步（宝箱已翻出来、这一次是点开领奖）：第一步翻地不播奖励动画。
        if (!progress.isCellUnlocked(intent.cellId) || progress.isOwned(intent.cellId)) return;
        this.openChestPresentation();
    };

    private openChestPresentation(): void {
        this.cancelChestPresentationWatchdog();
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: true });
        // 兜底：写请求失败 / 回包丢失时（`presentRewards` 根本不会被调用），引导层不能一直藏着。
        // 这里**不判 `isValid`**：页面先被销毁时窗口同样没人关，这一发是唯一能把引导层放回来的。
        this.chestPresentationWatchdog = setTimeout(() => {
            this.chestPresentationWatchdog = null;
            console.warn('[MainTerritoryMap] 开箱演出窗口超时（未收到奖励回包），交还引导层');
            EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
        }, CHEST_PRESENTATION_WATCHDOG_MS);
    }

    private cancelChestPresentationWatchdog(): void {
        if (this.chestPresentationWatchdog === null) return;
        clearTimeout(this.chestPresentationWatchdog);
        this.chestPresentationWatchdog = null;
    }

    /**
     * 喷射演出播完之后收窗：`holdMs` 到点才发 `{ playing: false }`。
     *
     * `holdMs <= 0` = 这一批**什么都没演**（格子不在视口 / 没有可喷的资源 / 页面已回收）⇒
     * 立刻收，别让引导层白等。页面已经销毁时同样直接收：这一发是唯一能把引导层放回来的。
     */
    private holdGainPresentation(holdMs: number): void {
        this.cancelGainPresentationTimer();
        if (!this.isValid || !(holdMs > 0)) {
            this.endChestPresentation();
            return;
        }
        this.gainPresentationTimer = setTimeout(() => {
            this.gainPresentationTimer = null;
            this.endChestPresentation();
        }, holdMs + GAIN_PRESENTATION_SETTLE_MS);
    }

    private cancelGainPresentationTimer(): void {
        if (this.gainPresentationTimer === null) return;
        clearTimeout(this.gainPresentationTimer);
        this.gainPresentationTimer = null;
    }

    /** 关掉演出窗口（重复调用无害：引导层按值去重）。 */
    private endChestPresentation(): void {
        this.cancelChestPresentationWatchdog();
        // 喷射演出的收窗计时同样作废：这一发已经关了，它再到点只会把**下一段**演出关掉。
        this.cancelGainPresentationTimer();
        // 缓冲拍还没到就收窗（换章 / 页面销毁 / 别的分支抢先关）⇒ 别再补发交棒事件。
        if (this.chestHandOffTimer !== null) {
            clearTimeout(this.chestHandOffTimer);
            this.chestHandOffTimer = null;
        }
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
    }

    /**
     * 「本次领奖让英雄碎片 / 经验满」⇒ 在英雄按钮上逐个播进度长满徽标：纯表现，拿不到数据就安静跳过。
     * 两处 await 后都要判 isValid（读表与加载碎片图期间可能换章 / 切 tab）。
     */
    private async playHeroBadges(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
    ): Promise<void> {
        const source = this.heroProgressSource;
        if (!source) return;
        const deltas: ITerritoryRewardDelta[] = rewards.map((reward) => ({
            resId: Number(reward?.resId),
            amount: Number(reward?.amount),
        }));
        const items = await source.newlyReady(deltas);
        if (!this.isValid || !items.length) return;
        // 碎片图走页面现成的「奖励图标解析」真源（roleProperty + item 两张表 + 分包路由），
        // 不另建一套加载器。缺图 = 空卡面，卡框与进度照常显示。
        // 卡框（`image/frame/common_img_pzk_0N`）按品级挑，同一档只加载一次（缓存表）。
        await Promise.all(items.map((item) => item.iconResId > 0
            ? this.ensureRewardIcon(item.iconResId)
            : Promise.resolve()));
        await Promise.all(items.map((item) => this.ensureHeroBadgeCard(item.rarity)));
        if (!this.isValid) return;
        const frames: HeroFragmentBadgeFrames = new Map(
            items.map((item) => [
                item.cardId,
                {
                    icon: item.iconResId > 0 ? this.rewardIcons.get(item.iconResId) ?? null : null,
                    card: this.heroBadgeCardFrames.get(territoryHeroBadgeFrameName(item.rarity)) ?? null,
                },
            ]),
        );
        const badge = await this.ensureHeroBadge();
        if (!this.isValid) return;
        badge?.enqueue(items, frames);
    }

    /**
     * 备一张品级卡框（`image/frame/common_img_pzk_0N`）。同一档只加载一次，缺图按 `null` 记住，
     * 下一场不再重试 —— 卡框是纯表现，读不到就退回 prefab 的默认绿框。
     */
    private async ensureHeroBadgeCard(rarity: number | undefined): Promise<void> {
        const name = territoryHeroBadgeFrameName(rarity);
        if (this.heroBadgeCardFrames.has(name)) return;
        // 先占位，避免同一批里多张同品级的卡并发重复加载。
        this.heroBadgeCardFrames.set(name, null);
        let frame: SpriteFrame | null = null;
        try {
            frame = await this.assets.load(spriteFramePath(FRAME_ART_ROOT, name), SpriteFrame);
        } catch {
            frame = null;
        }
        if (!frame) {
            console.warn(`[MainTerritoryMap] 品级卡框缺失：${FRAME_ART_ROOT}/${name}`);
            return;
        }
        if (!this.isValid) return;
        this.heroBadgeCardFrames.set(name, frame);
    }

    /** 惰性建徽标：挂在 `BottomNav` 上，摆在英雄按钮图标正上方。 */
    private async ensureHeroBadge(): Promise<HeroFragmentBadge | null> {
        if (this.heroBadge) return this.heroBadge;
        const refs = this.hostHudRefs;
        const navBar = refs?.bottomNav;
        const button = refs?.heroTab;
        if (!navBar?.isValid || !button?.isValid) return null;
        const prefab = await this.assets.load(HERO_FRAGMENT_BADGE_PREFAB, Prefab).catch(() => null);
        if (!prefab || !this.isValid) return null;
        this.heroBadge = new HeroFragmentBadge(navBar, button, prefab);
        return this.heroBadge;
    }

    /** 飞舞奖励图标的顶层根节点（宿主页注入；建节点 / 排兄弟序在 TerritoryMapView）。 */
    private rewardFxRoot(): Node | null {
        const root = this.hostHudRefs?.rewardFxRoot;
        return root?.isValid ? root : null;
    }

    /**
     * 随机资源格「解锁即发奖」：整批奖励就地喷发 + 飘字，一条都不进奖励弹窗。
     * 不能复用 settleRewards：它按钱包 / 道具分流，随机格发的多是道具，会变成奖励弹窗盖住地图。
     * 图标必须在喷之前现取（预载只有银币 / 体力），否则是有数字没图标的空粒子。
     * 读数合成一条（统一图标 + 数量之和），喷发粒子仍按各奖励自己的图。
     * @returns 这一批还要演多久（毫秒），0 = 什么都没演
     */
    private async playCellGains(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId: number | null,
    ): Promise<number> {
        const cellId = originCellId;
        // 没有来源格（不该发生在随机格这条路上）⇒ 无处喷，也不能退回弹窗把玩家挡一次。
        if (cellId === null || cellId < 0) return 0;
        const [entries, readoutFrame] = await Promise.all([
            this.collectRewardIcons(rewards),
            this.ensureRandomGainReadoutIcon(),
        ]);
        if (!this.isValid) return 0;
        const gains = entries
            .filter((entry) => Number.isFinite(entry.resId) && entry.resId > 0 && entry.amount > 0)
            .map((entry) => ({ resId: entry.resId, amount: entry.amount }));
        if (!gains.length) return 0;
        // 喷发粒子按**归一后**的图（`entries.frame`）—— 别回来读 `rewardIcons`，那是具体图的缓存。
        const frameByResId = new Map(entries.map((entry) => [entry.resId, entry.frame]));
        for (const gain of gains) {
            this.mapView.setGainIcon(gain.resId, frameByResId.get(gain.resId) ?? null);
        }
        // 读数合成一条：图标统一、数字求和；喷发粒子仍按 gains 各用各的图。
        const amount = gains.reduce((sum, gain) => sum + gain.amount, 0);
        // 起播失败（格子挪出视口 / 覆盖层没建）⇒ 整段什么都没演，窗口立刻还回去。
        const played = this.mapView.playResourceGain(cellId, gains, { frame: readoutFrame, amount });
        if (!played) return 0;
        void AudioMgr.instance.playSound(GAME_AUDIO.randomTile, this.controllerResources.scope);
        // 喷发与读数**同时起播**，各自跑到自己的时长，取长的那个。
        let seconds = Math.max(
            territoryBurstTotalSeconds(territoryBurstCountForTotal(amount)),
            TERRITORY_GAIN_SECONDS,
        );

        // ②碎片 / 种族经验**再补一段**飞向底部「英雄」按钮的动画。
        //    只挑非钱包类：银币 / 体力归顶部资源栏，不能在这里重复飞一遍。
        //    拿不到按钮 / 目标坐标 ⇒ 视图整段跳过，喷发、读数、发奖一个都不少（纯表现）。
        const heroEntries = entries.filter((entry) => isTerritoryHeroRewardResId(entry.resId));
        if (heroEntries.length) {
            // 飞行的图标必须画在**所有 UI 之上**（聊天框 / 快速寻敌 / 底栏）。
            //    页面内 `TerritoryOverlay` 只在 `Content / ArenaRoot` 里靠上，跨到底栏就输了；
            //    先把 `MainRoot` 交给视图建顶层宿主，再登记终点（否则坐标还是旧宿主的）。
            this.mapView.mountRewardFxLayer(this.rewardFxRoot());
            const heroButton = this.hostHudRefs?.heroTab ?? null;
            this.mapView.setHeroRewardTargetWorld(this.heroTabWorldPositionOf(heroButton));
            this.mapView.setHeroRewardLandedHandler(() => {
                if (heroButton?.isValid) heroButton.playHitFeedback();
            });
            const flying = this.mapView.playHeroRewardFlight(cellId, heroEntries);
            // 只有真的飞了才按时长等：拿不到按钮时这一段根本没演，等它就是白等。
            if (flying) seconds = Math.max(seconds, territoryHeroFlightTotalSeconds(
                territoryHeroFlightCountOf(heroEntries.length)));
        }
        return Math.round(seconds * 1000);
    }

    /**
     * 随机格读数统一图标（种族经验球_随机）：只加载一次，失败记 null。
     * 图在 main-pages 分包，按 bundleForPath 自动选包；取不到读数退化成只有数字，不阻断发奖。
     */
    private ensureRandomGainReadoutIcon(): Promise<SpriteFrame | null> {
        if (!this.readoutIconPending) {
            const path = spriteFramePathOf(TERRITORY_RANDOM_GAIN_READOUT_ART);
            this.readoutIconPending = this.assets.load(path, SpriteFrame).catch(() => {
                console.warn('[MainTerritoryMap] 随机格读数图标加载失败：' + path
                    + ' —— 读数会只剩数字（喷发粒子不受影响）；'
                    + '请确认「种族经验球_随机」已导入 main-pages 的 icons/item/');
                return null;
            });
        }
        return this.readoutIconPending;
    }

    private presentChestRewards(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        cellId: number,
        tier: TERRITORY_CHEST_TIER,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
        /** `true` = 站模型格：没有宝箱可开 ⇒ 跳过开箱表演，只飞卡牌碎片（第 199 批）。 */
        shardsOnly = false,
    ): void {
        if (!rewards.length) return;
        // 加载图标前先打开演出窗口，避免引导台词抢播。
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: true });
        void this.runChestOpening(rewards, cellId, tier, readout, shardsOnly);
    }

    /** 播完开箱再交接奖励，无法起播时直接交接。 */
    private async runChestOpening(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        cellId: number,
        tier: TERRITORY_CHEST_TIER,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
        shardsOnly = false,
    ): Promise<void> {
        const chapterId = this.lastRenderedChapter;
        const goods = rewards.map((reward) => ({ resId: Number(reward.resId), number: Number(reward.amount) || 0 }));
        const publishRewards = (): void => {
            EventMgr.instance.emit(TerritoryUiEvent.ChestRewardsReady, { rewards: goods });
        };
        const handOff = (): void => {
            if (!this.isValid) {
                EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
                return;
            }
            // 救援宝箱：箱盖已经开了 ⇒ 主角从箱子里跳出来（0.46s 弹出），播完接 D15。
            // 放在交棒这一拍而不是起播：开箱表演期间主角会被盖层与推镜吞掉（看不见等于没演）。
            if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
            // 给开箱最后一帧留出缓冲，再切到奖励弹窗。
            this.chestHandOffTimer = setTimeout(() => {
                this.chestHandOffTimer = null;
                if (!this.isValid) {
                    EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
                    return;
                }
                publishRewards();
            }, CHEST_HANDOFF_SETTLE_MS);
        };
        // 图标缺失时照常播放并交接奖励。
        let entries: ITerritoryChestIconEntry[] = [];
        try {
            entries = await this.collectRewardIcons(rewards);
        } catch (error) {
            console.warn('[MainTerritoryMap] 开箱奖励图标加载异常，按无图继续', error);
        }
        if (!this.isValid) {
            EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
            return;
        }
        // 「改道飞向底栏卡牌」的那几枚（非钱包类）先算出来：开箱表演用到它，
        // 表演让路时也要它 —— 用户 2026-12-11：「3001 / 3002 激活也要看到卡牌碎片的粒子动画」。
        const heroEntries = entries.filter((entry) => isTerritoryHeroRewardResId(entry.resId));
        // `shardsOnly`（第 199 批）：站模型格没有宝箱可开 —— 不演 `chest_seq_*`，只飞碎片。
        if (shardsOnly || chapterId !== this.lastRenderedChapter || this.mapView.isChestPlaying) {
            // 表演让路（站模型格 / 换章 / 已经在演）：奖励照发，但「跳出箱 + 感谢台词」不能跟着丢。
            if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
            // 开箱没演 ≠ 碎片不该飞：这一批里要飞底栏卡牌的图标单独补一段（纯表现）。
            this.flyHeroRewardsWithoutChest(cellId, heroEntries);
            publishRewards();
            return;
        }
        // 先挂宿主，再把卡牌按钮落点换算到该层坐标。
        this.prepareHeroRewardFlight();
        // 巡逻宝箱回图结算：等地图安顿好再起播（点开宝箱那一路不需要，见常量注释）。
        const started = readout
            ? await this.playSettleChestOpen(cellId, tier, entries, heroEntries, handOff, readout)
            : this.mapView.playChestOpen(cellId, tier, entries, heroEntries, handOff, readout);
        if (started) return;
        // 起播失败 ⇒ 只让开箱让路，救援与碎片飞行照旧。
        if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
        this.flyHeroRewardsWithoutChest(cellId, heroEntries);
        publishRewards();
    }

    /** 挂顶层奖励宿主 + 把底栏卡牌按钮的落点换算进该层（开箱与「无开箱飞行」共用）。 */
    private prepareHeroRewardFlight(): void {
        this.mapView.mountRewardFxLayer(this.rewardFxRoot());
        const heroButton = this.hostHudRefs?.heroTab ?? null;
        this.mapView.setHeroRewardTargetWorld(this.heroTabWorldPositionOf(heroButton));
        this.mapView.setHeroRewardLandedHandler(() => {
            if (heroButton?.isValid) heroButton.playHitFeedback();
        });
    }

    /**
     * 开箱表演没有起播（换章 / 已在演 / 格心算不出）时，单独把这一批「卡牌碎片」飞出去。
     *
     * 与随机格 {@link playCellGains} 里那一段同一套链路（`playHeroRewardFlight`），
     * 只是没有格心喷发可搭。拿不到落点 ⇒ 整段跳过，奖励照发（纯表现，不许吞）。
     */
    private flyHeroRewardsWithoutChest(cellId: number, heroEntries: readonly ITerritoryChestIconEntry[]): void {
        if (!heroEntries.length) return;
        this.prepareHeroRewardFlight();
        this.mapView.playHeroRewardFlight(cellId, heroEntries);
    }

    /**
     * 这一格「开箱之后」那句台词组（`monsterBoxRescue.afterDialogId`）；空串 = 不是救援格 / 没配。
     *
     * 真源只有救援表：第 1 章只有 `cellId 267` 那一行（怪物宝箱1-1 的承载格），
     * 同组另外四格拿到的永远是空串，所以「跳出箱 + 感谢台词」天然只发生在第一个宝箱上。
     */
    private rescueAfterDialogOf(cellId: number): string {
        const rule = this.state?.chestRescueRules?.get(Number(cellId)) ?? null;
        return rule?.afterDialogId ?? '';
    }

    /** 主角跳出箱之后播那一句（旁支引导步，播过就不再播，判据在 `GuideProgress.playedEvents`）。 */
    private playRescueAfterDialog(cellId: number): void {
        const dialogId = this.rescueAfterDialogOf(cellId);
        if (!dialogId) return;
        requestGuideEventStep(dialogId);
    }

    /**
     * 巡逻宝箱「回图结算」的起播：格心这一帧还没算出来就等一拍重试。
     *
     * 与点开宝箱同一条 `playChestOpen`，只多了「地图还在入场」这一种失败原因的重试；
     * 重试用尽仍起播不了 ⇒ 返回 `false`，调用方立刻发奖（表现失败不能吞奖励）。
     */
    private async playSettleChestOpen(
        cellId: number,
        tier: TERRITORY_CHEST_TIER,
        entries: readonly ITerritoryChestIconEntry[],
        heroEntries: readonly ITerritoryChestIconEntry[],
        handOff: () => void,
        readout: ITerritoryMonsterBoxSettleReadout,
    ): Promise<boolean> {
        for (let attempt = 0; attempt < CHEST_SETTLE_PLAY_ATTEMPTS; attempt++) {
            if (this.mapView.playChestOpen(cellId, tier, entries, heroEntries, handOff, readout)) return true;
            if (attempt === CHEST_SETTLE_PLAY_ATTEMPTS - 1) return false;
            await new Promise<void>((resolve) => { setTimeout(resolve, CHEST_SETTLE_PLAY_RETRY_MS); });
            if (!this.isValid) return false;
        }
        return false;
    }

    /** 英雄按钮图标中心的世界坐标，供飞入奖励定位终点。 */
    private heroTabWorldPositionOf(button: TabButton | null): Vec3 | null {
        const transform = button?.isValid ? button.iconTransform : null;
        if (!transform?.isValid) return null;
        return transform.convertToWorldSpaceAR(new Vec3(0, 0, 0), new Vec3());
    }

    /**
     * 奖励 → 图标（**游戏内**的资源图标，不另画一套）。
     *
     * 解析口径与全工程一致：`ResTypes.resBarCellOfRefId` **先 `roleProperty`、再 `item`**，
     * 拼路径交给 `ResTypes.resBarIconSpritePath`（两支拼法不同，见那里的表）。
     * 结果按 `resId` 缓存 —— 同一批奖励里同种资源只查一次表、只加载一次图。
     */
    /**
     * 奖励 → **动画**图标（喷发粒子 / 飞出图标 / 开箱喷泉共用这一份）。
     *
     * 随机格（{@link playCellGains}）与固定格宝箱（{@link runChestOpening}）都走这里，
     * 所以「随机格散落一堆具体碎片 + 具体种族经验、固定格又是另一种图」这种不一致
     * 只可能从这一处漏进来 —— 口径见 {@link ensureFxIcon}。
     */
    private async collectRewardIcons(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
    ): Promise<ITerritoryChestIconEntry[]> {
        const unique: number[] = [];
        for (const reward of rewards) {
            const resId = Number(reward?.resId);
            if (!Number.isFinite(resId) || resId <= 0) continue;
            if (!unique.includes(resId)) unique.push(resId);
        }
        await Promise.all(unique.map((resId) => this.ensureFxIcon(resId)));
        return rewards.map((reward) => ({
            resId: Number(reward.resId),
            amount: Number(reward.amount) || 0,
            frame: this.fxIcons.get(Number(reward.resId)) ?? null,
        }));
    }

    /**
     * 取一枚**动画**图标（`resId` 立即有值，取图异步）。
     *
     * 口径（`common/RewardFxArt`，2026-12-07 第 125 批需求原话）：
     *  · 任何种族经验 ⇒ `种族经验球_随机`（不再按 花果/蘑菇/盆栽/僵尸 细分）；
     *  · 任何卡牌碎片 ⇒ `卡牌碎片_绿/蓝/紫/金`（按 `item.quality` 取色，不用英雄头像）；
     *  · 其它（银币 / 体力 / 装备碎片 / 钥匙…）⇒ 仍用这个 resId 自己的图。
     *
     * 🔴 归一化只作用于**动画**：{@link ensureRewardIcon} 那份「具体图」保持原样，
     * 碎片满级徽标与奖励弹窗的细分都靠它。两份缓存分开，别互相复用。
     */
    private async ensureFxIcon(resId: number): Promise<void> {
        if (this.fxIcons.has(resId)) return;
        let frame: SpriteFrame | null = null;
        try {
            const fxPath = rewardFxIconPathOf(resId, await this.ensureFxIconQuery());
            if (fxPath) {
                // 🔴 `rewardFxIconPathOf` 给的是**图**路径（`icons/item/xx`），`assets.load` 要的是
                // **帧**路径（`.../spriteFrame`）。少了这一段 ⇒ 加载全失败、粒子一颗不显示，
                // 只在日志里留一行 warn —— 与「归一化没接上」看起来一模一样。
                frame = await this.ensureFxArtFrame(spriteFramePathOf(fxPath));
            } else {
                // 不归一的资源走原口径；这里 `await` 的仍是同一个 `rewardIcons` 缓存，
                // 顺带让「碎片满级徽标 / 弹窗」那一支少读一次表。
                await this.ensureRewardIcon(resId);
                frame = this.rewardIcons.get(resId) ?? null;
            }
        } catch {
            frame = null;
        }
        this.fxIcons.set(resId, frame ?? null);
    }

    /**
     * 动画归一判据（`item` + `cardLevelUp`）：算一次、整场共用。
     * 任一表读不到 ⇒ `null`（归一化退化成「不改」），不抛错、不阻断发奖。
     */
    private ensureFxIconQuery(): Promise<IRewardFxIconQuery | null> {
        if (!this.fxIconQueryPending) {
            this.fxIconQueryPending = Promise.all([
                this.refRows<IItemRefRow>(ITEM_TABLE),
                this.refRows<IFxCardLevelUpRow>(CARD_LEVEL_UP_TABLE),
            ]).then(
                ([itemRows, levelRows]) => rewardFxIconQueryOf(itemRows, levelRows),
                () => null,
            );
        }
        return this.fxIconQueryPending;
    }

    /** 按路径取归一图并缓存 Promise：同一条路径（4 个种族的经验 / 同品阶碎片）只加载一次。 */
    private ensureFxArtFrame(path: string): Promise<SpriteFrame | null> {
        let pending = this.fxArtFrames.get(path);
        if (!pending) {
            pending = this.assets.load(path, SpriteFrame).catch(() => null);
            this.fxArtFrames.set(path, pending);
        }
        return pending;
    }

    /**
     * 取一张资源图标并缓存（失败也缓存 null，避免每批重试）。
     * 必须同时查 roleProperty 与 item 两张表：随机格发的是道具，只传 roleProperty 会让 item 分支成死代码、图标全空。
     * item 图在 main-pages 分包，统一走 resBarIconSpritePath 让 CocosAssetService 按 bundleForPath 路由。
     * 取不到只让那一枚没图，喷发与发奖照旧，不放假图。
     *
     * ⚠️ 这份是「该 resId **自己的**图」（碎片满级徽标要具体头像、奖励弹窗内细分也走这条）；
     * 动画要的颜色口径在 {@link ensureFxIcon}，别把归一化搬到这里。
     */
    private async ensureRewardIcon(resId: number): Promise<void> {
        if (this.rewardIcons.has(resId)) return;
        let frame: SpriteFrame | null = null;
        let path = '';
        try {
            const [propRows, itemRows] = await Promise.all([
                this.refRows<IResPropertyRow>(ROLE_PROPERTY_TABLE),
                this.refRows<IItemRefRow>(ITEM_TABLE),
            ]);
            path = resBarIconSpritePath(resBarCellOfRefId(resId, propRows, itemRows));
            if (path) frame = await this.assets.load(path, SpriteFrame);
        } catch {
            frame = null;
        }
        this.rewardIcons.set(resId, frame ?? null);
        if (!frame && path) {
            console.warn(`[MainTerritoryMap] 奖励图标加载失败（resId ${resId}）：${path}`
                + ' —— 表里登记了但图不在包里，请确认美术已导入并重新构建；缺图不影响发奖与数字飘字');
        } else if (!frame && !path) {
            console.warn(`[MainTerritoryMap] 奖励图标未登记（resId ${resId}）：`
                + `roleProperty / item 两张表都没有它的 icon —— 只能飘数字，请策划补表或补图`);
        }
    }

    /** 取一张配置表并按表名记忆 Promise：并发取图只有第一次真读表，其余搭车；失败记空表不重试。 */
    private refRows<T>(table: string): Promise<readonly T[]> {
        let pending = this.refTableCache.get(table);
        if (!pending) {
            pending = RefUtil.instance.getRefAllAsync(table).then(
                (rows) => (rows ?? []) as readonly unknown[],
                () => [] as readonly unknown[],
            );
            this.refTableCache.set(table, pending);
        }
        return pending as Promise<readonly T[]>;
    }

    /**
     * 结算：钱包类走飘字，其余走 `FW.ShowReward`。
     *
     * 领地宝箱（{@link presentChestRewards}）**不**走这里：它的整批奖励（含货币）由
     *    「宝箱开启」全屏页承载，见那边的说明。
     */
    private settleRewards(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId: number | null,
    ): void {
        const { gains, popup } = splitTerritoryRewards(rewards);
        if (gains.length) {
            const map = this.state?.map ?? null;
            const cellId = originCellId ?? map?.startCellId;
            if (cellId !== undefined && cellId !== null && cellId >= 0) {
                this.mapView.playResourceGain(cellId, gains);
            }
        }
        if (!popup.length) return;
        // FW.ShowReward 签名是服务端 CmdGoods[]，但 ShowRewardPage 内部归一化，
        // {resId:number, number:number} 形状兼容。
        FW.ShowReward(popup.map((reward) => ({
            resId: reward.resId,
            number: reward.amount,
        })) as unknown as CmdGoods[]);
    }

}
