import { instantiate, Prefab, type Node } from 'cc';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { devLog } from '../../../framework/log/DevLog';
import { GuideController, type IGuideViewState } from '../../guide/application/GuideController';
import type { GuideStep } from '../../guide/model/GuideStepConfig';
import { LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_BOARD, LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_UNLOCK_FOCUS } from '../../guide/model/GuideLineupConfig';
import { GuideMaskType, isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep } from '../../guide/model/GuideStepConfig';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { PopupEvent } from '../../../framework/ui/PopupDef';
import { ShowRewardPage } from '../../showReward/ShowRewardPage';
import { showRewardQueued } from '../../showReward/ShowRewardLauncher';
import { loadGuideDialog, loadGuideIntroConfig, loadGuideIntroSkipFrames, loadGuideIntroVideoPrefab, loadGuideOptionButton, loadGuidePortraits, loadGuideSteps } from '../../guide/application/GuideLoader';
import { GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS, shouldPlayGuideIntroVideo, type GuideIntroSaveSnapshot, type GuideIntroVideoConfig } from '../../../core/guide/GuideIntroVideo';
import { GUIDE_INTRO_REMOTE_CHECK_TIMEOUT_MS } from '../../guide/model/GuideIntroVideoConfig';
import { GuideIntroPreparation } from '../../guide/application/GuideIntroVideoCoordinator';
import { GuideIntroVideoLauncher } from './GuideIntroVideoLauncher';
import { createGuidePersistence } from '../../guide/application/GuideStorageAdapter';
import { GameNetGuideGateway } from '../../guide/application/GuideGateway';
import { GuideDialogView } from '../../guide/ui/GuideDialogView';
import type { IGuideFocusTarget } from '../../guide/ui/GuideDialogView';
import { CardLineupPage } from '../../card/CardLineupPage';
import { CardUnlockedPage } from '../../card/CardUnlockedPage';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { LineupBoardPage } from '../../card/LineupBoardPage';
import { LevelInfoPanel } from '../../main/LevelInfoPanel';
import { bindGuideEventPlayedQuery, GuideEvent, GuideOutput, isGuideEventStepPlayed, reportBattleGuideSettled, reportGuideComplete, type GuideOutputEvent, type IGuideCompletePayload, type IGuideEventStepRequest } from '../../guide/application/GuideEvents';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { Toast } from '../../common/Toast';
import { TerritoryChestOpenPage } from '../../territory/view/TerritoryChestOpenPage';
import { TerritoryMonsterBoxPanel } from '../../territory/view/TerritoryMonsterBoxPanel';
import { TerritoryUiEvent, TerritoryViewEvent } from '../../territory/application/TerritoryEvents';
import { HeroObtainPage } from '../../card/view/HeroObtainPage';
import type { MainTerritoryMap } from '../../main/MainTerritoryMap';
import { CHEST_EVENTS } from '../../main/ChestEvents';
import { CHEST_GUIDE_STEPS } from '../../main/ChestGuideConfig';
import { GuideHudGate, type IGuideHudRefs } from './GuideHudGate';
import { dismissDebugPopupOverFocus, isBattleFocus, isDebugPopup, lookupGuideFocusTarget, resolveEffectiveFocusKey } from './GuideFocusResolver';

export type { IGuideHudRefs };

const GUIDE_DIALOG_PREFAB = 'ui/Guide/GuideDialog';

/** 8-2 收尾奖励的延后调度：待新解锁功能弹窗与飞行结束后再放行奖励弹窗。 */
export type GuideFinishRewardScheduler = (present: () => void) => void;

/** 引导进度每次输出后通知宿主重算功能解锁状态。 */
export type GuideProgressNotifier = () => void;

/** 主界面 HUD 解锁步骤：该步完成后（4-6 -> 5-1）才允许显示常驻 HUD。 */
const HUD_UNLOCK_AFTER_STEP = '4-6';

/** 需等待奖励演出与弹窗全部结束才展示的收尾步骤（仅在领地页生效）。 */
const REWARD_HOLD_STEP = '8-2';

/** 奖励演出未触发或网络丢包时的等待兜底超时（毫秒）。 */
const REWARD_HOLD_FALLBACK_MS = 2600;

