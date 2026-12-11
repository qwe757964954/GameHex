import { instantiate, Prefab, UITransform, type Node } from 'cc';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { GuideController, type IGuideViewState } from '../../guide/application/GuideController';
import type { GuideStep } from '../../guide/model/GuideStepConfig';
import { isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep } from '../../guide/model/GuideStepConfig';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { PopupEvent } from '../../../framework/ui/PopupDef';
import { ShowRewardPage } from '../../showReward/ShowRewardPage';
import { loadGuideDialog, loadGuideOptionButton, loadGuidePortraits, loadGuideSteps } from '../../guide/application/GuideLoader';
import { createGuidePersistence } from '../../guide/application/GuideStorageAdapter';
import { GameNetGuideGateway } from '../../guide/application/GuideGateway';
import { GuideDialogView } from '../../guide/ui/GuideDialogView';
import type { IGuideFocusTarget } from '../../guide/ui/GuideDialogView';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import { CardLineupPage } from '../../card/CardLineupPage';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { bindGuideEventPlayedQuery, GuideEvent, GuideOutput, reportBattleGuideSettled, reportGuideComplete, type GuideOutputEvent, type IGuideCompletePayload, type IGuideEventStepRequest } from '../../guide/application/GuideEvents';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { Toast } from '../../common/Toast';
import { MainTaskDetailPage } from '../../maintask/MainTaskDetailPage';
import { MainTaskEntry } from '../../maintask/MainTaskEntry';
import { TerritoryChestOpenPage } from '../../territory/view/TerritoryChestOpenPage';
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

/** 主界面 HUD 解锁步骤：该步完成后（4-6 -> 5-1）才允许显示常驻 HUD。 */
const HUD_UNLOCK_AFTER_STEP = '4-6';

/** 主线任务入口解锁步骤。 */
const TASK_ENTRY_UNLOCK_STEP = '7-1';

/**
 * 需等待奖励演出与弹窗全部结束才展示的步骤。
 * 该步仅在领地界面生效，避免切页后因缺失入口节点导致焦点遮罩阻断输入。
 */
const REWARD_HOLD_STEP = '7-1';

/** 奖励演出未触发或网络丢包时的等待兜底超时（毫秒）。 */
const REWARD_HOLD_FALLBACK_MS = 2600;

/**
 * 关卡预告（`10-2`）待播窗口里「先不画主链」的兜底重画间隔（毫秒）。
 *
 * 窗口本身只有推镜缓动那 ~0.35s；这个计时器只管**异常路径**（取景算不出来 / 旁支被挡回），
 * 保证那种情况下主链步不会一直空着。见 {@link GuideComposition.armPreviewPendingRelease}。
 */
const PREVIEW_PENDING_FALLBACK_MS = 1200;

/** 兜底重画最多连试几次：仍然待播就继续压，不要每秒空转。 */
const PREVIEW_PENDING_RETRIES = 3;

