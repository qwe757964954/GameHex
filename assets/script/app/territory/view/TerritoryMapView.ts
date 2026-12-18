import { EventMgr } from '../../../framework/event/EventMgr';
import { TerritoryMonsterPatrolView } from './TerritoryMonsterPatrolView';
import { TerritoryBossGuardView } from './TerritoryBossGuardView';
import { TerritoryChestRescueHeroView } from './TerritoryChestRescueHeroView';
import { TerritoryCharacterEmoteView } from './TerritoryCharacterEmoteView';
import { TerritoryChestRescueBubbleView } from './TerritoryChestRescueBubbleView';
import { TerritoryConditionBubbleView } from './TerritoryConditionBubbleView';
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
import type { ITerritoryChestRescueBubble } from '../model/TerritoryChestRescueBubble';
import { _decorator, Component, game, instantiate, Node, Prefab, Sprite, UIOpacity, UITransform, Vec3, view, type EffectAsset, type SpriteFrame } from 'cc';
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
import { TerritoryChestView, type ITerritoryChestIconEntry } from './TerritoryChestView';
import { TerritoryTapFeedback } from './TerritoryTapFeedback';
import type { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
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
import { TERRITORY_MAP_ZOOM_DEFAULT, territoryMapClampZoom, territoryMapWheelZoom, territoryMapZoomPinnedOffset } from '../model/TerritoryMapZoom';
import { type TerritoryMapConfig, type TerritorySite, isTerritoryChestSite, TERRITORY_SITE_TYPE } from '../model/TerritoryMapConfig';
import {
    TERRITORY_CHEST_HINT_SECONDS,
    territoryChestHintBounceOffset,
    territoryChestHintCell,
    territoryPrerequisiteChestCell,
} from '../model/TerritoryChestHint';
import {
    TERRITORY_LOCK_SHAKE_SECONDS,
    territoryLockShakeScale,
} from '../model/TerritoryLockShake';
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
} from '../model/TerritoryNodeUI';
import {
    stepTerritoryPreviewCinema,
    territoryPreviewCinema,
    type ITerritoryPreviewCinemaState,
} from './TerritoryPreviewCinema';
import { territoryUnlockShortfall } from '../model/TerritoryCostShortfall';
import { territorySeriesBuildingTapLoops } from '../model/TerritorySeriesBuilding';
import { isTerritoryIdleMowerBuilding } from '../model/TerritoryMowerIdle';
import { territoryBuildingLift } from '../model/TerritoryBuildingLift';
import { territoryBuildingHeightFit } from '../model/TerritoryBuildingVariant';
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
    stationRenderOf,
    territoryPatrolChestPreview,
} from './TerritoryStationPresentation';
import { territoryLatestPassedStageLevelId } from '../model/TerritoryLevelBubble';

const { ccclass, property } = _decorator;

export const TERRITORY_START_BUBBLE_TEXT = '章节';

export { TERRITORY_ASYNC_PVP_BUBBLE_TEXT } from '../model/TerritoryLevelBubble';

const TERRITORY_SITE_FRAME: Readonly<Partial<Record<TERRITORY_SITE_TYPE, TerritoryFrameKey>>> = {
    boss: 'frameBoss',
    stage: 'frameStage',
    asyncPvp: 'frameStage',
    patrolChest: 'frameStage',
};

type TerritoryFrameKey = 'frameBoss' | 'frameStage' | 'frameChest';

const TERRITORY_HEX_LOCK_LAYER = 'HexLockLayer';

export const TERRITORY_PAGE_BACKGROUND_NODE = 'PageBackground';

const CHEST_SPAWN_SHAKE_DELAY_SECONDS = 0.22;

const EMPTY_CELL_SET: ReadonlySet<number> = new Set<number>();

interface ITerritoryHexRecolorPending {
    readonly cellId: number;
    readonly node: Node;
    readonly from: SpriteFrame | null;
    readonly to: SpriteFrame | null;
    readonly x: number;
    readonly y: number;
}

export interface ITerritoryMapRenderInput {
    readonly chapterId: number;
    readonly isInitialCellSync?: boolean;
    readonly chapterEntryVisible?: boolean;
    readonly monsterPatrols?: readonly ITerritoryMonsterPatrol[];
    readonly bossGuards?: readonly ITerritoryBossGuard[];
    readonly rescueHeroes?: readonly ITerritoryChestRescueHero[];
    readonly bonusCards?: readonly ITerritoryBonusCard[];
    readonly rescueBubbles?: readonly ITerritoryChestRescueBubble[];
    readonly patrolPassedCells?: ReadonlySet<number>;
    readonly mainRoadCells?: ReadonlySet<number>;
    readonly conditionBubbles?: readonly ITerritoryConditionBubble[];
    readonly bubbleAlternation?: ITerritoryBubbleAlternation;
    readonly stationStates: ReadonlyMap<number, ITerritoryStationState>;
    readonly map: TerritoryMapConfig;
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryMapArt;
    readonly progress: ITerritoryProgressView;
    readonly revealedCells: readonly number[];
    readonly previewCells?: readonly number[];
    readonly siteOpenableCells: readonly number[];
    readonly lockBlockedCells: readonly number[];
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    readonly randomResourceOpenableCells: readonly number[];
    readonly pendingRandomResourceCells: readonly number[];
    readonly pendingFixedResourceCells: readonly number[];
    readonly victoryClaimCells: readonly number[];
    readonly wallet: Readonly<TerritoryWallet>;
    readonly chapterCleared: boolean;
    readonly chapterClearPending: boolean;
    readonly playerPortrait?: SpriteFrame | null;
    readonly playerLevel?: number;
}

export interface ITerritoryGainReadout {
    readonly frame: SpriteFrame | null;
    readonly amount: number;
}