/** 开宝箱奖励确认步（空台词 click 步），奖励演出收尾即自动上报推进。 */
const CHEST_REWARD_ACK_STEP = '2-3';

/** 关卡预告待播窗口内暂压主链的兜底重画间隔（毫秒）与最大重试次数。 */
const PREVIEW_PENDING_FALLBACK_MS = 1200;
const PREVIEW_PENDING_RETRIES = 3;

/** 引导完成兜底提示（无奖励配置或开窗失败时退回）。 */
const GUIDE_FINISH_REWARD_TOAST = COMMON_TEXTS.guideFinishRewardTip;

/** 等待领地图首帧渲染就绪的超时上限（秒），防止地图加载失败阻断引导流程。 */
const MAP_PRESENTED_FALLBACK_SECONDS = 8;

/** 主界面与章节战斗复用同一装配逻辑，进度由 GuideController 和持久化仓储持有。 */
export class GuideComposition extends ControllerBase {
    private latestState: IGuideViewState | null = null;
    private canvas: Node | null = null;
    private readonly hudGate: GuideHudGate;
    /** 领地图首帧是否已渲染完成（避免返回主界面时引导先于地图内容渲染）。 */
    private mapPresented = false;
    private view: GuideDialogView | null = null;
    private viewLoadTask: Promise<GuideDialogView | null> | null = null;
    private controller: GuideController | null = null;
    private unbindEventPlayedQuery: (() => void) | null = null;
    private readonly introPreparation = new GuideIntroPreparation();
    private introHold = false;
    private introLauncher: GuideIntroVideoLauncher | null = null;
    private chestPresenting = false;
    private battleCoverPlaying = false;
    private stepOrder: readonly string[] = [];
    private steps: readonly GuideStep[] = [];
    private pendingEventDialogId = '';
    private readonly pendingCompleteReports: IGuideCompletePayload[] = [];
    private chainedEventStepId = '';
    private afterUnlockCloseStepId = '';
    private afterBoardOpenStepId = '';
    private focusScrolledKey = '';
    /** 8-2 奖励演出等待状态机：放行后保持 released，避免台词重复播放。 */
    private rewardHold: 'idle' | 'armed' | 'released' = 'idle';
    private rewardHoldSawPlaying = false;
    private rewardHoldTimer: ReturnType<typeof setTimeout> | null = null;
    private previewPendingTimer: ReturnType<typeof setTimeout> | null = null;
    private previewPendingRetries = 0;
    private previewPendingGivenUp = false;
    /** 单次 renderState 期间复用焦点解析节点，避免 syncDialogHud 重复遍历节点树。 */
    private renderFocusCacheKey: string | null = null;
    private renderFocusCacheNode: Node | null = null;
    private renderFocusCacheHit = false;
    private readonly popupManager = PopupManager.inst;
    private settleStarted: ((active: boolean) => void) | null = null;
    private readonly chestIntroDialogs = new Map<string, string>();
    private readonly started = new Promise<boolean>(resolve => { this.settleStarted = resolve; });
    private readonly onMapPresentedFallback = (): void => {
        this.markMapPresented();
    };

    constructor(private readonly context: IControllerContext, private root: Node,
        private readonly phase: 'main' | 'battle', private territoryView: MainTerritoryMap | null = null,
        hudRefs: IGuideHudRefs | null = null,
        private readonly scheduleFinishReward: GuideFinishRewardScheduler | null = null,
        private readonly notifyProgress: GuideProgressNotifier | null = null,
        mapPresented = !territoryView) {
        super(context, 'guide-composition');
        this.hudGate = new GuideHudGate(hudRefs);
        this.mapPresented = mapPresented;
        this.own(() => this.clearRewardHoldTimer());
        this.own(() => this.hudGate.setTopHudEntriesLocked(false));
        this.listen(TerritoryViewEvent.Presented, this.onTerritoryPresented);
        this.listen(PopupEvent.StackChanged, this.onPopupStackChanged);
        this.listen(GuideEvent.Complete, this.onGuideComplete);
        this.listen(TerritoryUiEvent.ChestPresentation, this.onChestPresentation);
        this.listen(TerritoryUiEvent.BattleCover, this.onBattleCover);
        this.listen(GuideEvent.Output, this.onGuideOutput);
        this.listen(GuideEvent.PlayEventStep, this.onPlayEventStep);
        this.listen(CHEST_EVENTS.PANEL_OPENED, this.onChestPanelOpened);
        if (!this.mapPresented) this.territoryView?.scheduleOnce(this.onMapPresentedFallback, MAP_PRESENTED_FALLBACK_SECONDS);
        void this.startGuide();
    }

