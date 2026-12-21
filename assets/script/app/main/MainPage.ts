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
// 「有可开启宝箱」时常驻摇晃的时间轴（晃 0.3s + 停 3s 无限循环）：与领地体力气泡共用同一份曲线。
import { uiIdleShakeFactor } from '../../framework/ui/IdleShake';
// 快速寻敌的常驻待机动效（边缘黄色流光 + 内侧刷光）：纯表现，不接业务。
// 宝箱入口「可打开」特效（金色呼吸 + 斜向流光 + 上升星点）：与常驻摇晃同一判据，纯表现。
import { ChestEntryFx } from './ChestEntryFx';
import { chestDropHitScale, type IChestDropPoint } from './ChestDropFlight';
import { CHEST_EMPTY_SLOT_STAMINA_COST, CHEST_SLOT_COUNT, ChestActionRoute, ChestSlotAction, ChestSlotState, chestActionCaption, chestActionRoute, chestEntryEmptySlotsHinted, chestEntryIdleShakeHinted, formatChestCountdown, type IChestDetailData, type IChestSlotData } from './ChestTypes';
import { NewTreasureRepository } from './NewTreasureRepository';
import { MainTaskEntry } from '../maintask/MainTaskEntry';
import type { ITerritoryHostHudRefs, MainTerritoryMap } from './MainTerritoryMap';
import { TerritoryBattleIntroDir } from '../territory/view/TerritoryBattleIntro';
import { GameNet } from '../net/GameNet';
import { ChapterSelectPanel } from './ChapterSelectPanel';
import { loadChapterSelectRows, readTerritorySaveOwner } from '../territory/application/ChapterSelectLoader';
import { TerritoryChapterInfoRepository } from '../territory/application/TerritoryChapterInfoRepository';
import { createTerritorySaveStore } from '../territory/application/TerritorySaveStoreAdapter';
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

/** 宝箱栏空白点击容差（px）。 */
const CHEST_BLANK_TOUCH_TOLERANCE = 12;

const MAIN_PAGE_TEXTS = {
    treasureUnavailable: '宝箱数据暂不可用',
    treasureLoadFailed: '宝箱数据加载失败',
    networkUnavailable: '网络未连接',
    actionFailed: '操作失败，请稍后重试',
    openProtocolMissing: '开箱协议消息号未配置',
    bossMapUnavailable: '关卡地图未就绪',
    /**
     * 队列一次只能解锁一个：`canActivate = false` 时按钮写「等待解锁」，
     * 但点击此前没有任何反馈（弹窗里那颗是禁用的）—— 这条提示就是那个出口。
     */
    chestAlreadyUnlocking: '已经在解锁其他宝箱',
} as const;

/**
 * 主城页交互入口：领地主 tab 内嵌于本页；底部宝箱状态由服务端读取并随协议广播刷新。
 */
enum TreasureActionKind {
    Activate = 'activate',
    FastOpen = 'fastOpen',
    Open = 'open',
}

