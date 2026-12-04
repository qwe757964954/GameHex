import { instantiate, Prefab, type Node } from 'cc';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { GuideController, type IGuideViewState } from '../../guide/application/GuideController';
import type { GuideStep } from '../../guide/model/GuideStepConfig';
import { isGuideBattleTutorialStep } from '../../guide/model/GuideStepConfig';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { PopupEvent } from '../../../framework/ui/PopupDef';
import { ShowRewardPage } from '../../showReward/ShowRewardPage';
import { loadGuideDialog, loadGuidePortraits, loadGuideSteps } from '../../guide/application/GuideLoader';
import { createGuidePersistence } from '../../guide/application/GuideStorageAdapter';
import { GameNetGuideGateway } from '../../guide/application/GuideGateway';
import { GuideDialogView } from '../../guide/ui/GuideDialogView';
import type { IGuideFocusTarget } from '../../guide/ui/GuideDialogView';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import { CardLineupPage } from '../../card/CardLineupPage';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { GuideEvent, GuideOutput, type GuideOutputEvent, type IGuideCompletePayload } from '../../guide/application/GuideEvents';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { Toast } from '../../common/Toast';
import { MainTaskDetailPage } from '../../maintask/MainTaskDetailPage';
import { MainTaskEntry } from '../../maintask/MainTaskEntry';
import { TerritoryChestOpenPage } from '../../territory/view/TerritoryChestOpenPage';
import { TerritoryUiEvent, TerritoryViewEvent } from '../../territory/application/TerritoryEvents';
import { HeroObtainPage } from '../../card/view/HeroObtainPage';
import type { MainTerritoryMap } from '../../main/MainTerritoryMap';
import { MainTopHudToggle } from '../../main/MainTopHudToggle';

const GUIDE_DIALOG_PREFAB = 'ui/Guide/GuideDialog';

/**
 * 主界面 HUD 引用：由 `MainPage` 的 Inspector 绑定注入，组合层不再按节点名查找。
 * `taskEntry` 是 `BottomHud` 下的嵌套 prefab 根节点。
 */
export interface IGuideHudRefs {
    readonly topHud: Node | null;
    readonly bottomHud: Node | null;
    readonly beginGame: Node | null;
    readonly taskEntry: Node | null;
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
    /** 4-6 之后主界面常驻 HUD 是否已解锁。 */
    private hudUnlocked = false;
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

        const view = await this.createGuideView();
        if (this.isDisposed) return false;
        if (!view) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }

        const [{ groups }, frames] = await Promise.all([
            loadGuideDialog(),
            loadGuidePortraits(this.resources),
        ]);
        if (this.isDisposed) return false;

        view.initialize(groups, frames);
        this.view = view;

        const controller = this.createController(steps);
        this.controller = controller;
        this.own(() => controller.dispose());
        if (!controller.start()) {
            this.releaseMainTaskGateOnAbort();
            this.dispose();
            return false;
        }
        if (this.phase === 'battle') controller.notify('battleEntered');
        // 组合层异步加载完成后补报当前页面与卡牌选中状态
        else if (this.root?.isValid && this.root.getComponent(CardLineupPage)) controller.notify('pageOpened', 'card');
        const detail = this.popupManager.get(CardUpgradePage);
        if (detail?.guideCardId) controller.notify('cardSelected', detail.guideCardId);
        return true;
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

    private onGuideOutput(output: GuideOutputEvent, source: object): void {
        if (this.isDisposed || source !== this.controller) return;
        // 比枚举成员而不是字符串字面量：`kind` 是 `GuideOutput.Render`，写成 `'render'`
        // 字面量 TS 收窄不掉另一支，`state` / `error` 都会报不存在。
        if (output.kind === GuideOutput.Render) {
            this.renderState(output.state);
            // 7-1 完成时后端已发奖；由控制器在 Output 中明确确认完成步，不依赖监听器注册顺序。
            if (output.completedStepId === REWARD_HOLD_STEP) {
                Toast.show(GUIDE_FINISH_REWARD_TOAST);
            }
            return;
        }
        reportGuideFailure(output.error);
    }

    private onTerritoryPresented(_payload: undefined, source: object): void {
        if (source === this.territoryView) this.markMapPresented();
    }

    private onPopupStackChanged(_payload: undefined, source: object): void {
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
        const mapNode = this.territoryView?.getGuideFocusNode(key) ?? null;
        if (mapNode) {
            // 地块及编号气泡组合高亮（气泡挂在独立层级，合并计算包围盒）
            return { node: mapNode, shape: 'hex', extra: this.territoryView?.getGuideFocusExtraNodes(key) ?? [] };
        }
        const canvas = this.canvas;
        if (!canvas?.isValid) return null;
        const card = /^CardList\/Card_(\d+)$/.exec(key);
        if (card && this.root?.isValid) this.root.getComponent(CardLineupPage)?.revealGuideCard(card[1]);
        let anchor: GuideFocusAnchor | null = null;
        for (const item of canvas.getComponentsInChildren(GuideFocusAnchor)) {
            if (item.key === key && item.node.activeInHierarchy && (!anchor || item.shownAt > anchor.shownAt)) anchor = item;
        }
        return anchor ? { node: anchor.node, shape: 'rect' } : null;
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
        const bottomHud = this.hudRefs?.bottomHud ?? null;
        const targets = this.dialogHudNodes().filter(node => {
            if (keepNav && node === navBar) return false;
            if (keepTaskEntryHost && node === bottomHud) return false;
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
        const unlocked = state.finished || this.passedStep(state.stepId, HUD_UNLOCK_AFTER_STEP);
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
            && this.stepDistance(state.stepId, REWARD_HOLD_STEP) === 0
            && !!this.territoryView;
        this.applyTaskEntryGate(
            state.finished || this.reachedStep(state.stepId, TASK_ENTRY_UNLOCK_STEP),
            allowTaskFallback,
        );
    }

    /** 控制任务入口显隐；在 7-1 领地页若因无配置等原因无法显示图标，退回代开面板兜底。 */
    private applyTaskEntryGate(unlocked: boolean, allowFallback: boolean): void {
        const node = this.taskEntryNode();
        MainTaskEntry.guideUnlocked = unlocked;
        if (!unlocked) {
            this.taskEntryUnlocked = false;
            this.taskEntryFallbackPending = false;
            if (node?.isValid && node.active) node.active = false;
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
        if (!node.active) node.active = true;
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
        this.controller = null;
        this.view = null;
        this.latestState = null;
        this.canvas = null;
        this.stepOrder = [];
        this.taskEntryFallbackPending = false;
        this.gateHidden.clear();
        super.dispose();
    }
}
function reportGuideFailure(error: unknown): void {
    console.warn('[GuideComposition]', error);
}