    private async startGuide(): Promise<void> {
        let driving = false;
        try {
            driving = await this.loadAndStartGuide();
        } catch (error) {
            this.releaseMainTaskGateOnAbort();
            if (!this.isDisposed) this.dispose();
            reportGuideFailure(error);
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
        this.clearMapPresentedFallback(this.territoryView);
        this.hudGate.resetBeforeHostChange();
        this.setGuideCardScrollLocked(false);
        this.root = root;
        this.territoryView = territoryView;
        this.hudGate.setHudRefs(hudRefs);
        this.mapPresented = mapPresented;
        if (territoryView && !mapPresented) {
            territoryView.scheduleOnce(this.onMapPresentedFallback, MAP_PRESENTED_FALLBACK_SECONDS);
        }
        const controller = this.controller;
        if (!controller) return;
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
        // 仅主界面相位绑定旁支查询槽，避免战斗相位退出时覆盖或清空主城保活实例的查询。
        if (this.phase === 'main') {
            this.unbindEventPlayedQuery = bindGuideEventPlayedQuery(dialogId => {
                const step = steps.find(item => isGuideEventStep(item) && item.dialogId === dialogId);
                return !!step && controller.hasPlayedEvent(step.stepId);
            });
        }
        // 控制器就绪前攒下的完成判据（如对局返回那一拍领地恢复上报的 `patrolChestWon`）按序补报。
        if (this.pendingCompleteReports.length > 0) {
            const reports = this.pendingCompleteReports.splice(0);
            for (const report of reports) controller.notify(report.cond, report.arg);
        }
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
        if (!event?.cond) return;
        // 控制器还没 start：先攒着（见 `pendingCompleteReports`），加载完成后补报，别把这一步判据丢掉。
        if (!this.controller) {
            this.pendingCompleteReports.push(event.arg === undefined ? { cond: event.cond } : { cond: event.cond, arg: event.arg });
            return;
        }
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
        // 🔴 对局返回会重建 `GuideComposition`（`resumeAfterBattle` 先 dispose 旧实例）：新实例没开过面板，
        // `chestIntroDialogs` 是空的 ⇒ 只看实例字段会认不出「`D19` 已播过」，`6-1` 重新渲染时走
        // `scrollMapToFocus → ensureGuideFocusVisible → alignRescueGuideCamera` 抢走刚恢复的出战前相机
        // 快照（镜头落到全图顶部：空白海面 + 未探索云海）。组名本身来自配表（`chestRescueRules.dialogId`，
        // 面板也是从同一份配置取的 `rescueGuideGroup`），页面还在就向它要一份。
        const group = this.chestIntroDialogs.get(focusNode)
            || this.territoryView?.rescueIntroGroupOf?.(focusNode)
            || '';
        return !!group && isGuideEventStepPlayed(group);
    }

    /** 地图首帧就绪通知（幂等），更新状态并在已有状态时触发补画。 */
    private markMapPresented(): void {
        this.clearMapPresentedFallback(this.territoryView);
        if (this.mapPresented || this.isDisposed) return;
        this.mapPresented = true;
        if (this.latestState) this.renderState(this.latestState);
    }

    private clearMapPresentedFallback(territoryView: MainTerritoryMap | null): void {
        territoryView?.unschedule?.(this.onMapPresentedFallback);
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
            this.mountGuideNode(canvas, node);
            this.canvas = canvas;
            this.hudGate.setCanvas(canvas);
            const mountedNode = node;
            this.own(() => { if (mountedNode.isValid) mountedNode.destroy(); });
            this.own(() => this.hudGate.restoreDialogHud());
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
        return resolveEffectiveFocusKey(key, completeCond, {
            root: this.root,
            territoryView: this.territoryView,
            popupManager: this.popupManager,
        });
    }

    /** 将焦点标识解析为真实节点与形状，并缓存单次渲染的焦点节点。 */
    private resolveFocusTarget(key: string): IGuideFocusTarget | null {
        const requestedKey = key;
        key = this.resolveEffectiveFocusKey(key, this.latestState?.completeCond ?? '');
        const resolved = lookupGuideFocusTarget(key, {
            root: this.root,
            canvas: this.canvas,
            territoryView: this.territoryView,
            hudRefs: this.hudGate.refs,
            popupManager: this.popupManager,
        });
        if (this.renderFocusCacheKey !== null && requestedKey === this.renderFocusCacheKey) {
            this.renderFocusCacheNode = resolved?.node ?? null;
            this.renderFocusCacheHit = true;
        }
        return resolved;
    }

    /** 焦点格在视野外时把地图镜头挪过去（每步只挪一次）。 */
    private scrollMapToFocus(stepId: string, focusNode: string): void {
        if (!this.territoryView || !focusNode.startsWith('Map/')) return;
        const key = `${stepId}|${focusNode}`;
        if (key === this.focusScrolledKey) return;
        this.focusScrolledKey = key;
        this.territoryView.ensureGuideFocusVisible(focusNode);
    }

    private dismissDebugPopupOverFocus(focusNode: string): void {
        dismissDebugPopupOverFocus(focusNode, this.territoryView, this.popupManager);
    }

    /** 引导进行期间隐藏常驻 HUD 及底部导航栏（焦点所在宿主节点除外）。 */
    private syncDialogHud(state: IGuideViewState, battleFocus: boolean): void {
        this.hudGate.syncDialogHud(this.phase, state, battleFocus, focusNode => (
            this.renderFocusCacheHit && this.renderFocusCacheKey === focusNode
                ? this.renderFocusCacheNode
                : (this.resolveFocusTarget(focusNode)?.node ?? null)
        ));
    }

    /** 设置卡牌列表滚动锁定状态。 */
    private setGuideCardScrollLocked(locked: boolean): void {
        if (!this.root?.isValid) return;
        this.root.getComponent(CardLineupPage)?.setGuideScrollLocked(locked);
    }

    private restoreDialogHud(): void {
        this.hudGate.restoreDialogHud();
    }

    private applyHudGate(state: IGuideViewState): void {
        if (this.phase !== 'main') return;
        const stepId = this.gateStepId(state);
        const unlocked = state.finished || this.stepDistance(stepId, HUD_UNLOCK_AFTER_STEP) > 0;
        this.hudGate.applyHudGate(this.phase, unlocked);
    }

    /**
     * 门控用的步骤 id：仅旁支在播时切回主链步，防止旁支 id 在 `stepOrder` 中未命中被误判已通过。
     */
    private gateStepId(state: IGuideViewState): string {
        const current = this.controller?.currentStepId ?? '';
        const main = this.controller?.mainStepId ?? '';
        return current && main && current !== main ? main : state.stepId;
    }

    /** 引导对话层当前是否占屏（低优先级纯表现据此让路；引导未加载 / 已收起时为 false）。 */
    isGuideDialogShowing(): boolean {
        if (this.isDisposed) return false;
        return this.view?.isShowing?.() === true;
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
        if (!this.isDisposed) this.hudGate.releaseMainTaskGateOnAbort(this.phase);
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

    /** 计算当前步骤相对目标步骤的下标距离（未知步骤或结束态默认视为已通过）。 */
    private stepDistance(stepId: string, target: string): number {
        const order = this.stepOrder;
        const want = order.indexOf(target);
        if (want < 0) return 1;
        const at = order.indexOf(stepId);
        if (at < 0) return 1;
        return at - want;
    }

    dispose(): void {
        this.releaseInputs();
        this.clearMapPresentedFallback(this.territoryView);
        this.introHold = false;
        this.introPreparation.cancel();
        this.introLauncher?.cancel();
        this.introLauncher = null;
        this.clearPreviewPendingTimer();
        this.previewPendingRetries = 0;
        this.unbindEventPlayedQuery?.();
        this.unbindEventPlayedQuery = null;
        this.controller = null;
        this.view = null;
        this.latestState = null;
        this.canvas = null;
        this.stepOrder = [];
        this.steps = [];
        this.chestIntroDialogs.clear();
        this.pendingEventDialogId = '';
        this.pendingCompleteReports.length = 0;
        this.afterUnlockCloseStepId = '';
        this.afterBoardOpenStepId = '';
        this.hudGate.dispose();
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
