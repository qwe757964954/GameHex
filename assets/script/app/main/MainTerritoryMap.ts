import {
    _decorator,
    Component,
    EffectAsset, instantiate, Node,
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
import { isGuideEventStepPlayed, requestGuideEventStep } from '../guide/application/GuideEvents';
import { guideClickTrace } from '../guide/application/GuideClickProbe';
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

    get playerStageOpen(): boolean {
        return PopupManager.inst.get(BigMapPlayerLevelPanel)?.isPopupOpen === true;
    }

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
    private staminaIcon: SpriteFrame | null = null;
    private monsterBoxChestIcons = new Map<number, SpriteFrame>();
    private monsterBoxSilverCostIcon: SpriteFrame | null = null;
    private monsterBoxGoldCostIcon: SpriteFrame | null = null;
    private readonly monsterBoxGuardIcons = new Map<string, SpriteFrame | null>();
    private state: ITerritoryRenderState | null = null;
    private readonly lazyAuraPrefabs = new Map<TerritoryMonsterBoxAuraKey, Prefab>();
    private readonly lazyAuraLoading = new Set<TerritoryMonsterBoxAuraKey>();
    private readonly lazySeriesPrefabs = new Map<number, Prefab>();
    private readonly lazySeriesLoading = new Set<number>();
    private playerPortrait: SpriteFrame | null = null;
    private playerAvatarId = '';
    private playerPortraitRevision = 0;
    private playerProfileSource: (() => { readonly avatarId: string; readonly level: number }) | null = null;
    private chapterEntryVisible: boolean | null = null;
    private lastRenderedChapter = -1;
    private chapterSwapPending = false;
    private chapterClearFollowup = false;
    private chapterClearSwitch: { readonly from: number; readonly to: number } | null = null;
    private lastRenderedChapterCleared = false;
    private chapterSwitch: ITerritoryChapterSwitchState | null = null;
    private focusCell: { readonly chapterId: number; readonly cellId: number } | null = null;
    private returnCamera: ITerritoryMapCamera | null = null;
    private pendingBattleCamera: ITerritoryMapCamera | null = null;
    private guideCell: number | null = null;
    private guideMode: TERRITORY_GUIDE_SHAKE_MODE | null = null;
    private guidePendingCell: number | null = null;
    private guidePendingDelay = 0;
    private activatableChests: ReadonlySet<number> = new Set<number>();
    private activatableChestsTracked = false;
    private firstReadyNotified = false;
    private suspended = false;
    private renderDirtyWhileSuspended = false;
    private controllerResources: IControllerResources = null;
    private get assets(): AssetService { return this.controllerResources.assets; }
    private get sessionAssets(): GameContext['sessionAssets'] { return this.controllerResources.sessionAssets; }
    private battleReady: Promise<unknown> | null = null;
    private battleIntro: IBattleIntroState | null = null;
    private battleIntroLeftover: { hud: ITerritoryBattleIntroHud[] } | null = null;
    private battleCoverShown = false;
    private battleBusyHiddenLoading = false;
    private readonly busyLayers: Array<'pending' | 'shown'> = [];
    private busyShowTimer: (() => void) | null = null;
    private busyText = '';
    private mapInsetResizeBound = false;
    private syncingViewportAlignment = false;
    private insetRetryCount = 0;

    private mapZoomBound = false;
    private mapZoomPinching = false;
    private pinchStartDistance = 0;
    private pinchStartZoom = 1;
    private mapScrollLocked = false;
    private zoomAnchorScratch: Vec3 | null = null;
    private viewportBottomBase = Number.NaN;
    private viewportFullBleed = false;
    private readonly rewardIcons = new Map<number, SpriteFrame | null>();
    private readonly fxIcons = new Map<number, SpriteFrame | null>();
    private fxIconQueryPending: Promise<IRewardFxIconQuery | null> | null = null;
    private readonly fxArtFrames = new Map<string, Promise<SpriteFrame | null>>();
    private readonly refTableCache = new Map<string, Promise<readonly unknown[]>>();
    private readoutIconPending: Promise<SpriteFrame | null> | null = null;

    private heroProgressSource: ITerritoryHeroProgressSource | null = null;
    private heroBadge: HeroFragmentBadge | null = null;
    private readonly heroBadgeCardFrames = new Map<string, SpriteFrame | null>();

    setHeroProgressSource(source: ITerritoryHeroProgressSource | null): void {
        this.heroProgressSource = source;
    }

    initialize(resources: IControllerResources, _saveOwner: ITerritorySaveOwner | null = null): void {
        this.controllerResources = resources;
        EventMgr.instance.on(TerritoryViewEvent.Render, this.onRender, this);
        EventMgr.instance.on(TerritoryViewEvent.Command, this.onCommand, this);
        EventMgr.instance.on(TerritoryUiEvent.Intent, this.onChestTapIntent, this);
        void this.loadHexFlipEffect();
        void this.loadResourceGainIcons();
        void this.loadChestArt();
        void this.loadMonsterBoxArt();
        void this.loadCloudArt();
    }

    setPlayerProfileSource(source: () => { readonly avatarId: string; readonly level: number }): void {
        this.playerProfileSource = source;
        void this.refreshPlayerBubble();
    }

    refreshPlayerBubble(): void {
        void this.loadPlayerPortrait();
    }

    setChapterEntryVisible(visible: boolean): void {
        if (this.chapterEntryVisible === visible) return;
        this.chapterEntryVisible = visible;
        if (this.isValid) this.scheduleOnce(() => this.renderAll());
    }

    private async loadPlayerPortrait(): Promise<void> {
        const avatarId = this.playerProfileSource?.().avatarId ?? '';
        const needsLoad = avatarId !== this.playerAvatarId || (!this.playerPortrait && avatarId && avatarId !== '0');
        if (needsLoad) {
            this.playerAvatarId = avatarId;
            const revision = ++this.playerPortraitRevision;
            let frame: SpriteFrame | null = null;
            if (avatarId && avatarId !== '0') {
                try {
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
        this.mapView.setBattleCloudFrames(body.slice(0, 1));
    }

    private async loadCloudFrames(names: readonly string[]): Promise<SpriteFrame[]> {
        const loaded = await Promise.all(names.map((name) =>
            this.assets.load(spriteFramePath(TERRITORY_CLOUD_ART_ROOT, name), SpriteFrame)
                .catch(() => null)));
        return loaded.filter((frame): frame is SpriteFrame => !!frame?.name);
    }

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
        const openedPlayerStage = PopupManager.inst.get(BigMapPlayerLevelPanel);
        if (openedPlayerStage) openedPlayerStage.setCostIcon(this.staminaIcon);
        const info = this.state?.detail.levelInfo;
        const opened = PopupManager.inst.get(LevelInfoPanel);
        if (info && opened) opened.applyContent(this.levelInfoContentOf(info));
    }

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

    private async loadHexFlipEffect(): Promise<void> {
        try {
            const effect = await this.assets.load('shaders/hex-flip', EffectAsset);
            if (!this.isValid) return;
            this.mapView.setFlipEffect(effect ?? null);
        } catch {
        }
    }

    onLoad(): void {

        this.syncViewportForBottomNav();
        this.alignViewportLayout();
        this.syncMapInsets();
        this.bindMapInsetResize();
        this.scheduleOnce?.(this.remapMapInsets, 0);
        this.mapView.initialize();
        this.mapView.setRescueHeroPopSettledHandler((cellId) => this.playRescueAfterDialog(cellId));
        this.mapView.scrollLock = (locked) => {
            this.mapScrollLocked = locked === true;
            this.applyMapScrollEnabled();
        };
        this.mapView.scrollOffset = (offset) => {
            if (!this.mapScrollView?.isValid) return;
            this.mapScrollView.stopAutoScroll();
            this.mapScrollView.scrollToOffset(new Vec2(offset.x, offset.y), 0);
        };
        this.bindMapZoomInput();

        if (!this.controllerResources) {
            throw new Error('[MainTerritoryMap] 页面挂载前必须注入展示资源');
        }
        EventMgr.instance.emit(TerritoryUiEvent.Ready);
    }

    setFocusCell(chapterId: number, cellId: number): void {
        this.focusCell = { chapterId, cellId };
    }

    setReturnCamera(camera: ITerritoryMapCamera): void {
        this.returnCamera = camera;
    }

    suspendForTabSwitch(): void {
        if (this.suspended) return;
        this.suspended = true;
        this.mapZoomPinching = false;
        this.pinchStartDistance = 0;
        this.applyMapScrollEnabled();
        this.mapScrollView?.stopAutoScroll?.();
        this.mapView?.stopChestPerformances?.();
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        this.endChestPresentation();
        this.closePopup(LevelTipPanel);
        PopupManager.inst.closeByClass(BigMapPlayerLevelPanel);
        this.closeDetailPopups();
    }

    resumeFromTabSwitch(): void {
        if (!this.suspended) return;
        this.suspended = false;
        this.insetRetryCount = 0;
        this.mapZoomPinching = false;
        this.pinchStartDistance = 0;
        this.applyMapScrollEnabled();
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
        this.heroBadge?.dispose();
        this.heroBadge = null;
        this.heroProgressSource = null;
        EventMgr.instance.emit(TerritoryUiEvent.Disposed);
        this.stopBattleSwitchWatch();
        this.endChestPresentation();
        this.setBattleCoverShown(false);
        this.closePopup(LevelTipPanel);
        PopupManager.inst.closeByClass(BigMapPlayerLevelPanel);
        this.closeDetailPopups();
        EventMgr.instance.offTarget(this);
        this.battleReady = null;
        view?.off?.('canvas-resize', this.onCanvasResize, this);
        this.mapInsetResizeBound = false;
        this.unbindMapZoomInput();
        this.busyShowTimer = null;
        for (const layer of this.busyLayers) if (layer === 'shown') LoadingPopup.hide();
        this.busyLayers.length = 0;
    }

    private sendIntent(intent: TerritoryIntentEvent): void {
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
                if (this.suspended) break;
                if (this.state) {
                    if (!this.previewGuideCameraHeld) this.scrollToCell(command.cellId, this.state.layout);
                    this.queueVictoryAdvance(command.cellId);
                    if (command.notice && this.mapView) this.mapView.playCellNotice(command.cellId);
                }
                break;
            case TerritoryViewCommand.FocusNextUnlock: if (!this.suspended) this.focusNextUnlockCell(); break;
            case TerritoryModelOutput.ChapterSwitch: this.beginChapterSwitch(command.fromChapterId, command.toChapterId); break;
        }
    }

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
        this.closePopup(LevelTipPanel);
        this.closeDetailPopups();
        if (this.battleIntro?.nav || this.battlePrelude) return;
        payload = this.attachTerritoryCamera(payload);
        if (payload.approach) {
            this.beginBattlePrelude(payload);
            return;
        }
        if (this.battleIntro) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        if (this.startBattleIntro()) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        this.commitBattleNav({ route: 'battle', payload });
    }

    private attachTerritoryCamera(payload: ITerritoryNavigateBattlePayload): ITerritoryNavigateBattlePayload {
        const camera = this.pendingBattleCamera ?? this.captureTerritoryCamera();
        this.pendingBattleCamera = null;
        if (!camera) return payload;
        return { ...payload, pve: { ...payload.pve, territoryCamera: camera } };
    }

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

    private battlePrelude: {
        stage: 'spawn' | 'approach';
        elapsed: number;
        payload: ITerritoryNavigateBattlePayload;
        seenSpawn: boolean;
    } | null = null;

    private beginChapterSwitch(fromChapterId: number, toChapterId: number, deferRender = false): void {
        if (!territoryChapterSwitchWanted(fromChapterId, toChapterId)) return;
        if (!this.mapView.isValid) return;
        if (this.chapterSwitch) return;
        this.chapterClearFollowup = false;
        if (!this.mapView.beginChapterSwitch()) return;
        const [, height] = this.battleIntroViewport();
        this.chapterSwitch = {
            from: fromChapterId,
            to: toChapterId,
            phase: TerritoryChapterSwitchPhase.Lead,
            elapsed: 0,
            rise: territoryChapterSwitchRise(height),
            deferRender,
        };
        this.stepChapterSwitch(0);
    }

    private stepChapterSwitch(step: number): void {
        const transition = this.chapterSwitch;
        if (!transition) return;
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

    private endChapterSwitch(): void {
        this.chapterSwitch = null;
        this.mapView.endChapterSwitch();
    }

    private beginBattlePrelude(payload: ITerritoryNavigateBattlePayload): void {
        if (this.battleIntro) {
            this.releaseBattleIntro({ route: 'battle', payload });
            return;
        }
        if (this.battlePrelude) return;
        this.closeBattleIntroPopups();
        this.mapView?.setPreludeLock(true);
        this.battlePrelude = { stage: 'spawn', elapsed: 0, payload, seenSpawn: false };
    }

    private stepBattlePrelude(
        prelude: NonNullable<typeof this.battlePrelude>,
        step: number,
    ): void {
        const mapView = this.mapView;
        prelude.elapsed += step;
        if (prelude.stage === 'spawn') {
            const remaining = mapView?.hexSpawnRemainingSeconds() ?? 0;
            if (remaining > 0) prelude.seenSpawn = true;
            if (!territoryBattlePreludeSpawnSettled(prelude.elapsed, remaining, prelude.seenSpawn)) return;
            prelude.stage = 'approach';
            prelude.elapsed = 0;
            FW.showTip(COMMON_TEXTS.territoryBattleApproach);
            const started = mapView?.playBattleApproach(prelude.payload.pve.territoryCellId) ?? false;
            if (!started) prelude.elapsed = TERRITORY_BATTLE_PRELUDE_APPROACH_SECONDS;
            return;
        }
        if (!territoryBattlePreludeApproachSettled(prelude.elapsed, mapView?.isBattleApproachPlaying ?? false)) return;
        const nav: ITerritoryBattleIntroNav = { route: 'battle', payload: prelude.payload };
        this.battlePrelude = null;
        this.mapView?.setPreludeLock(false);
        if (this.startBattleIntro()) {
            this.releaseBattleIntro(nav);
            return;
        }
        this.commitBattleNav(nav);
    }

    private isCoverHandover(nav: ITerritoryBattleIntroNav): boolean {
        return nav.route === 'battle' && nav.payload.pve.mode === 'match' && !!nav.payload.battleParams;
    }

    private commitBattleNav(nav: ITerritoryBattleIntroNav): void {
        if (nav.route === 'matching') {
            ProcedureManager.navigate(GameRoute.Matching, nav.entry);
        } else if (nav.payload.pve.mode === 'match' && nav.payload.battleParams) {
            ProcedureManager.navigate(GameRoute.Matching, {
                battleType: ZC_BATTLE_TYPE_CHAPTER,
                battleParams: nav.payload.battleParams,
                pve: nav.payload.pve,
                coverStep: this.mapView.battleIntroCoverStep ?? 0,
                coverViewport: this.mapView.battleIntroCoverSize,
            });
        } else {
            EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.EnterBattle, payload: nav.payload } });
        }
        this.watchBattleSwitch();
    }

    private battleSwitchWatch: (() => void) | null = null;

    private watchBattleSwitch(): void {
        this.stopBattleSwitchWatch();
        this.battleSwitchWatch = ProcedureManager.onSwitchSettled((entered) => {
            this.stopBattleSwitchWatch();
            if (entered) {
                this.battleIntroLeftover = null;
                return;
            }
            this.failBattleIntro('战斗流程没有接手（预加载失败或被其他切换顶掉）');
        });
    }

    private stopBattleSwitchWatch(): void {
        this.battleSwitchWatch?.();
        this.battleSwitchWatch = null;
    }

    private failBattleIntro(reason: string): void {
        console.warn(`[BattleIntro] ${reason}，退回领地界面`);
        this.stopBattleSwitchWatch();
        this.pendingBattleCamera = null;
        this.abortBattlePrelude();
        const hud = this.battleIntro?.hud ?? this.battleIntroLeftover?.hud ?? [];
        this.battleIntro = null;
        this.battleIntroLeftover = null;
        this.restoreBattleIntroScene(hud);
        this.sendIntent({ kind: TerritoryIntent.CancelBattleStart });
        FW.showTip(COMMON_TEXTS.territoryBattleEnterFailed);
    }

    private onShowTip(payload: ITerritoryShowTipPayload): void {
        if (this.battlePrelude) this.abortBattlePrelude();
        if (this.battleIntro && !this.battleIntro.navigated) this.finishBattleIntro();
        if (this.pendingBattleCamera) this.pendingBattleCamera = null;
        FW.showTip(payload.text);
    }

    private abortBattlePrelude(): void {
        if (!this.battlePrelude) return;
        this.battlePrelude = null;
        this.mapView?.setPreludeLock(false);
    }

    private onShowRewards(payload: ITerritoryShowRewardsPayload): void {
        this.presentRewards(payload.rewards, payload.originCellId, payload.options);
    }

    private onSetBusy(payload: ITerritorySetBusyPayload): void {
        if (payload.busy) {
            if (payload.text === COMMON_TEXTS.territoryBusyBattle) {
                this.pendingBattleCamera = this.captureTerritoryCamera();
            }
            if (payload.text === COMMON_TEXTS.territoryBusyBattle && payload.approach !== true && this.startBattleIntro()) {
                this.battleBusyHiddenLoading = true;
                return;
            }
            if (payload.text !== undefined) this.busyText = payload.text;
            if (this.busyLayers.includes('shown')) {
                this.busyLayers.push('shown');
                LoadingPopup.show(payload.text);
                return;
            }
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
        if (this.battleBusyHiddenLoading) {
            this.battleBusyHiddenLoading = false;
            return;
        }
        if (this.busyLayers.shift() === 'shown') LoadingPopup.hide();
    }

    private flushBusyLayers(): void {
        let layers = 0;
        for (let index = 0; index < this.busyLayers.length; index++) {
            if (this.busyLayers[index] !== 'pending') continue;
            this.busyLayers[index] = 'shown';
            layers += 1;
        }
        for (let index = 0; index < layers; index++) LoadingPopup.show(this.busyText);
    }

    update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.heroBadge?.step(step);
        this.syncViewportForBottomNav();
        if (this.chapterSwapPending) {
            if (this.mapView?.chapterClearPlaying) return;
            const followup = this.chapterClearSwitch;
            if (followup) {
                this.chapterClearSwitch = null;
                this.beginChapterSwitch(followup.from, followup.to, true);
                if (!this.chapterSwitch) {
                    this.chapterSwapPending = false;
                    this.renderAll();
                    if (!this.isValid) return;
                }
            } else if (!this.chapterSwitch?.deferRender) {
                this.chapterSwapPending = false;
                this.renderAll();
                if (!this.isValid) return;
            }
        }
        if (this.chapterSwitch) {
            this.stepChapterSwitch(step);
            if (!this.isValid) return;
            const running = this.chapterSwitch;
            if (running?.deferRender && this.chapterSwapPending
                && (running.phase === TerritoryChapterSwitchPhase.Wait
                    || running.phase === TerritoryChapterSwitchPhase.Reveal)) {
                running.deferRender = false;
                this.chapterSwapPending = false;
                this.renderAll();
                if (!this.isValid) return;
            }
        }
        if (this.chapterSwapPending && !this.chapterSwitch) {
            this.chapterSwapPending = false;
            this.renderAll();
            if (!this.isValid) return;
        }
        this.stepGuideAdvance(step);
        if (!this.isValid) return;
        const prelude = this.battlePrelude;
        if (prelude) {
            this.stepBattlePrelude(prelude, step);
            return;
        }
        const intro = this.battleIntro;
        if (!intro) return;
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
            console.warn(`[BattleIntro] 等目标页资源超过 ${TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS}s，先散场`);
        }
        if (result.timedOutHold) this.finishBattleIntro();
        if (!result.finished) return;
        if (intro.navigated) this.abandonBattleIntro();
        else this.finishBattleIntro();
    }

    private startBattleIntro(): boolean {
        if (this.battleIntro) return true;
        const mapView = this.mapView;
        if (!mapView || !mapView.isValid) return false;
        if (!mapView.beginBattleIntro()) return false;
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
        this.setBattleCoverShown(true);
        return true;
    }

    private setBattleCoverShown(playing: boolean): void {
        if (this.battleCoverShown === playing) return;
        this.battleCoverShown = playing;
        EventMgr.instance.emit(TerritoryUiEvent.BattleCover, { playing });
    }

    private closeBattleIntroPopups(): void {
        this.sendIntent({ kind: TerritoryIntent.KeepBattleRequest });
        this.closePopup(LevelInfoPanel);
        this.closePopup(LevelTipPanel);
        PopupManager.inst.closeByClass(TerritoryMonsterBoxPanel);
        this.closePopup(BigMapPlayerLevelPanel);
    }

    playMatchingIntro(entry: IMatchingEntryParams): boolean {
        if (this.battleIntro) return true;
        if (this.chapterSwitch || this.chapterSwapPending || this.chapterClearSwitch) return false;
        if (!this.startBattleIntro()) return false;
        this.releaseBattleIntro({ route: 'matching', entry });
        return true;
    }

    private releaseBattleIntro(nav: ITerritoryBattleIntroNav): void {
        const intro = this.battleIntro;
        if (!intro || intro.nav) return;
        intro.nav = nav;
        intro.ready = this.awaitBattleIntroAssets(intro, nav);
    }

    private awaitBattleIntroAssets(
        intro: IBattleIntroState,
        nav: ITerritoryBattleIntroNav,
    ): boolean {
        if (nav.route !== 'battle') return true;
        const ready = this.battleReady;
        if (!ready) return true;
        void ready.then(() => undefined, () => undefined).then(() => {
            if (this.battleIntro === intro) intro.ready = true;
        });
        return false;
    }

    private finishBattleIntro(): void {
        const intro = this.battleIntro;
        this.battleIntro = null;
        this.battleIntroLeftover = null;
        if (intro) this.restoreBattleIntroScene(intro.hud);
        else this.restoreBattleIntroScene([]);
        this.sendIntent({ kind: TerritoryIntent.CancelBattleStart });
    }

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

    private restoreBattleIntroScene(hud: readonly ITerritoryBattleIntroHud[]): void {
        for (const handle of hud) releaseIntroHud(handle);
        if (this.mapView.isValid) this.mapView.endBattleIntro();
        this.setBattleCoverShown(false);
    }

    private writeBattleIntroFx(fx: ITerritoryBattleIntroFx): void {
        const intro = this.battleIntro;
        if (!intro) return;
        const distance = intro.pushPx * fx.uiPush;
        for (const handle of intro.hud) applyIntroHud(handle, distance, fx.uiOpacity);
        if (this.mapView.isValid) this.mapView.applyBattleIntro(fx);
    }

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
        const chapterChanged = state.chapterId !== this.lastRenderedChapter;
        const firstClearEdge = state.chapterCleared && !this.lastRenderedChapterCleared
            && !chapterChanged;
        const clearSignal = state.chapterClearPending || firstClearEdge;
        if (clearSignal && state.chapterCleared) this.chapterClearFollowup = true;
        if (chapterChanged && !this.chapterSwitch) {
            if (this.chapterClearFollowup) {
                this.chapterClearFollowup = false;
                this.chapterClearSwitch = { from: this.lastRenderedChapter, to: state.chapterId };
                this.chapterSwapPending = true;
                return;
            }
            if (this.mapView?.chapterClearPlaying) {
                this.chapterSwapPending = true;
                return;
            }
        }
        if (chapterChanged && this.chapterSwitch?.deferRender
            && (this.chapterSwitch.phase === TerritoryChapterSwitchPhase.Lead
                || this.chapterSwitch.phase === TerritoryChapterSwitchPhase.Cover)) {
            this.chapterSwapPending = true;
            return;
        }
        if (!this.firstReadyNotified) {
            this.firstReadyNotified = true;
            EventMgr.instance.emit(TerritoryViewEvent.Presented);
        }
        const resetScroll = state.chapterId !== this.lastRenderedChapter;
        if (resetScroll) {
            this.alignViewportLayout();
            this.syncMapInsets();
            this.guideFocusCell = null;
            this.guideCell = null;
            this.guideMode = null;
            this.guidePendingCell = null;
            this.guidePendingDelay = 0;
            this.previewGuideCameraPushed = false;
            this.previewGuideCameraHeld = false;
            this.previewGuideStepShown = false;
        }
        this.lastRenderedChapter = state.chapterId;
        this.lastRenderedChapterCleared = state.chapterCleared;

        this.mapView.renderMap({
            chapterId: state.chapterId,
            isInitialCellSync: state.isInitialCellSync,
            chapterEntryVisible: this.chapterEntryVisible !== false,
            map: state.map,
            layout: state.layout,
            art: this.lazyArtOf(state.art),
            playerPortrait: this.playerPortrait,
            playerLevel: this.playerProfileSource?.().level ?? 0,
            monsterPatrols: state.monsterPatrols,
            bossGuards: state.bossGuards,
            rescueHeroes: state.rescueHeroes,
            rescueBubbles: state.rescueBubbles,
            patrolPassedCells: state.patrolPassedCells,
            mainRoadCells: state.mainRoadCells,
            conditionBubbles: state.conditionBubbles,
            bubbleAlternation: state.bubbleAlternation,
            bonusCards: state.bonusCards,
            startModel: state.startModel ?? null,
            progress: state.progress,
            revealedCells: state.revealedCells,
            previewCells: state.previewCells,
            siteOpenableCells: state.siteOpenableCells,
            stationStates: state.stationStates,
            lockBlockedCells: state.lockBlockedCells,
            stageByCell: state.stageByCell,
            stageRewards: state.stageRewards ?? [],
            randomResourceOpenableCells: state.randomResourceOpenableCells,
            pendingRandomResourceCells: state.pendingRandomResourceCells,
            pendingFixedResourceCells: state.pendingFixedResourceCells,
            victoryClaimCells: state.victoryClaimCells,
            wallet: state.wallet,
            chapterCleared: state.chapterCleared,
            chapterClearPending: clearSignal,
        });
        this.armPreviewGuide(state);
        if (resetScroll) {
            const focus = this.focusCell;
            this.focusCell = null;
            const returnCamera = this.returnCamera ?? null;
            this.returnCamera = null;
            const cellId = focus && focus.chapterId === state.chapterId
                ? focus.cellId
                : territoryDefaultCameraCell(
                    state.map.sites, state.stageByCell, state.progress, state.map.startCellId);
            if (returnCamera && returnCamera.chapterId === state.chapterId) {
                this.restoreTerritoryCamera(returnCamera);
            } else {
                this.mapView.resetMapZoom();
                this.scrollToCell(cellId, state.layout, 0, 0);
                if (focus && focus.chapterId === state.chapterId) this.queueVictoryAdvance(cellId);
            }
        }
        if (!resetScroll) this.syncGuideAdvance(state);
        this.syncActivatableChests(state, resetScroll);
        this.emitChestDropFlight(state.victoryBattleCells, state.map.sites);
        this.renderDetail(state.detail);
    }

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

    private emitChestDropFlight(
        claimCells: readonly number[] | null | undefined,
        sites: readonly TerritorySite[] | null | undefined,
    ): void {
        if (!claimCells?.length) return;
        const cells = sites ?? [];
        const pvpCell = claimCells.find((cellId) => cells.some(
            (site) => site.cellId === cellId && site.type === TERRITORY_SITE_TYPE.AsyncPvp));
        if (pvpCell === undefined) {
            console.info(`[ChestDrop] 回城边沿：格 ${claimCells.join('/')} 不是异步 PVP 据点，不播宝箱飞行`);
            return;
        }
        const cellId = pvpCell;
        const origin = this.mapView?.cellWorldPoint(cellId) ?? null;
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

    private async loadMonsterBoxArt(): Promise<void> {
        const chests = new Map<number, SpriteFrame>();
        for (let lv = 1; lv <= 4; lv += 1) {
            try {
                chests.set(lv, await this.assets.load(territoryMonsterBoxArtPath(lv), SpriteFrame));
            } catch {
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

    private closePopup<T extends PopupBase>(cls: new () => T): void {
        PopupManager.inst.get(cls)?.close();
    }

    private renderLevelInfo(content: ITerritoryLevelInfoContent): void {
        this.detailCoordinator?.renderLevelInfo(content);
    }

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
            panel.applyContent(this.levelTipContentOf(content));
            void this.prefillLevelTipIcons(content, revision);
        });
    }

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

    private scrollToCell(
        cellId: number,
        layout: ITerritoryMapLayout,
        retry = 0,
        seconds = TERRITORY_MAP_SCROLL_SECONDS,
    ): void {
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return;
        const size = viewport.contentSize;
        const offset = territoryMapOffsetForCell(layout, cellId, size, {
                paddingBottom: this.mapView?.contentPaddingBottom,
                paddingTop: this.mapView?.contentPaddingTop,
                zoom: this.mapView?.zoom,
        });
        this.mapScrollView.stopAutoScroll();
        this.mapScrollView.scrollToOffset(new Vec2(offset.x, offset.y), seconds, true);
        this.applyGuideShakeTarget(cellId);
        if ((size.width <= 0 || size.height <= 0) && retry < 3) {
            this.scheduleOnce(() => {
                if (this.state?.layout === layout) this.scrollToCell(cellId, layout, retry + 1, seconds);
            }, 0);
        }
    }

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

    private detachMapScrollWheel(): void {
        this.scheduleOnce(() => {
            const scroll = this.mapScrollView;
            if (!scroll?.isValid) return;
            const handler = (scroll as unknown as { _onMouseWheel?: unknown })._onMouseWheel;
            if (typeof handler !== 'function') return;
            scroll.node.off(Node.EventType.MOUSE_WHEEL, handler as never, scroll, true);
        }, 0);
    }

    private canZoomMap(): boolean {
        return !!this.mapView?.isValid && !!this.state && !this.mapScrollLocked;
    }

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
        if (!this.mapZoomPinching) {
            if (this.mapTouchCount(event) >= 2) this.beginMapPinch(event);
            return;
        }
        const touches = event.getAllTouches();
        const distance = this.mapTouchDistance(touches);
        if (!(distance > 0) || !(this.pinchStartDistance > 0)) return;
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

    private mapViewportLocal(uiPoint: Readonly<{ x: number; y: number }>): Readonly<{ x: number; y: number }> | undefined {
        const viewport = this.viewportTransform;
        if (!viewport?.isValid) return undefined;
        const scratch = this.zoomAnchorScratch ?? (this.zoomAnchorScratch = new Vec3());
        scratch.set(uiPoint.x, uiPoint.y, 0);
        const local = viewport.convertToNodeSpaceAR(scratch);
        return local ? { x: local.x, y: local.y } : undefined;
    }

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
        this.guideCell = mode === null ? null : cellId;
        this.guideMode = mode;
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        mapView.setGuideShakeTarget(mode === null ? null : cellId, mode);
    }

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

    private syncActivatableChests(state: ITerritoryRenderState, resetScroll: boolean): void {
        const map = state.map;
        const progress = state.progress;
        if (!map || !progress) return;
        const sites = map.sites ?? [];
        const next = new Set<number>();
        if (sites.length > 0) {
            const muted = territoryNodeMutedCells(sites);
            const revealed = state.revealedCells ?? [];
            for (let i = 0; i < sites.length; i++) {
                const site = sites[i];
                if (!isTerritoryActivatableChest(progress, site, muted)) continue;
                if (revealed.indexOf(site.cellId) < 0) continue;
                next.add(site.cellId);
            }
        }
        const previous = this.activatableChests;
        this.activatableChests = next;
        if (resetScroll || !this.activatableChestsTracked) {
            this.activatableChestsTracked = true;
            return;
        }
        let target = -1;
        for (const cellId of next) {
            if (previous.has(cellId)) continue;
            if (target < 0 || cellId < target) target = cellId;
        }
        if (target < 0) return;
        if (this.guideCell === target) return;
        this.guidePendingCell = target;
    }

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
        if (step.keepShaking || step.nextCellId === null) return;
        mapView.setGuideShakeTarget(null, null);
        this.guideCell = null;
        this.guideMode = null;
        this.guidePendingCell = step.nextCellId;
        this.guidePendingDelay = TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS;
    }

    private stepGuideAdvance(dt: number): void {
        const cellId = this.guidePendingCell;
        if (cellId === null) return;
        const state = this.state;
        const mapView = this.mapView;
        if (!state || !mapView || !state.layout) return;
        if (this.chapterSwapPending || this.chapterSwitch || this.chapterClearSwitch) return;
        if (this.battlePrelude || this.battleIntro) return;
        if (mapView.isChestPlaying || mapView.chapterClearPlaying) return;
        if (this.previewGuideCameraHeld) return;
        if (this.guidePendingDelay > 0) {
            const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
            this.guidePendingDelay = Math.max(0, this.guidePendingDelay - step);
            return;
        }
        this.guidePendingCell = null;
        this.guidePendingDelay = 0;
        this.scrollToCell(cellId, state.layout);
    }

    private topHudBottom(viewport: UITransform): number {
        const hud = this.hostHudRefs?.topHudTransform;
        if (!hud?.isValid) return 0;
        const hudBox = hud.getBoundingBoxToWorld();
        const viewportBox = viewport?.getBoundingBoxToWorld();
        if (!hudBox || !viewportBox) return 0;
        const distance = viewportBox.yMax - hudBox.yMin;
        return Number.isFinite(distance) ? Math.max(0, distance) : 0;
    }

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
        const bottomInset = this.bottomHudInset(viewport) ?? TERRITORY_MAP_BOTTOM_INSET;
        this.mapView.setContentPaddingBottom(
            territoryMapContentPaddingBottom(viewport.height, bottomInset));
        this.mapView.setContentPaddingTop(territoryMapContentPaddingTop(hudBottom));
    }

    private isHostHudAnimating(): boolean {
        if (this.battleIntro) return true;
        const topNode = this.hostHudRefs?.topHudTransform?.node;
        const topWidget = topNode?.isValid ? topNode.getComponent?.(Widget) : null;
        return !!topWidget?.isValid && topWidget.enabled === false;
    }

    private scheduleInsetRetry(): void {
        if (this.insetRetryCount >= 20) return;
        this.insetRetryCount += 1;
        this.scheduleOnce?.(this.remapMapInsets, 0.15);
    }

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

    private reconcileScrollViewBounds(): void {
        const scroll = this.mapScrollView as (ScrollView & { _calculateBoundary?: () => void }) | null;
        if (!scroll?.isValid) return;
        scroll.stopAutoScroll?.();
        scroll._calculateBoundary?.();
    }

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

    private resolveBottomNav(): Node | null {
        const nav = this.hostHudRefs?.bottomNav;
        return nav?.isValid ? nav : null;
    }

    private bindMapInsetResize(): void {
        if (this.mapInsetResizeBound) return;
        if (!this.mapScrollView?.isValid || !this.mapView?.isValid) return;
        this.mapInsetResizeBound = true;
        view?.on?.('canvas-resize', this.onCanvasResize, this);
        this.viewportTransform?.node?.on?.(Node.EventType.SIZE_CHANGED, this.onViewportSizeChanged, this);
    }

    private onViewportSizeChanged(): void {
        if (this.syncingViewportAlignment || this.suspended) return;
        const viewport = this.viewportTransform;
        if (viewport?.isValid) this.mapView?.setViewportSize(viewport.width, viewport.height);
        this.scheduleOnce?.(this.remapMapInsets, 0);
    }

    private onCanvasResize(): void {
        this.scheduleOnce(this.remapMapInsets, 0);
    }

    private remapMapInsets(): void {
        if (this.suspended) return;
        this.alignViewportLayout();
        this.syncMapInsets();
    }

    private guideFocusKey = '';
    private guideFocusCell: number | null = null;
    private previewGuideAnchor = 0;
    private previewGuideRequested = false;
    private previewGuideCameraPushed = false;
    private previewGuideCameraHeld = false;
    private previewGuideStepShown = false;
    private previewGuideTraceKey = '';
    private chestPresentationWatchdog: (() => void) | null = null;
    private chestHandOffTimer: (() => void) | null = null;
    private readonly chestRetries = new Map<() => void, (ready: boolean) => void>();
    private gainPresentationTimer: (() => void) | null = null;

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
        if (previousCell !== null && candidates.includes(previousCell)) {
            const node = visible(previousCell);
            if (node) {
                this.guideFocusCell = previousCell;
                return node;
            }
        }
        for (const cellId of candidates) {
            const node = visible(cellId);
            if (!node) continue;
            this.guideFocusCell = cellId;
            return node;
        }
        return null;
    }

    isGuideFocusLevelFallback(focusNode: string): boolean {
        const state = this.state;
        return !!state && isGuideRescueLevelFallback(focusNode, state);
    }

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

    private armPreviewGuide(state: ITerritoryRenderState): void {
        const previewCells = state.previewCells;
        if (!previewCells || previewCells.length === 0) return;
        const anchor = previewGuideAnchorCell(
            previewCells, state.stageByCell, PREVIEW_GUIDE_LEVEL_ID, state.map?.sites,
        );
        if (!(anchor > 0)) {
            this.tracePreviewGuide('anchor-missing', {
                cells: previewCells.length, level: PREVIEW_GUIDE_LEVEL_ID,
            });
            return;
        }
        if (anchor === this.previewGuideAnchor) return;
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
        this.previewGuideCameraPushed = true;
        this.previewGuideCameraHeld = true;
        this.previewGuideStepShown = false;
        this.tracePreviewGuide('push', { anchor, cells: previewCells.length });
        this.scheduleOnce(() => this.startPreviewGuideCamera(anchor), 0);
    }

    private startPreviewGuideCamera(cellId: number, retry = 0): void {
        const state = this.state;
        const viewport = this.viewportTransform;
        const scrollView = this.mapScrollView;
        if (!this.previewGuideCameraPushed || !state?.layout || !state.map
            || !viewport?.isValid || !scrollView?.isValid) {
            this.tracePreviewGuide('camera-aborted', { reason: 'state' });
            this.previewGuideCameraPushed = false;
            this.previewGuideCameraHeld = false;
            return;
        }
        const size = viewport.contentSize;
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
            this.scrollToCell(cellId, state.layout);
        } else {
            this.mapView?.setMapZoom(frame.zoom);
            const offset = territoryMapOffsetForPoint(state.layout, frame, size, {
                lift: 0,
                paddingBottom: this.mapView?.contentPaddingBottom,
                paddingTop: this.mapView?.contentPaddingTop,
                zoom: this.mapView?.zoom ?? frame.zoom,
            });
            scrollView.stopAutoScroll();
            scrollView.scrollToOffset(new Vec2(offset.x, offset.y), TERRITORY_MAP_SCROLL_SECONDS, true);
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

    holdPreviewGuideCamera(): void {
        this.previewGuideCameraHeld = true;
        this.previewGuideStepShown = true;
    }

    restorePreviewGuideCamera(): void {
        this.previewGuideCameraHeld = false;
        this.previewGuideStepShown = false;
        if (!this.previewGuideCameraPushed) return;
        this.previewGuideCameraPushed = false;
        const state = this.state;
        const viewport = this.viewportTransform;
        const scrollView = this.mapScrollView;
        if (!state?.map || !viewport?.isValid || !scrollView?.isValid) return;
        const size = viewport.contentSize;
        if (size.width <= 0 || size.height <= 0) return;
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

    getGuideFocusExtraNodes(focusNode: string): readonly Node[] {
        const levelFocus = /^Map\/Level_\d+$/.test(focusNode);
        if (!levelFocus && focusNode !== 'Map/Chest_Rescue') return EMPTY_GUIDE_EXTRA;
        const cellId = this.guideFocusCell;
        if (cellId === null) return EMPTY_GUIDE_EXTRA;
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
        this.cancelChestPresentationWatchdog();
        this.cancelGainPresentationTimer();
        if (!rewards.length) {
            this.endChestPresentation();
            return;
        }
        void this.playHeroBadges(rewards);
        const cellId = originCellId ?? null;
        if (presentation?.popup === true) {
            this.openChestPresentation();
            FW.ShowReward(rewards.map((reward) => ({
                resId: reward.resId,
                number: reward.amount,
            })) as unknown as CmdGoods[], presentation.chest === false ? { soundKey: GAME_AUDIO.randomTile } : undefined);
            return;
        }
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
        this.presentChestRewards(rewards, cellId, tier, presentation?.monsterBoxSettle,
            presentation?.shards === true);
    }

    private readonly onChestTapIntent = (event: { readonly intent?: TerritoryIntentEvent }): void => {
        const intent = event?.intent;
        if (!intent || intent.kind !== TerritoryIntent.SiteTap) return;
        const state = this.state;
        const progress = state?.progress;
        if (!state || !progress) return;
        if (!isTerritoryChestActionable(state, intent.cellId)) return;
        if (!progress.isCellUnlocked(intent.cellId) || progress.isOwned(intent.cellId)) return;
        this.openChestPresentation();
    };

    private openChestPresentation(): void {
        this.cancelChestPresentationWatchdog();
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: true });
        const timer = (): void => {
            this.chestPresentationWatchdog = null;
            console.warn('[MainTerritoryMap] 开箱演出窗口超时（未收到奖励回包），交还引导层');
            EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
        };
        this.chestPresentationWatchdog = timer;
        this.scheduleOnce(timer, CHEST_PRESENTATION_WATCHDOG_MS / 1000);
    }

    private cancelChestPresentationWatchdog(): void {
        if (this.chestPresentationWatchdog === null) return;
        this.unschedule(this.chestPresentationWatchdog);
        this.chestPresentationWatchdog = null;
    }

    private holdGainPresentation(holdMs: number): void {
        this.cancelGainPresentationTimer();
        if (!this.isValid || !(holdMs > 0)) {
            this.endChestPresentation();
            return;
        }
        const timer = (): void => {
            this.gainPresentationTimer = null;
            this.endChestPresentation();
        };
        this.gainPresentationTimer = timer;
        this.scheduleOnce(timer, (holdMs + GAIN_PRESENTATION_SETTLE_MS) / 1000);
    }

    private cancelGainPresentationTimer(): void {
        if (this.gainPresentationTimer === null) return;
        this.unschedule(this.gainPresentationTimer);
        this.gainPresentationTimer = null;
    }

    private endChestPresentation(): void {
        this.cancelChestPresentationWatchdog();
        this.cancelGainPresentationTimer();
        this.chestRetries.forEach((resolve, timer) => {
            this.unschedule(timer);
            resolve(false);
        });
        this.chestRetries.clear();
        if (this.chestHandOffTimer !== null) {
            this.unschedule(this.chestHandOffTimer);
            this.chestHandOffTimer = null;
        }
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
    }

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

    private async ensureHeroBadgeCard(rarity: number | undefined): Promise<void> {
        const name = territoryHeroBadgeFrameName(rarity);
        if (this.heroBadgeCardFrames.has(name)) return;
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

    private async ensureHeroBadge(): Promise<HeroFragmentBadge | null> {
        if (this.heroBadge) return this.heroBadge;
        const refs = this.hostHudRefs;
        const navBar = refs?.bottomNav;
        const button = refs?.heroTab;
        if (!navBar?.isValid || !button?.isValid) return null;
        const prefab = await this.assets.load(HERO_FRAGMENT_BADGE_PREFAB, Prefab).catch(() => null);
        if (!prefab || !this.isValid) return null;
        const node = instantiate(prefab);
        const badge = node.getComponent(HeroFragmentBadge);
        if (!badge) {
            node.destroy();
            return null;
        }
        badge.attach(navBar, button);
        this.heroBadge = badge;
        return badge;
    }

    private rewardFxRoot(): Node | null {
        const root = this.hostHudRefs?.rewardFxRoot;
        return root?.isValid ? root : null;
    }

    private async playCellGains(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId: number | null,
    ): Promise<number> {
        const cellId = originCellId;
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
        const frameByResId = new Map(entries.map((entry) => [entry.resId, entry.frame]));
        for (const gain of gains) {
            this.mapView.setGainIcon(gain.resId, frameByResId.get(gain.resId) ?? null);
        }
        const amount = gains.reduce((sum, gain) => sum + gain.amount, 0);
        const played = this.mapView.playResourceGain(cellId, gains, { frame: readoutFrame, amount });
        if (!played) return 0;
        void AudioMgr.instance.playSound(GAME_AUDIO.randomTile, this.controllerResources.scope);
        let seconds = Math.max(
            territoryBurstTotalSeconds(territoryBurstCountForTotal(amount)),
            TERRITORY_GAIN_SECONDS,
        );

        const heroEntries = entries.filter((entry) => isTerritoryHeroRewardResId(entry.resId));
        if (heroEntries.length) {
            this.mapView.mountRewardFxLayer(this.rewardFxRoot());
            const heroButton = this.hostHudRefs?.heroTab ?? null;
            this.mapView.setHeroRewardTargetWorld(this.heroTabWorldPositionOf(heroButton));
            this.mapView.setHeroRewardLandedHandler(() => {
                if (heroButton?.isValid) heroButton.playHitFeedback();
            });
            const flying = this.mapView.playHeroRewardFlight(cellId, heroEntries);
            if (flying) seconds = Math.max(seconds, territoryHeroFlightTotalSeconds(
                territoryHeroFlightCountOf(heroEntries.length)));
        }
        return Math.round(seconds * 1000);
    }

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
        shardsOnly = false,
    ): void {
        if (!rewards.length) return;
        EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: true });
        void this.runChestOpening(rewards, cellId, tier, readout, shardsOnly);
    }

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
            if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
            const timer = (): void => {
                this.chestHandOffTimer = null;
                if (!this.isValid) {
                    EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
                    return;
                }
                publishRewards();
            };
            this.chestHandOffTimer = timer;
            this.scheduleOnce(timer, CHEST_HANDOFF_SETTLE_MS / 1000);
        };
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
        const heroEntries = entries.filter((entry) => isTerritoryHeroRewardResId(entry.resId));
        if (shardsOnly || chapterId !== this.lastRenderedChapter || this.mapView.isChestPlaying) {
            if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
            this.flyHeroRewardsWithoutChest(cellId, heroEntries);
            publishRewards();
            return;
        }
        this.prepareHeroRewardFlight();
        const started = readout
            ? await this.playSettleChestOpen(cellId, tier, entries, heroEntries, handOff, readout)
            : this.mapView.playChestOpen(cellId, tier, entries, heroEntries, handOff, readout);
        if (!this.isValid || this.suspended) return;
        if (started) return;
        if (this.rescueAfterDialogOf(cellId)) this.mapView.playRescueHeroPop(cellId);
        this.flyHeroRewardsWithoutChest(cellId, heroEntries);
        publishRewards();
    }

    private prepareHeroRewardFlight(): void {
        this.mapView.mountRewardFxLayer(this.rewardFxRoot());
        const heroButton = this.hostHudRefs?.heroTab ?? null;
        this.mapView.setHeroRewardTargetWorld(this.heroTabWorldPositionOf(heroButton));
        this.mapView.setHeroRewardLandedHandler(() => {
            if (heroButton?.isValid) heroButton.playHitFeedback();
        });
    }

    private flyHeroRewardsWithoutChest(cellId: number, heroEntries: readonly ITerritoryChestIconEntry[]): void {
        if (!heroEntries.length) return;
        this.prepareHeroRewardFlight();
        this.mapView.playHeroRewardFlight(cellId, heroEntries);
    }

    private rescueAfterDialogOf(cellId: number): string {
        const rule = this.state?.chestRescueRules?.get(Number(cellId)) ?? null;
        return rule?.afterDialogId ?? '';
    }

    private playRescueAfterDialog(cellId: number): void {
        const dialogId = this.rescueAfterDialogOf(cellId);
        if (!dialogId) return;
        requestGuideEventStep(dialogId);
    }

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
            const ready = await new Promise<boolean>((resolve) => {
                const timer = (): void => {
                    this.chestRetries.delete(timer);
                    resolve(true);
                };
                this.chestRetries.set(timer, resolve);
                this.scheduleOnce(timer, CHEST_SETTLE_PLAY_RETRY_MS / 1000);
            });
            if (!ready || !this.isValid || this.suspended) return false;
        }
        return false;
    }

    private heroTabWorldPositionOf(button: TabButton | null): Vec3 | null {
        const transform = button?.isValid ? button.iconTransform : null;
        if (!transform?.isValid) return null;
        return transform.convertToWorldSpaceAR(new Vec3(0, 0, 0), new Vec3());
    }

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

    private async ensureFxIcon(resId: number): Promise<void> {
        if (this.fxIcons.has(resId)) return;
        let frame: SpriteFrame | null = null;
        try {
            const fxPath = rewardFxIconPathOf(resId, await this.ensureFxIconQuery());
            if (fxPath) {
                frame = await this.ensureFxArtFrame(spriteFramePathOf(fxPath));
            } else {
                await this.ensureRewardIcon(resId);
                frame = this.rewardIcons.get(resId) ?? null;
            }
        } catch {
            frame = null;
        }
        this.fxIcons.set(resId, frame ?? null);
    }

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

    private ensureFxArtFrame(path: string): Promise<SpriteFrame | null> {
        let pending = this.fxArtFrames.get(path);
        if (!pending) {
            pending = this.assets.load(path, SpriteFrame).catch(() => null);
            this.fxArtFrames.set(path, pending);
        }
        return pending;
    }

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
        FW.ShowReward(popup.map((reward) => ({
            resId: reward.resId,
            number: reward.amount,
        })) as unknown as CmdGoods[]);
    }

}