@ccclass('MainPage')
export class MainPage extends Component {
    /**
     * 本次登录是否已播过「战斗宝箱解锁」的生成动画。
     * 必须静态：主城页每局回来都会重建，放实例字段会每次重播。
     */
    private static chestEntryCelebrated = false;
    /**
     * 「领地格子还没到」的 log 只打一次：快照前 `refreshOpenGates` 会多次调用，
     * 不去重会刷屏；也不能完全静默，否则排障时看不到「还在等数据」。同样要静态。
     */
    private static chestEntryWaitingLogged = false;
    /**
     * 逐条「未解锁 => fail」细节是否打印：领地每次渲染都会重判，默认关，排障时临时开。
     */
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
    /**
     * 领地地图页（整页过场的执行者）；`null` = 宿主没挂地图。
     * 只借它的 `playMatchingIntro`：推 UI / 缩地块 / 盖雾只有地图页拿得到，
     * 全项目仍只有过场里那一处 `ProcedureManager.navigate(GameRoute.Matching, …)`。
     */
    territoryMap: MainTerritoryMap | null = null;
    private territoryPresented = false;
    private hudIntroInitialized = false;
    private treasureRepository: NewTreasureRepository = new NewTreasureRepository((goods) => {
        EventMgr.instance.emit(CHEST_EVENTS.REWARDS, { goods });
    });
    /** `true` = 本页自建（测试 / 独立预览），销毁时 dispose；`false` = 组合层注入的会话共享仓储，仅解绑回调。 */
    private ownsTreasureRepository = true;
    private readonly onTreasureSlotsChanged = (slots: readonly IChestSlotData[]): void => {
        this.renderTreasureDisplay(slots);
    };
    /** 运行时当前章节（来自 `TerritoryViewEvent.Render` 的 `state.chapterId`），弹窗标「当前章」用。 */
    private currentChapterId = 0;
    /** 章节弹窗行数据在途标记：挡连点，避免同一次点击并发拉两次地图。 */
    private chapterSelectLoading = false;
    /** 详情弹窗当前对应的槽位（1~4）；`0` = 没开。 */
    private detailSlot = 0;
    private dropFxHost: Node | null = null;
    private readonly chestBlankTouchStart = new Vec2();
    /** 战斗宝箱入口开没开（`open` refId=701）；`false` = icon 不显示。 */
    private chestEntryUnlocked = false;
    /**
     * 701 是否已经做过一次**有效判定**（表里真有那一行、条件算得出来）。
     *
     * 战斗宝箱引导只在「解锁那一拍」拉：老号重登时首次判定就已经解锁，不该再念一遍
     * 「恭喜你获得了一个战斗宝箱」。`rowMissing`（open 表还没到）不算有效判定 ——
     * 那帧的结果是假的，若就此置位，新号真正解锁时会被当成「首次判定」吞掉。
     */
    private chestEntryGateSettled = false;
    /**
     * 快速寻敌开没开（`open` refId=702）；默认 `false`（fail-closed），判完之前一帧都不露。
     */
    private quickFindUnlocked = false;
    /**
     * 「异步据点弹窗开着」的上一帧电平（§3.56）：只在边沿重算 `startButton.active`。
     * 每帧写会顶掉 `GuideComposition` 对同一颗 `BeginGame` 的 `gateHidden`。
     */
    private stagePopupMasked = false;
    /** 领地最新一帧的「格子 → 关卡」映射（判 pvp 据点通没通要用）。 */
    private territoryStageByCell: ReadonlyMap<number, TerritoryCampaignStage> | null = null;
    /** 领地最新一帧的进度快照（冻结过的，读 `isAreaPassed` 不会读到半更新状态）。 */
    private territoryProgress: ITerritoryProgressView | null = null;
    /** 账号级存档（读已通关的领地关卡）；懒建：预览 / 无角色宿主不需要。 */
    private territorySaveStore: TerritorySaveStore | null = null;
    /**
     * 账号级「已通关的领地关卡」镜像（源 `TerritorySaveStore.loadPassedLevels`）。
     * 跨章节一次性成就：只看当前章的话，切章后就查不到。
     */
    private passedTerritoryLevels: Set<number> | null = null;
    /**
     * 账号级「已激活的领地关卡」镜像（源 `TerritorySaveStore.loadActivatedLevels`）。
     * 与 {@link passedTerritoryLevels} 同用途、不同判据；不落盘则切章即消失。
     */
    private activatedTerritoryLevels: Set<number> | null = null;
    /** 生成缩放动画的起播时刻（秒）；`chestEntryPopping` 为假时不看它。 */
    private chestEntryPopStartedAt = 0;
    private chestEntryPopping = false;
    /**
     * 战斗掉落宝箱飞行视图（懒建，挂 `MainRoot` 最后一位）。
     * 本页只建一次；切页 `stop()` 收起、销毁 `dispose()`，不反复 `new Node`。
     */
    private chestDropFlight: ChestDropFlightView | null = null;
    /**
     * 宝箱入口「可打开」特效（金色呼吸 + 斜向流光 + 上升星点）。
     *
     * 惰性创建：入口闸门（`open` 701）没开时 `chestToggle` 是 `active=false`，那会儿建四层
     * 绘制节点纯属浪费；`renderChests` 第一次判出「有可开启宝箱」再建。判据只有一处
     * （`chestEntryIdleShakeHinted`），与常驻摇晃同源 —— 两者必须同时起、同时停。
     */
    private chestEntryFx: ChestEntryFx | null = null;
    /** 本页只演一次掉落动画：`DROP_FLIGHT` 可能因同一 state 重复 render 而被 emit 多次。 */
    private chestDropPlayed = false;
    /** 已经收到「这局战斗胜利回城」的边沿，但闸门 / 节点还没就绪 ⇒ 等 `tryStartChestDrop` 补起播。 */
    private chestDropArmed = false;
    /** 地图给的 PVP 格心（世界坐标）；`null` = 取不到，用默认起飞点。 */
    private chestDropOrigin: IChestDropPoint | null = null;
    /**
     * 动画在飞 ⇒ `renderChests` 先压住最后一颗绿点，落地那一拍才点亮。
     * 服务端队列可能比 `DROP_FLIGHT` 早到，不加这个闩就会「绿点先亮、宝箱才飞到」。
     */
    private chestDropPending = false;
    /** 落地抖动时钟（< 0 = 空闲）；基准缩放是起播那一刻 icon 的缩放。 */
    private chestDropHitElapsed = -1;
    private chestDropHitBaseX = 1;
    private chestDropHitBaseY = 1;
    /**
     * 入口 icon 的**常驻摇晃**（2026-12-03：队列里存在「可开启」—— 不是「可解锁」—— 的宝箱时）。
     *
     * `chestIdleShakeActive` 由 `renderChests` 按槽位状态写（唯一的判定入口，每秒随队列刷新）；
     * 时钟只在本页 `update` 里累加，曲线在 `framework/ui/IdleShake`（晃 0.3s + 停 3s）。
     * 没有可开启宝箱 ⇒ 一键复位：`active=false` + 角度归 0，节点别歪着停在那儿。
     */
    private chestIdleShakeActive = false;
    private chestIdleShakeClock = 0;
    /** 上一次写进节点的角度；静止段角度不变就不再写（每秒 60 次空写会把整层标脏）。 */
    private chestIdleShakeAngle = 0;
    private get assets() { return this.presentationResources.assets; }
    /** 图标按路径缓存（同一批奖励反复加载同一张图不值得）。 */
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

    /** 切去其他主城页签时收起宝箱栏与详情弹窗，领地页保活挂起。 */
    suspendForTabSwitch(): void {
        if (this.chestBar?.opened) this.setChestPanelOpen(false);
        if (this.detailSlot > 0) PopupManager.inst.get(ChestDetailPanel)?.close();
    }

    /** 从其他主城页签切回领地页：仅用内存快照同步刷新显示与开放闸门，不重发列表请求。 */
    resumeFromTabSwitch(): void {
        this.refreshTreasureDisplay();
        this.refreshOpenGates();
    }

