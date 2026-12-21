import { devLog } from '../../framework/log/DevLog';
import { _decorator, Button, Component, EventTouch, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec2, Vec3 } from 'cc';
import type { IControllerResources } from '../../framework/controller/ControllerBase';
import { ResourceScope } from '../../core/asset/ResourceScope';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import { GameRoute } from '../../core/runtime/GameRoute';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import { FW } from '../../framework/FW';
import { EventMgr } from '../../framework/event/EventMgr';
import { ZC_BATTLE_TYPE_CHAPTER, ZC_CHAPTER_BATTLE_SUB_TREASURE } from '../battle/BattleStartModel';
import type { IMatchingEntryParams } from '../matching/MatchTypes';
import { spriteFramePathOf } from '../ArtPaths';
import { itemQualityFrameRelPath } from '../itemdetail/ItemDetailArtLoader';
import { qualityNameOf } from '../itemdetail/ItemDetailTable';
import { ChestBar } from './ChestBar';
import { PopupManager } from '../../framework/ui/PopupManager';
import { ChestDetailPanel, type IChestDetailContent } from './ChestDetailPanel';
import { CHEST_EVENTS } from './ChestEvents';
import { ChestDropFlightView } from './ChestDropFlightView';
import { uiIdleShakeFactor } from '../../framework/ui/IdleShake';
import { ChestEntryFx } from './ChestEntryFx';
import { chestDropHitScale, type IChestDropPoint } from './ChestDropFlight';
import { CHEST_EMPTY_SLOT_STAMINA_COST, CHEST_SLOT_COUNT, ChestActionRoute, ChestSlotAction, ChestSlotState, chestActionCaption, chestActionRoute, chestEntryEmptySlotsHinted, chestEntryIdleShakeHinted, formatChestCountdown, type IChestDetailData, type IChestSlotData } from './ChestTypes';
import { NewTreasureRepository } from './NewTreasureRepository';
import { MainTaskEntry } from '../maintask/MainTaskEntry';
import type { ITerritoryHostHudRefs, MainTerritoryMap } from './MainTerritoryMap';
import { TerritoryBattleIntroDir } from '../territory/view/TerritoryBattleIntro';
import { GameNet } from '../net/GameNet';
import { ChapterSelectPanel } from './ChapterSelectPanel';
import { loadChapterSelectRows } from '../territory/application/ChapterSelectLoader';
import { TerritoryChapterInfoRepository } from '../territory/application/TerritoryChapterInfoRepository';
import { createTerritorySaveStore, readTerritorySaveOwner } from '../territory/application/TerritorySaveStoreAdapter';
import type { TerritorySaveStore } from '../territory/model/TerritorySaveStore';
import { TerritoryUiEvent, TerritoryViewEvent, type ITerritoryRenderEvent, TerritoryIntent } from '../territory/application/TerritoryEvents';
import type { ITerritoryProgressView } from '../territory/application/TerritoryViewState';
import type { TerritoryCampaignStage } from '../territory/model/TerritoryCampaignConfig';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { toCount } from '../net/RequestGuard';
import { battleLevelPassDetail, isLevelPassed } from './BattleLevelPassed';
import {
    CHEST_ENTRY_IDLE_SHAKE_DEG,
    CHEST_ENTRY_POP_SECONDS,
    activatedTerritoryLevelIds,
    chestEntryPopScale,
    inspectChestEntryConditions,
    isChestEntryVerdictProvisional,
    isTerritoryLevelActivatedInTerritory,
    isTerritoryLevelPassedInTerritory,
    passedTerritoryLevelIds,
    resolveChestEntryGate,
    territoryLevelCellsInChapter,
} from './ChestEntryGate';
import { resolveQuickFindGate } from './QuickFindGate';
import { requestGuideEventStep, reportGuideComplete } from '../guide/application/GuideEvents';
import { CHEST_GUIDE_DIALOGS, CHEST_GUIDE_START_DELAY_SECONDS } from './ChestGuideConfig';
import { EMPTY_ENTRANCE_PLAYER_STATE, type EntrancePlayerState, type EntranceVisibleRow } from './MainEntranceVisible';
import { MainHudIntroPlayer } from './MainHudIntro';

import { OPEN_TABLE } from '../../core/config/TableNames';
const { ccclass, property } = _decorator;

const CHEST_BLANK_TOUCH_TOLERANCE = 12;

const MAIN_PAGE_TEXTS = {
    treasureUnavailable: '宝箱数据暂不可用',
    treasureLoadFailed: '宝箱数据加载失败',
    networkUnavailable: '网络未连接',
    actionFailed: '操作失败，请稍后重试',
    openProtocolMissing: '开箱协议消息号未配置',
    bossMapUnavailable: '关卡地图未就绪',
    chestAlreadyUnlocking: '已经在解锁其他宝箱',
} as const;

enum TreasureActionKind {
    Activate = 'activate',
    FastOpen = 'fastOpen',
    Open = 'open',
}

@ccclass('MainPage')
export class MainPage extends Component {
    private static chestEntryCelebrated = false;
    private static chestEntryWaitingLogged = false;
    private static readonly chestEntryDetailLog = false;
    @property({ type: Node, tooltip: 'BeginGame：快速寻敌按钮' })
    startButton: Node = null;

    @property({ type: Node, tooltip: 'TopHud：主界面顶栏（引导隐藏 / 右上入口锁定）' })
    topHud: Node = null!;

    @property({ type: Node, tooltip: 'BottomHud：主界面底栏（引导隐藏 / 任务入口宿主）' })
    bottomHud: Node = null!;

    @property({ type: Node, tooltip: 'BottomHud/MainTaskEntry：主线任务入口（嵌套 prefab 根）' })
    mainTaskEntry: Node = null!;

