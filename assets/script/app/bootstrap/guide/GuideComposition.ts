import { instantiate, Prefab, UITransform, type Node } from 'cc';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { devLog } from '../../../framework/log/DevLog';
import { GuideController, type IGuideViewState } from '../../guide/application/GuideController';
import type { GuideStep } from '../../guide/model/GuideStepConfig';
import { LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_BOARD, LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_UNLOCK_FOCUS } from '../../guide/model/GuideLineupConfig';
import { GuideMaskType, isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep } from '../../guide/model/GuideStepConfig';
import { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT } from '../../guide/model/GuidePresentation';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { PopupEvent } from '../../../framework/ui/PopupDef';
import { ShowRewardPage } from '../../showReward/ShowRewardPage';
import { showRewardQueued } from '../../showReward/ShowRewardLauncher';
import { loadGuideDialog, loadGuideIntroConfig, loadGuideIntroSkipFrames, loadGuideIntroVideoPrefab, loadGuideOptionButton, loadGuidePortraits, loadGuideSteps } from '../../guide/application/GuideLoader';
import { GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS, GUIDE_INTRO_REMOTE_CHECK_TIMEOUT_MS, shouldPlayGuideIntroVideo, type GuideIntroSaveSnapshot, type GuideIntroVideoConfig } from '../../guide/model/GuideIntroVideoConfig';
import { GuideIntroPreparation } from '../../guide/application/GuideIntroVideoCoordinator';
import { GuideIntroVideoLauncher } from './GuideIntroVideoLauncher';
import { createGuidePersistence } from '../../guide/application/GuideStorageAdapter';
import { GameNetGuideGateway } from '../../guide/application/GuideGateway';
import { GuideDialogView } from '../../guide/ui/GuideDialogView';
import type { IGuideFocusTarget } from '../../guide/ui/GuideDialogView';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import { CardLineupPage } from '../../card/CardLineupPage';
import { CardUnlockedPage } from '../../card/CardUnlockedPage';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { LineupBoardPage } from '../../card/LineupBoardPage';
import { LevelInfoPanel } from '../../main/LevelInfoPanel';
import { bindGuideEventPlayedQuery, GuideEvent, GuideOutput, isGuideEventStepPlayed, reportBattleGuideSettled, reportGuideComplete, type GuideOutputEvent, type IGuideCompletePayload, type IGuideEventStepRequest } from '../../guide/application/GuideEvents';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { Toast } from '../../common/Toast';
import { MainTaskEntry } from '../../maintask/MainTaskEntry';
import { TerritoryChestOpenPage } from '../../territory/view/TerritoryChestOpenPage';
import { TerritoryMonsterBoxPanel } from '../../territory/view/TerritoryMonsterBoxPanel';
import { TerritoryUiEvent, TerritoryViewEvent } from '../../territory/application/TerritoryEvents';
import { HeroObtainPage } from '../../card/view/HeroObtainPage';
import type { MainTerritoryMap } from '../../main/MainTerritoryMap';
import { MainTopHudToggle } from '../../main/MainTopHudToggle';
import { CHEST_EVENTS } from '../../main/ChestEvents';
import { CHEST_GUIDE_FOCUS, CHEST_GUIDE_STEPS } from '../../main/ChestGuideConfig';

const GUIDE_DIALOG_PREFAB = 'ui/Guide/GuideDialog';

/**
 * 「会压住地图的调试浮层」—— 目前只有 GM 面板。
 *
 * 🔴 为什么要在引导里专门管它：`PopupBase` 会给每个 `closeOnBlank` 的弹窗补一层**全屏**
 * 空白接收层（`__BlankClose`，挂在 `Popup` 节点下）。`Popup` 是 `Canvas` 的第 2 个子节点、
 * 引导层插在 `GMButton` 之前（第 3 位）⇒ 视觉上引导在面板之上（挖孔、光圈、手指都看得见），
 * 但那层接收层在**引导之下**，挖孔只是挖掉了引导自己的遮罩 —— 点击照样先命中它。
 * 点在面板内容上时它不关面板，却把这一下**吃掉**：地图收不到点击、模型一行日志都不打。
 * 表现就是「光圈里的地块点不动、也没有任何报错」（用户 12-08 实机截图）。
 *
 * 所以：光圈被这类面板压住 ⇒ 先把面板收起来，别让它跟引导抢这一下点击。
 */
const DEBUG_POPUP_PREFABS: readonly string[] = ['ui/gm/GMPanel'];

interface IGuideWorldRect {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
}

/** 弹窗类上的静态 `prefabPath`（不 import 具体面板类，调试面板全下线也不影响这里）。 */
function popupPrefabPathOf(popup: unknown): string {
    const ctor = (popup as { constructor?: { prefabPath?: unknown } } | null)?.constructor;
    return ctor && typeof ctor.prefabPath === 'string' ? ctor.prefabPath : '';
}

function isDebugPopup(popup: unknown): boolean {
    return DEBUG_POPUP_PREFABS.includes(popupPrefabPathOf(popup));
}

/** 节点在 UI 世界坐标下的轴对齐包围盒；拿不到 UITransform（单测夹具）/无边距 ⇒ `null`。 */
function worldRectOf(node: Node | null): IGuideWorldRect | null {
    if (!node || !UITransform) return null;
    const host = node as unknown as { getComponent?: (type: unknown) => UITransform | null };
    if (typeof host.getComponent !== 'function') return null;
    const transform = host.getComponent(UITransform);
    if (!transform || typeof transform.getBoundingBoxToWorld !== 'function') return null;
    const box = transform.getBoundingBoxToWorld();
    if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y)) return null;
    if (!(box.width > 0) || !(box.height > 0)) return null;
    return { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
}