    /** 领地视口 / 过场需要的 HUD 引用（全部来自 prefab 预绑定）。 */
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
        // 快速寻敌两侧的三角已关闭，章节入口改走地图上的「章节」建筑（含气泡，见下方订阅）；
        // 节点与绑定保留在 prefab（删 `@property` 会丢反序列化引用），只是永久隐藏。
        this.previousChapterButton.active = false;
        this.nextChapterButton.active = false;
        // 点地图上的章节建筑 / 气泡 ⇒ 打开章节选择弹窗。
        EventMgr.instance.on(TerritoryUiEvent.ChapterSelect, this.onOpenChapterSelect, this);
        EventMgr.instance.on(TerritoryViewEvent.Render, this.onTerritoryRender, this);
        // 地图首帧就绪（`presented`）才播入场：`onLoad` 时本页还在登录图下或地图数据未到，会播半截。
        EventMgr.instance.on(TerritoryViewEvent.Presented, this.onTerritoryPresented, this);
        this.chestToggle.on(Button.EventType.CLICK, this.onToggleChestPanel, this);
        if (this.chestBlankCatcher?.isValid) {
            this.chestBlankCatcher.active = false;
            this.chestBlankCatcher.on(Node.EventType.TOUCH_START, this.onChestBlankTouchStart, this);
            this.chestBlankCatcher.on(Node.EventType.TOUCH_END, this.onChestBlankTouchEnd, this);
        }
        // 宝箱栏意图：语义见 `ChestEvents.ts`，页面只订阅、退出时统一 offTarget(this)
        EventMgr.instance.on(CHEST_EVENTS.SLOT_ACTION, this.onChestAction, this);
        EventMgr.instance.on(CHEST_EVENTS.COLLAPSE, this.onChestCollapse, this);
        EventMgr.instance.on(CHEST_EVENTS.DROP_FLIGHT, this.onChestDropFlight, this);