    @property({ type: [Node], tooltip: 'TopHud 下 5-4 前锁定的入口排（无 MainTopHudToggle 时兜底）' })
    guideTopEntries: Node[] = [];

    @property({ type: Node, tooltip: 'BeginGame/PreviousChapter：章节选择入口（左侧）' })
    previousChapterButton: Node = null!;

    @property({ type: Node, tooltip: 'BeginGame/NextChapter：章节选择入口（右侧）' })
    nextChapterButton: Node = null!;

    @property({ type: Node, tooltip: 'ChestEntry：打开 / 收起底部宝箱栏' })
    chestToggle: Node = null;

    @property({ type: UITransform, tooltip: 'ChestEntry 的 UITransform：供宝箱掉落飞行定位' })
    chestToggleTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: 'ChestEntry 的 Sprite：供宝箱掉落飞行复用贴图' })
    chestToggleSprite: Sprite = null!;

    @property({ type: Node, tooltip: '__ChestBlankClose：宝箱栏展开时用于点空白收起的全屏透明接收层' })
    chestBlankCatcher: Node = null!;

    @property({ type: Sprite, tooltip: 'BottomHud/Cell0：第一个宝箱数量格' })
    chestCell0: Sprite = null!;

    @property({ type: Sprite, tooltip: 'BottomHud/Cell1：第二个宝箱数量格' })
    chestCell1: Sprite = null;

    @property({ type: Sprite, tooltip: 'BottomHud/Cell2：第三个宝箱数量格' })
    chestCell2: Sprite = null;

    @property({ type: Sprite, tooltip: 'BottomHud/Cell3：第四个宝箱数量格' })
    chestCell3: Sprite = null;

    @property({ type: SpriteFrame, tooltip: '宝箱数量格：已占用（绿色）' })
    chestCellFilled: SpriteFrame = null;

    @property({ type: SpriteFrame, tooltip: '宝箱数量格：空闲（灰色）' })
    chestCellEmpty: SpriteFrame = null;

    @property({ type: ChestBar, tooltip: 'ChestBar：底部宝箱栏（4 格，蓝湖「塔防主界面-2」）' })
    chestBar: ChestBar = null!;

    @property({ type: UITransform, tooltip: 'TopHud 的 UITransform：供领地视口测算顶边距' })
    topHudTransform: UITransform = null!;

    @property({ type: UITransform, tooltip: 'BeginGame 的 UITransform：供领地视口测算底边距' })
    beginGameTransform: UITransform = null!;

    @property({ type: UITransform, tooltip: 'ChestBar 的 UITransform：供领地视口测算底边距' })
    chestBarTransform: UITransform = null!;

    @property({ type: MainTaskEntry, tooltip: 'BottomHud/MainTaskEntry 组件：提供任务入口视口边界变换' })
    mainTaskEntryView: MainTaskEntry = null!;

    @property({ type: MainHudIntroPlayer, tooltip: 'ArenaRoot 的入场播放器（模块 / 透明度 / Widget 全绑在 prefab）' })
    hudIntro: MainHudIntroPlayer = null!;

    @property({ type: [UIOpacity], tooltip: '进战斗过场向左推出的 HUD UIOpacity（PlayerCard / LeftList）' })
    battleIntroLeftOpacities: UIOpacity[] = [];

    @property({ type: [UIOpacity], tooltip: '进战斗过场向右推出的 HUD UIOpacity（EntryBar / ResBarLayer / RightList / OSRankEntry / ChestBar）' })
    battleIntroRightOpacities: UIOpacity[] = [];

    @property({ type: [UIOpacity], tooltip: '进战斗过场向下推出的 HUD UIOpacity（BeginGame / BottomHud）' })
    battleIntroDownOpacities: UIOpacity[] = [];

    hasTerritoryMap = false;
    territoryMap: MainTerritoryMap | null = null;
    private territoryPresented = false;
    private hudIntroInitialized = false;
    private treasureRepository: NewTreasureRepository = new NewTreasureRepository((goods) => {
        EventMgr.instance.emit(CHEST_EVENTS.REWARDS, { goods });
    });
    private ownsTreasureRepository = true;
    private readonly onTreasureSlotsChanged = (slots: readonly IChestSlotData[]): void => {
        this.renderTreasureDisplay(slots);
    };
    private currentChapterId = 0;
    private chapterSelectLoading = false;
    private detailSlot = 0;
    private dropFxHost: Node | null = null;
    private readonly chestBlankTouchStart = new Vec2();
    private chestEntryUnlocked = false;
    private chestEntryGateSettled = false;
    private quickFindUnlocked = false;
    private stagePopupMasked = false;
    private territoryStageByCell: ReadonlyMap<number, TerritoryCampaignStage> | null = null;
    private territoryProgress: ITerritoryProgressView | null = null;
    private territorySaveStore: TerritorySaveStore | null = null;
    private passedTerritoryLevels: Set<number> | null = null;
    private activatedTerritoryLevels: Set<number> | null = null;
    private chestEntryPopStartedAt = 0;
    private chestEntryPopping = false;
    private chestDropFlight: ChestDropFlightView | null = null;
    private chestEntryFx: ChestEntryFx | null = null;
    private chestDropPlayed = false;
    private chestDropArmed = false;
    private chestDropOrigin: IChestDropPoint | null = null;
    private chestDropPending = false;
    private chestDropHitElapsed = -1;
    private chestDropHitBaseX = 1;
    private chestDropHitBaseY = 1;
    private chestIdleShakeActive = false;
    private chestIdleShakeClock = 0;
    private chestIdleShakeAngle = 0;
    private get assets() { return this.presentationResources.assets; }
    private readonly chestIconCache = new Map<string, SpriteFrame>();
    private presentationResources: IControllerResources = null!;
    initialize(resources: IControllerResources, sharedTreasureRepository?: NewTreasureRepository): void {
        this.presentationResources = resources;
        if (sharedTreasureRepository && sharedTreasureRepository !== this.treasureRepository) {
            if (this.ownsTreasureRepository) this.treasureRepository.dispose();
            this.treasureRepository = sharedTreasureRepository;
            this.ownsTreasureRepository = false;
        }
    }
    setDropFxHost(host: Node | null): void { this.dropFxHost = host; }

    suspendForTabSwitch(): void {
        if (this.chestBar?.opened) this.setChestPanelOpen(false);
        if (this.detailSlot > 0) PopupManager.inst.get(ChestDetailPanel)?.close();
    }

    resumeFromTabSwitch(): void {
        this.refreshTreasureDisplay();
        this.refreshOpenGates();
    }

    get territoryHudRefs(): Pick<ITerritoryHostHudRefs,
        'topHudTransform' | 'bottomInsetTransforms' | 'introTargets'> {
        const taskTransform = this.mainTaskEntryView?.viewTransform
            ?? (this.mainTaskEntry?.isValid ? this.mainTaskEntry.getComponent(UITransform) : null);
        return {
            topHudTransform: this.topHudTransform,
            bottomInsetTransforms: [this.beginGameTransform, this.chestBarTransform, taskTransform],
            introTargets: [
                ...this.introTargetsOf(this.battleIntroLeftOpacities, TerritoryBattleIntroDir.Left),
                ...this.introTargetsOf(this.battleIntroRightOpacities, TerritoryBattleIntroDir.Right),
                ...this.introTargetsOf(this.battleIntroDownOpacities, TerritoryBattleIntroDir.Down),
            ],
        };
    }

    private introTargetsOf(
        opacities: readonly UIOpacity[],
        dir: TerritoryBattleIntroDir,
    ): { readonly opacity: UIOpacity; readonly dir: TerritoryBattleIntroDir }[] {
        const out: { readonly opacity: UIOpacity; readonly dir: TerritoryBattleIntroDir }[] = [];
        for (const opacity of opacities) {
            if (opacity?.isValid) out.push({ opacity, dir });
        }
        return out;
    }
    private get chestArtScope(): ResourceScope { return this.presentationResources.scope; }
    private readonly emptyChestSlots: readonly IChestSlotData[] = Array.from({ length: CHEST_SLOT_COUNT }, (_, index) => ({
        index: index + 1,
        state: ChestSlotState.Empty,
        name: '',
        remainSeconds: 0,
        totalSeconds: 0,
        action: ChestSlotAction.Battle,
        canActivate: false,
        cost: CHEST_EMPTY_SLOT_STAMINA_COST,
    }));

    onLoad(): void {
        this.startButton.on(Button.EventType.CLICK, this.onStartGame, this);
        this.previousChapterButton.on(Button.EventType.CLICK, this.onOpenChapterSelect, this);
        this.nextChapterButton.on(Button.EventType.CLICK, this.onOpenChapterSelect, this);
        this.previousChapterButton.active = false;
        this.nextChapterButton.active = false;
        EventMgr.instance.on(TerritoryUiEvent.ChapterSelect, this.onOpenChapterSelect, this);
        EventMgr.instance.on(TerritoryViewEvent.Render, this.onTerritoryRender, this);
        EventMgr.instance.on(TerritoryViewEvent.Presented, this.onTerritoryPresented, this);
        this.chestToggle.on(Button.EventType.CLICK, this.onToggleChestPanel, this);
        if (this.chestBlankCatcher?.isValid) {
            this.chestBlankCatcher.active = false;
            this.chestBlankCatcher.on(Node.EventType.TOUCH_START, this.onChestBlankTouchStart, this);
            this.chestBlankCatcher.on(Node.EventType.TOUCH_END, this.onChestBlankTouchEnd, this);
        }
        EventMgr.instance.on(CHEST_EVENTS.SLOT_ACTION, this.onChestAction, this);
        EventMgr.instance.on(CHEST_EVENTS.COLLAPSE, this.onChestCollapse, this);
        EventMgr.instance.on(CHEST_EVENTS.DROP_FLIGHT, this.onChestDropFlight, this);

        EventMgr.instance.on(CHEST_EVENTS.CLOSE, this.onChestDetailClose, this);
        EventMgr.instance.on(CHEST_EVENTS.FAST_OPEN, this.onChestDetailFastOpen, this);
        EventMgr.instance.on(CHEST_EVENTS.OPEN, this.onChestDetailOpen, this);
        try {
            CacheMgr.instance.setEventUpdate('CmdBattleLevel', this, this.onBattleLevelCacheUpdate);
        } catch (error) {
            console.warn('[MainPage] 订阅 CmdBattleLevel 失败，宝箱入口改为下次进主城再判', error);
        }
        this.chestToggle.active = false;
        this.setChestCellsVisible(false);
        this.startButton.active = false;
        this.refreshOpenGates();
    }

    start(): void {
        this.renderChests(this.emptyChestSlots);
        this.chestBar.setOpen(false, false);
        this.startButton.active = this.quickFindUnlocked;
        this.maskQuickFindForPopup();
        void this.loadTreasureQueue();
        this.hudIntroInitialized = true;
        if (this.hasTerritoryMap && !this.territoryPresented) this.hudIntro.prepare();
        else this.hudIntro.play();
    }

    onEnable(): void {
        this.schedule(this.refreshTreasureDisplay, 1);
    }

    update(dt: number): void {
        this.chestDropFlight?.step(dt);
        this.stepChestDropHit(dt);
        this.stepChestIdleShake(dt);
        this.chestEntryFx?.step(dt);
        this.syncQuickFindOnPopupEdge();
    }

    onDisable(): void {
        this.unschedule(this.refreshTreasureDisplay);
        this.unschedule(this.stepChestEntryPop);
        if (this.chestEntryPopping) {
            this.chestEntryPopping = false;
            this.chestToggle.setScale(1, 1, 1);
        }
        this.chestDropFlight?.stop();
        this.chestDropPending = false;
        this.chestDropHitElapsed = -1;
        if (this.chestToggle?.isValid) this.chestToggle.setScale(1, 1, 1);
        this.applyChestIdleShake(false);
        this.applyChestEntryFx(false);
    }

    onDestroy(): void {
        CacheMgr.instance.removeEventUpdate('CmdBattleLevel', this, this.onBattleLevelCacheUpdate);
        if (this.detailSlot > 0) PopupManager.inst.get(ChestDetailPanel)?.close();
        if (this.chestBlankCatcher?.isValid) {
            this.chestBlankCatcher.off(Node.EventType.TOUCH_START, this.onChestBlankTouchStart, this);
            this.chestBlankCatcher.off(Node.EventType.TOUCH_END, this.onChestBlankTouchEnd, this);
        }
        this.chestIconCache.clear();
        this.chestDropFlight?.dispose();
        this.chestDropFlight = null;
        this.chestEntryFx?.dispose();
        this.chestEntryFx = null;
        EventMgr.instance.offTarget(this);
        if (this.ownsTreasureRepository) this.treasureRepository.dispose();
        else this.treasureRepository.detach(this.onTreasureSlotsChanged);
        GameNet.instance.removeCaller(this);
    }

    private readonly onBattleLevelCacheUpdate = (): void => { this.refreshOpenGates(); };

    private refreshOpenGates(): void {
        let rows: readonly EntranceVisibleRow[] | null = null;
        try {
            rows = (RefUtil.instance.getRefAll(OPEN_TABLE) ?? null) as readonly EntranceVisibleRow[] | null;
        } catch (error) {
            console.warn('[MainPage] 读 open 表缓存失败', error);
        }
        if (rows) {
            this.applyOpenGates(rows);
            return;
        }
        void this.loadOpenTableThenGates();
    }

    private async loadOpenTableThenGates(): Promise<void> {
        let rows: readonly EntranceVisibleRow[] | null = null;
        try {
            rows = (await RefUtil.instance.getRefAllAsync(OPEN_TABLE)) as readonly EntranceVisibleRow[];
        } catch (error) {
            console.warn('[MainPage] 拉 open 表失败，战斗宝箱 / 快速寻敌先不显示', error);
        }
        if (!this.isValid) return;
        this.applyOpenGates(rows ?? null);
    }

    private applyOpenGates(rows: readonly EntranceVisibleRow[] | null): void {
        this.applyChestEntryGate(rows);
        this.applyQuickFindGate(rows);
    }

    private applyQuickFindGate(rows: readonly EntranceVisibleRow[] | null): void {
        const gate = resolveQuickFindGate(rows, this.entrancePlayerState());
        this.quickFindUnlocked = gate.unlocked;
        this.startButton.active = gate.unlocked && !(this.chestBar ? this.chestBar.opened : false);
        this.maskQuickFindForPopup();
    }

    private chestCells(): Sprite[] {
        return [this.chestCell0, this.chestCell1, this.chestCell2, this.chestCell3].filter((cell) => cell != null);
    }

    private setChestCellsVisible(visible: boolean): void {
        for (const cell of this.chestCells()) cell.node.active = visible;
    }

    private applyChestEntryGate(openRows: readonly EntranceVisibleRow[] | null): void {
        const state = this.entrancePlayerState();
        const gate = resolveChestEntryGate(openRows, state);
        const wasUnlocked = this.chestEntryUnlocked;
        this.chestEntryUnlocked = gate.unlocked;

        if (!gate.unlocked) {
            this.unschedule(this.stepChestEntryPop);
            this.chestEntryPopping = false;
            this.chestToggle.active = false;
            this.setChestCellsVisible(false);
            this.applyChestIdleShake(false);
            if (!gate.rowMissing) this.warnChestEntryBlocked(openRows, state);
            if (!gate.rowMissing) this.chestEntryGateSettled = true;
            return;
        }

        this.chestToggle.active = true;
        this.setChestCellsVisible(true);
        if (!this.chestEntryPopping) this.chestToggle.setScale(1, 1, 1);
        this.tryStartChestDrop();
        this.applyChestGuideOnUnlock(wasUnlocked);
        if (MainPage.chestEntryCelebrated) return;
        MainPage.chestEntryCelebrated = true;
        this.startChestEntryPop();
    }

    private applyChestGuideOnUnlock(wasUnlocked: boolean): void {
        if (!this.chestEntryGateSettled) {
            this.chestEntryGateSettled = true;
            return;
        }
        if (wasUnlocked) return;
        this.scheduleOnce(this.requestChestGuide, CHEST_GUIDE_START_DELAY_SECONDS);
    }

    private readonly requestChestGuide = (): void => {
        if (!this.isValid) return;
        requestGuideEventStep(CHEST_GUIDE_DIALOGS.open);
    };

    private warnChestEntryBlocked(
        openRows: readonly EntranceVisibleRow[] | null,
        state: EntrancePlayerState,
    ): void {
        const reports = inspectChestEntryConditions(openRows, state);
        if (!reports.length) {
            console.warn('[MainPage] 战斗宝箱入口未解锁：701 行没有 visibleCondition');
            return;
        }
        if (isChestEntryVerdictProvisional(reports, this.territorySnapshotReady())) {
            if (!MainPage.chestEntryWaitingLogged) {
                MainPage.chestEntryWaitingLogged = true;
                devLog('[MainPage] 战斗宝箱入口：领地格子还没到，等地图刷一帧后再判（不是没通关）');
            }
            return;
        }
        if (!MainPage.chestEntryDetailLog) return;
        for (const report of reports) {
            let detail = '';
            if (report.type === 'battleLevel' && report.resId != null) {
                detail = `（${battleLevelPassDetail(report.resId)}）`;
            } else if (report.type === 'territoryLevel' && report.resId != null) {
                detail = `（${this.territoryLevelDetail(report.resId)}）`;
            }
            console.warn(`[MainPage] 战斗宝箱入口未解锁：${report.type}(${String(report.resId)}) => ${report.verdict}${detail}`);
        }
    }

    private territoryLevelDetail(levelId: number): string {
        const stageByCell = this.territoryStageByCell;
        if (!stageByCell || stageByCell.size === 0) {
            return '领地格子还没到（stageByCell 为空），等地图刷一帧后再判';
        }
        const cells = territoryLevelCellsInChapter({ stageByCell }, levelId);
        if (!cells.length) {
            return `领地这一章没有 levelId=${levelId} 的格子（当前章共 ${stageByCell.size} 格），`
                + '跨章成就里也没记过它';
        }
        const progress = this.territoryProgress;
        if (!progress) return `格子 ${cells.join('/')} 在，但领地进度快照还没到`;
        return `格子 ${cells.join('/')}：${cells.map((id) => (progress.isAreaPassed(id) ? '已通关' : '未通关')).join('、')}`;
    }

    private territorySnapshotReady(): boolean {
        const stageByCell = this.territoryStageByCell;
        return stageByCell != null && stageByCell.size > 0;
    }

    private readonly isTerritoryLevelPassed = (levelId: number): boolean => {
        const progress = this.territoryProgress;
        return isTerritoryLevelPassedInTerritory(levelId, {
            stageByCell: this.territoryStageByCell,
            isAreaPassed: progress ? (cellId: number) => progress.isAreaPassed(cellId) : null,
        }, this.passedTerritoryLevelSet());
    };

    private passedTerritoryLevelSet(): Set<number> {
        if (!this.passedTerritoryLevels) {
            this.passedTerritoryLevels = new Set(this.territoryArchive().loadPassedLevels());
        }
        return this.passedTerritoryLevels;
    }

    private readonly isTerritoryLevelActivated = (levelId: number): boolean => {
        const progress = this.territoryProgress;
        return isTerritoryLevelActivatedInTerritory(levelId, {
            stageByCell: this.territoryStageByCell,
            isCellActivated: progress ? (cellId: number) => MainPage.isCellActivatedIn(progress, cellId) : null,
        }, this.activatedTerritoryLevelSet());
    };

    private static isCellActivatedIn(progress: ITerritoryProgressView, cellId: number): boolean {
        return progress.isCellUnlocked(cellId) || progress.isOwned(cellId) || progress.isAreaPassed(cellId);
    }

    private activatedTerritoryLevelSet(): Set<number> {
        if (!this.activatedTerritoryLevels) {
            this.activatedTerritoryLevels = new Set(this.territoryArchive().loadActivatedLevels());
        }
        return this.activatedTerritoryLevels;
    }

    private rememberActivatedTerritoryLevels(): void {
        const progress = this.territoryProgress;
        if (!progress) return;
        const activated = this.activatedTerritoryLevelSet();
        const fresh = activatedTerritoryLevelIds({
            stageByCell: this.territoryStageByCell,
            isCellActivated: (cellId: number) => MainPage.isCellActivatedIn(progress, cellId),
        }).filter((levelId) => !activated.has(levelId));
        if (!fresh.length) return;
        for (const levelId of fresh) activated.add(levelId);
        const added = this.territoryArchive().markLevelsActivated(Array.from(activated));
        if (added.length) {
            devLog(`[MainPage] 领地关卡 ${added.join('/')} 已激活，记成跨章成就（切章后快速寻敌不消失）`);
        }
    }

    private rememberPassedTerritoryLevels(): void {
        const progress = this.territoryProgress;
        if (!progress) return;
        const passed = this.passedTerritoryLevelSet();
        const fresh = passedTerritoryLevelIds({
            stageByCell: this.territoryStageByCell,
            isAreaPassed: (cellId: number) => progress.isAreaPassed(cellId),
        }).filter((levelId) => !passed.has(levelId));
        if (!fresh.length) return;
        for (const levelId of fresh) passed.add(levelId);
        const added = this.territoryArchive().markLevelsPassed(Array.from(passed));
        if (added.length) {
            devLog(`[MainPage] 领地关卡 ${added.join('/')} 已通关，记成跨章成就（切章后战斗宝箱入口不再丢）`);
        }
    }

    private territoryArchive(): TerritorySaveStore {
        if (!this.territorySaveStore) {
            this.territorySaveStore = createTerritorySaveStore(readTerritorySaveOwner());
        }
        return this.territorySaveStore;
    }

    private entrancePlayerState(): EntrancePlayerState {
        let role: CmdRole | null = null;
        try {
            role = (CacheMgr.instance.getTlCmdRole() ?? []).find((row) => row != null) ?? null;
        } catch (error) {
            console.warn('[MainPage] 读 CmdRole 缓存失败', error);
        }
        return {
            ...EMPTY_ENTRANCE_PLAYER_STATE,
            hasRole: role != null,
            roleLevel: role ? toCount(role.lv) : 0,
            isLevelPassed,
            isTerritoryLevelPassed: this.isTerritoryLevelPassed,
            isTerritoryLevelActivated: this.isTerritoryLevelActivated,
        };
    }

    private startChestEntryPop(): void {
        this.chestEntryPopStartedAt = Date.now() / 1000;
        this.chestEntryPopping = true;
        this.chestToggle.setScale(0, 0, 1);
        this.unschedule(this.stepChestEntryPop);
        this.schedule(this.stepChestEntryPop, 0);
    }

    private readonly stepChestEntryPop = (): void => {
        const elapsed = Date.now() / 1000 - this.chestEntryPopStartedAt;
        const scale = chestEntryPopScale(elapsed);
        this.chestToggle.setScale(scale, scale, 1);
        if (elapsed < CHEST_ENTRY_POP_SECONDS) return;
        this.chestEntryPopping = false;
        this.unschedule(this.stepChestEntryPop);
    };

    private async loadTreasureQueue(): Promise<void> {
        const result = this.ownsTreasureRepository
            ? await this.treasureRepository.load(this, this.onTreasureSlotsChanged)
            : await this.treasureRepository.loadCached(this, this.onTreasureSlotsChanged);
        if (!this.isValid) return;
        if (result === 'offline') FW.showTip(MAIN_PAGE_TEXTS.treasureUnavailable);
        else if (result === 'failed') FW.showTip(MAIN_PAGE_TEXTS.treasureLoadFailed);
    }

    private onToggleChestPanel(): void {
        if (!this.chestEntryUnlocked) return;
        this.setChestPanelOpen(!this.chestBar.opened);
    }

    private setChestPanelOpen(open: boolean): void {
        const wasOpen = this.chestBar.opened;
        this.chestBar.setOpen(open);
        this.startButton.active = this.quickFindUnlocked && !open;
        this.maskQuickFindForPopup();
        this.applyChestBlankCatcher(open);
        if (open && !wasOpen) EventMgr.instance.emit(CHEST_EVENTS.PANEL_OPENED);
    }

    private stagePanelOpen(): boolean {
        return this.territoryMap?.playerStageOpen === true;
    }

    private maskQuickFindForPopup(): void {
        if (!this.stagePanelOpen()) return;
        this.startButton.active = false;
    }

    private syncQuickFindOnPopupEdge(): void {
        const masked = this.stagePanelOpen();
        if (masked === this.stagePopupMasked) return;
        this.stagePopupMasked = masked;
        if (!this.startButton) return;
        if (masked) {
            this.startButton.active = false;
            return;
        }
        this.startButton.active = this.quickFindUnlocked
            && !(this.chestBar ? this.chestBar.opened : false);
    }

    private applyChestBlankCatcher(open: boolean): void {
        if (this.chestBlankCatcher?.isValid) this.chestBlankCatcher.active = open;
    }

    private readonly onChestBlankTouchStart = (event: EventTouch): void => {
        event.getUILocation(this.chestBlankTouchStart);
    };

    private readonly onChestBlankTouchEnd = (event: EventTouch): void => {
        const end = event.getUILocation();
        if (Vec2.distance(end, this.chestBlankTouchStart) > CHEST_BLANK_TOUCH_TOLERANCE) return;
        EventMgr.instance.emit(CHEST_EVENTS.COLLAPSE);
    };

    private onStartGame(): void {
        if (!this.quickFindUnlocked) return;
        if (!this.hasTerritoryMap) {
            FW.showTip(MAIN_PAGE_TEXTS.bossMapUnavailable);
            return;
        }
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.FocusLevel } });
    }

    private onTerritoryPresented(): void {
        if (!this.territoryMap) return;
        this.territoryPresented = true;
        if (this.hudIntroInitialized) this.hudIntro.play();
    }

    private onTerritoryRender(event: ITerritoryRenderEvent): void {
        const { chapterId } = event.state;
        this.currentChapterId = chapterId;

        this.territoryStageByCell = event.state.stageByCell ?? null;
        this.territoryProgress = event.state.progress ?? null;
        this.rememberPassedTerritoryLevels();
        this.rememberActivatedTerritoryLevels();
        this.refreshOpenGates();
    }

    private readonly onOpenChapterSelect = (): void => { void this.openChapterSelect(); };

    private async openChapterSelect(): Promise<void> {
        if (!this.hasTerritoryMap || this.chapterSelectLoading) return;
        if (PopupManager.inst.get(ChapterSelectPanel)) return;
        this.chapterSelectLoading = true;
        try {
            const rows = await loadChapterSelectRows(this.presentationResources, this.currentChapterId, TerritoryChapterInfoRepository.instance);
            if (!this.isValid || PopupManager.inst.get(ChapterSelectPanel)) return;
            const currentIndex = rows.findIndex((row) => row.current);
            void ChapterSelectPanel.open({ userData: { rows, currentIndex } });
        } catch (error) {
            if (!isResourceLoadCancelled(error)) throw error;
        } finally {
            this.chapterSelectLoading = false;
        }
    }

    private readonly onChestDropFlight = (payload: unknown): void => {
        const data = payload as { origin?: IChestDropPoint | null } | null;
        const origin = data?.origin;
        this.chestDropArmed = true;
        if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
            this.chestDropOrigin = { x: origin.x, y: origin.y };
        }
        this.tryStartChestDrop();
    };

    private tryStartChestDrop(): void {
        if (this.chestDropPlayed || !this.chestDropArmed || !this.chestEntryUnlocked) {
            if (this.chestDropArmed && !this.chestDropPlayed) {
                console.warn(`[ChestDrop] 待播中：701 入口闸门还没开（unlocked=${this.chestEntryUnlocked}），等下一次渲染重试`);
            }
            return;
        }
        if (!this.chestToggle?.isValid || !this.chestToggle.active) {
            console.warn('[ChestDrop] 待播中：宝箱入口节点不可用（未激活 / 已销毁）');
            return;
        }
        const targetTransform = this.chestToggleTransform;
        if (!targetTransform?.isValid) {
            console.warn('[ChestDrop] 起播失败：宝箱入口未绑定 UITransform，量不到落点');
            return;
        }
        const targetWorld = targetTransform.convertToWorldSpaceAR(new Vec3(), new Vec3());
        const target: IChestDropPoint = { x: targetWorld.x, y: targetWorld.y };
        const layer = this.chestDropFxRoot();
        if (!layer) return;
        if (!this.chestDropFlight) {
            const frame = this.chestToggleSprite?.spriteFrame ?? null;
            this.chestDropFlight = new ChestDropFlightView(layer, frame);
        }
        const origin = this.chestDropOrigin ?? this.defaultChestDropOrigin(target);
        const started = this.chestDropFlight.play(origin, target, () => this.onChestDropLanded());
        if (!started) {
            console.warn('[ChestDrop] 起播失败：特效宿主已失效，保留待播状态等下一次渲染重试');
            return;
        }
        this.chestDropPlayed = true;
        this.chestDropPending = true;
        this.refreshTreasureDisplay();
        console.info(`[ChestDrop] 起飞 (${Math.round(origin.x)}, ${Math.round(origin.y)}) -> `
            + `(${Math.round(target.x)}, ${Math.round(target.y)})`);
    }

    private onChestDropLanded(): void {
        this.chestDropPending = false;
        this.refreshTreasureDisplay();
        if (!this.chestToggle?.isValid) return;
        const scale = this.chestToggle.scale;
        this.chestDropHitBaseX = scale.x;
        this.chestDropHitBaseY = scale.y;
        this.chestDropHitElapsed = 0;
    }

    private stepChestDropHit(dt: number): void {
        if (this.chestDropHitElapsed < 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.chestDropHitElapsed += step;
        const fx = chestDropHitScale(this.chestDropHitElapsed);
        if (!fx || !this.chestToggle?.isValid) {
            if (this.chestToggle?.isValid) {
                this.chestToggle.setScale(this.chestDropHitBaseX, this.chestDropHitBaseY, 1);
            }
            this.chestDropHitElapsed = -1;
            return;
        }
        if (this.chestEntryPopping) return;
        this.chestToggle.setScale(this.chestDropHitBaseX * fx.x, this.chestDropHitBaseY * fx.y, 1);
    }

    private applyChestIdleShake(active: boolean): void {
        this.chestIdleShakeActive = active;
        if (active) return;
        this.chestIdleShakeClock = 0;
        if (this.chestIdleShakeAngle === 0) return;
        this.chestIdleShakeAngle = 0;
        if (this.chestToggle?.isValid) this.chestToggle.angle = 0;
    }

    private stepChestIdleShake(dt: number): void {
        if (!this.chestIdleShakeActive) return;
        if (!this.chestToggle?.isValid || !this.chestToggle.active) {
            this.applyChestIdleShake(false);
            return;
        }
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.chestIdleShakeClock += step;
        const angle = uiIdleShakeFactor(this.chestIdleShakeClock) * CHEST_ENTRY_IDLE_SHAKE_DEG;
        if (angle === this.chestIdleShakeAngle) return;
        this.chestIdleShakeAngle = angle;
        this.chestToggle.angle = angle;
    }

    private chestDropFxRoot(): Node {
        if (this.dropFxHost?.isValid) return this.dropFxHost;
        return this.node.parent?.parent ?? this.node;
    }

    private defaultChestDropOrigin(target: IChestDropPoint): IChestDropPoint {
        return { x: target.x - 260, y: target.y + 420 };
    }

    private renderChests(data: readonly IChestSlotData[]): void {
        const count = data.reduce((total, slot) => total + Number(slot.state !== ChestSlotState.Empty), 0);
        const visibleCount = this.chestDropPending ? Math.max(0, count - 1) : count;
        const cells = this.chestCells();
        for (let index = 0; index < cells.length; index++) {
            cells[index].spriteFrame = index < visibleCount ? this.chestCellFilled : this.chestCellEmpty;
        }
        this.chestBar.render(data);
        const hinted = chestEntryIdleShakeHinted(data);
        const shakeHinted = hinted || chestEntryEmptySlotsHinted(data);
        this.applyChestIdleShake(shakeHinted);
        this.applyChestEntryFx(hinted);
    }

    private applyChestEntryFx(active: boolean): void {
        if (this.chestEntryFx) {
            this.chestEntryFx.setReady(active);
            return;
        }
        if (!active) return;
        if (!this.chestToggle?.isValid) return;
        this.chestEntryFx = new ChestEntryFx(this.chestToggle);
        this.chestEntryFx.setReady(true);
    }

    private readonly onChestCollapse = (): void => { this.setChestPanelOpen(false); };

    private readonly refreshTreasureDisplay = (): void => {
        this.renderTreasureDisplay(this.treasureRepository.slots);
    };

    private renderTreasureDisplay(slots: readonly IChestSlotData[]): void {
        this.renderChests(slots);
        this.refreshChestDetailCountdown(slots);
    }

    private refreshChestDetailCountdown(slots = this.treasureRepository.slots): void {
        const panel = PopupManager.inst.get(ChestDetailPanel);
        if (!panel || this.detailSlot <= 0) return;
        const slot = slots[this.detailSlot - 1];
        if (!slot || slot.state === ChestSlotState.Empty) {
            panel.close();
            return;
        }
        const speedUp = slot.action === ChestSlotAction.SpeedUp;
        panel.updateCountdown(slot.remainSeconds, speedUp, {
            caption: chestActionCaption(slot.action, slot.canActivate),
            speedUp,
            enabled: slot.canActivate || slot.action === ChestSlotAction.Open,
        });
    }

    private async onChestAction(slot: number): Promise<void> {
        const item = this.treasureRepository.slots[slot];
        if (!item) return;
        const route = chestActionRoute(item.action, item.canActivate);
        if (route === ChestActionRoute.Battle) {
            const entry: IMatchingEntryParams = {
                battleType: ZC_BATTLE_TYPE_CHAPTER,
                battleParams: [String(ZC_CHAPTER_BATTLE_SUB_TREASURE)],
            };
            if (this.territoryMap?.playMatchingIntro(entry)) return;
            ProcedureManager.navigate(GameRoute.Matching, entry);
            return;
        }
        if (route === ChestActionRoute.Blocked) {
            FW.showTip(MAIN_PAGE_TEXTS.chestAlreadyUnlocking);
            return;
        }
        if (route === ChestActionRoute.OpenDirect) {
            await this.openChestFromBar(item.index);
            return;
        }
        if (item.action === ChestSlotAction.Activate) reportGuideComplete('chestUnlockTapped');
        await this.openChestDetail(item.index);
    }

    private async openChestFromBar(index: number): Promise<void> {
        const result = await this.treasureRepository.open(index);
        if (!this.isValid) return;
        if (result === 'ok') {
            this.refreshTreasureDisplay();
            return;
        }
        if (result === 'busy') return;
        if (result === 'offline') FW.showTip(MAIN_PAGE_TEXTS.networkUnavailable);
        else if (result === 'failed') FW.showTip(MAIN_PAGE_TEXTS.actionFailed);
        else if (result === 'protocol-missing') FW.showTip(MAIN_PAGE_TEXTS.openProtocolMissing);
    }

    private async openChestDetail(index: number): Promise<void> {
        const detail = this.treasureRepository.detailOf(index);
        if (!detail) return;
        this.detailSlot = index;
        const content = await this.chestDetailContentOf(detail);
        if (!this.isValid) return;
        if (this.detailSlot !== index) return;
        const opened = PopupManager.inst.get(ChestDetailPanel);
        if (opened) {
            opened.applyContent(content);
        } else {
            await ChestDetailPanel.open({ userData: content });
            if (!this.isValid || this.detailSlot !== index) return;
        }
        this.refreshChestDetailCountdown();
    }

    private async chestDetailContentOf(detail: IChestDetailData): Promise<IChestDetailContent> {
        const [icon, frame, rewards] = await Promise.all([
            this.loadChestFrame(detail.icon),
            this.loadQualityFrame(detail.quality),
            detail.rewards.map((reward) => ({
                resId: reward.resId,
                amount: reward.amount,
                ratePercent: reward.ratePercent,
            })),
        ]);
        const counting = detail.action === ChestSlotAction.SpeedUp;
        return {
            name: detail.name,
            qualityText: `品质：${qualityNameOf(null, detail.quality)}`,
            costIcon: null,
            countText: '数量：1',
            icon,
            qualityFrame: frame,
            rewards,
            fastOpenCost: detail.fastOpenCost,
            fastOpenEnabled: true,
            openCaption: chestActionCaption(detail.action, detail.canActivate),
            openSpeedUp: counting,
            openCountdown: detail.remainSeconds > 0 ? formatChestCountdown(detail.remainSeconds) : '',
            openEnabled: detail.canActivate || detail.action === ChestSlotAction.Open,
        };
    }

    private async loadChestFrame(path: string): Promise<SpriteFrame | null> {
        if (!path || this.chestArtScope.disposed) return null;
        const cached = this.chestIconCache.get(path);
        if (cached?.isValid) return cached;
        this.chestIconCache.delete(path);
        try {
            const frame = await this.assets.load(spriteFramePathOf(path), SpriteFrame, { scope: this.chestArtScope });
            if (this.chestArtScope.disposed || !frame.isValid) return null;
            this.chestIconCache.set(path, frame);
            return frame;
        } catch (error) {
            console.warn(`[MainPage] 宝箱详情图标加载失败：${path}`, error);
            return null;
        }
    }

    private async loadQualityFrame(quality: number): Promise<SpriteFrame | null> {
        return this.loadChestFrame(itemQualityFrameRelPath(quality));
    }

    private readonly onChestDetailClose = (): void => {
        this.detailSlot = 0;
    };

    private readonly onChestDetailFastOpen = (): void => {
        void this.runTreasureAction(TreasureActionKind.FastOpen);
    };

    private readonly onChestDetailOpen = (): void => {
        const slot = this.treasureRepository.slots[this.detailSlot - 1];
        if (slot?.canActivate) void this.runTreasureAction(TreasureActionKind.Activate);
        else if (slot?.action === ChestSlotAction.Open) void this.runTreasureAction(TreasureActionKind.Open);
        else if (slot?.action === ChestSlotAction.Activate) FW.showTip(MAIN_PAGE_TEXTS.chestAlreadyUnlocking);
    };

    private async runTreasureAction(kind: TreasureActionKind): Promise<void> {
        const index = this.detailSlot;
        if (index <= 0) return;
        const result = kind === TreasureActionKind.Activate
            ? await this.treasureRepository.activate(index)
            : (kind === TreasureActionKind.FastOpen
                ? await this.treasureRepository.fastOpen(index)
                : await this.treasureRepository.open(index));
        if (!this.isValid || this.detailSlot !== index) return;
        if (result === 'busy') return;
        if (result === 'activation-blocked') {
            FW.showTip(MAIN_PAGE_TEXTS.chestAlreadyUnlocking);
            this.refreshTreasureDisplay();
            return;
        }
        if (result === 'ok') {
            if (kind === TreasureActionKind.Activate) this.refreshChestDetailCountdown();
            else PopupManager.inst.get(ChestDetailPanel)?.close();
            return;
        }
        if (result === 'offline') FW.showTip(MAIN_PAGE_TEXTS.networkUnavailable);
        else if (result === 'failed') FW.showTip(MAIN_PAGE_TEXTS.actionFailed);
        else if (result === 'protocol-missing') FW.showTip(MAIN_PAGE_TEXTS.openProtocolMissing);
    }
}