/** 引导完成提示文案（后端在完成最后一步时发奖，前端补提示）。 */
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
    private controller: GuideController | null = null;
    private chestPresenting = false;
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
    /** 4-6 之后主界面常驻 HUD 是否已解锁。 */
    private hudUnlocked = false;
    /**
     * 已经为哪一步滚过地图镜头（`stepId|focusNode`）。
     *
     * 只滚一次：`renderState` 会被反复调用（焦点重算、弹窗栈变化…），每次都滚会把玩家
     * 自己拖走的镜头一帧帧拽回来。同一步内玩家仍有拖动自由。
     */
    private focusScrolledKey = '';
    /** 7-1 任务入口是否已解锁并完成首次刷新。 */
    private taskEntryUnlocked = false;
    /** 7-1 奖励演出等待状态机：放行后保持 released，避免台词重复播放。 */
    private rewardHold: 'idle' | 'armed' | 'released' = 'idle';
    private rewardHoldSawPlaying = false;
    private rewardHoldTimer: ReturnType<typeof setTimeout> | null = null;
    /** 受引导进度门控压制的节点集合，常规 HUD 恢复逻辑不得重新激活。 */
    private readonly gateHidden = new Set<Node>();
    /** 7-1 任务入口无配置兜底暂缓标记，待遮罩关闭后补开面板。 */
    private taskEntryFallbackPending = false;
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
    private readonly started = new Promise<boolean>(resolve => { this.settleStarted = resolve; });

    constructor(private readonly context: IControllerContext, private readonly root: Node,
        private readonly phase: 'main' | 'battle', private readonly territoryView: MainTerritoryMap | null = null,
        private readonly hudRefs: IGuideHudRefs | null = null) {
        super(context, 'guide-composition');
        this.mapPresented = !this.territoryView;
        this.own(() => this.clearRewardHoldTimer());
        this.own(() => this.setTopHudEntriesLocked(false));
        this.listen(TerritoryViewEvent.Presented, this.onTerritoryPresented);
        this.listen(PopupEvent.StackChanged, this.onPopupStackChanged);
        this.listen(GuideEvent.Complete, this.onGuideComplete);
        this.listen(TerritoryUiEvent.ChestPresentation, this.onChestPresentation);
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

    /** `true` = 本次真的接管了引导（会在 `GuideEvent.Output` 上出状态），见 {@link whenStarted}。 */
    private async loadAndStartGuide(): Promise<boolean> {
        const steps = await loadGuideSteps();
        if (this.isDisposed) return false;
        if (steps.length === 0) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }
        this.stepOrder = steps.map(step => step.stepId);
        this.steps = steps;

        const view = await this.createGuideView();
        if (this.isDisposed) return false;
        if (!view) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }

        const [{ groups }, frames, optionFrame] = await Promise.all([
            loadGuideDialog(),
            loadGuidePortraits(this.resources),
            loadGuideOptionButton(this.resources),
        ]);
        if (this.isDisposed) return false;

        view.initialize(groups, frames, optionFrame);
        this.view = view;

        const controller = this.createController(steps);
        this.controller = controller;
        this.own(() => controller.dispose());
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
        return true;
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
        console.log(`[Guide] 重登时仍停在局内步 ${stepId}，按「对局已结束」了结`);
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

    private createController(steps: readonly GuideStep[]): GuideController {
        const { store, outbox } = createGuidePersistence();
        return new GuideController(this.context, {
            store,
            outbox,
            steps,
            gateway: new GameNetGuideGateway(),
        });
    }

    private onGuideOutput(output: GuideOutputEvent): void {
        if (this.isDisposed) return;
        // 比枚举成员而不是字符串字面量：`kind` 是 `GuideOutput.Render`，写成 `'render'`
        // 字面量 TS 收窄不掉另一支，`state` / `error` 都会报不存在。
        if (output.kind === GuideOutput.Render) {
            if (output.detachedEnded) {
                // 旁支播完：主链游标没动，只收层。
                const mainStepId = output.state.stepId;
                this.latestState = output.state;
                this.applyHudGate(output.state);
                // 战斗宝箱这段演出是「点开宝箱栏」直接换下一条（9-1 → 9-2），
                // 中间不收层：否则底栏与 HUD 会被 `restoreDialogHud` 亮一下再隐回去。
                const chained = this.chainedEventStepId;
                this.chainedEventStepId = '';
                if (chained && this.controller?.enterEvent(chained)) return;
                this.view?.hide();
                this.restoreDialogHud();
                // 预告演出推过的镜头要收回来（没推过镜的步这里是空操作）。
                this.territoryView?.restorePreviewGuideCamera();
                // 🔴 旁支播完必须把主链那一步接着放出来：`detachedEnded` 之后控制器不会再
                // publish，没人画它就是「引导被打断、再也不回来」（用户 12-08：卡牌升级 `5-1`
                // 被关卡预告 `10-2` 打断后不出来了）。
                // 曾经这里按 `stepId` 挂了抑制键（怕把玩家正在读的台词再弹一遍），但那条判据
                // 分不清「主链那步在播」和「旁支抢在它前面播」—— 后者挂上键就等于永久吞掉那一步。
                // 现在不用抑制键也不会重播：`GuideDialogView.render` 对「同一步重画」是幂等的
                // （保留 `index` / `dialogClosed` / 选项层）。
                if (mainStepId) this.renderState(output.state);
                return;
            }
            this.renderState(output.state);
            // 7-1 完成时后端已发奖；由控制器在 Output 中明确确认完成步，不依赖监听器注册顺序。
            if (output.completedStepId === REWARD_HOLD_STEP) {
                Toast.show(GUIDE_FINISH_REWARD_TOAST);
            }
            return;
        }
        reportGuideFailure(output.error);
    }

    /**
     * 业务侧请求播旁支步（点巡逻宝箱格 → D14）。按台词组反查步骤，
     * 找不到只 warn：表里漏配不该让地图交互跟着报错。
     */
    private onPlayEventStep(request: IGuideEventStepRequest): void {
        if (this.isDisposed) return;
        const group = request?.dialogId ?? '';
        if (!group) return;
        // 引导层还没就绪：先攒着，`loadAndStartGuide` 成功后补放。
        if (!this.controller) {
            console.log(`[preview-guide] event-pending · dialog=${group}（引导层未就绪，攒着补放）`);
            this.pendingEventDialogId = group;
            return;
        }
        const step = this.steps.find(item => isGuideEventStep(item) && item.dialogId === group);
        if (!step) {
            console.log(`[preview-guide] event-no-step · dialog=${group}`);
            console.warn(`[GuideComposition] 台词组 ${group} 没有对应的旁支步（guideStep.triggerType=event）`);
            return;
        }
        if (!this.controller.enterEvent(step.stepId)) {
            // 已经播过（存档 `playedEventSteps` 命中）。业务侧一般已经在请求前问过
            // `isGuideEventStepPlayed`、不会推镜；但「引导层就绪前的请求」会攒进
            // `pendingEventDialogId`，那时查询口还没绑定、查不到答案 ⇒ 镜头可能已经推过去了，
            // 这里补一次回位。没推过镜的步是空操作（`previewGuideCameraPushed` 为假）。
            console.log(`[preview-guide] event-blocked · dialog=${group} · step=${step.stepId}（存档已播过）`);
            this.territoryView?.restorePreviewGuideCamera();
            return;
        }
        console.log(`[preview-guide] event-enter · dialog=${group} · step=${step.stepId} · main=${this.controller.mainStepId || '(已结束)'}`);
        // 旁支步要上屏了 ⇒ 这一段镜头归演出所有：预告刚推好的镜头不能被同一拍的 `FocusCell`
        // （回城）或 1.2s 后排队落实的「挪到下一格」拽走（用户 12-09：boss 关卡没居中就开始说话）。
        // 还镜头在 `detachedEnded` 那一条（`restorePreviewGuideCamera`），与这里成对。
        this.territoryView?.holdPreviewGuideCamera();
    }

    private onTerritoryPresented(): void {
        this.markMapPresented();
    }

    private onPopupStackChanged(_payload: undefined, source: object): void {
        // 调试面板刚被打开（F1 / GMButton）：它一压住地图，引导光圈里的地块就点不动了。
        // 立刻重画一次，让 `dismissDebugPopupOverFocus` 判断「挡没挡住」并收掉它。
        if (this.latestState?.focusNode.startsWith('Map/') && isDebugPopup(source)) {
            this.renderState(this.latestState);
            return;
        }
        if (source instanceof ShowRewardPage) this.chestPresenting = false;
        else if (!(source instanceof CardUpgradePage || source instanceof TerritoryChestOpenPage || source instanceof HeroObtainPage)) return;
        if (this.latestState) this.renderState(this.latestState);
    }

    private onGuideComplete(event: IGuideCompletePayload): void {
        if (event.cond === 'cardSelected' && this.latestState?.focusNode === 'CardDetail/BtnUpgrade') {
            this.renderState(this.latestState);
        }
    }

    private onChestPresentation(event: { readonly playing: boolean }): void {
        if (this.chestPresenting === event.playing) return;
        this.chestPresenting = event.playing;
        if (this.latestState) this.renderState(this.latestState);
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
        const view = this.view;
        if (!view || this.isDisposed) return;
        this.latestState = state;
        // 先行应用进度门控，确保弹窗或引导隐藏时不会误还原未解锁 HUD
        this.applyHudGate(state);
        // 战场教学（4-3 / 4-4）没有焦点控件，但它属于对局内 —— 按 `focusNode` 一刀切会把
        // 整个引导层 `view.hide()` 掉，表现就是「1-1 里那句缩放教学根本不出现」。
        const battleFocus = isBattleFocus(state.focusNode) || isGuideBattleTutorialStep(state.stepId);
        const requiredCard = /^cardLevelUp:(\d+)$/.exec(state.completeCond)?.[1];
        const otherCard = this.popupManager.openedPopups.some(popup => popup instanceof CardUpgradePage
            && (state.focusNode !== 'CardDetail/BtnUpgrade' || popup.guideCardId !== requiredCard));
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
        if (this.taskEntryFallbackPending) {
            this.taskEntryFallbackPending = false;
            if (!state.finished && this.stepDistance(state.stepId, REWARD_HOLD_STEP) === 0 && this.territoryView) {
                const entryNode = this.taskEntryNode();
                if (!entryNode?.isValid || !entryNode.active) this.openTaskFallback();
            }
        }
        // 转换当前页面可见焦点（如从其它 tab 恢复或关闭详情回退），不污染原状态对象
        const effectiveFocus = this.resolveEffectiveFocusKey(state.focusNode, state.completeCond);
        const shown = effectiveFocus !== state.focusNode
            ? { ...state, focusNode: effectiveFocus } : state;
        this.renderFocusCacheKey = shown.focusNode;
        this.renderFocusCacheNode = null;
        this.renderFocusCacheHit = false;
        // 调试浮层压在光圈上 ⇒ 先让它让位：它的全屏空白接收层会把「点光圈里的地块」吃掉，
        // 而且不留任何日志（见 `DEBUG_POPUP_PREFABS` 那段）。
        this.dismissDebugPopupOverFocus(shown.focusNode);
        // 焦点格在屏幕外 ⇒ 先把镜头挪过去，否则光圈解析不出来、玩家只听到一句没头没尾的话
        // （「首次看到 1-5 预告」那一步就是这样）。
        this.scrollMapToFocus(state.stepId, shown.focusNode);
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
        // 详情关闭或重登恢复时，依次定向至英雄页签或目标卡
        if ((key.startsWith('CardList/') || key === 'CardDetail/BtnUpgrade') && !this.popupManager.get(CardUpgradePage)) {
            if (!this.root?.isValid || !this.root.getComponent(CardLineupPage)) return 'Main/CardEntry';
            if (key === 'CardDetail/BtnUpgrade') {
                const cardId = /^cardLevelUp:(\d+)$/.exec(completeCond)?.[1];
                if (cardId) return `CardList/Card_${cardId}`;
            }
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
            // 地块及编号气泡组合高亮（气泡挂在独立层级，合并计算包围盒）
            return { node: mapNode, shape: 'hex', extra: this.territoryView?.getGuideFocusExtraNodes(key) ?? [] };
        }
        if (!this.canvas?.isValid) return null;
        const card = /^CardList\/Card_(\d+)$/.exec(key);
        if (card && this.root?.isValid) this.root.getComponent(CardLineupPage)?.revealGuideCard(card[1]);
        const anchor = this.findFocusAnchor(key);
        if (!anchor) return null;
        // 第二个孔（`alsoKey`）：各挖各的，绝不并进主焦点的包围盒（见 `GuideFocusAnchor.alsoKey`）。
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
     * `Map/Tile_3`…）都在「进领地第一拍」的七档落点上，所以从没暴露过这个缺口；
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
        const canvas = this.canvas;
        if (!canvas?.isValid) return null;
        let anchor: GuideFocusAnchor | null = null;
        for (const item of canvas.getComponentsInChildren(GuideFocusAnchor)) {
            if (item.key === key && item.node.activeInHierarchy && (!anchor || item.shownAt > anchor.shownAt)) anchor = item;
        }
        return anchor;
    }

    /** 引导进行期间隐藏常驻 HUD 及底部导航栏（焦点所在宿主节点除外）。 */
    private syncDialogHud(state: IGuideViewState, battleFocus: boolean): void {
        const guiding = !!state.dialogId || !!state.focusNode;
        if (this.phase !== 'main' || state.finished || battleFocus || !guiding) {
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
     * - 7-1 到达前单独隐藏主线任务入口。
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
        const allowTaskFallback = !state.finished
            && this.stepDistance(stepId, REWARD_HOLD_STEP) === 0
            && !!this.territoryView;
        this.applyTaskEntryGate(
            state.finished || this.reachedStep(stepId, TASK_ENTRY_UNLOCK_STEP),
            allowTaskFallback,
        );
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

    /** 控制任务入口显隐；在 7-1 领地页若因无配置等原因无法显示图标，退回代开面板兜底。 */
    private applyTaskEntryGate(unlocked: boolean, allowFallback: boolean): void {
        const node = this.taskEntryNode();
        MainTaskEntry.guideUnlocked = unlocked;
        if (!unlocked) {
            this.taskEntryUnlocked = false;
            this.taskEntryFallbackPending = false;
            if (node?.isValid) node.active = false;
            return;
        }
        if (!allowFallback) {
            this.taskEntryFallbackPending = false;
            if (!this.taskEntryUnlocked) {
                this.taskEntryUnlocked = true;
                if (node?.isValid) void node.getComponent(MainTaskEntry)?.refresh();
            }
            return;
        }
        if (this.taskEntryUnlocked) return;
        this.taskEntryUnlocked = true;
        if (!node?.isValid) return;
        // 预先激活节点供焦点定位，待异步 refresh 校验真实快照
        node.active = true;
        void Promise.resolve(node.getComponent(MainTaskEntry)?.refresh()).then(() => {
            if (this.isDisposed || !node.isValid || node.active) return;
            if (!this.latestState || this.latestState.finished
                || this.stepDistance(this.latestState.stepId, REWARD_HOLD_STEP) !== 0
                || !this.territoryView) return;
            if (this.chestPresenting || this.hasRewardPopupOpen()) {
                this.taskEntryFallbackPending = true;
                return;
            }
            this.openTaskFallback();
        });
    }

    private hasRewardPopupOpen(): boolean {
        return this.popupManager.openedPopups.some(popup => popup instanceof ShowRewardPage
            || popup instanceof TerritoryChestOpenPage || popup instanceof HeroObtainPage);
    }

    private openTaskFallback(): void {
        console.warn('[GuideComposition] 7-1 任务入口不可见（无任务配置），改由引导代开主线面板');
        void MainTaskDetailPage.open({});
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
     * 同步 7-1 奖励等待门控：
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
        this.pendingEventDialogId = '';
        this.taskEntryFallbackPending = false;
        this.gateHidden.clear();
        super.dispose();
    }
}
function reportGuideFailure(error: unknown): void {
    console.warn('[GuideComposition]', error);
}