        // 宝箱详情走 `PopupBase`：页面不实例化、不撑尺寸（层级 / 遮罩 / 点空白关闭由 `PopupManager` 管）。
        EventMgr.instance.on(CHEST_EVENTS.CLOSE, this.onChestDetailClose, this);
        EventMgr.instance.on(CHEST_EVENTS.FAST_OPEN, this.onChestDetailFastOpen, this);
        EventMgr.instance.on(CHEST_EVENTS.OPEN, this.onChestDetailOpen, this);
        // 关卡通关变化 ⇒ 重算宝箱入口；`setEventUpdate` 要读协议描述表，表没就绪会抛，
        // 订阅失败只丢「实时刷新」这一便利，不影响整页，下次进主城照样重算。
        try {
            CacheMgr.instance.setEventUpdate('CmdBattleLevel', this, this.onBattleLevelCacheUpdate);
        } catch (error) {
            console.warn('[MainPage] 订阅 CmdBattleLevel 失败，宝箱入口改为下次进主城再判', error);
        }
        // 入口默认藏：判之前一帧都不露；四个数量格是 icon 的一部分，一起压住。
        // 快速寻敌同理（`open` 702）。
        this.chestToggle.active = false;
        this.setChestCellsVisible(false);
        this.startButton.active = false;
        this.refreshOpenGates();
    }

    start(): void {
        this.renderChests(this.emptyChestSlots);
        this.chestBar.setOpen(false, false);
        // 不能无条件 `true`：这会把 `onLoad` 刚判完的「快速寻敌还没解锁」又亮回来。
        this.startButton.active = this.quickFindUnlocked;
        this.maskQuickFindForPopup();
        // 按钮的流光已经是美术自带的循环动画（`BeginGame/QuickFindSkeleton` 的 spine），
        // 不再挂旧版 `Graphics` 流光（已移除）—— 两套叠在一起会互相抢亮度。
        // 队列照拉：`open` 的开启条件是客户端显示闸，服务端不看；提前焐热，icon 长出来就有数据。
        void this.loadTreasureQueue();
        // 入场分两段：有地图宿主先摆「未入场」姿态，等 `presented` 起表；
        // 没有宿主（测试桩 / 预览）当场播完。等到就绪才摆会把已静止的 HUD 推开再缓回，画面跳一下。
        // 不要用 `scheduleOnce`：纯逻辑夹具里没有调度能力。
        this.hudIntroInitialized = true;
        if (this.hasTerritoryMap && !this.territoryPresented) this.hudIntro.prepare();
        else this.hudIntro.play();
    }

    onEnable(): void {
        this.schedule(this.refreshTreasureDisplay, 1);
    }

    /**
     * 掉落宝箱飞行 + 落地抖动由 `update` 逐帧推进。
     * 不用 `cc.tween`：主城页每局重建，tween 仍会写已回收 / 销毁的节点（同 `TabButton.playHitFeedback` 口径）。
     */
    update(dt: number): void {
        this.chestDropFlight?.step(dt);
        this.stepChestDropHit(dt);
        this.stepChestIdleShake(dt);
        // 宝箱入口的金光 / 流光 / 星点：与摇晃同一判据起停，`step` 内部不播就早退。
        this.chestEntryFx?.step(dt);
        this.syncQuickFindOnPopupEdge();
    }

    onDisable(): void {
        this.unschedule(this.refreshTreasureDisplay);
        // 播到一半被切走（进战斗 / 切页）：收干净，别把 0.4 倍缩放留在屏幕上
        this.unschedule(this.stepChestEntryPop);
        if (this.chestEntryPopping) {
            this.chestEntryPopping = false;
            this.chestToggle.setScale(1, 1, 1);
        }
        // 飞行 / 抖动同样要收：否则复用节点上留着上一场的拖尾与半截缩放。
        this.chestDropFlight?.stop();
        this.chestDropPending = false;
        this.chestDropHitElapsed = -1;
        if (this.chestToggle?.isValid) this.chestToggle.setScale(1, 1, 1);
        // 常驻摇晃也收：切页回来还没收到队列时，不该留一个歪着的 icon。
        this.applyChestIdleShake(false);
        // 金光 / 流光 / 星点同理：留给下一场的子树要停在「全灭」状态，工期上也就省了每帧重画。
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
        // 特效四层也挂在入口节点上，随页面销毁；这里只清引用。
        this.chestEntryFx?.dispose();
        this.chestEntryFx = null;
        EventMgr.instance.offTarget(this);
        if (this.ownsTreasureRepository) this.treasureRepository.dispose();
        else this.treasureRepository.detach(this.onTreasureSlotsChanged);
        GameNet.instance.removeCaller(this);
    }

    private readonly onBattleLevelCacheUpdate = (): void => { this.refreshOpenGates(); };


    /**
     * 重算所有 `open` 表驱动的入口（701 icon / 702 按钮）。
     * 条件在表里，这里不认关卡号；一次读表判两个，避免并发拉表与进出时序不一致。
     * 表没进缓存时 `getRefAll` 返回 `undefined`，不能当成「表里没这一行」。
     */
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

    /**
     * 快速寻敌开没开（`open` refId=702，条件 `territoryLevelActivated`）。
     * 未解锁整颗藏起（不占位）；解锁后由存档记住，切章常驻。
     */
    private applyQuickFindGate(rows: readonly EntranceVisibleRow[] | null): void {
        const gate = resolveQuickFindGate(rows, this.entrancePlayerState());
        this.quickFindUnlocked = gate.unlocked;
        // 宝箱栏正展开时它是被收起的；这里只决定「解锁后该不该回来」。
        this.startButton.active = gate.unlocked && !(this.chestBar ? this.chestBar.opened : false);
        this.maskQuickFindForPopup();
    }

    /**
     * 四个宝箱数量格（`BottomHud/Cell0..Cell3`）是入口 icon 的一部分，不是独立 UI：
     * 显隐只在这一处定义，填色 `renderChests` 走同一份集合。
     * 引用在 Inspector 上，测试桩可能没绑 —— 少绑一个不该带崩整页。
     */
    private chestCells(): Sprite[] {
        return [this.chestCell0, this.chestCell1, this.chestCell2, this.chestCell3].filter((cell) => cell != null);
    }

    /** 数量格跟着入口 icon 同进同出：没解锁 ⇒ 一并藏掉。 */
    private setChestCellsVisible(visible: boolean): void {
        for (const cell of this.chestCells()) cell.node.active = visible;
    }

    /**
     * 按判定落状态：解锁 ⇒ 显示 icon（本次登录首次播生成动画）+ 数量格；未解锁 ⇒ 藏起且不接点击。
     */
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
            // 入口整颗藏掉 ⇒ 摇晃也收（闸门关着还留着角度，复用节点时会歪一下）。
            this.applyChestIdleShake(false);
            // `rowMissing` 已经在 `resolveChestEntryGate` 里报过了，这里只补「行在、条件没过」的细节。
            if (!gate.rowMissing) this.warnChestEntryBlocked(openRows, state);
            // 「行在、条件没过」是一次有效判定：记下来，之后真解锁时才算「刚解锁」。
            if (!gate.rowMissing) this.chestEntryGateSettled = true;
            return;
        }

        this.chestToggle.active = true;
        this.setChestCellsVisible(true);
        if (!this.chestEntryPopping) this.chestToggle.setScale(1, 1, 1);
        // 掉落事件可能比 701 闸门先到（open 表是异步拉的）：解锁这一拍补一次起播。
        this.tryStartChestDrop();
        this.applyChestGuideOnUnlock(wasUnlocked);
        if (MainPage.chestEntryCelebrated) return;
        MainPage.chestEntryCelebrated = true;
        this.startChestEntryPop();
    }

    /**
     * 战斗宝箱功能引导：只在「未解锁 → 解锁」那一拍拉，等生成动画落位再请引导。
     *
     * 判据用 {@link chestEntryGateSettled} 而不是「icon 从隐藏变显示」：首帧判定时老的
     * `chestEntryUnlocked` 也是 `false`，直接比电平会让老号每次重登都被念一遍引导。
     * 只有「之前已经有效判过、这次变成解锁」才是真正的解锁瞬间（pvp 据点刚通关那一帧）。
     */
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

    /**
     * 「行在表里、条件没过」的诊断：`unlocked=false` 无法区分关卡号配错 / 表里没这关 / 0 星，
     * 日志要能分开。关卡号从表里读，不写死。
     */
    private warnChestEntryBlocked(
        openRows: readonly EntranceVisibleRow[] | null,
        state: EntrancePlayerState,
    ): void {
        const reports = inspectChestEntryConditions(openRows, state);
        if (!reports.length) {
            console.warn('[MainPage] 战斗宝箱入口未解锁：701 行没有 visibleCondition');
            return;
        }
        // 快照没到时 `territoryLevel` 必然 fail，但那是「还没数据」；这里只留一条说明，
        // 等 `TerritoryViewEvent.Render` 再判。
        if (isChestEntryVerdictProvisional(reports, this.territorySnapshotReady())) {
            if (!MainPage.chestEntryWaitingLogged) {
                MainPage.chestEntryWaitingLogged = true;
                devLog('[MainPage] 战斗宝箱入口：领地格子还没到，等地图刷一帧后再判（不是没通关）');
            }
            return;
        }
        // 逐条 fail 细节默认不打印：判定每次领地渲染都会重走，日志会刷屏。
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

    /** 排障用：这一关在领地里对应的格子通了没有、为什么。 */
    private territoryLevelDetail(levelId: number): string {
        const stageByCell = this.territoryStageByCell;
        // 空表 ≠ 没数据。`onLoad` 时快照是空 Map，别报成「这一章没有这关」。
        if (!stageByCell || stageByCell.size === 0) {
            return '领地格子还没到（stageByCell 为空），等地图刷一帧后再判';
        }
        const cells = territoryLevelCellsInChapter({ stageByCell }, levelId);
        // 走到这里说明落盘的跨章成就里也没有它 —— 否则判定早就不是 fail 了。
        if (!cells.length) {
            return `领地这一章没有 levelId=${levelId} 的格子（当前章共 ${stageByCell.size} 格），`
                + '跨章成就里也没记过它';
        }
        const progress = this.territoryProgress;
        if (!progress) return `格子 ${cells.join('/')} 在，但领地进度快照还没到`;
        return `格子 ${cells.join('/')}：${cells.map((id) => (progress.isAreaPassed(id) ? '已通关' : '未通关')).join('、')}`;
    }

    /** 领地格子快照到位了没有 —— **空表也算没到**，不是「这一章没有这关」。 */
    private territorySnapshotReady(): boolean {
        const stageByCell = this.territoryStageByCell;
        return stageByCell != null && stageByCell.size > 0;
    }

    /**
     * 领地据点那一片格子打完了没有：同 configId 任一格 owned 即整片通关（isAreaPassed）。
     * 必须跨章节：先认账号级已通关存档（一次性成就），再看当前章快照发现新通关，本函数是纯的。
     * 两条来源都没有就按没通过，宁可晚显示。
     */
    private readonly isTerritoryLevelPassed = (levelId: number): boolean => {
        const progress = this.territoryProgress;
        return isTerritoryLevelPassedInTerritory(levelId, {
            stageByCell: this.territoryStageByCell,
            isAreaPassed: progress ? (cellId: number) => progress.isAreaPassed(cellId) : null,
        }, this.passedTerritoryLevelSet());
    };

    /** 已通关关卡的集合（懒读盘：主城页每局重建，但一次会话只读一次）。 */
    private passedTerritoryLevelSet(): Set<number> {
        if (!this.passedTerritoryLevels) {
            this.passedTerritoryLevels = new Set(this.territoryArchive().loadPassedLevels());
        }
        return this.passedTerritoryLevels;
    }

    /**
     * 据点那一格激活了没有（快速寻敌 702 的门槛）：判据是 isCellUnlocked || isOwned || isAreaPassed，
     * 不是通关 —— 花银币解锁即开。跨章节先看账号级落盘，再看当前章快照。
     */
    private readonly isTerritoryLevelActivated = (levelId: number): boolean => {
        const progress = this.territoryProgress;
        return isTerritoryLevelActivatedInTerritory(levelId, {
            stageByCell: this.territoryStageByCell,
            isCellActivated: progress ? (cellId: number) => MainPage.isCellActivatedIn(progress, cellId) : null,
        }, this.activatedTerritoryLevelSet());
    };

    /** 「这一格激活了没有」的单一判据（与 `TerritoryMapView.isCellActivated` 同口径）。 */
    private static isCellActivatedIn(progress: ITerritoryProgressView, cellId: number): boolean {
        return progress.isCellUnlocked(cellId) || progress.isOwned(cellId) || progress.isAreaPassed(cellId);
    }

    /** 已激活关卡的集合（懒读盘）。 */
    private activatedTerritoryLevelSet(): Set<number> {
        if (!this.activatedTerritoryLevels) {
            this.activatedTerritoryLevels = new Set(this.territoryArchive().loadActivatedLevels());
        }
        return this.activatedTerritoryLevels;
    }

    /**
     * 把当前章**已激活**的关卡整批记进账号成就（切章不回退）。
     *
     * 与 {@link rememberPassedTerritoryLevels} 成对：同一处（`onTerritoryRender` 每帧）调，
     * 同样幂等（内存 `Set` 先挡），同样必须 `Array.from`（release 会降级 `[...set]`）。
     */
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

    /**
     * 把当前章**已通关**的关卡整批记进账号成就（跨章节，切章不回退）。
     *
     * 落盘只在这一处（`onTerritoryRender` 每帧调），条件判定那边保持纯函数 ——
     * 判定每帧都可能走好几遍，把写盘塞进谓词里迟早写出重复写盘的虫子。
     * **幂等**：内存 `Set` 先挡一道，没有新增就不碰 localStorage。
     */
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
        // 必须 `Array.from`：release 构建把 `[...set]` 降级成 `[].concat(set)`，
        //    展开不了迭代器 ⇒ 传进去的是「装着 Set 本身」的数组，静默一条都记不上。
        const added = this.territoryArchive().markLevelsPassed(Array.from(passed));
        if (added.length) {
            devLog(`[MainPage] 领地关卡 ${added.join('/')} 已通关，记成跨章成就（切章后战斗宝箱入口不再丢）`);
        }
    }

    /** 账号级存档句柄（与章节存档同一命名空间，见 `readTerritorySaveOwner`）。 */
    private territoryArchive(): TerritorySaveStore {
        if (!this.territorySaveStore) {
            this.territorySaveStore = createTerritorySaveStore(readTerritorySaveOwner());
        }
        return this.territorySaveStore;
    }

    /**
     * 条件判定要的玩家状态（701 / 702 共用）：battleLevel 查主线表，territoryLevel /
     * territoryLevelActivated 查领地格子（服务端对据点不写 CmdBattleLevel）；其余字段与两侧入口同源。
     */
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

    /** 播「生成」缩放动画（`0 → 1.15 → 1`）；只在解锁那一次调。 */
    private startChestEntryPop(): void {
        this.chestEntryPopStartedAt = Date.now() / 1000;
        this.chestEntryPopping = true;
        this.chestToggle.setScale(0, 0, 1);
        this.unschedule(this.stepChestEntryPop);
        this.schedule(this.stepChestEntryPop, 0);
    }

    /** 生成动画的一帧（只在起播后按帧推进；落位即停，不留空转）。 */
    private readonly stepChestEntryPop = (): void => {
        const elapsed = Date.now() / 1000 - this.chestEntryPopStartedAt;
        const scale = chestEntryPopScale(elapsed);
        this.chestToggle.setScale(scale, scale, 1);
        if (elapsed < CHEST_ENTRY_POP_SECONDS) return;
        this.chestEntryPopping = false;
        this.unschedule(this.stepChestEntryPop);
    };

    private async loadTreasureQueue(): Promise<void> {
        // 队列变化的回调同时刷宝箱栏与详情弹窗（激活回包 / 广播一到就同步，
        // 不等下一次 1s tick；「点击解锁后详情按钮同步刷新」）。
        const result = this.ownsTreasureRepository
            ? await this.treasureRepository.load(this, this.onTreasureSlotsChanged)
            : await this.treasureRepository.loadCached(this, this.onTreasureSlotsChanged);
        if (!this.isValid) return;
        if (result === 'offline') FW.showTip(MAIN_PAGE_TEXTS.treasureUnavailable);
        else if (result === 'failed') FW.showTip(MAIN_PAGE_TEXTS.treasureLoadFailed);
    }

    private onToggleChestPanel(): void {
        // 入口没解锁时节点是藏着的；这里再挡一道，双保险（事件可能被别人转发进来）。
        if (!this.chestEntryUnlocked) return;
        this.setChestPanelOpen(!this.chestBar.opened);
    }

    /** 宝箱展开时收起快速寻敌按钮，避免两个战斗入口互相遮挡。 */
    private setChestPanelOpen(open: boolean): void {
        const wasOpen = this.chestBar.opened;
        this.chestBar.setOpen(open);
        // 不能只写 `!open`：快速寻敌没解锁时，收起宝箱栏不该把它顺手亮出来。
        this.startButton.active = this.quickFindUnlocked && !open;
        this.maskQuickFindForPopup();
        this.applyChestBlankCatcher(open);
        // 「点开宝箱栏」这个事实报出去，由引导决定要不要接着演下一句（战斗宝箱 9-1 → 9-2）。
        // 只报边沿：收起 / 重复展开都不该再触发一次。
        if (open && !wasOpen) EventMgr.instance.emit(CHEST_EVENTS.PANEL_OPENED);
    }

    // ========================================================
    // 弹窗遮罩期收起【快速寻敌】（§3.56）
    // ========================================================

    /**
     * 「异步据点」弹窗是否开着。
     *
     * 它不是 `PopupBase`、不在 `PopupManager._stack` 里 ⇒ 全局弹窗栈查不到。
     * 经 `MainPageComposition` 注入的 `territoryMap` 读取玩家关卡弹窗的生命周期状态。
     */
    private stagePanelOpen(): boolean {
        return this.territoryMap?.playerStageOpen === true;
    }

    /**
     * 弹窗遮罩期压住快速寻敌：只写 false，不负责恢复。
     * start / applyQuickFindGate / setChestPanelOpen 都会顺手点亮按钮，每处后补一刀；
     * 恢复统一交给关弹窗那一拍的边沿。
     */
    private maskQuickFindForPopup(): void {
        if (!this.stagePanelOpen()) return;
        this.startButton.active = false;
    }

    /**
     * 弹窗开 / 关的**一次性边沿**：开 → 压住；关 → 按完整判据恢复。
     *
     * 只在 `update()` 里比电平，不在每帧无条件写 `active`：`GuideComposition`
     * 也管同一颗 `BeginGame`，每帧写会把它的 `gateHidden` 隐藏口径顶掉。
     * 关弹窗那一拍才写一次，是唯一需要「放回」的时刻。
     */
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

    // ========================================================
    // 宝箱栏：点空白收起
    // ========================================================

    private applyChestBlankCatcher(open: boolean): void {
        if (this.chestBlankCatcher?.isValid) this.chestBlankCatcher.active = open;
    }

    private readonly onChestBlankTouchStart = (event: EventTouch): void => {
        event.getUILocation(this.chestBlankTouchStart);
    };

    /** 点空白 = 收起；位移超阈值（拖拽）不算。 */
    private readonly onChestBlankTouchEnd = (event: EventTouch): void => {
        const end = event.getUILocation();
        if (Vec2.distance(end, this.chestBlankTouchStart) > CHEST_BLANK_TOUCH_TOLERANCE) return;
        EventMgr.instance.emit(CHEST_EVENTS.COLLAPSE);
    };

    private onStartGame(): void {
        // 节点藏着时正常点不到；事件被转发进来时也要挡住（`open` 702 没解锁不该能寻敌）。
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
        // 入口改成地图上的章节建筑后，两侧三角一律隐藏，所以这里**什么都不做**；
        // 别"顺手"把 `active = ready` 加回来，那会让三角重新出现在快速寻敌两侧。

        // 留一份领地快照给宝箱入口的开启条件用（pvp 据点通关不写 `CmdBattleLevel`，
        // 只能查领地格子）。快照是渲染帧冻结过的，`isAreaPassed` 读它不会读到半更新的状态。
        this.territoryStageByCell = event.state.stageByCell ?? null;
        this.territoryProgress = event.state.progress ?? null;
        // 先把这一章已通关 / 已激活的关卡记进账号成就，再判条件 —— 顺序反了会让「刚打完的那一帧」
        // 只靠快照通过，万一这一帧之后立刻切章，那一笔就永远没落盘。
        this.rememberPassedTerritoryLevels();
        this.rememberActivatedTerritoryLevels();
        this.refreshOpenGates();
    }

    /** 打开章节选择弹窗（行数据由 `loadChapterSelectRows` 组装，弹窗只负责铺行）。 */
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

    /**
     * 一局领地战斗（异步 PVP）胜利回城：记下起飞点，等闸门就绪再起播。
     *
     * 只收「边沿」，不判断宝箱数量 —— 回城时 `NewTreasureRepository` 是**全量重拉**，
     * 没有「本次新增一个」的增量信号；`victoryBattleCells`（战斗结算存档）才是那一局的唯一一次性边沿。
     */
    private readonly onChestDropFlight = (payload: unknown): void => {
        const data = payload as { origin?: IChestDropPoint | null } | null;
        const origin = data?.origin;
        this.chestDropArmed = true;
        if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
            this.chestDropOrigin = { x: origin.x, y: origin.y };
        }
        this.tryStartChestDrop();
    };

    /**
     * 起播「掉落宝箱获得」动画（双向汇合：事件早到 / 闸门早到都能播，且只播一次）。
     *
     * 图标直接取 `chestToggle` 上那颗 `hud_chest.png`，不再 `resources.load`：
     * 目标 icon 与飞行 icon 必须是同一张图，换资源路径会「飞过去的是另一个箱子」。
     */
    private tryStartChestDrop(): void {
        if (this.chestDropPlayed || !this.chestDropArmed || !this.chestEntryUnlocked) {
            // 排查「宝箱没飞」时只看这一行：事件没来（armed=false）、701 闸门没开（unlocked=false）、
            // 这一页已经播过（played=true）。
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
            // 起播成功才落「这一页已播过」的闩：`play` 失败（宿主节点被连带销毁 /
            //    `UITransform` 已失效）还照样置位，这一局的动画会永久消失且再没有重试机会。
            console.warn('[ChestDrop] 起播失败：特效宿主已失效，保留待播状态等下一次渲染重试');
            return;
        }
        this.chestDropPlayed = true;
        // 先压住最后一颗绿点：它可能已经被回城的全量刷新提前点亮了。
        this.chestDropPending = true;
        this.refreshTreasureDisplay();
        console.info(`[ChestDrop] 起飞 (${Math.round(origin.x)}, ${Math.round(origin.y)}) -> `
            + `(${Math.round(target.x)}, ${Math.round(target.y)})`);
    }

    /** 飞行落进目标 icon 的那一拍：点亮绿点 + 播「类似卡牌 icon」的受击抖动。 */
    private onChestDropLanded(): void {
        this.chestDropPending = false;
        this.refreshTreasureDisplay();
        if (!this.chestToggle?.isValid) return;
        const scale = this.chestToggle.scale;
        this.chestDropHitBaseX = scale.x;
        this.chestDropHitBaseY = scale.y;
        this.chestDropHitElapsed = 0;
    }

    /** 逐帧写落地抖动；与 `TabButton.playHitFeedback` 同一条「先 Y 后 X」曲线。 */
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
        // 701「生成」缩放那一拍不抢同一个节点的 scale，等它落位。
        if (this.chestEntryPopping) return;
        this.chestToggle.setScale(this.chestDropHitBaseX * fx.x, this.chestDropHitBaseY * fx.y, 1);
    }

    /**
     * 起 / 停入口 icon 的**常驻摇晃**（需求 2026-12-03：「有可打开（不是可解锁）的宝箱时，
     * 宝箱播放抖动动画，间歇停止 3s」）。
     *
     * 起播从 0 号相位起表；停下时**角度必须当场归 0** —— 没有别的地方会把它改回来，
     * 留一个歪着的宝箱比不晃更难看（与 `stepChestDropHit` 收尾复位同一条约束）。
     */
    private applyChestIdleShake(active: boolean): void {
        this.chestIdleShakeActive = active;
        if (active) return;
        this.chestIdleShakeClock = 0;
        if (this.chestIdleShakeAngle === 0) return;
        this.chestIdleShakeAngle = 0;
        if (this.chestToggle?.isValid) this.chestToggle.angle = 0;
    }

    /**
     * 常驻摇晃的一帧：写**角度**，不碰位置与缩放。
     *
     * 位置被 `MainHudIntroPlayer` 的入场逐帧占用、缩放被「生成」与「落地受击」占用，
     * 角度三条都不碰 ⇒ 三条动画可以同时跑而不打架（见 `CHEST_ENTRY_IDLE_SHAKE_DEG`）。
     * 静止的 3 秒里角度不变 ⇒ 直接 return，不写节点。
     */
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

    /** 地图给不出格心时的兜底起飞点（左上方）：宁可从屏幕里飞进来，也不静默消失。 */
    private defaultChestDropOrigin(target: IChestDropPoint): IChestDropPoint {
        return { x: target.x - 260, y: target.y + 420 };
    }

    private renderChests(data: readonly IChestSlotData[]): void {
        const count = data.reduce((total, slot) => total + Number(slot.state !== ChestSlotState.Empty), 0);
        // 飞行动画期间把最后一颗留到落地才亮 ⇒「宝箱飞入 → 激活绿点」是一拍完成的。
        const visibleCount = this.chestDropPending ? Math.max(0, count - 1) : count;
        const cells = this.chestCells();
        for (let index = 0; index < cells.length; index++) {
            cells[index].spriteFrame = index < visibleCount ? this.chestCellFilled : this.chestCellEmpty;
        }
        this.chestBar.render(data);
        // 「有可开启（不是可解锁）的宝箱」⇒ 入口 icon 常驻晃 + 金光特效。判据只在 `ChestEntryGate`
        // 的纯函数里，这里是唯一的分发点（队列每次刷新都会走到，状态一变就能起 / 停）；
        // 两处各判一次会在「只剩可解锁」时半边亮半边停，必须共用同一个布尔。
        const hinted = chestEntryIdleShakeHinted(data);
        // 摇晃多一条触发：**空槽位 ≥ 2** 也该催（还有位置，再去打一局）。
        // 金光不跟这条走 —— 队列全空时没有「可拿的东西」，挂金光会一直闪。
        const shakeHinted = hinted || chestEntryEmptySlotsHinted(data);
        this.applyChestIdleShake(shakeHinted);
        this.applyChestEntryFx(hinted);
    }

    /**
     * 起 / 停宝箱入口的「可打开」特效；首次起播时才建四层绘制节点。
     *
     * 入口整颗被藏起来（闸门未解锁）时不建：`chestToggle.active = false` 的子树画了也看不见。
     */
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

    /** 宝箱栏收起（点折叠箭头 / 左箭头在展开态）。 */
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
            // 槽位没了（刚开完箱）⇒ 收起弹窗，别指着一个空槽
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
        // 去向判断全在 `chestActionRoute`（零 cc 依赖，可按值验）：空槽位进匹配、
        // 队列忙只提示、等完了直接开、解锁 / 加速才弹详情。
        const route = chestActionRoute(item.action, item.canActivate);
        if (route === ChestActionRoute.Battle) {
            const entry: IMatchingEntryParams = {
                battleType: ZC_BATTLE_TYPE_CHAPTER,
                battleParams: [String(ZC_CHAPTER_BATTLE_SUB_TREASURE)],
            };
            // 宝箱栏的「战斗」格进的是**匹配**，与领地格点开战走同一套整页过场；
            // 过场接手了就直接返回 —— 它到点自己跳，这里再跳一次等于两份匹配请求。
            if (this.territoryMap?.playMatchingIntro(entry)) return;
            ProcedureManager.navigate(GameRoute.Matching, entry);
            return;
        }
        // 队列一次只解锁一个：别的宝箱正在倒计时时这颗按钮写着「等待解锁」，
        // 点它必须给一句提示。
        // 以前这里直接弹详情，而详情的主按钮是禁用的 ⇒ 玩家点了两下全是死路，一条反馈都没有。
        if (route === ChestActionRoute.Blocked) {
            FW.showTip(MAIN_PAGE_TEXTS.chestAlreadyUnlocking);
            return;
        }
        // 「开启」是纯确认动作（奖励本来就要开出来看），中间那层详情弹窗只会多一次点击。
        // 解锁 / 加速仍走详情：那两条要玩家看清「能开出什么、立即开要多少」。
        if (route === ChestActionRoute.OpenDirect) {
            await this.openChestFromBar(item.index);
            return;
        }
        // 非空槽位**先弹详情**（蓝湖「宝箱详情」），让玩家看见能开出什么、立即开要花多少，
        // 再由弹窗的两颗按钮发请求。原先是点一下直接发 activate / fastOpen / open 之一，
        // 全程没有确认也没有奖励预览。
        // 战斗宝箱引导 `9-2`「点击解锁」的完成判据就在这里：点的是那颗「解锁」按钮就算走完了
        // （下一层详情弹窗压在引导层之下，得先把引导收掉，玩家才点得到弹窗里的确认）。
        if (item.action === ChestSlotAction.Activate) reportGuideComplete('chestUnlockTapped');
        await this.openChestDetail(item.index);
    }

    /**
     * 栏位上直接「开启」（跳过详情弹窗）。
     *
     * 与 `runTreasureAction` 的区别：那条读 `this.detailSlot`（弹窗当前那张），这条拿显式下标，
     * 因此不碰 `detailSlot`、也不负责关弹窗。收尾口径两者一致（同一组提示文案）。
     * 奖励展示由 `treasureRepository.open` 内部的 `presentRewards` 负责，这里不再画一遍。
     */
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

    // ============================================================
    // 宝箱详情弹窗
    // ============================================================

    private async openChestDetail(index: number): Promise<void> {
        const detail = this.treasureRepository.detailOf(index);
        if (!detail) return;
        this.detailSlot = index;
        const content = await this.chestDetailContentOf(detail);
        if (!this.isValid) return;
        // 加载期间玩家可能又点了别的箱子（或关了弹窗）⇒ 以最新那次为准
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
            // 奖励格只要 id + 数量，图标/品质框由 `RewardItemView` 自己解析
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
            // 银币图标用 prefab 上的静态帧（弹窗只在传了帧时才覆盖）
            costIcon: null,
            // 协议没有「持有数量」字段（`CmdNewTreasureInfo` 只有 cardBoxID/openTime/index）
            // ⇒ 按「一个槽位一个宝箱」固定 1。
            countText: '数量：1',
            icon,
            qualityFrame: frame,
            rewards,
            fastOpenCost: detail.fastOpenCost,
            // 未激活时也能花银币直接开（跳过倒计时）；空槽位走不到这里。
            fastOpenEnabled: true,
            // 与宝箱栏那颗按钮**同源**（`chestActionCaption`）：未激活 ⇒「解锁」、**正在等 ⇒「加速」**、
            //    等完 ⇒「开启」。以前这里固定写「打开」，未激活时点它其实是**启动倒计时**。
            openCaption: chestActionCaption(detail.action, detail.canActivate),
            // 加速态 = 绿色底 + 播放 icon；解锁 / 开启仍是黄色底。
            openSpeedUp: counting,
            openCountdown: detail.remainSeconds > 0 ? formatChestCountdown(detail.remainSeconds) : '',
            // 倒计时中不能开（要么等、要么点「立即打开」）；未激活时这颗 = 开始计时。
            // 等待中那颗写的是「加速」但**仍是禁用**：服务端只有
            //    `CmdNewTreasure{InfoList,Activate,FastOpen,Open}`，没有"加速"这条命令 ——
            //    真加速（看广告 / 扣资源把 openTime 提前）要先有协议，接上后把这里改 true
            //    并在 `onChestDetailOpen` 里加 `speedUp` 分支。
            openEnabled: detail.canActivate || detail.action === ChestSlotAction.Open,
        };
    }

    /** 图标按路径缓存；缺图返回 `null`（那一枚没图，不影响其它格）。 */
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
        // 还轮不到解锁（别的宝箱在倒计时）：与栏位那颗按钮同一句提示。
        // 正常路径下这颗按钮是禁用的（`openEnabled`），但每秒刷新与点击之间可能刚好翻面。
        else if (slot?.action === ChestSlotAction.Activate) FW.showTip(MAIN_PAGE_TEXTS.chestAlreadyUnlocking);
    };

    /**
     * 发请求 + 收尾。
     *
     * 激活成功后在当前弹窗继续显示倒计时；真正开箱后关闭对应详情。
     */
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
            // 队列已经有别的宝箱在倒计时：以前这里只闷声刷新一遍，玩家点了解锁什么反馈都没有。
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