@ccclass('TerritoryMapView')
export class TerritoryMapView extends Component {
    private monsterPatrolView: TerritoryMonsterPatrolView | null = null;
    private bossGuardView: TerritoryBossGuardView | null = null;
    private rescueHeroView: TerritoryChestRescueHeroView | null = null;
    private bonusCardView: TerritoryChestRescueHeroView | null = null;
    private characterEmoteView: TerritoryCharacterEmoteView | null = null;
    private readonly rescueHeroPops = new Set<number>();
    private rescueHeroPopSettled: ((cellId: number) => void) | null = null;
    private rescueBubbleView: TerritoryChestRescueBubbleView | null = null;
    private conditionBubbleView: TerritoryConditionBubbleView | null = null;
    private bubbleClock = 0;
    private bubbleAlternation: ITerritoryBubbleAlternation = TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
    private bubbleAlternates = false;
    private readonly unlockedFlightCells: number[] = [];
    private unlockedFlightAt = 0;
    private lastConditionOpened = -1;
    @property({ type: Sprite, group: '节点引用', tooltip: 'MapLayer/MapBackground：随地图一起滑动的底图（须是 MapLayer 第一个子节点）' })
    mapBackground: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'PageBackground：页面级地形底图容器（MainTerritoryMap 首子节点）' })
    pageBackgroundNode: Node = null;

    @property({ type: Node, group: '节点引用', tooltip: 'PageBackground/PageBackgroundTileTemplate：底图铺贴块模板（默认隐藏）' })
    pageBackgroundTileTemplate: Node = null;

    private readonly pageBackgroundSprites: Array<{ sprite: Sprite; transform: UITransform | null }> = [];
    private pageBackgroundKey = '';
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

    @property({ type: Node, group: '节点引用', tooltip: 'MapLayer/GainLayer：资源飘字容器（MapLayer 最后一个子节点）' })
    gainLayer: Node = null;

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
    private readonly hexLocks = new Map<number, Sprite>();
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
    private readonly stationViews = new Map<number, TerritoryStationView>();
    private startView: TerritoryStationView | null = null;
    private gridLayout: ITerritoryMapLayout | null = null;
    private stationLayers: ITerritoryStationLayers | null = null;

    private readonly hexFlip = new TerritoryHexFlip();
    private readonly openedRandomCells = new Set<number>();
    private hexFlipBootstrapped = false;

    private readonly hexSpawn = new TerritoryHexSpawn();
    private readonly hexRecolor = new TerritoryHexRecolor();
    private recolorBootstrapped = false;
    @property({ type: Node, group: '节点引用', tooltip: 'TerritoryCloudRoot：云层静态根（MapLayer 下）' })
    cloudRoot: Node = null;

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

    private readonly clouds = new TerritoryCloudView();
    private readonly cloudCells: ITerritoryCloudCell[] = [];
    private readonly cloudIcons = new Map<number, ITerritoryCloudIcon>();
    private cloudCellsKey = '';
    private cloudPreviewCells: ReadonlySet<number> = EMPTY_CELL_SET;
    private cloudPreviewCellsSource: readonly number[] | null = null;
    private readonly revealedSnapshot = new Set<number>();
    private readonly unlockedSnapshot = new Set<number>();
    private spawnBootstrapped = false;

    private readonly pendingBuildingReveal = new Set<number>();
    private readonly pendingBuildingRender = new Map<number, ITerritoryStationRender>();
    private lastRenderInput: ITerritoryMapRenderInput | null = null;
    private chestHint: { cellId: number; elapsed: number } | null = null;

    private guideShakeCellId: number | null = null;
    private guideShakeMode: TERRITORY_GUIDE_SHAKE_MODE | null = null;
    private guideShakeClock = 0;

    private noticeShake: { cellId: number; elapsed: number } | null = null;

    private cachedMapSites: readonly TerritorySite[] | null = null;
    private readonly cachedSiteByCell = new Map<number, TerritorySite>();
    private cachedCandidateSource: readonly number[] | undefined = undefined;
    private readonly cachedCandidateCells = new Set<number>();
    private cachedRevealedSource: readonly number[] | null = null;
    private readonly cachedRevealedCells = new Set<number>();
    private readonly stationSeen = new Set<number>();
    private cachedOpenableSource: readonly number[] | null = null;
    private readonly cachedOpenableCells = new Set<number>();
    private cachedPendingSource: readonly number[] | null = null;
    private readonly cachedPendingCells = new Set<number>();
    private cachedFixedPendingSource: readonly number[] | null = null;
    private readonly cachedFixedPendingCells = new Set<number>();

    private gainIcons = new Map<number, SpriteFrame | null>();
    private readonly activeGains: TerritoryResourceGainView[] = [];
    private readonly gainPool: TerritoryResourceGainView[] = [];
    private readonly activeBursts: TerritoryGainBurst[] = [];
    private readonly burstPool: TerritoryGainBurst[] = [];
    private burstSeed = 0;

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

    @property({ type: Node, group: '覆盖层节点', tooltip: 'MainTerritoryMap/TerritoryOverlay：页面覆盖层宿主' })
    overlayHost: Node = null;

    @property({ type: UITransform, group: '覆盖层节点', tooltip: 'TerritoryOverlay 的 UITransform' })
    overlayTransform: UITransform = null;

    @property({ type: TerritoryChestView, group: '覆盖层节点', tooltip: 'TerritoryOverlay/TerritoryChest：开箱表演视图（合并单例）' })
    chestView: TerritoryChestView = null;

    @property({ type: TerritoryTapFeedback, group: '覆盖层节点', tooltip: 'TerritoryOverlay/TerritoryTapFeedback：点击反馈视图（合并单例）' })
    tapFeedback: TerritoryTapFeedback = null;

    private overlayInitialized = false;
    private chestArt: readonly (SpriteFrame | null)[] = [];
    private settleBarArt: SpriteFrame | null = null;
    private settleTierArt: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null = null;
    private readonly chestCells = new Set<number>();
    private stationsReady = false;
    private readonly chestSpawnDelay = new Map<number, number>();
    private chestPlayingCell: number | null = null;
    private inputLocked = false;
    private preludeLocked = false;
    private chapterSwitchActive = false;
    private chapterSwitchOffsetY = 0;
    private chapterSwitchRestY: number | null = null;
    private chapterSwitchCoverOwned = false;
    scrollLock: ((locked: boolean) => void) | null = null;
    scrollOffset: ((offset: Readonly<{ x: number; y: number }>) => void) | null = null;
    private mapZoom = TERRITORY_MAP_ZOOM_DEFAULT;
    private contentBaseSize: { width: number; height: number } | null = null;
    private readonly cameraRig = new TerritoryCameraRig();
    private get chestCameraActive(): boolean {
        return this.cameraRig.isActive;
    }
    private battleApproach: { elapsed: number; origin: Vec3 } | null = null;


    private previewCinema: { state: ITerritoryPreviewCinemaState; cells: number[]; anchor: Vec3 } | null = null;
    private previewCinemaHold = new Set<number>();
    private previewSeen = new Set<number>();
    private previewCinemaRevealPending = false;
    private cinemaRerendering = false;
    private readonly lockPops = new Map<number, number>();
    private readonly lockShakes = new Map<number, number>();
    private readonly unlockTransitions = new Map<number, number>();
    private readonly lockVanishedCells = new Set<number>();

    private battleIntroActive = false;
    private battleIntroOrigin: Vec3 | null = null;
    private battleCover: TerritoryBattleCover | null = null;
    private battleCloudFrames: readonly SpriteFrame[] = [];

    protected onEnable(): void {
        EventMgr.instance.on(TERRITORY_EVENTS.STATION_TAP, this.onStationClick, this);
    }

    protected onDisable(): void {
        EventMgr.instance.offTarget(this);
    }

    protected onDestroy(): void {
        this.clouds.destroyResources();
        this.hexFlip.reset();
        this.hexRecolor.reset();
        this.hexSpawn.reset();
        this.hexGrid.clearReferences();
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
        this.seaWaves.dispose();
        this.scrollLock = null;
        this.scrollOffset = null;
        this.heroRewardLandedHandler = null;
        this.disposeRewardFxLayer();
        this.monsterPatrolView?.clear();
        this.bossGuardView?.clear();
        this.rescueHeroView?.clear();
        this.bonusCardView?.clear();
        this.characterEmoteView?.clear();
        this.rescueHeroPops.clear();
        this.rescueBubbleView?.clear();
        this.conditionBubbleView?.clear();
        this.bubbleAlternates = false;
        this.bubbleClock = 0;
        this.unlockedFlightCells.length = 0;
        this.lastConditionOpened = -1;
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
        const page = this.pageTransform?.node ?? null;
        let root: Node | null = this.cloudRoot?.isValid
            ? this.cloudRoot
            : (this.node?.getChildByName(TERRITORY_CLOUD_ROOT_NODE) ?? null);
        let pocket: Node | null = this.cloudPocketRoot?.isValid
            ? this.cloudPocketRoot
            : (page?.getChildByName(TERRITORY_CLOUD_POCKET_NODE) ?? null);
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
        this.applyContentShift();
    }

    contentPaddingBottom: number = TERRITORY_MAP_CONTENT_PADDING;

    contentPaddingTop: number = TERRITORY_MAP_CONTENT_PADDING_TOP;

    private viewportWidth = 0;
    private viewportHeight = 0;
    private cloudDollyStarted = false;
    private cloudDollyOrigin: Vec3 = null;

    setContentPaddingBottom(padding: number): void {
        const value = Number.isFinite(padding) ? Math.max(0, padding) : TERRITORY_MAP_CONTENT_PADDING;
        if (value === this.contentPaddingBottom) return;
        const previousBottom = this.contentPaddingBottom;
        const previousOffset = this.lastRenderInput ? this.readScrollOffset() : null;
        this.contentPaddingBottom = value;
        this.applyContentShift();
        this.syncPaddingGeometry(previousBottom, this.contentPaddingTop, previousOffset);
    }

    setContentPaddingTop(padding: number): void {
        const value = Number.isFinite(padding) ? Math.max(0, padding) : TERRITORY_MAP_CONTENT_PADDING_TOP;
        if (value === this.contentPaddingTop) return;
        const previousTop = this.contentPaddingTop;
        const previousOffset = this.lastRenderInput ? this.readScrollOffset() : null;
        this.contentPaddingTop = value;
        this.applyContentShift();
        this.syncPaddingGeometry(this.contentPaddingBottom, previousTop, previousOffset);
    }

    private syncPaddingGeometry(
        fromBottom: number,
        fromTop: number,
        previousOffset: Readonly<{ x: number; y: number }> | null,
    ): void {
        const input = this.lastRenderInput;
        if (!input?.layout || !input.map) return;
        this.syncContentSize(input.layout, input.map.rows, input.map.columns);
        if (this.mapBackground?.node?.isValid) this.syncBackground(input);
        if (!previousOffset || !this.scrollOffset) return;
        if (this.chestCameraActive || this.battleIntroActive || this.chapterSwitchActive) return;
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;
        const offset = territoryMapOffsetForPaddingChange({
            layout: input.layout,
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            offset: previousOffset,
            fromPaddingBottom: fromBottom,
            fromPaddingTop: fromTop,
            toPaddingBottom: this.contentPaddingBottom,
            toPaddingTop: this.contentPaddingTop,
            zoom: this.mapZoom,
        });
        this.scrollOffset(offset);
    }

    private applyContentShift(): void {
        const shift = territoryMapContentShiftY(this.contentPaddingBottom, this.contentPaddingTop);
        this.clouds.setContentShiftY(shift);
        for (const child of this.node.children) {
            if (child === this.mapBackground.node) continue;
            if (child.position.y === shift) continue;
            child.setPosition(child.position.x, shift, child.position.z);
        }
    }

    private ensureOverlayHost(): Node {
        const host = this.overlayHost;
        if (!host?.isValid) throw new Error('MainTerritoryMap.prefab 缺少 TerritoryOverlay 节点引用');
        if (this.overlayInitialized) return host;
        this.overlayInitialized = true;
        const size = this.readViewportSize();
        if (this.chestView) {
            this.chestView.mount(size);
            this.chestView.setArt({ frames: this.chestArt });
            this.chestView.setSettleBarArt(this.settleBarArt);
            if (this.settleTierArt) this.chestView.setSettleTierArt(this.settleTierArt);
            this.chestView.setCameraHook((scale, focus) => this.applyChestCamera(scale, focus));
            this.chestView.setFlyStartHook?.(() => this.launchChestHeroFlight());
            this.chestView.setCatchPoint(0, size.height / 2 - 46);
        }
        return host;
    }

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

    cellWorldPoint(cellId: number): Vec3 | null {
        const hex = this.hexNodes.get(cellId);
        if (!hex?.isValid) return null;
        const hexTransform = hex.getComponent(UITransform);
        if (!hexTransform) return null;
        return hexTransform.convertToWorldSpaceAR(
            new Vec3(0, HEX_GRID_CONTENT_LIFT, 0), new Vec3());
    }

    private cellPointInOverlay(cellId: number): Vec3 | null {
        return this.cellPointInNode(cellId, this.ensureOverlayHost());
    }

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

    setChestArt(frames: readonly (SpriteFrame | null)[]): void {
        this.chestArt = frames;
        this.chestView?.setArt({ frames });
    }

    setSettleBarArt(frame: SpriteFrame | null): void {
        this.settleBarArt = frame;
        this.chestView?.setSettleBarArt(frame);
    }

    setSettleTierArt(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.settleTierArt = frames;
        this.chestView?.setSettleTierArt(frames);
    }

    setRewardCatchPoint(x: number, y: number): void {
        this.ensureOverlayHost();
        this.chestView?.setCatchPoint(x, y);
    }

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

    clearRewardCatchPoints(): void {
        this.chestView?.clearCatchPoints();
    }

    mountRewardFxLayer(root: Node | null): Node | null {
        return this.rewardFx.mountLayer(root);
    }

    disposeRewardFxLayer(): void {
        this.rewardFx.disposeLayer();
    }

    setRewardFxHost(host: Node | null, transform: UITransform | null = null): void {
        this.rewardFx.setHost(host, transform);
    }

    private rewardFxLayer(): Node {
        return this.rewardFx.layer(() => this.ensureOverlayHost());
    }

    setHeroRewardTargetWorld(world: Vec3 | null): void {
        this.rewardFx.setTargetWorld(
            world,
            () => this.rewardFxLayer(),
            (host) => this.resolveHostTransform(host),
        );
    }

    setHeroRewardLandedHandler(handler: (() => void) | null): void {
        this.rewardFx.landedHandler = handler;
    }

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

    private armChestHeroFlight(cellId: number, entries?: readonly ITerritoryHeroFlightEntry[]): void {
        this.rewardFx.armChestFlight(cellId, entries ?? []);
    }

    private launchChestHeroFlight(): void {
        this.rewardFx.launchChestFlight((cellId, entries) => this.playHeroRewardFlight(cellId, entries));
    }

    setRewardLandedHandler(handler: ((resId: number, amount: number) => void) | null): void {
        this.ensureOverlayHost();
        this.chestView?.setLandedHandler(handler);
    }

    playSilverChestOpen(cellId: number): boolean {
        this.clearGuideShake();
        return this.stationViews.get(cellId)?.playSilverChestIconPop() === true;
    }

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
        this.clearGuideShake();
        this.ensureOverlayHost();
        this.armChestHeroFlight(cellId, heroEntries ?? []);
        this.captureChestCamera(point);
        this.chestView?.play(tier, point, rewards, onDone, readout);
        const started = this.chestView?.isPlaying === true;
        if (started) {
            this.syncInputLock();
            this.chestPlayingCell = cellId;
        } else {
            this.chestHeroFlight = null;
        }
        return started;
    }

    get isChestPlaying(): boolean {
        return this.chestView?.isPlaying === true;
    }

    playRescueHeroPop(cellId: number): boolean {
        const id = Number(cellId);
        if (!Number.isFinite(id) || id <= 0) return false;
        const view = this.rescueHeroView;
        if (view?.hasVisual(id)) return view.playPop(id);
        this.rescueHeroPops.add(id);
        return true;
    }

    setRescueHeroPopSettledHandler(handler: ((cellId: number) => void) | null): void {
        this.rescueHeroPopSettled = handler;
        this.rescueHeroView?.setPopSettledHandler(handler);
    }

    private createRescueHeroView(): TerritoryChestRescueHeroView {
        const view = new TerritoryChestRescueHeroView(this.stationIconLayer);
        view.setPopSettledHandler(this.rescueHeroPopSettled);
        return view;
    }

    private canRescueHeroStartMove(cellId: number): boolean {
        const node = this.hexNodes.get(cellId);
        if (node && (this.hexSpawn.isPlaying(node) || this.hexRecolor.isPlaying(node))) return false;
        return this.hexSpawnRemainingSeconds() <= 0;
    }

    private stopChestPlay(): void {
        this.chestView?.stop();
        this.chestHeroFlight = null;
        this.battleApproach = null;
        this.restoreChestCamera();
        this.syncInputLock();
        this.chestPlayingCell = null;
    }

    playBattleApproach(cellId: number): boolean {
        if (this.battleApproach || this.chestView?.isPlaying) return false;
        const point = this.cellPointInOverlay(cellId);
        if (!point) return false;
        this.ensureOverlayHost();
        this.captureChestCamera(point);
        if (!this.chestCameraActive) return false;
        this.battleApproach = { elapsed: 0, origin: point };
        this.syncInputLock();
        this.applyChestCamera(1, 0, point);
        return true;
    }

    get isBattleApproachPlaying(): boolean {
        return this.battleApproach !== null;
    }

    private stepBattleApproach(dt: number): void {
        const approach = this.battleApproach;
        if (!approach) return;
        approach.elapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        const fx = territoryBattleApproachFx(approach.elapsed);
        this.applyChestCamera(fx.scale, fx.focus, approach.origin);
        if (fx.done) this.battleApproach = null;
    }


    get isPreviewCinemaPlaying(): boolean {
        return this.previewCinema !== null;
    }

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
            state: territoryPreviewCinema(territoryHexSpawnBatchSeconds(
                input.victoryClaimCells.length, TERRITORY_HEX_SPAWN_VICTORY_TIMING)),
            cells: added.slice(),
            anchor: point,
        };
        this.previewCinemaHold = new Set(added);
        this.syncInputLock();
        this.applyChestCamera(1, 0, point);
    }

    private previewCinemaAnchor(input: ITerritoryMapRenderInput, cells: readonly number[]): number | null {
        for (const site of input.map.sites) {
            if (site.buildingId && cells.includes(site.cellId)) return site.cellId;
        }
        return cells.length > 0 ? cells[0] : null;
    }

    private holdPreviewCinemaCells(input: ITerritoryMapRenderInput): ITerritoryMapRenderInput {
        const hold = this.previewCinemaHold;
        return {
            ...input,
            revealedCells: input.revealedCells.filter((cellId) => !hold.has(cellId)),
            previewCells: (input.previewCells ?? []).filter((cellId) => !hold.has(cellId)),
        };
    }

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
            this.previewCinema = null;
            this.previewCinemaHold.clear();
        }
    }

    private rerenderForPreviewCinema(): void {
        const input = this.lastRenderInput;
        if (!input || this.cinemaRerendering) return;
        this.cinemaRerendering = true;
        try {
            this.renderMap(input);
        } finally {
            this.cinemaRerendering = false;
            this.previewCinemaRevealPending = false;
        }
    }

    private cancelPreviewCinema(): void {
        this.previewCinema = null;
        this.previewCinemaHold.clear();
        this.previewSeen.clear();
        this.previewCinemaRevealPending = false;
        this.ghostFadeIn.clear();
        this.lockPops.clear();
        this.lockShakes.clear();
        for (const cellId of this.unlockTransitions.keys()) {
            this.stationViews.get(cellId)?.setConditionSpawnScale(1);
        }
        this.unlockTransitions.clear();
        this.lockVanishedCells.clear();
    }

    private stepLockPops(dt: number): void {
        if (this.lockPops.size === 0) return;
        const total = TERRITORY_GHOST_FADE_SECONDS;
        for (const [cellId, elapsed] of this.lockPops) {
            const next = elapsed + (Number.isFinite(dt) && dt > 0 ? dt : 0);
            const node = this.hexLocks.get(cellId)?.node;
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
            const scale = t < 0.72
                ? 0.55 + (1.12 - 0.55) * (t / 0.72)
                : 1.12 - 0.12 * ((t - 0.72) / 0.28);
            node.setScale(scale, scale, 1);
        }
    }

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

    private startUnlockTransitionIfNeeded(cellId: number, priceVisible: boolean): void {
        if (!this.lockVanishedCells.delete(cellId)) return;
        if (!priceVisible) return;
        if (!this.stationViews.has(cellId)) return;
        this.lockPops.delete(cellId);
        this.unlockTransitions.set(cellId, 0);
        this.applyUnlockTransitionFrame(cellId, 0);
    }

    private stepUnlockTransitions(dt: number): void {
        if (this.unlockTransitions.size === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const [cellId, elapsed] of this.unlockTransitions) {
            const next = elapsed + step;
            if (next >= TERRITORY_UNLOCK_TRANSITION_SECONDS) {
                this.unlockTransitions.delete(cellId);
                this.applyUnlockTransitionFrame(cellId, TERRITORY_UNLOCK_TRANSITION_SECONDS);
                continue;
            }
            this.unlockTransitions.set(cellId, next);
            this.applyUnlockTransitionFrame(cellId, next);
        }
    }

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

    applyBattleIntro(fx: ITerritoryBattleIntroFx | null): void {
        if (!this.battleIntroActive || !fx) return;
        this.applyChestCamera(fx.cellScale, 0, this.battleIntroOrigin ?? undefined);
        applyUiOpacity(this.battleIntroOpacity, fx.cellOpacity);
        this.battleCover?.apply(fx.coverSpread, fx.coverOpacity, fx.coverRelease);
    }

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
        this.cameraRig.capture(this.node, this.overlayTransform, origin);
    }

    private applyChestCamera(scale: number, focus: number, origin?: Vec3): void {
        this.cameraRig.apply(this.node, scale, focus, origin);
    }

    private restoreChestCamera(): void {
        this.cameraRig.restore(this.node);
    }

    private syncInputLock(): void {
        const locked = this.cameraBusyLocked || this.preludeLocked || this.chapterSwitchActive;
        if (this.inputLocked === locked) return;
        this.inputLocked = locked;
        this.scrollLock?.(locked);
    }

    get isInputLocked(): boolean {
        return this.inputLocked;
    }

    setPreludeLock(locked: boolean): void {
        this.preludeLocked = locked === true;
        this.syncInputLock();
    }


    setChapterSwitchActive(active: boolean): void {
        this.chapterSwitchActive = active === true;
        this.syncInputLock();
    }

    setChapterSwitchOffset(offset: number): void {
        if (!this.node?.isValid || this.chestCameraActive) return;
        if (this.chapterSwitchRestY === null) this.chapterSwitchRestY = this.node.position.y;
        this.chapterSwitchOffsetY = Number.isFinite(offset) ? offset : 0;
        const position = this.node.position;
        this.node.setPosition(position.x, this.chapterSwitchRestY + this.chapterSwitchOffsetY, position.z);
    }

    resetChapterSwitchOffset(): void {
        this.chapterSwitchOffsetY = 0;
        const rest = this.chapterSwitchRestY;
        this.chapterSwitchRestY = null;
        if (rest === null || !this.node?.isValid || this.chestCameraActive) return;
        const position = this.node.position;
        this.node.setPosition(position.x, rest, position.z);
    }

    beginChapterSwitch(): boolean {
        if (this.chapterSwitchCoverOwned) return true;
        if (this.battleIntroActive || this.battleApproach !== null) return false;
        if (!this.ensureBattleCoverReady()) return false;
        this.chapterSwitchCoverOwned = true;
        this.setChapterSwitchActive(true);
        return true;
    }

    applyChapterSwitchCover(spread: number, opacity: number, release: number = 0): void {
        if (!this.chapterSwitchCoverOwned) return;
        this.battleCover?.apply(spread, opacity, release);
    }

    stepChapterSwitchCover(dt: number): void {
        if (!this.chapterSwitchCoverOwned) return;
        this.battleCover?.step(dt);
    }

    endChapterSwitch(): void {
        this.chapterSwitchCoverOwned = false;
        this.battleCover?.clear();
        this.resetChapterSwitchOffset();
        this.setChapterSwitchActive(false);
    }

    hexSpawnRemainingSeconds(): number {
        return this.hexSpawn.remainingSeconds();
    }

    playTapFeedback(cellId: number): void {
        const point = this.cellPointInOverlay(cellId);
        if (!point) return;
        this.tapFeedback?.play(point, this.hexNodes.get(cellId) ?? null);
    }

    setFlipEffect(effect: EffectAsset | null): void {
        this.hexFlip.setEffect(effect);
    }

    setCloudFrames(frames: ITerritoryCloudFrames): void {
        this.clouds.setFrames(frames);
    }

    setCloudEffect(effect: EffectAsset | null): void {
        this.clouds.setCloudEffect(effect);
    }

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

    private get cameraBusyLocked(): boolean {
        return this.chestView?.isPlaying === true || this.clouds.dollyActive
            || this.battleIntroActive
            || this.battleApproach !== null
            || this.previewCinema !== null;
    }

    update(dt: number): void {
        this.hexFlip.step(dt);
        this.stepPageBackground();
        if (this.monsterPatrolView?.hasVisuals) {
            this.monsterPatrolView.step(game.totalTime);
        }
        if (this.rescueBubbleView?.hasVisuals) this.rescueBubbleView.step(dt);
        if (this.conditionBubbleView?.hasAnimations) this.conditionBubbleView.step(dt);
        if (this.bubbleAlternates && dt > 0) {
            this.bubbleClock = (this.bubbleClock || 0) + dt;
            this.applyBubbleAlternation();
        }
        if (this.rescueHeroView?.hasVisuals) this.rescueHeroView.step(dt);
        if (this.bonusCardView?.hasVisuals) this.bonusCardView.step(dt);
        if (this.characterEmoteView?.hasActive) this.characterEmoteView.step(dt);
        this.hexSpawn.step(dt);
        this.resolveBuildingReveal();
        this.clouds.step(dt);
        this.seaWaves.step(dt);
        this.hexRecolor.step(dt);
        this.stepChestSpawnDelays(dt);
        this.stepGhostFade(dt);
        this.stepLockPops(dt);
        this.stepLockShakes(dt);
        this.stepUnlockTransitions(dt);
        this.stepChestHint(dt);
        this.stepNoticeShake(dt);
        this.stepGuideShake(dt);
        this.stepGains(dt);
        this.stepBursts(dt);
        this.stepHeroFlights(dt);
        this.tapFeedback?.step(dt);
        this.chestView?.step(dt);
        this.stepCloudDolly();
        this.stepBattleApproach(dt);
        this.stepPreviewCinema(dt);
        const cameraBusy = this.cameraBusyLocked;
        if (this.chestCameraActive && !cameraBusy) this.restoreChestCamera();
        this.syncInputLock();
        if (this.chestPlayingCell !== null && !this.chestView?.isPlaying) this.chestPlayingCell = null;
    }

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
            view.playBuildingShake();
        }
    }

    setGainIcons(frames: ReadonlyMap<number, SpriteFrame | null>): void {
        this.gainIcons = new Map(frames);
    }

    setGainIcon(resId: number, frame: SpriteFrame | null): void {
        const id = Number(resId);
        if (!Number.isFinite(id)) return;
        this.gainIcons.set(id, frame ?? null);
    }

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
        let total = 0;
        for (let i = 0; i < entries.length; i += 1) {
            const amt = Number(entries[i].amount);
            if (amt > 0) total += amt;
        }
        this.playGainBurst(originX, originY, entries, total);
        if (readout) {
            const view = this.acquireGain();
            view.node.setPosition(originX, originY + TERRITORY_GAIN_READOUT_LIFT_PX, 0);
            view.play(readout.frame ?? null, readout.amount);
            return true;
        }
        entries.forEach((entry, index) => {
            const view = this.acquireGain();
            view.node.setPosition(originX, baseY + index * TERRITORY_GAIN_STACK_GAP_PX, 0);
            view.play(this.gainIcons.get(entry.resId) ?? null, entry.amount);
        });
        return true;
    }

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

    private stepGains(dt: number): void {
        if (this.activeGains.length === 0) return;
        for (let index = this.activeGains.length - 1; index >= 0; index -= 1) {
            const view = this.activeGains[index];
            if (view.step(dt)) continue;
            this.activeGains.splice(index, 1);
            this.gainPool.push(view);
        }
    }

    private acquireHeroFlight(layer: Node): TerritoryHeroFlight {
        return this.rewardFx.acquireFlight(layer, this.heroFlightPrefab);
    }

    private stepHeroFlights(dt: number): void {
        this.rewardFx.step(dt);
    }

    private resetHeroFlights(): void {
        this.rewardFx.reset();
    }

    private stepBursts(dt: number): void {
        if (this.activeBursts.length === 0) return;
        for (let index = this.activeBursts.length - 1; index >= 0; index -= 1) {
            const burst = this.activeBursts[index];
            if (burst.step(dt)) continue;
            this.activeBursts.splice(index, 1);
            this.burstPool.push(burst);
        }
    }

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

    renderMap(input: ITerritoryMapRenderInput): void {
        const previous = this.lastRenderInput;
        if (previous && (previous.chapterId !== input.chapterId || previous.layout !== input.layout)) {
            this.resetChapterPresentation();
        }
        this.lastRenderInput = input;
        this.armPreviewCinema(input);
        if (this.previewCinemaHold.size > 0) input = this.holdPreviewCinemaCells(input);
        this.syncContentSize(input.layout, input.map.rows, input.map.columns);
        this.syncBackground(input);
        this.syncGrid(input);
        this.syncFlip(input);
        if (input.bossGuards?.length && input.art.monsterPrefabs) {
            this.bossGuardView ??= new TerritoryBossGuardView(this.stationIconLayer);
            this.bossGuardView.sync(input.layout, input.bossGuards,
                input.art.monsterPrefabs, input.art.monsterPrefabSizes,
                input.art.monsterOutlineMaterial ?? null);
        } else this.bossGuardView?.clear();
        this.syncStations(input);
        if (input.monsterPatrols?.length && input.art.monsterPrefabs) {
            this.monsterPatrolView ??= new TerritoryMonsterPatrolView(
                this.stationIconLayer, this.stationBadgeLayer, this.monsterBubblePrefab);
            this.monsterPatrolView.sync(input.map, input.layout, input.monsterPatrols,
                input.art.monsterPrefabs, game.totalTime, {
                    redSkeletons: input.art.patrolRedSkeletons,
                    outlineMaterial: input.art.monsterOutlineMaterial ?? null,
                    prefabSizes: input.art.monsterPrefabSizes,
                    clearedCells: input.patrolPassedCells ?? EMPTY_CELL_SET,
                    bubbleFrame: input.art.decorationBubbleFrame ?? null,
                });
        } else this.monsterPatrolView?.clear();
        this.syncGhosts(input);
        this.syncClouds(input);
        if (input.rescueHeroes?.length && input.art.heroPrefabs) {
            this.rescueHeroView ??= this.createRescueHeroView();
            this.rescueHeroView.sync(input.layout, input.rescueHeroes,
                input.art.heroPrefabs, input.art.heroPrefabSizes,
                (cellId) => this.canRescueHeroStartMove(cellId));
            for (const cellId of this.rescueHeroPops) {
                if (!this.rescueHeroView.hasVisual(cellId)) continue;
                this.rescueHeroView.playPop(cellId);
                this.rescueHeroPops.delete(cellId);
            }
        } else this.rescueHeroView?.clear();
        if (input.bonusCards?.length && input.art.heroPrefabs) {
            this.bonusCardView ??= new TerritoryChestRescueHeroView(this.stationIconLayer, 0);
            this.bonusCardView.sync(input.layout, input.bonusCards,
                input.art.heroPrefabs, input.art.heroPrefabSizes);
        } else this.bonusCardView?.clear();
        if (input.art.characterEmoteFrames?.length && input.art.pvpClearBubbleFrame) {
            this.characterEmoteView ??= new TerritoryCharacterEmoteView(this.stationBadgeLayer);
            this.characterEmoteView.setArt(input.art.pvpClearBubbleFrame, input.art.characterEmoteFrames);
        } else this.characterEmoteView?.clear();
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
                (cellId: number): number | null => this.cellModelTop(cellId));
        } else this.rescueBubbleView?.clear();
        this.bubbleAlternation = input.bubbleAlternation ?? TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
        if (input.conditionBubbles?.length) {
            this.conditionBubbleView ??= new TerritoryConditionBubbleView(
                this.stationBadgeLayer, input.art.conditionBubblePrefab ?? null);
            const openedNow = input.conditionBubbles[0]?.opened ?? 0;
            if (this.lastConditionOpened < 0) this.lastConditionOpened = openedNow;
            const openedGrew = openedNow > this.lastConditionOpened;
            const claimed = input.victoryClaimCells.length > 0;
            const activating = openedGrew || claimed;
            this.conditionBubbleView.sync(input.layout, input.conditionBubbles, {
                frame: input.art.chestBubbleFrame ?? null,
                icon: input.art.tileCleared ?? null,
                check: input.art.conditionBubbleCheckFrame ?? null,
            }, alternateCells,
            (cellId: number): number | null => this.cellModelTop(cellId),
            activating ? this.unlockFlightCellsNow() : null);
            if (activating) {
                if (openedGrew) this.lastConditionOpened = openedNow;
                this.unlockedFlightCells.length = 0;
            }
        } else {
            this.conditionBubbleView?.clear();
            this.lastConditionOpened = -1;
        }
        this.bubbleAlternates = alternateCells.size > 0;
        this.applyBubbleAlternation();
    }

    private cellModelTop(cellId: number): number | null {
        const station = this.stationViews.get(cellId)?.modelTopOffset() ?? null;
        const stationTop = station === null ? null : station + HEX_GRID_CONTENT_LIFT;
        const heroTop = this.rescueHeroView?.modelTopOffset(cellId) ?? null;
        const cardTop = this.bonusCardView?.modelTopOffset(cellId) ?? null;
        let top = stationTop;
        if (heroTop !== null) top = top === null ? heroTop : Math.max(top, heroTop);
        if (cardTop !== null) top = top === null ? cardTop : Math.max(top, cardTop);
        return top;
    }

    private applyBubbleAlternation(): void {
        const showRescue = territoryBubbleShowsRescue(
            this.bubbleClock || 0,
            this.bubbleAlternation ?? TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
        );
        this.rescueBubbleView?.applyAlternation(showRescue);
        this.conditionBubbleView?.applyAlternation(!showRescue);
    }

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
        this.clouds.setDollyFitScale(territoryCloudDollyFitScale(
            input.layout.width, input.layout.height, this.viewportWidth, this.viewportHeight));
        this.clouds.setKeepOutPoints(input.layout.points);
        this.clouds.setChapterCleared(input.chapterCleared, input.chapterClearPending);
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
            this.resolvePreviewCellSet(input));
    }

    get chapterClearPlaying(): boolean {
        return this.clouds.dismissing;
    }

    private isCellActivated(cellId: number, input: ITerritoryMapRenderInput): boolean {
        if (cellId === input.map.startCellId) return true;
        const progress = input.progress;
        return progress.isCellUnlocked(cellId) || progress.isOwned(cellId) || progress.isAreaPassed(cellId);
    }

    setViewportSize(width: number, height: number): void {
        this.viewportWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
        this.viewportHeight = Number.isFinite(height) ? Math.max(0, height) : 0;
    }


    get zoom(): number {
        return this.mapZoom;
    }

    setMapZoom(zoom: number, anchor?: Readonly<{ x: number; y: number }>): boolean {
        const next = territoryMapClampZoom(zoom);
        const current = this.mapZoom;
        if (next === current) return false;
        const from = this.readScrollOffset();
        const base = this.contentBaseSize;
        this.mapZoom = next;
        this.writeZoomTransform();
        if (!base) return true;
        const offset = territoryMapZoomPinnedOffset({
            content: base,
            viewport: { width: this.viewportWidth, height: this.viewportHeight },
            offset: from,
            anchor: anchor ?? { x: 0, y: 0 },
            fromZoom: current,
            toZoom: next,
        });
        this.scrollOffset?.(offset);
        return true;
    }

    resetMapZoom(): boolean {
        return this.setMapZoom(TERRITORY_MAP_ZOOM_DEFAULT);
    }

    zoomByWheel(scrollDelta: number, anchor?: Readonly<{ x: number; y: number }>): boolean {
        return this.setMapZoom(territoryMapWheelZoom(this.mapZoom, scrollDelta), anchor);
    }

    readCameraOffset(): Readonly<{ x: number; y: number }> {
        return this.readScrollOffset();
    }

    private readScrollOffset(): Readonly<{ x: number; y: number }> {
        const node = this.node;
        const size = this.contentTransform?.contentSize;
        if (!node || !size) return { x: 0, y: 0 };
        const position = node.position;
        return {
            x: this.viewportWidth / 2 - (position.x - size.width / 2),
            y: (position.y + size.height / 2) - this.viewportHeight / 2,
        };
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

    private stepCloudDolly(): void {
        if (!this.clouds.dollyActive) {
            this.cloudDollyStarted = false;
            return;
        }
        if (!this.cloudDollyStarted) {
            const center = this.mapCenterInOverlay();
            if (!center) return;
            if (!this.chestCameraActive) this.captureChestCamera(center);
            this.cloudDollyOrigin = center;
            this.syncInputLock();
            this.cloudDollyStarted = true;
        }
        const zoom = this.clouds.dollyZoom;
        const fit = this.clouds.dollyScale;
        this.applyChestCamera(1 + (fit - 1) * zoom, zoom, this.cloudDollyOrigin);
    }

    private mapCenterInOverlay(): Vec3 | null {
        const gridTransform = this.gridTransform;
        const overlayTransform = this.overlayTransform;
        if (!gridTransform?.isValid || !overlayTransform?.isValid) return null;
        const world = gridTransform.convertToWorldSpaceAR(Vec3.ZERO);
        const local = overlayTransform.convertToNodeSpaceAR(world);
        if (!local) return null;
        return new Vec3(local.x, local.y + HEX_GRID_CONTENT_LIFT, 0);
    }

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
            if (this.hexFlip.play(node, item, { from: input.art.tileLocked, to: input.art.tileCleared })) {
                this.hexSpawn.stop(node);
                this.hexRecolor.stop(node);
                this.pendingBuildingReveal.add(cellId);
            }
        }
    }

    private syncContentSize(layout: ITerritoryMapLayout, rows: number, columns: number): void {
        const content = territoryMapContentSize(layout, this.contentPaddingBottom, this.contentPaddingTop);
        this.contentBaseSize = { width: content.width, height: content.height };
        this.writeZoomTransform();
        this.applyContentShift();
    }

    private syncBackground(input: ITerritoryMapRenderInput): void {
        this.seaWaves.attach(this.mapBackground.node);
        this.seaWaves.applyArt(input.art.seaWaves);
        const frame = input.art.background;
        if (!frame) return;
        this.mapBackground.spriteFrame = frame;
        const { width: artWidth, height: artHeight } = frame.originalSize;
        if (!(artWidth > 0) || !(artHeight > 0)) return;
        const { width, height } = territoryMapContentSize(
            input.layout, this.contentPaddingBottom, this.contentPaddingTop);
        if (!(width > 0) || !(height > 0)) return;
        const scale = Math.max(width / artWidth, height / artHeight);
        this.mapBackground.node.getComponent(UITransform)
            .setContentSize(artWidth * scale, artHeight * scale);
        this.seaWaves.sync(artWidth * scale, artHeight * scale);
        this.rebuildPageBackground(frame, artWidth * scale, artHeight * scale);
    }


    private createPageBackgroundTileNode(page: Node, layer: Node): Node {
        const node = new Node('PageBackgroundTile');
        node.layer = page.layer;
        node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.trim = false;
        layer.addChild(node);
        return node;
    }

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
                layer.addComponent(UITransform);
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
                if (tileTemplate) {
                    const candidate = instantiate(tileTemplate);
                    candidate.name = 'PageBackgroundTile';
                    candidate.layer = layer.layer;
                    if (candidate.getComponent(UITransform) && candidate.getComponent(Sprite)) {
                        layer.addChild(candidate);
                        node = candidate;
                    } else {
                        if (index === 0) console.warn('[TerritoryMapView] 背景瓦片模板缺少 UITransform 或 Sprite，使用运行时兜底');
                        candidate.destroy();
                        node = this.createPageBackgroundTileNode(page, layer);
                    }
                } else {
                    node = this.createPageBackgroundTileNode(page, layer);
                }
                const transform = node.getComponent(UITransform);
                const sprite = node.getComponent(Sprite);
                if (!transform || !sprite) continue;
                transform.setContentSize(tileWidth, tileHeight);
                tile = { sprite, transform };
                this.pageBackgroundSprites[index] = tile;
            }
            tile.sprite.node.active = true;
            tile.sprite.spriteFrame = frame;
            tile.transform?.setContentSize(tileWidth, tileHeight);
            tile.sprite.node.setPosition(tiles[index].x, tiles[index].y, 0);
        }
        for (let index = tiles.length; index < this.pageBackgroundSprites.length; index += 1) {
            const tile = this.pageBackgroundSprites[index];
            if (tile?.sprite?.isValid) tile.sprite.node.active = false;
        }
        this.stepPageBackground();
    }

    private stepPageBackground(): void {
        const layer = this.pageBackgroundNode;
        const background = this.mapBackground;
        if (!layer?.isValid || !background?.node.isValid) return;
        const position = background.node.worldPosition;
        layer.setWorldPosition(position.x, position.y, position.z);
        const scale = background.node.worldScale;
        layer.setWorldScale(scale.x, scale.y, scale.z);
    }

    private resetChapterPresentation(): void {
        this.hexFlip.reset();
        this.seaWaves.reset();
        this.hexSpawn.reset();
        this.hexRecolor.reset();
        this.recolorBootstrapped = false;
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
        this.cancelPreviewCinema();
        this.clearGhosts();
        for (const lock of this.hexLocks.values()) lock.node.active = false;
        this.monsterPatrolView?.clear();
        this.bossGuardView?.clear();
        this.rescueHeroView?.clear();
        this.bonusCardView?.clear();
        this.characterEmoteView?.clear();
        this.rescueHeroPops.clear();
        this.rescueBubbleView?.clear();
        this.conditionBubbleView?.clear();
        this.bubbleAlternates = false;
        this.bubbleClock = 0;
        this.unlockedFlightCells.length = 0;
        this.lastConditionOpened = -1;
        this.endBattleIntro();
        this.stopChestPlay();
        this.clearGuideShake();
        this.resetChapterSwitchOffset();
        this.tapFeedback?.stop();
        this.openedRandomCells.clear();
        this.hexFlipBootstrapped = false;
        this.chestCells.clear();
        this.stationsReady = false;
        this.chestSpawnDelay.clear();
        this.clearChestHint();
        this.lockShakes.clear();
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
        for (const [cellId, sprite] of this.hexLocks) {
            if (seen.has(cellId)) continue;
            this.hexLocks.delete(cellId);
            this.lockShakes.delete(cellId);
            sprite.node.destroy();
        }
        this.paintHexes(input);
    }

    private cellCenter(point: ITerritoryMapPoint): ITerritoryMapPoint {
        return { x: point.x, y: point.y + HEX_GRID_CONTENT_LIFT };
    }


    getCellIds(): readonly number[] {
        return Array.from(this.hexNodes.keys());
    }

    getGuideCellNode(cellId: number): Node | null {
        return this.hexNodes.get(cellId) ?? null;
    }

    getLevelBubbleNode(cellId: number): Node | null {
        return this.stationViews.get(cellId)?.getLevelBubbleNode() ?? null;
    }

    getCellWorldPosition(cellId: number): Vec3 | null {
        const node = this.hexNodes.get(cellId);
        if (!node || !node.isValid) return null;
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
        const lockCells = this.resolveNodeLockCells(input);
        const blockedCells = new Set<number>(input.lockBlockedCells ?? []);
        for (const site of input.map.sites) {
            if (!blockedCells.has(site.cellId)) continue;
            for (const cell of site.footprint ?? []) blockedCells.add(cell);
        }
        for (const cell of territoryNodeGreyCells(input.map.sites, blockedCells)) {
            blockedCells.add(cell);
        }
        const stateCellByCell = territoryNodeStateCellByCell(input.map.sites);
        const patrolPassedCells = input.patrolPassedCells ?? EMPTY_CELL_SET;
        const mainRoadCells = input.mainRoadCells ?? EMPTY_CELL_SET;
        const recolors: ITerritoryHexRecolorPending[] = [];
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
            const point = input.layout?.points?.get(cellId);
            const stateCellId = stateCellByCell.get(cellId) ?? cellId;
            const passed = this.isCellPassed(stateCellId, input, siteByCell, candidateCells, patrolPassedCells);
            const lockCell = this.isHexLockCell(cellId, input, passed, lockCells);
            const greyCell = this.isStructurallyBlocked(stateCellId, input, passed)
                && blockedCells.has(cellId);
            this.applyHexLock(cellId, lockCell && !!lockFrame && !!point, lockFrame, point);
            const nextFrame = greyCell
                ? input.art.tileGray ?? input.art.tileLocked
                : mainRoadCells.has(cellId)
                    ? input.art.tileRoad ?? input.art.tileCleared
                    : passed
                        ? input.art.tileCleared
                        : input.art.tileLocked;
            const item = this.hexGrid.itemOf(node);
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
            const frame = greyCell
                ? null
                : this.hexFrameOf(stateCellId, input, siteByCell, passed);
            this.applyHexFrame(cellId, frame);
        }
        this.syncHexRecolor(recolors);
        this.recolorBootstrapped = true;
        this.syncHexSpawn(input, revealed);
    }

    private isHexLockCell(
        cellId: number,
        input: ITerritoryMapRenderInput,
        passed: boolean,
        lockCells: ReadonlySet<number>,
    ): boolean {
        if (!lockCells.has(cellId)) return false;
        return this.isStructurallyBlocked(cellId, input, passed);
    }

    private isStructurallyBlocked(cellId: number, input: ITerritoryMapRenderInput, passed: boolean): boolean {
        if (passed) return false;
        if (input.pendingRandomResourceCells && this.resolvePendingCells(input.pendingRandomResourceCells).has(cellId)) {
            return false;
        }
        if (this.resolveFixedPendingCells(input.pendingFixedResourceCells).has(cellId)) return false;
        return !input.progress.isCellUnlocked(cellId) && !input.progress.isOwned(cellId);
    }

    private ensureHexLockLayer(): Node | null {
        if (this.hexLockLayer?.isValid) return this.hexLockLayer;
        const parent = this.gridLayer.parent;
        if (!parent) return null;
        let layer = parent.getChildByName(TERRITORY_HEX_LOCK_LAYER);
        if (!layer) {
            layer = new Node(TERRITORY_HEX_LOCK_LAYER);
            layer.layer = this.gridLayer.layer;
            layer.setPosition(0, this.gridLayer.position.y, 0);
            layer.setParent(parent);
            layer.addComponent(UITransform);
            const above = this.stationBadgeLayer ?? this.stationHitLayer;
            if (above && above.parent === parent) layer.setSiblingIndex(above.getSiblingIndex());
        }
        this.hexLockLayer = layer;
        return layer;
    }

    private applyHexLock(
        cellId: number,
        show: boolean,
        frame: SpriteFrame | null,
        point: ITerritoryMapPoint | undefined,
    ): void {
        let sprite = this.hexLocks.get(cellId);
        if (!show || !frame || !point) {
            this.stopLockShake(cellId);
            if (sprite && sprite.node.active) {
                if (this.unlockTransitions.has(cellId)) return;
                sprite.node.active = false;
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
                const templateSprite = node.getComponent(Sprite);
                if (templateSprite) {
                    node.setParent(layer);
                    sprite = templateSprite;
                } else {
                    console.warn(`[TerritoryMapView] 锁地块模板缺少 Sprite，cell=${cellId}，使用运行时兜底`);
                    node.destroy();
                }
            }
            if (!sprite) {
                const node = new Node(`Lock_${cellId}`);
                node.layer = layer.layer;
                node.setParent(layer);
                node.addComponent(UITransform);
                const created = node.addComponent(Sprite);
                created.trim = false;
                created.sizeMode = Sprite.SizeMode.RAW;
                sprite = created;
            }
            this.hexLocks.set(cellId, sprite);
            createdNow = true;
        }
        if (sprite.node.parent !== layer) sprite.node.setParent(layer);
        const appearing = createdNow || !sprite.node.active;
        sprite.node.active = true;
        if (this.unlockTransitions.delete(cellId)) this.stationViews.get(cellId)?.setConditionSpawnScale(1);
        sprite.node.setPosition(point.x, point.y + HEX_GRID_CONTENT_LIFT, 0);
        sprite.spriteFrame = frame;
        if (appearing && this.previewCinemaRevealPending) {
            this.lockPops.set(cellId, 0);
            sprite.node.setScale(0.55, 0.55, 1);
        } else if (!this.lockPops.has(cellId) && !this.lockShakes.has(cellId) && sprite.node.scale.x !== 1) {
            sprite.node.setScale(1, 1, 1);
        }
    }

    private shouldRecolor(
        cellId: number,
        node: Node,
        fromFrame: SpriteFrame | null,
        nextFrame: SpriteFrame | null,
    ): boolean {
        if (!this.recolorBootstrapped) return false;
        if (this.hexRecolor.isPlaying(node)) return false;
        return !!fromFrame && !!nextFrame
            && fromFrame !== nextFrame
            && this.revealedSnapshot.has(cellId)
            && !this.hexFlip.isPlaying(node)
            && !this.hexSpawn.isPlaying(node);
    }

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
        for (const entry of pending) {
            const node = entry.node;
            if (this.hexRecolor.isPlaying(node)) this.hexRecolor.hideGround(node, this.hexGrid.itemOf(node));
        }
    }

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
            this.unlockedFlightCells.length = 0;
            return;
        }
        const entered = new Set<number>();
        for (const cellId of revealed) {
            if (!this.revealedSnapshot.has(cellId)) entered.add(cellId);
        }
        for (const cellId of revealed) {
            if (!progress.isCellUnlocked(cellId) || this.unlockedSnapshot.has(cellId)) continue;
            entered.add(cellId);
            this.noteUnlockedForFlight(cellId);
        }
        for (const cellId of input.victoryClaimCells) this.noteUnlockedForFlight(cellId);
        const fresh: { cellId: number; x: number; y: number; node: Node }[] = [];
        for (const cellId of entered) {
            const node = this.hexNodes.get(cellId);
            if (!node) continue;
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
        const celebrate = input.victoryClaimCells;
        const timing = fresh.some((cell) => celebrate.includes(cell.cellId))
            ? TERRITORY_HEX_SPAWN_VICTORY_TIMING : TERRITORY_HEX_SPAWN_TIMING;
        const delays = territoryHexSpawnDelays(fresh, timing.stagger, timing.staggerMax);
        for (const cell of fresh) {
            this.hexSpawn.play(
                cell.node,
                delays.get(cell.cellId) ?? 0,
                (opacity) => this.stationViews.get(cell.cellId)?.setSpawnOpacity(opacity),
                timing,
                this.hexGrid.itemOf(cell.node),
            );
        }
    }

    private noteUnlockedForFlight(cellId: number): void {
        if (this.unlockedFlightCells.includes(cellId)) return;
        this.unlockedFlightCells.push(cellId);
        this.unlockedFlightAt = game.totalTime;
    }

    private unlockFlightCellsNow(): readonly number[] {
        if (this.unlockedFlightCells.length === 0) return this.unlockedFlightCells;
        if (game.totalTime - this.unlockedFlightAt > TERRITORY_UNLOCK_FLIGHT_WINDOW_MS) {
            this.unlockedFlightCells.length = 0;
        }
        return this.unlockedFlightCells;
    }

    private isCellPassed(
        cellId: number,
        input: ITerritoryMapRenderInput,
        siteByCell: ReadonlyMap<number, TerritorySite>,
        candidateCells: ReadonlySet<number>,
        patrolPassedCells: ReadonlySet<number>,
    ): boolean {
        if (cellId === input.map.startCellId) return true;
        if (candidateCells.has(cellId)) return input.progress.isCellUnlocked(cellId);
        if (patrolPassedCells.has(cellId)) return true;
        const site = siteByCell.get(cellId);
        if (!site || isTerritoryChestSite(site)) return input.progress.isOwned(cellId);
        return input.progress.isAreaPassed(cellId);
    }

    private isCellOpened(cellId: number, input: ITerritoryMapRenderInput): boolean {
        return input.progress.isCellUnlocked(cellId) || input.progress.isOwned(cellId);
    }

    private hexFrameOf(
        cellId: number,
        input: ITerritoryMapRenderInput,
        siteByCell: ReadonlyMap<number, TerritorySite>,
        passed: boolean,
    ): SpriteFrame | null {
        if (passed) return null;
        const opened = this.isCellOpened(cellId, input);
        if (!opened) return null;
        const site = siteByCell.get(cellId);
        if (!site) return null;
        const key = TERRITORY_SITE_FRAME[site.type];
        return key ? input.art[key] : null;
    }

    private applyTileFrame(node: Node, frame: SpriteFrame | null): void {
        this.hexGrid.applyTileFrame(node, frame);
    }

    private applyHexFrame(cellId: number, frame: SpriteFrame | null): void {
        this.hexGrid.applyHexFrame(cellId, frame);
    }

    private applyHexSpawnFade(cellId: number, view: TerritoryStationView): void {
        const node = this.hexNodes.get(cellId);
        if (!node) return;
        const opacity = this.hexSpawn.opacityOf(node);
        if (opacity !== null) view.setSpawnOpacity(opacity);
    }

    private syncStations(input: ITerritoryMapRenderInput): void {
        const revealed = this.resolveRevealedCells(input.revealedCells);
        const lockCells = this.resolveNodeLockCells(input);
        const openableCells = this.resolveOpenableCells(input.randomResourceOpenableCells);
        const pendingCells = this.resolvePendingCells(input.pendingRandomResourceCells);
        const hasPending = pendingCells.size > 0;
        const firstPass = !this.stationsReady || input.isInitialCellSync;
        if (input.isInitialCellSync) this.lockVanishedCells.clear();
        const startPoint = input.layout.points.get(input.map.startCellId);
        if (startPoint) {
            const view = this.ensureStartView();
            const startCenter = this.cellCenter(startPoint);
            view.setMapPosition(startCenter.x, startCenter.y, 0);
            const chapterEntryVisible = input.chapterEntryVisible !== false;
            view.render({
                site: null,
                icon: input.art.start,
                caption: '',
                tint: TERRITORY_COLORS.owned,
                badge: '',
                chapterEntry: true,
                interactive: chapterEntryVisible && input.pendingRandomResourceCells.length === 0,
                levelBubble: chapterEntryVisible ? TERRITORY_START_BUBBLE_TEXT : '',
                levelBubbleFrame: input.art.levelBubbleFrame ?? null,
            });
        }
        const seen = this.stationSeen;
        seen.clear();
        const chestHintCell = territoryChestHintCell(input.map.sites, input.progress, input.revealedCells);
        const latestPassedStageLevelId = territoryLatestPassedStageLevelId(
            input.map.sites, input.stageByCell, input.progress,
        );
        const mutedCells = territoryNodeMutedCells(input.map.sites);
        for (const site of input.map.sites) {
            if (!revealed.has(site.cellId)) continue;
            const point = input.layout.points.get(site.cellId);
            if (!point) continue;
            seen.add(site.cellId);
            const view = this.stationViews.get(site.cellId) ?? this.createStation(site);
            const center = this.cellCenter(point);
            view.setMapPosition(center.x, center.y, 0);
            const base = stationRenderOf(site, input, chestHintCell, mutedCells, latestPassedStageLevelId);
            const performing = this.chestPlayingCell === site.cellId;
            const locked = lockCells.has(site.cellId);
            const bossTop = this.bossGuardView?.topOf(site.cellId) ?? 0;
            const content = {
                ...base,
                interactive: base.interactive && !hasPending,
                iconScale: base.iconScale ?? buildScaleOf(site, input.art),
                bottomAnchor: territoryUsesBottomAnchor(Number(site.buildingId)),
                iconHeightFit: territoryBuildingHeightFit(Number(site.buildingId)),
                iconLift: territoryBuildingLift(Number(site.buildingId)),
                icon: performing ? null : base.icon,
                ...(bossTop > 0 ? { levelBubbleAnchorHeight: bossTop } : {}),
                isCondition: locked ? false : base.isCondition,
            };
            this.startUnlockTransitionIfNeeded(site.cellId, content.isCondition === true);
            view.render(content);
            this.applyHexSpawnFade(site.cellId, view);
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
            const buildingId = Number(input.map.randomSites?.buildingIds?.[cellId] ?? '');
            const openedFrame = isOpened && Number.isFinite(buildingId)
                ? input.art.buildFrames?.get(buildingId) ?? null
                : null;
            const mowerIdle = openedFrame !== null && Number.isFinite(buildingId)
                && isTerritoryIdleMowerBuilding(buildingId);
            const bubbleText = openedFrame && Number.isFinite(buildingId)
                ? input.art.buildBubbles?.get(buildingId) ?? ''
                : '';
            const randomShort = territoryUnlockShortfall(input.wallet, {
                silverCost: input.map.randomSites?.triggerSilver ?? 0,
                staminaCost: input.map.defaults?.staminaCost ?? 0,
            });
            const randomSilverRed = !isOpened && (randomShort.silver || (!isOpenable && !randomShort.stamina));
            const lockedRandom = lockCells.has(cellId);
            const scatter = openedFrame && Number.isFinite(buildingId) && territoryUsesScatteredTree(buildingId)
                ? territoryDecorationTrees(cellId)
                : null;
            const content: ITerritoryStationRender = {
                site: isOpened || isPending ? null : target,
                icon: openedFrame,
                scatter,
                iconScale: isOpened && Number.isFinite(buildingId)
                    ? input.art.buildScales?.get(buildingId) ?? 1
                    : 1,
                bottomAnchor: Number.isFinite(buildingId) && territoryUsesBottomAnchor(buildingId),
                iconHeightFit: Number.isFinite(buildingId) && territoryBuildingHeightFit(buildingId),
                iconLift: openedFrame && Number.isFinite(buildingId)
                    ? territoryBuildingLift(buildingId)
                    : 0,
                seriesPrefab: openedFrame && Number.isFinite(buildingId)
                    ? input.art.seriesBuildings?.get(buildingId) ?? null
                    : null,
                seriesTapLoops: openedFrame && Number.isFinite(buildingId)
                    ? territorySeriesBuildingTapLoops(buildingId)
                    : 0,
                ...(mowerIdle ? {
                    mowerIdle: true,
                    mowerSmokeFrames: input.art.mowerSmokeFrames ?? null,
                } : {}),
                bubbleText,
                levelBubbleFrame: bubbleText !== '' ? input.art.levelBubbleFrame ?? null : null,
                decorationBubbleFrame: bubbleText !== '' ? input.art.decorationBubbleFrame ?? null : null,
                isCondition: !isOpened && !lockedRandom,
                isLoading: isPending,
                conditionIcon: input.art.randomSilverIcon,
                conditionTextColor: randomSilverRed
                    ? TERRITORY_COLORS.randomConditionText : TERRITORY_COLORS.randomAvailableText,
                caption: isOpened || lockedRandom ? ''
                    : isPending ? ''
                        : String(input.map.randomSites?.triggerSilver ?? 0),
                tint: isOpened ? TERRITORY_COLORS.cleared
                    : isOpenable ? TERRITORY_COLORS.gold : TERRITORY_COLORS.locked,
                badge: '',
                interactive: !isOpened && !hasPending,
            };
            this.startUnlockTransitionIfNeeded(cellId, content.isCondition === true);
            if (this.pendingBuildingReveal.has(cellId)) {
                this.pendingBuildingRender.set(cellId, content);
                view.render({ ...content, hidden: true });
            } else {
                view.render(content);
            }
            this.applyHexSpawnFade(cellId, view);
        }
        for (const [cellId, view] of this.stationViews) {
            if (seen.has(cellId)) continue;
            this.stationViews.delete(cellId);
            view.dispose();
            view.node.destroy();
        }
        this.stationsReady = true;
        this.lockVanishedCells.clear();
    }

    private syncGhosts(input: ITerritoryMapRenderInput): void {
        this.ghosts.sync(input, (site, syncInput, point) => this.renderGhost(site, syncInput, point));
    }

    private renderGhost(site: TerritorySite, input: ITerritoryMapRenderInput, point: ITerritoryMapPoint): boolean {
        if (bossGuardOf(input, site.cellId)) return false;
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

    private stepGhostFade(dt: number): void {
        this.ghosts.stepFade(dt);
    }

    private dropGhost(cellId: number): void {
        this.ghosts.drop(cellId);
    }

    private clearGhosts(): void {
        this.ghosts.clear();
    }

    private syncChestSpawnView(
        site: TerritorySite,
        content: ITerritoryStationRender,
        firstPass: boolean,
    ): void {
        if (!isTerritoryChestSite(site)) {
            this.chestCells.delete(site.cellId);
            return;
        }
        if (this.chestPlayingCell === site.cellId) return;
        if (content.hidden) return;
        const hasChest = content.icon !== null && content.icon !== undefined;
        const had = this.chestCells.has(site.cellId);
        if (hasChest) this.chestCells.add(site.cellId);
        else this.chestCells.delete(site.cellId);
        if (firstPass || !hasChest || had) return;
        this.chestSpawnDelay.set(site.cellId, CHEST_SPAWN_SHAKE_DELAY_SECONDS);
    }

    private stepChestSpawnDelays(dt: number): void {
        if (!this.chestSpawnDelay.size) return;
        for (const [cellId, remain] of this.chestSpawnDelay) {
            const next = remain - dt;
            if (next > 0) {
                this.chestSpawnDelay.set(cellId, next);
                continue;
            }
            this.chestSpawnDelay.delete(cellId);
            this.stationViews.get(cellId)?.playBuildingShake();
        }
    }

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

    private startChestHint(chestCell: number): void {
        const view = this.stationViews?.get(chestCell) ?? null;
        if (!view) return;
        if (this.chestHint && this.chestHint.cellId !== chestCell) this.clearChestHint();
        this.chestHint = { cellId: chestCell, elapsed: 0 };
        view.setHintBubbleSuppressed(true);
        view.setChestHintOffset(territoryChestHintBounceOffset(0));
    }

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
        view.setHintBubbleSuppressed(true);
        view.setChestHintOffset(territoryChestHintBounceOffset(hint.elapsed));
    }

    private stopLockShake(cellId: number): void {
        if (!this.lockShakes.delete(cellId)) return;
        const node = this.hexLocks.get(cellId)?.node;
        if (node?.isValid) node.setScale(1, 1, 1);
    }


    setGuideShakeTarget(cellId: number | null, mode: TERRITORY_GUIDE_SHAKE_MODE | null): void {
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
        this.guideShakeClock = 0;
    }

    private clearGuideShake(): void {
        this.clearNoticeShake();
        const cellId = this.guideShakeCellId ?? null;
        this.guideShakeCellId = null;
        this.guideShakeMode = null;
        this.guideShakeClock = 0;
        if (cellId === null) return;
        this.stationViews?.get(cellId)?.setGuideShift(0, 0);
        this.stationViews?.get(cellId)?.setGuideBubbleScale(1);
        this.stationViews?.get(cellId)?.setGuideChestOffsetY(0);
        this.resetGuideHex(cellId);
    }

    private resetGuideHex(cellId: number): void {
        const node = this.hexNodes.get(cellId);
        if (!node || !node.isValid) return;
        const point = this.gridLayout?.points.get(cellId);
        if (!point) return;
        const current = node.position;
        if (current && current.x === point.x && current.y === point.y) return;
        node.setPosition(point.x, point.y, 0);
    }

    private stepGuideShake(dt: number): void {
        const cellId = this.guideShakeCellId ?? null;
        const mode = this.guideShakeMode ?? null;
        if (cellId === null || mode === null) return;
        this.guideShakeClock += Number.isFinite(dt) && dt > 0 ? dt : 0;
        const elapsed = territoryGuideShakeElapsed(this.guideShakeClock);
        const view = this.stationViews?.get(cellId) ?? null;
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.LevelBubble) {
            view?.setGuideBubbleScale(territoryGuideBubbleScale(elapsed));
            return;
        }
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.RandomTile
            || mode === TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile) {
            this.applyTileShake(
                cellId,
                territoryGuideTileOffsetX(elapsed),
                territoryGuideOffsetY(elapsed),
            );
            return;
        }
        if (mode === TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest) {
            view?.setGuideShift(0, territoryGuideOffsetY(elapsed));
            return;
        }
        view?.setGuideChestOffsetY(territoryGuideOffsetY(elapsed));
    }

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
        this.clearNoticeShake();
        this.noticeShake = { cellId, elapsed: 0 };
        this.applyTileShake(cellId, 0, 0);
    }

    private clearNoticeShake(): void {
        const notice = this.noticeShake ?? null;
        if (notice === null) return;
        this.noticeShake = null;
        this.applyTileShake(notice.cellId, 0, 0);
    }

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

    private playLockShake(cellId: number): boolean {
        const lockCell = this.lockShownCellFor(cellId);
        if (lockCell === null) return false;
        if (this.unlockTransitions.has(lockCell)) return false;
        this.lockPops.delete(lockCell);
        this.lockShakes.set(lockCell, 0);
        const node = this.hexLocks.get(lockCell)?.node;
        if (node?.isValid) node.setScale(territoryLockShakeScale(0), territoryLockShakeScale(0), 1);
        return true;
    }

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
        const view = node.getComponent(TerritoryStationView);
        view.initialize(this.getStationLayers());
        this.stationViews.set(site.cellId, view);
        return view;
    }

    private readonly onStationClick = (event: { readonly target: TerritoryStationTarget | null }): void => {
        const site = event.target;
        if (this.inputLocked) return;
        if (site === null) {
            EventMgr.instance.emit(TerritoryUiEvent.ChapterSelect);
            return;
        }
        this.playCharacterEmote(site.cellId);
        if (this.playLockShake(site.cellId)) {
            this.playChestHint(site.cellId);
        } else {
            this.playTapFeedback(site.cellId);
            this.playChestHint(site.cellId);
        }
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'kind' in site ? TerritoryIntent.RandomTap : TerritoryIntent.SiteTap, cellId: site.cellId } });
    };

    private playCharacterEmote(cellId: number): boolean {
        const view = this.characterEmoteView;
        if (!view) return false;
        if (!this.characterEmoteAnchor(cellId)) return false;
        return view.play(() => this.characterEmoteAnchor(cellId));
    }

    private characterEmoteAnchor(cellId: number): { readonly x: number; readonly y: number } | null {
        return this.rescueHeroView?.modelTopAnchor(cellId)
            ?? this.bonusCardView?.modelTopAnchor(cellId)
            ?? this.bossGuardView?.modelTopAnchor(cellId)
            ?? this.monsterPatrolView?.modelTopAnchor(cellId)
            ?? null;
    }

    private ensureStartView(): TerritoryStationView {
        if (this.startView?.isValid) return this.startView;
        const node = instantiate(this.stationPrefab);
        node.layer = this.stationHitLayer.layer;
        node.setParent(this.stationHitLayer);
        node.name = 'Start';
        const view = node.getComponent(TerritoryStationView);
        view.initialize(this.getStationLayers());
        this.startView = view;
        return view;
    }

    private getStationLayers(): ITerritoryStationLayers {
        if (this.stationLayers) return this.stationLayers;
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