function worldRectsOverlap(a: IGuideWorldRect, b: IGuideWorldRect): boolean {
    return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/**
 * 主界面 HUD 引用：由 `MainPage` 的 Inspector 绑定注入，组合层不再按节点名查找。
 * `taskEntry` 是 `BottomHud` 下的嵌套 prefab 根节点。
 */
export interface IGuideHudRefs {
    readonly topHud: Node | null;
    readonly bottomHud: Node | null;
    readonly beginGame: Node | null;
    readonly taskEntry: Node | null;
    /** `BottomHud` 下的战斗宝箱入口 icon（`ChestEntry`），`9-1` 的挖孔目标。 */
    readonly chestEntry: Node | null;
    /** `TopHud` 下 4-6 前锁定的入口排，仅 `MainTopHudToggle` 缺失时兜底。 */
    readonly topEntries: readonly Node[];
}

/**
 * 8-2 收尾奖励的延后调度（2026-12-18）。
 *
 * 8-2 对话结束那一拍按配置要弹「获得奖励」弹窗，但同一时刻刚解锁的「角色」系统也要弹功能解锁弹窗：
 * 顺序必须是「8-2 对话结束 → 功能解锁弹窗 → 图标飞到菜单栏 → 新手引导奖励弹窗」。
 * 主界面组合层实现调度：先把解锁弹窗播完（含关闭飞行），再调用 `present` 放行奖励；
 * 不注入调度（纯引导单测 / 对局侧）时立即放行，保持原行为。
 */
export type GuideFinishRewardScheduler = (present: () => void) => void;

/**
 * 引导进度每次输出（含完成一步、远端进度校正）后通知宿主。
 *
 * 主界面组合层用它重算 `open` 表功能锁：「角色」页签的解锁条件是「完成卡牌升级引导」（`5-3`），
 * 引导存档刚落盘就要让底栏与解锁弹窗跟上，不能等下一次领地 `Render`。
 */
export type GuideProgressNotifier = () => void;

/** 主界面 HUD 解锁步骤：该步完成后（4-6 -> 5-1）才允许显示常驻 HUD。 */
const HUD_UNLOCK_AFTER_STEP = '4-6';

/**
 * 需等待奖励演出与弹窗全部结束才展示的步骤。
 *
 * 2026-12-14 起是 **`8-2`（解救完成）**：主链尾巴从 `6-2` 收到这一步（用户当天拍板，两步合并成一条）。
 * 它承接的仍是「救出艾莉丝」那一下 —— 开箱演出、获得英雄页、统一奖励弹窗三连，
 * 不放行就会把光圈和台词糊在奖励上（本常量原来的用处就是这件事）。
 * 该步只在领地界面生效，避免切页后因缺失入口节点导致焦点遮罩阻断输入。
 */
const REWARD_HOLD_STEP = '8-2';

/** 奖励演出未触发或网络丢包时的等待兜底超时（毫秒）。 */
const REWARD_HOLD_FALLBACK_MS = 2600;

/**
 * 开宝箱奖励确认步（`2-3`）：空台词、`completeCond=click`。
 *
 * 玩家关掉奖励弹窗 / 奖励演出收尾那一拍就等于「点过继续」——直接上报 `click` 推到 `4-1`
 * （「攻打第一关」），不再把这一步重画成一张要再点一下、不点就等 8s 兜底的整屏空暗幕。
 */
const CHEST_REWARD_ACK_STEP = '2-3';

/**
 * 关卡预告（`10-2`）待播窗口里「先不画主链」的兜底重画间隔（毫秒）。
 *
 * 窗口本身只有推镜缓动那 ~0.35s；这个计时器只管**异常路径**（取景算不出来 / 旁支被挡回），
 * 保证那种情况下主链步不会一直空着。见 {@link GuideComposition.armPreviewPendingRelease}。
 */
const PREVIEW_PENDING_FALLBACK_MS = 1200;

/** 兜底重画最多连试几次：仍然待播就继续压，不要每秒空转。 */
const PREVIEW_PENDING_RETRIES = 3;

/** 引导完成兜底提示（后端在完成最后一步时发奖；无奖励配置 / 奖励弹窗失败时退回这条提示）。 */
const GUIDE_FINISH_REWARD_TOAST = COMMON_TEXTS.guideFinishRewardTip;

/** 检查 node 是否位于 ancestor 子树内（含自身）。 */
function isInsideNode(node: Node, ancestor: Node): boolean {
    for (let cur: Node | null = node; cur; cur = cur.parent) if (cur === ancestor) return true;
    return false;
}

/** 等待领地图首帧渲染就绪的超时上限（秒），防止地图加载失败阻断引导流程。 */
const MAP_PRESENTED_FALLBACK_SECONDS = 8;

/** 检查焦点是否属于战斗页面（战斗引导由对局独立处理）。 */
function isBattleFocus(focusNode: string): boolean {
    return focusNode.startsWith('Battle/') || focusNode.startsWith('BattleResult/');
}

/** 主界面与章节战斗复用同一装配逻辑，进度由 GuideController 和持久化仓储持有。 */
export class GuideComposition extends ControllerBase {
    private latestState: IGuideViewState | null = null;
    private canvas: Node | null = null;
    /** 本次引导过程中临时隐藏的 HUD 节点集合。 */
    private readonly hiddenHud = new Set<Node>();
    /** 领地图首帧是否已渲染完成（避免返回主界面时引导先于地图内容渲染）。 */
    private mapPresented = false;
    private view: GuideDialogView | null = null;
    private viewLoadTask: Promise<GuideDialogView | null> | null = null;
    private controller: GuideController | null = null;
    private readonly introPreparation = new GuideIntroPreparation();
    private introHold = false;
    private introLauncher: GuideIntroVideoLauncher | null = null;
    private chestPresenting = false;
    /** 进战斗 / 匹配的整页云层过场是否正在盖屏（`TerritoryUiEvent.BattleCover`）。 */
    private battleCoverPlaying = false;
    /** 配置表步骤顺序，用于基于下标比较推进进度。 */
    private stepOrder: readonly string[] = [];
    /** 已解析的步骤表，用于按台词组反查旁支步（`GuideEvent.PlayEventStep`）。 */
    private steps: readonly GuideStep[] = [];
    /**
     * 引导层还没建好时收到的旁支请求（台词组）。
     *
     * 首次进图就点开救援宝箱会遇到：`GuideComposition` 还在异步加载 prefab / 步骤表，
     * `controller` 是 null，事件直接丢掉 —— 表现就是「第一次点没对话，第二次才有」。
     * 这里先记着，`loadAndStartGuide` 成功后补放。
     */
    private pendingEventDialogId = '';
    /**
     * 旁支步播完后要**紧接着**进入的下一个旁支步（战斗宝箱 `9-1` → `9-2`）。
     *
     * 这两个旁支步是一段连续演出：玩家点开宝箱栏，第一句「点击查看」就该让位给第二句
     * 「点击解锁」。若走「业务侧再请求一次」的路子，中间会插一帧「旁支收层」（`view.hide()`
     * + `restoreDialogHud`），切页/底栏会闪一下；这里在收层那一拍直接接上，同一次输出里完成切步。
     */
    private chainedEventStepId = '';
    /**
     * 解锁分裂菇引导 `11-2`（点解锁）完成后续上 `11-3`（点返回）：中间隔着新英雄解锁页，
     * 它整屏展示时引导层要让位，等它关掉再由 `onPopupStackChanged` 接上 `11-3`。
     */
    private afterUnlockCloseStepId = '';
    /** 更换阵容引导 `11-4`（点队伍编辑）完成后续上 `11-5` 弱引导：等布阵弹窗真正打开再接。 */
    private afterBoardOpenStepId = '';
    /** 4-6 之后主界面常驻 HUD 是否已解锁。 */
    private hudUnlocked = false;
    /**
     * 已经为哪一步滚过地图镜头（`stepId|focusNode`）。
     *
     * 只滚一次：`renderState` 会被反复调用（焦点重算、弹窗栈变化…），每次都滚会把玩家
     * 自己拖走的镜头一帧帧拽回来。同一步内玩家仍有拖动自由。
     */
    private focusScrolledKey = '';
    /** 任务入口是否已解锁并完成首次刷新（跟着 4-6 的 HUD 一起放开）。 */
    private taskEntryUnlocked = false;
    /** 8-2 奖励演出等待状态机：放行后保持 released，避免台词重复播放。 */
    private rewardHold: 'idle' | 'armed' | 'released' = 'idle';
    private rewardHoldSawPlaying = false;
    private rewardHoldTimer: ReturnType<typeof setTimeout> | null = null;
    /** 受引导进度门控压制的节点集合，常规 HUD 恢复逻辑不得重新激活。 */
    private readonly gateHidden = new Set<Node>();
    /** 关卡预告待播窗口里「先不画主链」的兜底重画计时器（见 `armPreviewPendingRelease`）。 */
    private previewPendingTimer: ReturnType<typeof setTimeout> | null = null;
    private previewPendingRetries = 0;
    /** 兜底重试用尽 ⇒ 这一轮不再压主链（判据异常时保底可读，见 `armPreviewPendingRelease`）。 */
    private previewPendingGivenUp = false;
    /** 单次 renderState 期间复用焦点解析节点，避免 syncDialogHud 重复遍历节点树。 */
    private renderFocusCacheKey: string | null = null;
    private renderFocusCacheNode: Node | null = null;
    private renderFocusCacheHit = false;
    private readonly popupManager = PopupManager.inst;
    /** 「本次到底跑不跑引导」的落定回调，见 {@link whenStarted}。 */
    private settleStarted: ((active: boolean) => void) | null = null;
    /**
     * 地图焦点键 → 这一格巡逻宝箱面板的强制介绍台词组（打开面板那一拍从面板上记下）。
     *
     * 只作「关掉面板后手指还要不要回来」的判据（规范 §213）：面板里的旁支步（`8-1`）`focusNode`
     * 是空的（多孔步，主孔与 `alsoKey` 由面板锚点运行时给），表里没有字段把它和 `Map/Chest_Rescue`
     * 连起来 —— 所以在这一拍借面板的 `rescueGuideGroup` 建关联。
     */
    private readonly chestIntroDialogs = new Map<string, string>();
    private readonly started = new Promise<boolean>(resolve => { this.settleStarted = resolve; });

    constructor(private readonly context: IControllerContext, private root: Node,
        private readonly phase: 'main' | 'battle', private territoryView: MainTerritoryMap | null = null,
        private hudRefs: IGuideHudRefs | null = null,
        private readonly scheduleFinishReward: GuideFinishRewardScheduler | null = null,
        private readonly notifyProgress: GuideProgressNotifier | null = null) {
        super(context, 'guide-composition');
        this.mapPresented = !this.territoryView;
        this.own(() => this.clearRewardHoldTimer());
        this.own(() => this.setTopHudEntriesLocked(false));
        this.listen(TerritoryViewEvent.Presented, this.onTerritoryPresented);
        this.listen(PopupEvent.StackChanged, this.onPopupStackChanged);
        this.listen(GuideEvent.Complete, this.onGuideComplete);
        this.listen(TerritoryUiEvent.ChestPresentation, this.onChestPresentation);
        this.listen(TerritoryUiEvent.BattleCover, this.onBattleCover);
        this.listen(GuideEvent.Output, this.onGuideOutput);
        this.listen(GuideEvent.PlayEventStep, this.onPlayEventStep);
        this.listen(CHEST_EVENTS.PANEL_OPENED, this.onChestPanelOpened);
        // 通过领地组件调度器执行首帧就绪兜底，随节点销毁自动取消
        this.territoryView?.scheduleOnce(() => this.markMapPresented(), MAP_PRESENTED_FALLBACK_SECONDS);
        void this.startGuide().catch(reportGuideFailure);
    }

    private async startGuide(): Promise<void> {
        let driving = false;
        try {
            driving = await this.loadAndStartGuide();
        } finally {
            this.settleGuideStarted(driving);
        }
    }

    /**
     * 主城内切换 Tab 时原地切换页面宿主，不销毁重建引导层也不重复查服务端进度。
     */
    setPageHost(
        root: Node,
        territoryView: MainTerritoryMap | null = null,
        hudRefs: IGuideHudRefs | null = null,
        mapPresented = !territoryView,
    ): void {
        if (this.isDisposed) return;
        this.restoreDialogHud();
        this.setTopHudEntriesLocked(false);
        this.setGuideCardScrollLocked(false);
        this.gateHidden.clear();
        this.hudUnlocked = false;
        this.taskEntryUnlocked = false;
        this.root = root;
        this.territoryView = territoryView;
        this.hudRefs = hudRefs;
        this.mapPresented = mapPresented;
        if (territoryView && !mapPresented) {
            territoryView.scheduleOnce(() => this.markMapPresented(), MAP_PRESENTED_FALLBACK_SECONDS);
        }
        const controller = this.controller;
        if (!controller) return;
        // 切页（旧页销毁 / 挂起）：先把当前步的对话条收起，断点按「已收起」记进
        // `playedProgress` 与存档（`GuideDialogView.hide()`）。合并 SVN 后主界面切 Tab
        // 原地复用同一个 `GuideComposition` / `GuideDialogView`（不再重建），同一步重画
        // 会保留未收起的对话条 —— 卡牌页上的 `6-1` D12 切回领地页仍挂在屏幕上，看起来像
        // 重播了一遍（2026-12-15 用户报过的跨页重播，§211 / 第 224 批）。切页这一拍先 hide，
        // 下面的 `renderState` 再按断点只恢复光圈 / 手指，不把台词条铺到新页面上。
        // 例外：更换阵容引导（`11-1~11-5` / `D21~D25`，§232）本就跨越「领地图 → 卡牌页 → 详情页」
        // —— 领地图上先指底栏「英雄」，切到卡牌页后同一句台词要和分裂菇卡的单孔高亮同步展示
        // （用户 2026-12-16：「这句话没有同步在英雄界面和挖孔高亮同步展示」）。
        // 落在卡牌页时保留未收起的台词条，只让 `renderState` 重解析新页面的焦点与孔。
        const focusNode = this.latestState?.focusNode ?? '';
        const keepLineupDialog = (focusNode === LINEUP_GUIDE_FOCUS
            || focusNode.startsWith('CardList/') || focusNode.startsWith('CardDetail/'))
            && !!this.root?.isValid && !!this.root.getComponent(CardLineupPage);
        if (!keepLineupDialog) this.view?.hide();
        if (this.phase !== 'battle' && this.root?.isValid && this.root.getComponent(CardLineupPage)) {
            controller.notify('pageOpened', 'card');
        }
        if (this.latestState) this.renderState(this.latestState);
    }

    /** `true` = 本次真的接管了引导（会在 `GuideEvent.Output` 上出状态），见 {@link whenStarted}。 */
    private async loadAndStartGuide(): Promise<boolean> {
        const [steps, introConfig] = await Promise.all([
            loadGuideSteps(),
            this.introPreparation.wait(loadGuideIntroConfig(), 2000),
        ]);
        if (this.isDisposed) return false;
        if (steps.length === 0) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }
        this.stepOrder = steps.map(step => step.stepId);
        this.steps = steps;

        const persistence = createGuidePersistence();
        const introCandidate = introConfig && shouldPlayGuideIntroVideo({
            config: introConfig,
            saved: readGuideSave(persistence.store),
            steps,
        });
        const deferView = !this.pendingEventDialogId && isGuideLocallyFinished(persistence.store, steps);
        if (!introCandidate && !deferView) {
            const view = await this.ensureGuideView();
            if (this.isDisposed) return false;
            if (!view) {
                this.releaseMainTaskGateOnAbort();
                this.dispose();
                return false;
            }
        }

        const controller = this.createController(steps, persistence);
        this.controller = controller;
        this.own(() => controller.dispose());
        if (introCandidate) this.introHold = true;
        if (!controller.start()) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }
        // 业务侧推镜前要先问「这句旁支步播过没有」（见 `isGuideEventStepPlayed`）。
        // 绑在这一刻：只有 start 成功、存档已读进来，答案才可信；未绑定时查询恒 false，
        // 宁可照常尝试播，也不会把第一次抑制掉。
        bindGuideEventPlayedQuery(dialogId => {
            const step = steps.find(item => isGuideEventStep(item) && item.dialogId === dialogId);
            return !!step && controller.hasPlayedEvent(step.stepId);
        });
        // 重登兜底：主界面启动时若还停在局内步，说明上次是对局里强退 / 结算页直接杀进程，
        // 战斗步没人了结 ⇒ 这些步的判据再也不会来，引导永久卡死。见 `settleStaleBattleSteps`。
        this.settleStaleBattleSteps();
        if (this.phase === 'battle') controller.notify('battleEntered');
        // 组合层异步加载完成后补报当前页面与卡牌选中状态
        else if (this.root?.isValid && this.root.getComponent(CardLineupPage)) controller.notify('pageOpened', 'card');
        const detail = this.popupManager.get(CardUpgradePage);
        if (detail?.guideCardId) controller.notify('cardSelected', detail.guideCardId);
        // 引导层就绪前攒下的旁支请求，现在补放（首次进图就点开救援宝箱的情况）。
        if (this.pendingEventDialogId) {
            const pending = this.pendingEventDialogId;
            this.pendingEventDialogId = '';
            this.onPlayEventStep({ dialogId: pending });
        }
        if (introConfig && introCandidate) {
            await this.holdGuideForIntroVideo(introConfig, steps, persistence, controller);
            if (this.isDisposed) return false;
        }
        return true;
    }

    private async holdGuideForIntroVideo(
        config: GuideIntroVideoConfig,
        steps: readonly GuideStep[],
        persistence: ReturnType<typeof createGuidePersistence>,
        controller: GuideController,
    ): Promise<void> {
        try {
            await this.introPreparation.wait(controller.whenRemoteSettled(), GUIDE_INTRO_REMOTE_CHECK_TIMEOUT_MS);
            if (this.isDisposed) return;
            const saved = readGuideSave(persistence.store);
            if (!shouldPlayGuideIntroVideo({ config, saved, steps })) return;
            const canvas = this.canvas?.isValid ? this.canvas : this.resolveCanvasNode();
            if (!canvas) return;
            const skipFramesTask = config.skipEnabled
                ? this.introPreparation.wait(
                    loadGuideIntroSkipFrames(this.resources, this.resources.scope),
                    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
                )
                : Promise.resolve(null);
            const prefabTask = this.introPreparation.wait(
                loadGuideIntroVideoPrefab(this.resources, this.resources.scope),
                GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
            );
            const [skipFrames, prefab] = await Promise.all([skipFramesTask, prefabTask]);
            if (this.isDisposed || skipFrames === undefined || prefab === undefined) return;
            const launcher = new GuideIntroVideoLauncher({ config, canvas, skipFrames, prefab }, this.introPreparation);
            this.introLauncher = launcher;
            let result: 'ended' | 'skipped' | 'error';
            try {
                result = await launcher.launch();
            } finally {
                if (this.introLauncher === launcher) this.introLauncher = null;
            }
            if (this.isDisposed) return;
            if (result === 'ended' || result === 'skipped') {
                persistence.store?.markIntroVideoSeen?.();
            }
        } catch (error) {
            console.warn('[GuideComposition] 开场视频流程失败，直接进入引导', error);
        } finally {
            this.introHold = false;
            if (!this.isDisposed && this.latestState) this.renderState(this.latestState);
        }
    }

    private resolveCanvasNode(): Node | null {
        if (!this.root?.isValid || !this.root.scene) return null;
        const canvas = this.root.scene.getChildByName('Canvas');
        return canvas?.isValid ? canvas : null;
    }

    /** 懒建并初始化引导弹窗视图；并发调用共享同一次加载任务。 */
    private ensureGuideView(): Promise<GuideDialogView | null> {
        if (this.view) return Promise.resolve(this.view);
        if (this.viewLoadTask) return this.viewLoadTask;
        const task = (async (): Promise<GuideDialogView | null> => {
            const view = await this.createGuideView();
            if (this.isDisposed || !view) return null;
            const [{ groups }, frames, optionFrame] = await Promise.all([
                loadGuideDialog(),
                loadGuidePortraits(this.resources),
                loadGuideOptionButton(this.resources),
            ]);
            if (this.isDisposed) return null;
            view.initialize(groups, frames, optionFrame);
            this.view = view;
            return view;
        })().finally(() => {
            if (this.viewLoadTask === task) this.viewLoadTask = null;
        });
        this.viewLoadTask = task;
        return task;
    }

    /**
     * 重登兜底：把「只在局内成立」的步当作对局已结束来处理。
     *
     * 场景（用户 2026-12-07）：1-1 打赢后没点结算「确定」就退出 / 直接杀进程，
     * `4-6 backToMap` 永远不上报 ⇒ 重登后引导停在 `4-6`，焦点 `BattleResult/BtnOk`
     * 在主界面解析不到，整层让位；HUD 门控又卡在 `4-6`，底栏连卡牌入口都不显示
     * —— 玩家看到的就是「打完 1-1 重新登录，没有升级卡牌的引导」，而且再也接不上。
     *
     * 只在主界面 phase 做（对局内本来就该停在这些步）。了结序列复用
     * `reportBattleGuideSettled`：按表序逐条命中，停在 4-3~4-6 任一步都能推到 5-1。
     */
    private settleStaleBattleSteps(): void {
        if (this.phase !== 'main') return;
        const stepId = this.controller?.mainStepId ?? '';
        if (!stepId) return;
        const step = this.steps.find(item => item.stepId === stepId);
        if (!step || !isGuideBattleOnlyStep(step)) return;
        devLog(`[Guide] 重登时仍停在局内步 ${stepId}，按「对局已结束」了结`);
        reportBattleGuideSettled();
    }

    /**
     * 本次到底跑不跑引导（`false` = 没有可走步骤 / 资源没加载到 / 已提前释放）。
     *
     * 对局侧的用法：1-1 首次进入要在引导开口前就把入场镜头停在全景，但老账号重打 1-1 根本没引导
     * —— 那时候必须立刻放行，否则镜头会一直停在全景，等一个不会来的战场教学。
     */
    whenStarted(): Promise<boolean> {
        return this.started;
    }

    private settleGuideStarted(active: boolean): void {
        const settle = this.settleStarted;
        this.settleStarted = null;
        settle?.(active);
    }

    private createController(
        steps: readonly GuideStep[],
        persistence = createGuidePersistence(),
    ): GuideController {
        const { store, outbox, ownerKey } = persistence;
        return new GuideController(this.context, {
            store,
            outbox,
            steps,
            gateway: new GameNetGuideGateway(ownerKey ? { sessionOwnerKey: ownerKey } : undefined),
        });
    }

    private onGuideOutput(output: GuideOutputEvent): void {
        if (this.isDisposed) return;
        // 比枚举成员而不是字符串字面量：`kind` 是 `GuideOutput.Render`，写成 `'render'`
        // 字面量 TS 收窄不掉另一支，`state` / `error` 都会报不存在。
        if (output.kind === GuideOutput.Render) {
            // 引导进度已落盘（`completeStep` 先 persist 再 publish）：宿主可据此重算引导步骤门控。
            this.notifyProgress?.();
            if (this.introHold) {
                this.latestState = output.state;
                return;
            }
            if (output.detachedEnded) {
                // 旁支播完：主链游标没动，只收层。
                const mainStepId = output.state.stepId;
                this.latestState = output.state;
                this.applyHudGate(output.state);
                // 战斗宝箱 `9-1 → 9-2` 与解锁分裂菇 `11-1 → 11-2` / `11-3 → 11-4` 同拍换下一条，不收层。
                const completedStepId = output.completedStepId ?? '';
                if (completedStepId === LINEUP_GUIDE_STEP_UNLOCK) this.afterUnlockCloseStepId = LINEUP_GUIDE_STEP_BACK;
                if (completedStepId === LINEUP_GUIDE_STEP_EDIT) this.afterBoardOpenStepId = LINEUP_GUIDE_STEP_BOARD;
                const chained = this.chainedEventStepId || this.lineupChainStep(completedStepId);
                this.chainedEventStepId = '';
                if (chained && this.controller?.enterEvent(chained)) return;
                this.view?.hide();
                this.restoreDialogHud();
                // 预告演出推过的镜头要收回来（没推过镜的步这里是空操作）。
                this.territoryView?.restorePreviewGuideCamera();
                // 🔴 旁支播完必须把主链那一步接着放出来（`detachedEnded` 后控制器不会再 publish）。
                // 不再按 stepId 挂抑制键：`GuideDialogView.render` 对同一步重画是幂等的
                // （保留 `index` / `dialogClosed` / 选项层）。
                if (mainStepId) this.renderState(output.state);
                return;
            }
            this.renderState(output.state);
            // 8-2 完成时后端已发奖；由控制器在 Output 中明确确认完成步，不依赖监听器注册顺序。
            // 奖励展示由该步 `rewardJson`（`GuideStep.rewards`）主动弹「获得奖励」窗（§218）。
            if (output.completedStepId === REWARD_HOLD_STEP) {
                this.showFinishReward(output.completedStepId);
            }
            return;
        }
        reportGuideFailure(output.error);
    }

    /**
     * 业务侧请求播旁支步（点巡逻宝箱格 → `D19`）。按台词组反查步骤，
     * 找不到只 warn：表里漏配不该让地图交互跟着报错。
     */
    private onPlayEventStep(request: IGuideEventStepRequest): void {
        if (this.isDisposed) return;
        const group = request?.dialogId ?? '';
        if (!group) return;
        // 引导层还没就绪：先攒着，`loadAndStartGuide` 成功后补放。
        if (!this.controller) {
            devLog(`[preview-guide] event-pending · dialog=${group}（引导层未就绪，攒着补放）`);
            this.pendingEventDialogId = group;
            return;
        }
        const step = this.steps.find(item => isGuideEventStep(item) && item.dialogId === group);
        if (!step) {
            // 2026-12-14「拯救完成」并进 `8-2` 之后：`D20` 挂在**主链**步上（`6-1 → 8-2`），
            // 开箱演出结束那一下仍会点名请求一次（`monsterBoxRescue.afterDialogId`），
            // 但没有旁支步可反查了 —— 那一步由主链自己播，这里静默放行，
            // 别按「表里漏配」打 warn（否则每次救援都刷一条假警报）。
            if (this.steps.some(item => !isGuideEventStep(item) && item.dialogId === group)) {
                devLog(`[preview-guide] event-main-step · dialog=${group}（由主链步承担，无需点名）`);
                return;
            }
            devLog(`[preview-guide] event-no-step · dialog=${group}`);
            console.warn(`[GuideComposition] 台词组 ${group} 没有对应的旁支步（guideStep.triggerType=event）`);
            return;
        }
        if (!this.controller.enterEvent(step.stepId)) {
            // 已经播过（存档 `playedEventSteps` 命中）。业务侧一般已经在请求前问过
            // `isGuideEventStepPlayed`、不会推镜；但「引导层就绪前的请求」会攒进
            // `pendingEventDialogId`，那时查询口还没绑定、查不到答案 ⇒ 镜头可能已经推过去了，
            // 这里补一次回位。没推过镜的步是空操作（`previewGuideCameraPushed` 为假）。
            devLog(`[preview-guide] event-blocked · dialog=${group} · step=${step.stepId}（存档已播过）`);
            this.territoryView?.restorePreviewGuideCamera();
            return;
        }
        devLog(`[preview-guide] event-enter · dialog=${group} · step=${step.stepId} · main=${this.controller.mainStepId || '(已结束)'}`);
        // 旁支步要上屏了 ⇒ 这一段镜头归演出所有：预告刚推好的镜头不能被同一拍的 `FocusCell`
        // （回城）或 1.2s 后排队落实的「挪到下一格」拽走（用户 12-09：boss 关卡没居中就开始说话）。
        // 还镜头在 `detachedEnded` 那一条（`restorePreviewGuideCamera`），与这里成对。
        this.territoryView?.holdPreviewGuideCamera();
    }

    private onTerritoryPresented(): void {
        this.markMapPresented();
    }

    /** 更换阵容引导里「同拍接上」的下一段：点分裂菇卡进详情（11-1 → 11-2）、点返回回卡牌页（11-3 → 11-4）。 */
    private lineupChainStep(completedStepId: string): string {
        if (completedStepId === LINEUP_GUIDE_STEP_CARD) return LINEUP_GUIDE_STEP_UNLOCK;
        if (completedStepId === LINEUP_GUIDE_STEP_BACK) return LINEUP_GUIDE_STEP_EDIT;
        return '';
    }

    /** 新英雄解锁页关闭后接上 `11-3`（详情页返回按钮高亮）。 */
    private enterStepAfterUnlockClose(): boolean {
        const next = this.afterUnlockCloseStepId;
        if (!next || !this.controller) return false;
        this.afterUnlockCloseStepId = '';
        if (!this.controller.enterEvent(next)) return false;
        devLog(`[Guide] 新英雄解锁页关闭 · 进入旁支 ${next}`);
        return true;
    }

    /** 布阵弹窗打开后接上 `11-5`（弱引导：点下阵绿品卡、再点新卡上阵）。 */
    private enterStepAfterBoardOpen(): boolean {
        const next = this.afterBoardOpenStepId;
        if (!next || !this.controller) return false;
        this.afterBoardOpenStepId = '';
        if (!this.controller.enterEvent(next)) return false;
        devLog(`[Guide] 布阵弹窗打开 · 进入弱引导 ${next}`);
        return true;
    }

    private onPopupStackChanged(_payload: undefined, source: object): void {
        // 调试面板刚被打开（F1 / GMButton）：它一压住地图，引导光圈里的地块就点不动了。
        // 立刻重画一次，让 `dismissDebugPopupOverFocus` 判断「挡没挡住」并收掉它。
        if (this.latestState?.focusNode.startsWith('Map/') && isDebugPopup(source)) {
            this.renderState(this.latestState);
            return;
        }
        if (source instanceof ShowRewardPage) this.chestPresenting = false;
        // 新英雄解锁页（0 → 1 解锁）压着详情页：打开时引导层整层收起，关闭后才接上返回按钮那一段。
        const opened = this.popupManager.openedPopups.some(popup => popup === source);
        // `enterEvent` 内部同步 publish ⇒ `onGuideOutput` 已按新步重画，成功就不在这里重复画一遍。
        if (source instanceof CardUnlockedPage) {
            if (!opened && this.enterStepAfterUnlockClose()) return;
            if (this.latestState) this.renderState(this.latestState);
            return;
        }
        // 布阵弹窗真正打开：`11-4` 的强制步换成 `11-5` 弱引导。
        if (source instanceof LineupBoardPage) {
            if (opened && this.enterStepAfterBoardOpen()) return;
            if (this.latestState) this.renderState(this.latestState);
            return;
        }
        // 关卡详情面板（`4-2`）：`LevelList/Item_<levelId>` 在面板没开时退回 `Map/Level_<levelId>`，
        // 面板开出来必须重画一次把焦点交回按钮并收起「点击关卡」气泡（用户 2026-12-15：
        // 已经点开关卡界面了，地图格的挖孔 / 手指 / 气泡还留在弹窗上面）。
        if (!(source instanceof ShowRewardPage || source instanceof CardUpgradePage
            || source instanceof TerritoryChestOpenPage || source instanceof HeroObtainPage
            || source instanceof TerritoryMonsterBoxPanel || source instanceof LevelInfoPanel)) return;
        if (this.completeChestRewardAckIfSettled()) return;
        if (this.latestState) this.renderState(this.latestState);
    }

    private onGuideComplete(event: IGuideCompletePayload): void {
        if (event.cond === 'cardSelected' && this.latestState?.focusNode === LINEUP_GUIDE_UNLOCK_FOCUS) {
            this.renderState(this.latestState);
        }
        // 弱引导（`none`）点击后光圈 / 手指 / 气泡即隐（§229）：开始战斗这一拍不会推进 `4-2`
        // （它的判据是进战斗后的 `battleEntered`），云层过渡前必须把提示收掉，后续重画
        // （关卡面板关闭时焦点退回地图格）也保持收起。用业务上报兜底，不依赖视图全局触摸的时序。
        if (event.cond === 'battleStarted' && this.latestState
            && this.latestState.maskType === GuideMaskType.None
            && this.latestState.completeCond !== 'battleStarted') {
            this.view?.dismissStepHint(this.latestState.stepId);
        }
    }

    private onChestPresentation(event: { readonly playing: boolean }): void {
        if (this.chestPresenting === event.playing) return;
        this.chestPresenting = event.playing;
        if (!event.playing && this.completeChestRewardAckIfSettled()) return;
        if (this.latestState) this.renderState(this.latestState);
    }

    /**
     * 进战斗 / 匹配的整页云层起演 / 收尾：云盖上来就把引导层收掉，云散场还原后再按当前状态重画。
     */
    private onBattleCover(event: { readonly playing: boolean }): void {
        if (this.battleCoverPlaying === event.playing) return;
        this.battleCoverPlaying = event.playing;
        if (this.latestState) this.renderState(this.latestState);
    }

    /**
     * 奖励弹窗清空 / 演出窗口收尾那一拍：引导若还停在 `2-3`（空台词「点一下继续」），
     * 直接上报 `click` 完成它（`GuideController` 同步推进并重画 `4-1`）。
     *
     * 必须在「演出窗口已关 + 没有任何奖励弹窗」时才算收尾：获得英雄页关闭的间隙窗口还开着
     * （`chestPresenting=true`），统一奖励弹窗打开时窗口可能先收（`hasRewardPopupOpen()` 兜住）。
     * @returns `true` = 已上报，调用方不要再把旧的 `2-3` 重画出来。
     */
    private completeChestRewardAckIfSettled(): boolean {
        const state = this.latestState;
        if (!state || state.finished) return false;
        if (this.stepDistance(state.stepId, CHEST_REWARD_ACK_STEP) !== 0) return false;
        if (this.chestPresenting || this.hasRewardPopupOpen()) return false;
        reportGuideComplete('click');
        return true;
    }

    /**
     * 宝箱栏展开（点底栏宝箱 icon）。
     *
     * 只在战斗宝箱引导第一步（`9-1`「恭喜…点击查看」）正在等这一下时才接续 ——
     * 普通玩家点开宝箱栏跟引导无关，`latestState` 不是那一步就当场返回，
     * 免得「解锁过的人随手点一下也被念一句台词」。
     */
    private onChestPanelOpened(): void {
        if (this.isDisposed || !this.controller) return;
        if (this.latestState?.stepId !== CHEST_GUIDE_STEPS.open) return;
        this.chainedEventStepId = CHEST_GUIDE_STEPS.unlock;
        reportGuideComplete('chestPanelOpened');
    }

    private renderState(state: IGuideViewState): void {
        if (this.isDisposed) return;
        this.latestState = state;
        if (this.introHold) return;
        // 先行应用进度门控，确保弹窗或引导隐藏时不会误还原未解锁 HUD
        this.applyHudGate(state);
        const view = this.view;
        if (!view) {
            // 主链已完成走轻量启动时未创建视图；若远端校正或旁支步激活需要展示，按需懒加载再补画。
            if (!state.finished) {
                void this.ensureGuideView().then(loaded => {
                    if (loaded && !this.isDisposed && this.latestState) this.renderState(this.latestState);
                });
            }
            return;
        }
        // 进战斗 / 匹配的整页云层已经盖上来：引导层立刻收掉，不能把光圈 / 手指 / 气泡留在云层之上
        // （用户 2026-12-16：点「开始战斗」后云层上还浮着引导手指）。
        // 这里**不 restoreDialogHud**：过场会接管 / 推走 HUD，把被引导收起的底栏提前亮出来会穿云；
        // 云散场 / 失败还原后由常规重画按状态恢复。
        if (this.battleCoverPlaying) {
            view.hide();
            this.setGuideCardScrollLocked(false);
            return;
        }
        // 新英雄解锁页（0 → 1 解锁，整屏 + 任意处点击关闭）在弹窗层、引导层之下：
        // `holeLock` 的锁屏遮罩会挡住关闭点击 ⇒ 解锁页开着时整层收起，关掉后再由
        // `onPopupStackChanged` 重画下一段（`11-3` 详情页返回按钮）。
        if (this.popupManager.get(CardUnlockedPage)) {
            view.hide();
            this.setGuideCardScrollLocked(false);
            this.restoreDialogHud();
            return;
        }
        // 战场教学（4-3 / 4-4）没有焦点控件，但它属于对局内 —— 按 `focusNode` 一刀切会把
        // 整个引导层 `view.hide()` 掉，表现就是「1-1 里那句缩放教学根本不出现」。
        const battleFocus = isBattleFocus(state.focusNode) || isGuideBattleTutorialStep(state.stepId);
        // 详情页内焦点（`CardDetail/BtnUpgrade` 解锁 / 升级、`CardDetail/Back` 返回）只认同一张卡的详情弹窗；
        // 判据里的卡 id 取自完成判据后缀（`cardLevelUp:<id>` / `cardDetailBackTapped:<id>`）。
        const detailFocus = state.focusNode.startsWith('CardDetail/');
        const requiredCard = /^(?:cardLevelUp|cardDetailBackTapped):(\d+)$/.exec(state.completeCond)?.[1];
        const otherCard = this.popupManager.openedPopups.some(popup => popup instanceof CardUpgradePage
            && (!detailFocus || popup.guideCardId !== requiredCard));
        const waitingForMap = !state.finished && !!this.territoryView && !this.mapPresented;
        const rewardPopupOpen = this.hasRewardPopupOpen();
        const finishOffStage = !state.finished && !this.territoryView
            && this.stepDistance(state.stepId, REWARD_HOLD_STEP) === 0;
        if (finishOffStage) this.clearRewardHold();
        const holdForReward = !finishOffStage
            && this.syncRewardHold(state, this.chestPresenting, rewardPopupOpen);
        if (finishOffStage || rewardPopupOpen || this.chestPresenting || otherCard
            || waitingForMap || holdForReward
            || (!state.finished && battleFocus !== (this.phase === 'battle'))) {
            view.hide();
            this.setGuideCardScrollLocked(false);
            this.restoreDialogHud();
            return;
        }
        // 关卡预告（`10-2`）这一段正在推镜、台词还没上屏（`isPreviewGuidePending`）：
        // 这 ~0.35s 里**别把主链那一步重新画上去**。进领地首帧的补画（`Presented`）早于
        // `armPreviewGuide`，会先按主链（`5-x` 卡牌升级）刷出上一句台词 —— 等 `D18` 上来再顶掉，
        // 现场就是「预告出来之前先闪了一下别的引导」（用户 12-10）。只压**主链步**：
        // 旁支自己上屏的那次渲染必须照常走（它的 `holdPreviewGuideCamera` 排在渲染之后）。
        // HUD 保持收起（预告一上屏就要收，来回切会闪底栏），由兜底计时器管异常路径。
        if (!state.finished && !this.previewPendingGivenUp
            && state.stepId === (this.controller?.mainStepId ?? '')
            && this.territoryView?.isPreviewGuidePending()) {
            view.hide();
            this.setGuideCardScrollLocked(false);
            this.armPreviewPendingRelease();
            return;
        }
        // 真的走到渲染这一支：待播窗口已解除 ⇒ 兜底计数与「放弃压制」一起复位（下次进页面重新计）。
        // 🔴 只认 `isPreviewGuidePending` 为假，别按"走到这里"就清 —— 放弃压制那一轮也会走到这里，
        // 无条件清零会让它每 1.2s 重来一次（周期性闪主链）。
        if (!this.territoryView?.isPreviewGuidePending()) {
            this.previewPendingRetries = 0;
            this.previewPendingGivenUp = false;
        }
        // 转换当前页面可见焦点（如从其它 tab 恢复或关闭详情回退），不污染原状态对象
        const effectiveFocus = this.resolveEffectiveFocusKey(state.focusNode, state.completeCond);
        const shown = effectiveFocus !== state.focusNode
            ? { ...state, focusNode: effectiveFocus } : state;
        // 巡逻宝箱面板（救援格）把那张地图格整个盖住了：`6-1` 的光圈 / 手指 / 「点击打开宝箱」气泡
        // 只能浮在面板上，同一句提示玩家要挨两遍（用户 2026-12-14：地图上一次、点开面板又一次）。
        // 面板开着就把层收掉，这一拍让给面板。
        // 🔴 面板**关掉之后也不要再把手指画回地图**（用户 2026-12-14 第 222 批：「强制介绍引导结束，
        // 玩家可以关闭巡逻宝箱界面，手指点击的引导也应该关闭」）：这一格的介绍（旁支 `8-1`，组 `D19`）
        // 已经在面板里高亮过奖励栏 / 守护怪 / 升级按钮，回地图再指「点击打开宝箱」是第三遍。
        // 要继续就点那颗格子进面板打，开战那一拍 `6-1` 自然完成（判据 `battleStarted`），不靠手指。
        const chestPanel = this.popupManager.get(TerritoryMonsterBoxPanel);
        if (chestPanel) this.rememberChestIntro(shown.focusNode, chestPanel.rescueGuideGroup);
        if (shown.focusNode.startsWith('Map/Chest')
            && (chestPanel || this.isChestIntroPlayed(shown.focusNode))) {
            view.hide();
            this.setGuideCardScrollLocked(false);
            this.restoreDialogHud();
            return;
        }
        this.renderFocusCacheKey = shown.focusNode;
        this.renderFocusCacheNode = null;
        this.renderFocusCacheHit = false;
        // 调试浮层压在光圈上 ⇒ 先让它让位：它的全屏空白接收层会把「点光圈里的地块」吃掉，
        // 而且不留任何日志（见 `DEBUG_POPUP_PREFABS` 那段）。
        this.dismissDebugPopupOverFocus(shown.focusNode);
        // 焦点格在屏幕外 ⇒ 先把镜头挪过去，否则光圈解析不出来、玩家只听到一句没头没尾的话
        // （「首次看到 1-5 预告」那一步就是这样）。
        this.scrollMapToFocus(state.stepId, shown.focusNode);
        // 弱引导（`none`）已经点开地图上的关卡面板（`6-1` 前置没过时回退指到 1-1 关卡格）：
        // 玩家这一下已经把格子点开了，光圈 / 手指 / 气泡要收起，不能还浮在面板上挡住「开始战斗」（§229）。
        // 只认焦点在地图上的步：`4-2` 焦点在面板里的按钮（`LevelList/Item_*`），面板开着仍要指按钮。
        if (shown.maskType === GuideMaskType.None
            && shown.focusNode.startsWith('Map/')
            && this.popupManager.get(LevelInfoPanel)) {
            view.dismissStepHint(shown.stepId);
        }
        try {
            view.render(shown);
            // 聚焦在卡牌列表项时锁定滚动，防止滑动脱离高亮镂空
            this.setGuideCardScrollLocked(shown.focusNode.startsWith('CardList/'));
            this.syncDialogHud(shown, battleFocus);
        } finally {
            this.renderFocusCacheKey = null;
            this.renderFocusCacheNode = null;
            this.renderFocusCacheHit = false;
        }
    }
    /**
     * 记下「这一格的巡逻宝箱面板配了哪一组强制介绍」（面板打开那一拍调用）。
     *
     * 空组名（普通宝箱）**不覆盖**已有记录：同一实例可能先开过救援格、再被复用去开普通宝箱。
     */
    private rememberChestIntro(focusNode: string, group: string): void {
        if (!focusNode.startsWith('Map/Chest') || !group) return;
        this.chestIntroDialogs.set(focusNode, group);
    }

    /**
     * 这一格的「强制介绍」是否已经播过。
     *
     * 巡逻宝箱（`Map/Chest_Rescue`）在主链 `6-1` 上等玩家点格，点开面板后由**面板里的旁支步**
     * （`8-1`，台词组 `D19`）高亮「奖励栏 / 守护怪 / 升级按钮」。那一遍播完（`playedEventSteps` 落盘）
     * 玩家就懂了 —— 再把手指标回地图是同一句提示的第三遍。
     *
     * 🔴 组名从面板的 `rescueGuideGroup` 来（{@link rememberChestIntro}），**不硬编码 `D19`**：
     * 表里换了台词组这里自动跟着变。没开过面板 / 面板没配介绍 ⇒ `false`，手指照常出来。
     * 🔴 只认「播过」不认「开过面板」：`D19` 没念完就关掉，玩家还没看完，手指要回来。
     */
    private isChestIntroPlayed(focusNode: string): boolean {
        const group = this.chestIntroDialogs.get(focusNode) ?? '';
        return !!group && isGuideEventStepPlayed(group);
    }

    /** 地图首帧就绪通知（幂等），更新状态并在已有状态时触发补画。 */
    private markMapPresented(): void {
        if (this.mapPresented || this.isDisposed) return;
        this.mapPresented = true;
        if (this.latestState) this.renderState(this.latestState);
    }

    /**
     * 预告待播窗口里压住主链之后，排一次兜底重画。
     *
     * 正常路径不需要它：`D18` 上屏（`state.stepId` 变成旁支步）就会走完整渲染。这条只管
     * 「推镜没成 / 旁支被 `playedEventSteps` 挡回」—— 那时 `isPreviewGuidePending` 变假，
     * 这一次重画把主链步（以及被收起的 HUD）放回来，别让引导层空着。
     * 仍待播就继续压，最多连试 {@link PREVIEW_PENDING_RETRIES} 次；次数用尽还在待播 ⇒ 认定判据
     * 出岔子（`previewGuideGivenUp`），**放弃压制**把主链画回来 —— 宁可闪一下，不能黑屏不动。
     */
    private armPreviewPendingRelease(): void {
        if (this.previewPendingTimer !== null) return;
        if (this.previewPendingRetries >= PREVIEW_PENDING_RETRIES) {
            if (!this.previewPendingGivenUp) {
                console.warn('[GuideComposition] 预告待播窗口迟迟不解除，放弃压制主链步');
                this.previewPendingGivenUp = true;
                if (this.latestState) this.renderState(this.latestState);
            }
            return;
        }
        this.previewPendingRetries += 1;
        this.previewPendingTimer = setTimeout(() => {
            this.previewPendingTimer = null;
            if (this.isDisposed) return;
            const state = this.latestState;
            if (!state) return;
            this.renderState(state);
        }, PREVIEW_PENDING_FALLBACK_MS);
    }

    private clearPreviewPendingTimer(): void {
        if (this.previewPendingTimer !== null) {
            clearTimeout(this.previewPendingTimer);
            this.previewPendingTimer = null;
        }
    }

    /** 主线任务入口：由 MainPage 的 Inspector 绑定提供。 */
    private taskEntryNode(): Node | null {
        return this.hudRefs?.taskEntry ?? null;
    }

    private async createGuideView(): Promise<GuideDialogView | null> {
        let node: Node | null = null;
        try {
            const prefab = await this.resources.assets.load(GUIDE_DIALOG_PREFAB, Prefab, { scope: this.resources.scope });
            if (this.isDisposed) return null;
            if (!prefab) {
                console.warn('[GuideComposition] 引导 prefab 加载失败，本次不做引导');
                return null;
            }
            if (!this.root?.isValid || !this.root.scene) {
                console.warn('[GuideComposition] 引导宿主已脱离场景，本次不做引导');
                return null;
            }
            const canvas = this.root.scene.getChildByName('Canvas');
            if (!canvas?.isValid) {
                console.warn('[GuideComposition] 场景中找不到 Canvas，本次不做引导');
                return null;
            }
            node = instantiate(prefab);
            node.active = false;
            const view = node.getComponent(GuideDialogView);
            if (!view) {
                console.warn('[GuideComposition] 引导 prefab 上缺少 GuideDialogView');
                node.destroy();
                return null;
            }
            // 引导层挂载于 Canvas（低于 GMButton），确保覆盖导航栏与全局弹窗
            this.mountGuideNode(canvas, node);
            this.canvas = canvas;
            const mountedNode = node;
            // 节点可能已被父级 / 异常分支先销毁，重复 destroy 会打「already destroyed」。
            this.own(() => { if (mountedNode.isValid) mountedNode.destroy(); });
            this.own(() => this.restoreDialogHud());
            this.own(() => this.setGuideCardScrollLocked(false));
            view.setFocusProvider(key => this.resolveFocusTarget(key));
            return view;
        } catch (error) {
            if (node?.isValid) node.destroy();
            reportGuideFailure(error);
            return null;
        }
    }

    private mountGuideNode(canvas: Node, node: Node): void {
        const gmButton = canvas.getChildByName?.('GMButton') ?? null;
        const gmIndex = gmButton && Array.isArray(canvas.children) ? canvas.children.indexOf(gmButton) : -1;
        if (gmIndex >= 0 && typeof canvas.insertChild === 'function') {
            canvas.insertChild(node, gmIndex);
            return;
        }
        canvas.addChild(node);
    }

    private resolveEffectiveFocusKey(key: string, completeCond: string): string {
        if (key.startsWith('Map/') && !this.territoryView) return 'Main/TerritoryEntry';
        // 关卡详情面板没开（`4-2` 的 `LevelList/Item_<levelId>`）⇒ 手指退回地图上的关卡格。
        //
        // 这一步要玩家「在关卡界面里点挑战」，可面板不一定开得出来：`chapterLevelAutoStartConfig`
        // 开着时点未解锁的关卡格是「解锁 + 直接开战」，自动开战被拒（体力 / 前置）就只剩解锁；
        // 玩家再点一次已解锁的格才会弹面板。中间这段 4-2 既没有孔、也没有台词，
        // 屏幕上什么都不指 ⇒ 现场读起来就是「点完 1-1 引导就没了」。
        // 退回 `Map/Level_N` 后孔挖回那颗地块，玩家知道「再点一下」，面板一开焦点自己回来。
        const levelItem = /^LevelList\/Item_(\d+)$/.exec(key);
        if (levelItem && this.territoryView && !this.popupManager.get(LevelInfoPanel)) {
            return `Map/Level_${levelItem[1]}`;
        }
        // 详情关闭或重登恢复时，依次定向至英雄页签或目标卡
        if ((key.startsWith('CardList/') || key.startsWith('CardDetail/')) && !this.popupManager.get(CardUpgradePage)) {
            if (!this.root?.isValid || !this.root.getComponent(CardLineupPage)) return 'Main/CardEntry';
            if (key.startsWith('CardDetail/')) {
                const cardId = /^(?:cardLevelUp|cardDetailBackTapped):(\d+)$/.exec(completeCond)?.[1];
                if (cardId) return `CardList/Card_${cardId}`;
            }
        }
        // 更换阵容引导（`11-4` / `D24`，§232）：目标在卡牌阵容页（底栏「英雄」页签）的「队伍编辑」按钮上。
        // 激活 332 时人还在领地图 ⇒ 先把焦点退回底栏「英雄」页签；切到阵容页后锚点自然解析到按钮。
        if (key === LINEUP_GUIDE_FOCUS && (!this.root?.isValid || !this.root.getComponent(CardLineupPage))) {
            return 'Main/CardEntry';
        }
        return key;
    }

    /** 将焦点标识解析为真实节点与形状，并缓存单次渲染的焦点节点。 */
    private resolveFocusTarget(key: string): IGuideFocusTarget | null {
        const requestedKey = key;
        key = this.resolveEffectiveFocusKey(key, this.latestState?.completeCond ?? '');
        const resolved = this.lookupFocusTarget(key);
        if (this.renderFocusCacheKey !== null && requestedKey === this.renderFocusCacheKey) {
            this.renderFocusCacheNode = resolved?.node ?? null;
            this.renderFocusCacheHit = true;
        }
        return resolved;
    }

    private lookupFocusTarget(key: string): IGuideFocusTarget | null {
        if (key === 'Main/CardEntry' || key === 'Main/TerritoryEntry') {
            const tab = this.canvas?.isValid ? this.canvas.getComponentInChildren(MainTabHost)?.getGuideTabNode(
                key === 'Main/TerritoryEntry' ? MainTab.Territory : MainTab.Hero) : null;
            return tab ? { node: tab, shape: 'rect' } : null;
        }
        if (key === 'Main/TaskEntry') {
            // 任务入口显隐由快照驱动，按 BottomHud 的嵌套 prefab 节点解析
            const entry = this.taskEntryNode();
            return entry?.isValid ? { node: entry, shape: 'rect' } : null;
        }
        if (key === CHEST_GUIDE_FOCUS.entry) {
            // 战斗宝箱入口：`open` 701 一解锁才 `active=true`，与任务入口同源（都挂在 BottomHud）。
            const entry = this.hudRefs?.chestEntry ?? null;
            return entry?.isValid && entry.activeInHierarchy ? { node: entry, shape: 'rect' } : null;
        }
        const mapNode = this.territoryView?.getGuideFocusNode(key) ?? null;
        if (mapNode) {
            // 救援宝箱的前置关卡没通关：候选格已回退到前置关卡格（`isGuideRescueLevelFallback`），
            // 气泡文案要跟着说「点击关卡」而不是「点击打开宝箱」。
            const levelFallback = this.territoryView?.isGuideFocusLevelFallback?.(key) === true;
            // 地块及编号气泡组合高亮（气泡挂在独立层级，合并计算包围盒）
            // 手指落点额外上抬：巡逻宝箱（救援格）头顶讲话气泡（§265）；首个翻地引导（`Map/Tile_1`）
            // 格心压着的紫宝箱 348（用户 2026-12-21 截图：手指挡住宝箱）——各抬各的量。
            const handOffsetY = key === 'Map/Chest_Rescue' && !levelFallback
                ? RESCUE_CHEST_GUIDE_HAND_LIFT
                : key === 'Map/Tile_1' ? FIRST_TILE_GUIDE_HAND_LIFT : 0;
            // 用户 2026-12-21：点巡逻宝箱不要橙色描边地块，只留手指；回退指关卡格时照旧画圈。
            const hideRing = key === 'Map/Chest_Rescue' && !levelFallback;
            return {
                node: mapNode, shape: 'hex', extra: this.territoryView?.getGuideFocusExtraNodes(key) ?? [],
                ...(levelFallback ? { levelFallback: true } : {}),
                ...(handOffsetY ? { handOffsetY } : {}),
                ...(hideRing ? { hideRing: true } : {}),
            };
        }
        if (!this.canvas?.isValid) return null;
        const card = /^CardList\/Card_(\d+)$/.exec(key);
        if (card && this.root?.isValid) this.root.getComponent(CardLineupPage)?.revealGuideCard(card[1]);
        const anchor = this.findFocusAnchor(key);
        if (!anchor) return null;
        // 第二个孔（`alsoKey`）：各挖各的，绝不并进主焦点的包围盒（见 `GuideFocusAnchor.alsoKey`）。
        // 第二孔也可能是虚拟卡库里的卡 ⇒ 同样先滚进视口建槽位。
        const alsoCard = anchor.alsoKey ? /^CardList\/Card_(\d+)$/.exec(anchor.alsoKey) : null;
        if (alsoCard && this.root?.isValid) this.root.getComponent(CardLineupPage)?.revealGuideCard(alsoCard[1]);
        const also = anchor.alsoKey ? this.findFocusAnchor(anchor.alsoKey) : null;
        // 手指指哪一块（`handKey`）：多孔步的主孔往往只是「看这里」的展示区，要点的按钮是另一个孔。
        // 解析不到就退回主焦点，手指照旧落在主孔上（不因为配错一个名字就整步没有手指）。
        const hand = anchor.handKey ? this.findFocusAnchor(anchor.handKey) : null;
        return {
            node: anchor.node,
            shape: 'rect',
            holes: also ? [also.node] : undefined,
            hand: hand && hand.node !== anchor.node ? hand.node : undefined,
            // 纯展示区不带手指（救援宝箱的守护怪：点开只有属性浮层，指过去像让人点怪）。
            hideHand: anchor.hideHand || undefined,
        };
    }

    /**
     * 焦点格在视野外时把地图镜头挪过去（每步只挪一次）。
     *
     * 引导层自己不动镜头：`MainTerritoryMap.getGuideFocusNode` 只挑「当前可见」的格，
     * 看不见就返回 null ⇒ 光圈解析不出来。原来的主链步焦点（`Map/Level_10001`、
     * `Map/Tile_1`…）都在「进领地第一拍」的七档落点上，所以从没暴露过这个缺口；
     * `4-7`（首次看到 1-5 的地块虚影）是第一处「焦点天然在屏幕外」的步：
     * 不打 4-6 就回图的话，镜头还停在战果格上，1-5 在几屏之外。
     */
    private scrollMapToFocus(stepId: string, focusNode: string): void {
        if (!this.territoryView || !focusNode.startsWith('Map/')) return;
        const key = `${stepId}|${focusNode}`;
        if (key === this.focusScrolledKey) return;
        this.focusScrolledKey = key;
        this.territoryView.ensureGuideFocusVisible(focusNode);
    }

    /**
     * 调试浮层压住引导焦点时把它收起来（判据与理由见 `DEBUG_POPUP_PREFABS`）。
     *
     * 只认「地图焦点 + 面板与焦点包围盒相交」：面板挪到别处、或这一步根本不在藏宝图上，
     * 都不动它 —— 玩家开着 GM 加资源时不该被无缘无故关掉面板。
     */
    private dismissDebugPopupOverFocus(focusNode: string): void {
        if (!focusNode.startsWith('Map/')) return;
        const manager = this.popupManager as unknown as {
            openedPopups?: readonly { node?: Node | null }[];
            close?: (target: unknown) => void;
        } | null;
        if (!manager || typeof manager.close !== 'function' || !manager.openedPopups?.length) return;
        const focusRect = worldRectOf(this.territoryView?.getGuideFocusNode(focusNode) ?? null);
        if (!focusRect) return;
        for (const popup of manager.openedPopups) {
            if (!isDebugPopup(popup)) continue;
            const popupRect = worldRectOf(popup.node ?? null);
            if (!popupRect || !worldRectsOverlap(focusRect, popupRect)) continue;
            console.warn(
                `[GuideComposition] 调试面板 ${popupPrefabPathOf(popup)} 压住了引导焦点（${focusNode}），已自动收起：`
                + '它的全屏空白接收层会把这一下点击吃掉，引导会停在这一步动不了',
            );
            manager.close(popup);
        }
    }

    /** 按焦点标识找锚点；同一 key 挂了多个时取最近挂上的那个（`shownAt` 最大）。 */
    private findFocusAnchor(key: string): GuideFocusAnchor | null {
        return GuideFocusAnchor.findIn(this.canvas, key);
    }

    /** 引导进行期间隐藏常驻 HUD 及底部导航栏（焦点所在宿主节点除外）。 */
    private syncDialogHud(state: IGuideViewState, battleFocus: boolean): void {
        const guiding = !!state.dialogId || !!state.focusNode;
        // 4-6 打完常驻 HUD 已整批解锁（`applyHudGate`）：此后引导只叠光圈 / 手指 / 台词，
        // 不再收起 HUD 与底栏 —— 5-3 升级卡牌完回领地的 6-1 要看到底部菜单栏（角色页签仍挂锁），
        // 打完 1001 回主界面播解锁展示时图标也要飞向这条底栏。
        if (this.phase !== 'main' || this.hudUnlocked || state.finished || battleFocus || !guiding) {
            this.restoreDialogHud();
            return;
        }
        const focus = this.renderFocusCacheHit && this.renderFocusCacheKey === state.focusNode
            ? this.renderFocusCacheNode
            : (this.resolveFocusTarget(state.focusNode)?.node ?? null);
        // 焦点位于主导航（如 5-1 英雄格）时保留底栏，避免切页初帧锚点未就绪被误隐藏
        const navBar = this.canvas?.isValid
            ? this.canvas.getComponentInChildren(MainTabHost)?.navBar ?? null : null;
        const keepNav = state.focusNode.startsWith('Main/') && !!navBar?.isValid;
        // 焦点为任务入口时保留 BottomHud，避免入口初次异步刷新就绪前被连带收起
        const keepTaskEntryHost = state.focusNode === 'Main/TaskEntry';
        // 战斗宝箱 9-2：焦点在 `ChestBar`（`ArenaRoot` 直属，不在 HUD 里），底栏得留着 ——
        // 刚点开的宝箱 icon 和四颗数量格就在那儿，收掉会让底栏凭空少一块。
        const keepChestEntryHost = state.focusNode === CHEST_GUIDE_FOCUS.unlock;
        const bottomHud = this.hudRefs?.bottomHud ?? null;
        const targets = this.dialogHudNodes().filter(node => {
            if (keepNav && node === navBar) return false;
            if (keepTaskEntryHost && node === bottomHud) return false;
            if (keepChestEntryHost && node === bottomHud) return false;
            return !focus || !isInsideNode(focus, node);
        });
        // 恢复不在隐藏目标中的节点（受进度门控压制的节点除外）
        for (const node of Array.from(this.hiddenHud)) {
            if (!node.isValid) { this.hiddenHud.delete(node); continue; }
            if (targets.includes(node)) continue;
            this.hiddenHud.delete(node);
            if (this.gateHidden.has(node)) continue;
            node.active = true;
        }
        for (const node of targets) {
            if (!node.isValid || !node.active) continue;
            this.hiddenHud.add(node);
            node.active = false;
        }
    }

    /** 设置卡牌列表滚动锁定状态。 */
    private setGuideCardScrollLocked(locked: boolean): void {
        if (!this.root?.isValid) return;
        this.root.getComponent(CardLineupPage)?.setGuideScrollLocked(locked);
    }

    /** 恢复当前收起的 HUD 节点（受进度门控压制的节点保持隐藏）。 */
    private restoreDialogHud(): void {
        for (const node of this.hiddenHud) {
            if (!node.isValid) continue;
            node.active = !this.gateHidden.has(node);
        }
        this.hiddenHud.clear();
    }

    /**
     * 主界面常驻 HUD 进度门控：
     * - 4-6 完成前锁定右上角入口排、底栏、导航栏与快速寻敌；
     * - 主线任务入口跟着同一道闸走（旧 `7-1` 那一步已删）；
     */
    private applyHudGate(state: IGuideViewState): void {
        if (this.phase !== 'main') return;
        const stepId = this.gateStepId(state);
        const unlocked = state.finished || this.passedStep(stepId, HUD_UNLOCK_AFTER_STEP);
        if (unlocked !== this.hudUnlocked) {
            this.hudUnlocked = unlocked;
            if (unlocked) {
                for (const node of this.gateHidden) if (node.isValid) node.active = true;
                this.gateHidden.clear();
                this.setTopHudEntriesLocked(false);
            }
        }
        if (!unlocked) {
            this.setTopHudEntriesLocked(true);
            for (const node of this.guideLockedHudNodes()) {
                if (!node.isValid || !node.active) continue;
                this.gateHidden.add(node);
                node.active = false;
            }
        }
        // 任务入口不再单独等一步（旧 `7-1` 已删）：跟着常驻 HUD 一起在 4-6 之后放开。
        this.applyTaskEntryGate(state.finished || this.passedStep(stepId, HUD_UNLOCK_AFTER_STEP));
    }

    /**
     * 门控用的步骤 id。
     *
     * 只有**旁支在播**（当前步 ≠ 主链步）时才换成主链步：旁支 id 不在 `stepOrder` 里，
     * `stepDistance` 对未知步骤返回 1（当成已通过），直接用会在播救援对话的瞬间把常驻 HUD 全解锁。
     * 其余情况沿用 `state.stepId` —— 渲染状态才是这一帧的依据，拿控制器状态覆盖会让
     * 「尚未 start / 主链已结束」这类边界把门控判错。
     */
    private gateStepId(state: IGuideViewState): string {
        const current = this.controller?.currentStepId ?? '';
        const main = this.controller?.mainStepId ?? '';
        return current && main && current !== main ? main : state.stepId;
    }

    /**
     * 控制任务入口显隐。
     *
     * 旧口径是「到 `7-1`（点任务入口）那一步才出现」，那一步 2026-12-14 随「删除任务引导」整行删掉
     * ⇒ 现在跟着常驻 HUD 一起在 `4-6` 后放开。解锁那一拍重读一次快照（入口可能根本没配任务）。
     */
    private applyTaskEntryGate(unlocked: boolean): void {
        const node = this.taskEntryNode();
        MainTaskEntry.guideUnlocked = unlocked;
        if (!unlocked) {
            this.taskEntryUnlocked = false;
            if (node?.isValid) node.active = false;
            return;
        }
        if (this.taskEntryUnlocked) return;
        this.taskEntryUnlocked = true;
        if (node?.isValid) void node.getComponent(MainTaskEntry)?.refresh();
    }

    /**
     * 8-2 收尾对话是否还没有结束（含演出等待 / 台词阶段）。
     *
     * 功能解锁弹窗要排在 8-2 对话之后（2026-12-18）：`MainTabsComposition` 刷新锁态时用这里压住弹窗，
     * 等 8-2 完成那一拍 `showFinishReward` 走的调度再把它放出来。
     */
    isHoldingFeatureUnlockPopup(): boolean {
        if (this.latestState?.finished) return false;
        const state = this.latestState;
        if (state && this.stepDistance(state.stepId, REWARD_HOLD_STEP) === 0) return true;
        return (this.controller?.mainStepId ?? '') === REWARD_HOLD_STEP;
    }

    /**
     * 收尾步（8-2）完成这一拍：按该步 `rewardJson`（`GuideStep.rewards`）主动弹「获得奖励」弹窗。
     *
     * 用户 2026-12-15：「引导完成获得奖励，主动弹出奖励弹窗」。奖励发放仍由服务端按完成上报处理
     * （客户端不写 `grantedSteps`、不发奖），这里只负责把表里配的那份奖励展示出来
     * —— 原先只弹一条「新手引导完成，获得奖励」Toast，玩家看不到到底得了什么。
     * 明细取表里该步的 `rewards`（真表 8-2 挂 `10010 ×30`，`pro` 当前恒 10000 必得）；
     * 没配奖励或开窗失败退回 Toast，别让完成引导后毫无反馈。
     *
     * 2026-12-18：奖励弹窗先交给主界面组合层调度 —— 8-2 刚解锁的「角色」解锁弹窗要先弹，
     * 等图标飞到菜单栏（弹窗关闭）后再放行这个奖励弹窗；没有调度者时立即弹。
     */
    private showFinishReward(stepId: string): void {
        const rewards = this.steps.find(step => step.stepId === stepId)?.rewards ?? [];
        const present = (): void => {
            if (this.isDisposed) return;
            if (!rewards.length) {
                Toast.show(GUIDE_FINISH_REWARD_TOAST);
                return;
            }
            const goods = rewards.map(reward => ({ resId: reward.resId, number: reward.number }));
            showRewardQueued(goods, {
                onFailed: error => {
                    console.error('[GuideComposition] 引导完成奖励弹窗打开失败', error);
                    if (!this.isDisposed) Toast.show(GUIDE_FINISH_REWARD_TOAST);
                },
            });
        };
        if (this.scheduleFinishReward) this.scheduleFinishReward(present);
        else present();
    }

    private hasRewardPopupOpen(): boolean {
        return this.popupManager.openedPopups.some(popup => popup instanceof ShowRewardPage
            || popup instanceof TerritoryChestOpenPage || popup instanceof HeroObtainPage);
    }

    private releaseMainTaskGateOnAbort(): void {
        if (this.phase === 'main' && !this.isDisposed) {
            MainTaskEntry.guideUnlocked = true;
        }
    }

    /** 通知 TopHud 折叠组件锁定或恢复右上角入口，防止重激活时被写回可见。 */
    private setTopHudEntriesLocked(locked: boolean): boolean {
        const topHud = this.hudRefs?.topHud ?? null;
        const toggle = topHud?.isValid ? topHud.getComponent(MainTopHudToggle) : null;
        if (!toggle) return false;
        toggle.setGuideLocked(locked);
        return true;
    }

    /**
     * 同步 8-2 奖励等待门控：
     * 等待粒子演出（presenting）与奖励弹窗（popupOpen）全部结束后才放行；
     * 演出期间清除超时计时器，避免弹窗停留时超时强行放行遮挡视图。
     *
     * @param presenting 宝箱与地块动画演出窗口是否处于播放中
     * @param popupOpen 是否存在打开中的奖励或获得弹窗
     * @returns 是否继续阻断该步骤展示
     */
    private syncRewardHold(state: IGuideViewState, presenting: boolean, popupOpen: boolean): boolean {
        if (this.rewardHold === 'released') return false;
        if (state.finished || this.stepDistance(state.stepId, REWARD_HOLD_STEP) !== 0) {
            this.clearRewardHold();
            return false;
        }
        const busy = presenting || popupOpen;
        if (this.rewardHold === 'idle') {
            this.rewardHold = 'armed';
            this.rewardHoldSawPlaying = busy;
            if (busy) return true;
            this.armRewardHoldTimer();
            return true;
        }
        if (busy) {
            this.rewardHoldSawPlaying = true;
            this.clearRewardHoldTimer();
            return true;
        }
        if (!this.rewardHoldSawPlaying) {
            if (this.rewardHoldTimer === null) this.armRewardHoldTimer();
            return true;
        }
        this.rewardHold = 'released';
        this.clearRewardHoldTimer();
        return false;
    }

    /** 启动奖励等待超时计时器，超时后强制放行避免流程卡住。 */
    private armRewardHoldTimer(): void {
        this.clearRewardHoldTimer();
        this.rewardHoldTimer = setTimeout(() => {
            this.rewardHoldTimer = null;
            this.rewardHold = 'released';
            if (this.latestState) this.renderState(this.latestState);
        }, REWARD_HOLD_FALLBACK_MS);
    }

    private clearRewardHold(): void {
        this.rewardHold = 'idle';
        this.rewardHoldSawPlaying = false;
        this.clearRewardHoldTimer();
    }

    private clearRewardHoldTimer(): void {
        if (this.rewardHoldTimer === null) return;
        clearTimeout(this.rewardHoldTimer);
        this.rewardHoldTimer = null;
    }

    /** 获取 4-6 之前锁定的主界面 HUD 节点列表（GMButton 调试节点除外）。 */
    private guideLockedHudNodes(): Node[] {
        const out: Node[] = [];
        const refs = this.hudRefs;
        const topHud = refs?.topHud ?? null;
        const hasToggle = !!topHud?.isValid && !!topHud.getComponent(MainTopHudToggle);
        if (!hasToggle && refs) {
            for (const node of refs.topEntries ?? []) {
                if (node?.isValid) out.push(node);
            }
        }
        for (const node of [refs?.bottomHud ?? null, refs?.beginGame ?? null]) {
            if (node?.isValid) out.push(node);
        }
        const canvas = this.canvas;
        if (canvas?.isValid) {
            const nav = canvas.getComponentInChildren(MainTabHost)?.navBar ?? null;
            if (nav?.isValid) out.push(nav);
        }
        return out;
    }

    /** 检查当前步骤是否严格超过目标步骤（目标步骤进行中不算走过）。 */
    private passedStep(stepId: string, target: string): boolean {
        return this.stepDistance(stepId, target) > 0;
    }

    /** 检查当前步骤是否已到达或超过目标步骤。 */
    private reachedStep(stepId: string, target: string): boolean {
        return this.stepDistance(stepId, target) >= 0;
    }

    /** 计算当前步骤相对目标步骤的下标距离（未知步骤或结束态默认视为已通过）。 */
    private stepDistance(stepId: string, target: string): number {
        const order = this.stepOrder;
        const want = order.indexOf(target);
        if (want < 0) return 1;
        const at = order.indexOf(stepId);
        if (at < 0) return 1;
        return at - want;
    }

    /** 获取对话期间需收起的 HUD 节点集合（包含底部导航，排除常驻 GM 调试入口）。 */
    private dialogHudNodes(): Node[] {
        const out: Node[] = [];
        const canvas = this.canvas;
        if (canvas?.isValid) {
            const nav = canvas.getComponentInChildren(MainTabHost)?.navBar ?? null;
            if (nav?.isValid) out.push(nav);
        }
        const refs = this.hudRefs;
        for (const node of [refs?.topHud ?? null, refs?.bottomHud ?? null, refs?.beginGame ?? null]) {
            if (node?.isValid) out.push(node);
        }
        return out;
    }

    dispose(): void {
        this.releaseInputs();
        this.introHold = false;
        this.introPreparation.cancel();
        this.introLauncher?.cancel();
        this.introLauncher = null;
        this.clearPreviewPendingTimer();
        this.previewPendingRetries = 0;
        // 查询口捕获了本实例的 controller 与 steps，必须解绑，否则下一次组合层
        // 重建前业务侧问到的还是这个已经 disposed 的实例。
        bindGuideEventPlayedQuery(null);
        this.controller = null;
        this.view = null;
        this.latestState = null;
        this.canvas = null;
        this.stepOrder = [];
        this.steps = [];
        this.chestIntroDialogs.clear();
        this.pendingEventDialogId = '';
        this.afterUnlockCloseStepId = '';
        this.afterBoardOpenStepId = '';
        this.gateHidden.clear();
        super.dispose();
    }
}
function readGuideSave(store: { readonly load?: () => GuideIntroSaveSnapshot | null } | null | undefined): GuideIntroSaveSnapshot | null {
    if (!store || typeof store.load !== 'function') return null;
    return store.load();
}

function reportGuideFailure(error: unknown): void {
    console.warn('[GuideComposition]', error);
}

/**
 * 轻量判断本地存档是否已完成全部主链引导且无未完成旁支：
 * 已完成时跳过 GuideDialog.prefab / 对话表 / 立绘加载，仅在需要渲染时懒建视图。
 */
function isGuideLocallyFinished(
    store: { load?: () => { readonly completedSteps?: readonly string[]; readonly skipped?: boolean; readonly pendingEventStepId?: string } | null } | null | undefined,
    steps: readonly GuideStep[],
): boolean {
    if (!store || typeof store.load !== 'function') return false;
    const saved = store.load();
    if (!saved) return false;
    if (saved.pendingEventStepId) return false;
    if (saved.skipped) return true;
    const completed = new Set(saved.completedSteps ?? []);
    for (const step of steps) {
        if (!isGuideEventStep(step) && !completed.has(step.stepId)) return false;
    }
    return true;
}
