import { devLog } from '../../../framework/log/DevLog';
import { director, Director, instantiate, Node, Prefab } from 'cc';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { OfferController } from '../../main/OfferController';
import { battleTokenRepository } from '../../battletoken/BattleTokenRepository';
import { firstRechargeRepository } from '../../firstRecharge/FirstRechargeRepository';
import { monthCardGiftRepository } from '../../monthcard/MonthCardGiftRepository';
import { giftRepository } from '../../gift/GiftRepository';
import { rechargeActivityRepository } from '../../gift/RechargeActivityRepository';
import { rechargeDailyRepository } from '../../gift/RechargeDailyRepository';
import { MainTabController } from '../../main/MainTabController';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import { MainTabEvent, type MainTabOutputEvent, MainTabOutput } from '../../main/MainTabEvents';
import { MainPageComposition } from './MainPageComposition';
import { MainChestRewardCoordinator } from './MainChestRewardCoordinator';
import { GuideComposition, type IGuideHudRefs } from '../guide/GuideComposition';
import { resetGuideSessionSync } from '../../guide/application/GuideGateway';
import { newTreasureRepository } from '../../main/NewTreasureSession';
import { BigMapEntry } from '../../bigmap/application/BigMapEntry';
import { fetchFormations } from '../../card/FormationService';
import { cardRepository } from '../../card/CardRepository';
import { cardArtProvider } from '../../card/CardArtProvider';
import { deployableLineupCards, visibleIconTallies } from '../../card/CardLineupTypes';
import { checkFirstRechargeOnEnterMain } from '../../firstRecharge/FirstRechargeAutoOpen';
import { GAME_VIEW_MARK, reportGameViewClick } from '../../main/GameViewClickService';
import { GameNet } from '../../net/GameNet';
import { EventMgr } from '../../../framework/event/EventMgr';
import { FW } from '../../../framework/FW';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { MAIN_JUMP_EVENT, MAIN_JUMP_TEXTS, MainJumpKind, resolveMainJump, type MainJumpIntent } from '../../main/MainJump';
import { mainTabFeatureUrl, mainTabTarget, MainTabTarget } from '../../main/MainTabModel';
import { FEATURE_OPEN_TABLE, queryFeatureLocksSync, watchBattleLevel } from '../../main/MainFeatureAccess';
import { planFeatureLockRefresh } from '../../main/FeatureLockRefresh';
import type { FeatureLockState } from '../../main/FeatureUnlock';
import { TerritoryIntent, TerritoryUiEvent, TerritoryViewEvent } from '../../territory/application/TerritoryEvents';
import { LayerActivityPage } from '../../activity/LayerActivityPage';
import { BattleTokenPage } from '../../battletoken/BattleTokenPage';
import { FirstRechargePage } from '../../firstRecharge/FirstRechargePage';
import { GiftPage } from '../../gift/GiftPage';
import { HangPage } from '../../hang/HangPage';
import { LeagueDonatePage } from '../../league/LeagueDonatePage';
import { LeagueStorePage } from '../../league/LeagueStorePage';
import { EquipDecomposePopup } from '../../role/EquipDecomposePopup';
import { MilitiaTalentPage } from '../../role/MilitiaTalentPage';

type TabPage = { readonly composition: MainPageComposition | null; readonly node: Node };

/**
 * 受 `open` 表控制「解锁条件」的页签（表里各有一行同 `url` 的记录）。
 * 挑战（激活第 1-7 关地块开放）已纳入本轮；召唤页签在底栏没有承载格，所以只列这五个。
 */
const LOCKABLE_TABS: readonly number[] = [
    MainTab.Shop, MainTab.Role, MainTab.Challenge, MainTab.Alliance, MainTab.World,
];

const JUMP_POPUPS = {
    activity: LayerActivityPage,
    battleToken: BattleTokenPage,
    equipDestroy: EquipDecomposePopup,
    firstRecharge: FirstRechargePage,
    gift: GiftPage,
    hang: HangPage,
    leagueDonate: LeagueDonatePage,
    leagueShop: LeagueStorePage,
    militiaTalent: MilitiaTalentPage,
} as const;

/** ProcedureMain owns this object; no view holds a controller or its teardown callback. */
export class MainTabsComposition extends ControllerBase {
    readonly tabs: MainTabController<Prefab>;
    private readonly chestRewards: MainChestRewardCoordinator | null;
    /** 当前展示的 tab 页：次级页切走销毁，领地页在主城生命周期内保活。 */
    private page: TabPage | null = null;
    /** 主城内常驻保活的领地母页：切回领地零加载瞬切，离开主城流程统一销毁。 */
    private territoryPage: TabPage | null = null;
    /** 主界面级引导组合：全主城只创建一份，切 Tab 仅切换页面宿主，不重建引导层与重复查进度。 */
    private guide: GuideComposition | null = null;
    private backgroundWarmupActive = false;
    private afterDrawWarmup: (() => void) | null = null;
    private jumpInProgress = false;
    private territoryPresented = false;
    /** 上一次由领地渲染触发的锁态重算时刻（毫秒），见 `onTerritoryRenderForLocks`。 */
    private lockRefreshAt = 0;
    /** 节流窗口内已排过一次尾部补拍（合并多次 `Render` 用）。 */
    private lockRefreshPending = false;
    /** 上一次锁态签名字串；只用于「变化时打一行日志」，不参与判定。 */
    private lockSignature = '';
    private rankMatchReturnRevision: number | null = null;
    /** 切到领地后待补发的一次聚焦（快速寻敌 / 翻开地块），见 `applyTerritoryFocus`。 */
    private pendingFocus: { readonly intent: TerritoryIntent; readonly revision: number } | null = null;

    constructor(
        private readonly context: IControllerContext, private readonly host: MainTabHost,
        private slgReturnHexId?: number,
    ) {
        super(context, 'main-tabs-composition');
        this.tabs = this.createController();
        const offers = this.createOfferController();
        this.own(() => offers.dispose());
        offers.start();
        this.chestRewards = this.createChestRewards();
        // ResourceScope 按登记逆序逐项释放并隔离失败，这里只登记句柄，不再手写释放顺序。
        this.own(() => this.guide?.dispose());
        this.own(() => this.chestRewards?.dispose());
        this.own(() => this.releaseCurrentPage());
        this.own(() => this.tabs.dispose());
        this.own(() => GameNet.instance.removeCaller(this.host));
        this.own(() => GameNet.instance.removeEvent?.('reconnectSuccessAndLogin', this, this.onSessionRestored));
        this.own(() => this.context.sessionAssets.pauseWarmup?.());
        this.own(() => this.cancelBackgroundWarmup());
        GameNet.instance.addEvent?.('reconnectSuccessAndLogin', this, this.onSessionRestored);
        this.listen(MainTabEvent.Warmup, this.onWarmup);
        this.listen(MainTabEvent.Output, this.onTabOutput);
        this.listen(MAIN_JUMP_EVENT, this.onJump);
        this.listen(TerritoryViewEvent.Presented, this.onTerritoryPresented);
        this.listen(TerritoryViewEvent.Render, this.onTerritoryRenderForLocks);
        // 关卡进度一变，底栏可能有页签刚开放（先看见锁、打通后当场放开）。
        this.own(watchBattleLevel(this, this.onBattleLevelChanged));
    }
    private createChestRewards(): MainChestRewardCoordinator | null {
        if (typeof MainChestRewardCoordinator !== 'function') {
            console.warn('[MainTabsComposition] MainChestRewardCoordinator 未加载，宝箱奖励链被禁用');
            return null;
        }
        return new MainChestRewardCoordinator(this.context);
    }
    private createOfferController(): OfferController {
        return new OfferController(this.context, {
            battle: battleTokenRepository, first: firstRechargeRepository, month: monthCardGiftRepository,
            gift: giftRepository, total: rechargeActivityRepository, daily: rechargeDailyRepository,
        });
    }

    private createController(): MainTabController<Prefab> {
        return new MainTabController(this.context, {
            assetType: Prefab,
            world: {
                openWorld: () => {
                    // 仅消费本局返回位置，之后从底栏重新进入仍走基地默认入口。
                    const returnHexId = this.slgReturnHexId;
                    this.slgReturnHexId = undefined;
                    return BigMapEntry.shared().open(this.context.configs, {
                        parent: this.host.node, navigation: this.host, returnHexId,
                        onClose: () => this.tabs.worldClosed(),
                    });
                },
                closeWorld: () => BigMapEntry.shared().close(),
                isWorldOpen: () => BigMapEntry.shared().isOpen
            },
            warmup: {
                beforeSwitch: () => { this.cancelBackgroundWarmup(); this.context.sessionAssets.pauseWarmup?.(); },
                settled: () => this.scheduleBackgroundWarmup()
            },
            hero: {
                prefetchHero: () => this.prefetchHero()
            },
            telemetry: {
                reportClick: tab => { void reportGameViewClick(tab === MainTab.World ? GAME_VIEW_MARK.World : GAME_VIEW_MARK.Other, this.host); }
            },
        });
    }
    private onTabOutput(output: MainTabOutputEvent<Prefab>): void {
        if (this.isDisposed) return;
        switch (output.kind) {
            case MainTabOutput.ShowPage:
                this.showPage(output.tab, output.page);
                if (this.rankMatchReturnRevision === this.tabs.snapshot.revision && output.tab === MainTab.Challenge) {
                    this.page.composition.reopenRankMatch();
                }
                this.rankMatchReturnRevision = null;
                return;
            case MainTabOutput.ResumePage:
                this.resumeTerritoryPage();
                this.rankMatchReturnRevision = null;
                return;
            case MainTabOutput.RenderNav:
                this.host.renderNav(output.tab);
                return;
            case MainTabOutput.Failed:
                this.rankMatchReturnRevision = null;
                console.warn(`[MainTabsComposition] 页面加载失败：${output.tab}`, output.error);
                return;
            case MainTabOutput.FeatureLocks:
                this.host.renderFeatureLocks(output.locks);
                return;
        }
    }
    /** 与页面 prefab 加载重叠；请求与图片复用既有会话缓存，不等待模型或网络才备图。 */
    private prefetchHero(): void {
        void fetchFormations({ label: '切角色 tab 预取' });
        cardRepository.prefetchHeroInfos();
        void this.warmHeroArt();
    }
    private async warmHeroArt(): Promise<void> {
        const revision = this.tabs.snapshot.revision;
        try {
            const art = await cardRepository.loadArtConfig();
            if (this.isDisposed || revision !== this.tabs.snapshot.revision) return;
            const snapshot = cardRepository.loadLineupSnapshot();
            if (!snapshot) return;
            const deck = deployableLineupCards(snapshot.deck);
            await Promise.all([
                ...deck.map(card => cardArtProvider.loadLineupSlot(card, art)),
                ...visibleIconTallies(deck, art.lineup).map(item => cardArtProvider.loadTallyFrames(item)),
            ]);
        } catch (error) { console.warn('[MainTabsComposition] 卡牌首屏图片预取失败', error); }
    }
    start(): void {
        this.tabs.start();
        void this.refreshFeatureLocks();
        const ready = this.tabs.switchTab(this.host.defaultTab);
        const revision = this.tabs.snapshot.revision;
        void ready.then(() => {
            if (this.isDisposed || revision !== this.tabs.snapshot.revision || !this.page || this.tabs.snapshot.loadingTab !== -1) return;
            void checkFirstRechargeOnEnterMain(this.host);
        });
    }

    private readonly onBattleLevelChanged = (): void => {
        void this.refreshFeatureLocks();
    };

    /**
     * 领地 `Render` 驱动的锁态重算（1 秒节流，**尾部补拍**，见 `planFeatureLockRefresh`）。
     *
     * 「刚打通的那一关」只会在 `Render` 这一拍由 `MainPage` 落进存档
     * （`rememberPassedTerritoryLevels`），所以这一拍必须真的重算一次。
     * 回城时那几次 `Render` 间隔远小于 1 秒 —— 窗口内直接 `return` 会把落账那一拍吞掉，
     * 之后就再没有 `Render` 了（表现：商店一直锁着，直到点了别的按钮才解开）。
     */
    private readonly onTerritoryRenderForLocks = (): void => {
        const now = Date.now();
        const plan = planFeatureLockRefresh(now, this.lockRefreshAt);
        if (!plan.runNow) {
            this.scheduleTrailingLockRefresh(plan.trailingSeconds);
            return;
        }
        this.lockRefreshAt = now;
        void this.refreshFeatureLocks();
    };

    /**
     * 节流窗口内来的请求：合并成窗口结束时的**一次**补拍。
     * 回城那 1 秒里会连来好几个 `Render`，已排过就不再排。
     */
    private scheduleTrailingLockRefresh(seconds: number): void {
        if (this.lockRefreshPending) return;
        this.lockRefreshPending = true;
        // 用宿主组件的时钟：页签切走 / 退出主城时组件销毁，补拍自动作废。
        this.host.scheduleOnce(() => {
            this.lockRefreshPending = false;
            if (this.isDisposed) return;
            this.lockRefreshAt = Date.now();
            void this.refreshFeatureLocks();
        }, seconds);
    }

    /**
     * 读 `open` 表「解锁条件」→ 底栏锁态（点锁格弹提示由 `MainTabHost` 负责）。
     *
     * 先 await 一次取表：首帧 `open` 表可能还没进缓存，直接同步查会读到「没有表」。
     * 表读不到就**不动**：宁可少锁（保持上一份 / 全开），也别把页签全锁死。
     */
    private async refreshFeatureLocks(): Promise<void> {
        const urls: Record<string, string> = {};
        const tabOfKey = new Map<string, number>();
        try {
            for (const tab of LOCKABLE_TABS) {
                const url = mainTabFeatureUrl(tab);
                if (!url) continue;
                const key = String(tab);
                urls[key] = url;
                tabOfKey.set(key, tab);
            }
            // 先 await 一次取表：首帧 `open` 表可能还没进缓存，直接同步查会读到「没有表」。
            await this.context.configs.getTable(FEATURE_OPEN_TABLE);
        } catch (error) {
            console.warn('[MainTabsComposition] 读 open 表失败，底栏锁态不更新', error);
            return;
        }
        if (this.isDisposed) return;
        const byKey = queryFeatureLocksSync(urls);
        if (!byKey) return;
        const locks = new Map<number, FeatureLockState>();
        for (const [key, lock] of byKey) {
            const tab = tabOfKey.get(key);
            if (tab !== undefined) locks.set(tab, lock);
        }
        // 只在锁态**真的变了**时打一行：排障要能看出「是没算，还是算成锁」。
        const signature = Array.from(locks, ([tab, lock]) => `${tab}:${lock.locked ? '锁' : '开'}`).join(' ');
        if (signature !== this.lockSignature) {
            this.lockSignature = signature;
            devLog(`[MainTabsComposition] 底栏锁态：${signature}（tab 下标:锁/开）`);
        }
        this.tabs.applyFeatureLocks(locks);
    }
    reopenRankMatch(): void {
        if (this.tabs.snapshot.loadingTab === MainTab.Challenge && !this.page) {
            this.rankMatchReturnRevision = this.tabs.snapshot.revision;
            return;
        }
        this.page?.composition.reopenRankMatch();
    }

    private showPage(tab: number, prefab: Prefab): void {
        const previous = this.page;
        const node = instantiate(prefab);
        const wasTerritoryPresented = this.territoryPresented;
        if (tab === MainTab.Territory) this.territoryPresented = false;
        let next: TabPage;
        try {
            next = { composition: this.createPage(node), node };
            this.page = next;
        } catch (error) {
            if (tab === MainTab.Territory) this.territoryPresented = wasTerritoryPresented;
            throw error;
        }
        if (tab === MainTab.Territory) {
            const oldTerritory = this.territoryPage;
            this.territoryPage = next;
            if (oldTerritory && oldTerritory !== previous) this.releasePage(oldTerritory);
        }
        if (previous && previous === this.territoryPage) {
            this.suspendTerritoryPage(previous);
        } else {
            this.releasePage(previous);
        }
        this.syncGuideHost(next, tab === MainTab.Territory);
    }

    private resumeTerritoryPage(): void {
        const retained = this.territoryPage;
        if (!retained || !retained.node.isValid) return;
        const previous = this.page;
        this.page = retained;
        retained.node.active = true;
        retained.composition?.resumeTerritory?.();
        if (previous && previous !== retained) this.releasePage(previous);
        this.syncGuideHost(retained, true);
        if (this.territoryPresented) {
            void Promise.resolve().then(() => this.applyTerritoryFocus());
        }
    }

    private suspendTerritoryPage(page: TabPage): void {
        page.composition?.suspendTerritory?.();
        if (page.node.isValid) page.node.active = false;
    }

    private syncGuideHost(page: TabPage, isTerritory: boolean): void {
        if (typeof GuideComposition !== 'function') return;
        const territory = page.composition?.territory ?? null;
        const hudRefs: IGuideHudRefs | null = page.composition?.guideHudRefs ?? null;
        if (!this.guide || this.guide.isDisposed) {
            this.guide = new GuideComposition(this.context, page.node, 'main', territory, hudRefs);
            return;
        }
        this.guide.setPageHost(page.node, territory, hudRefs, isTerritory ? this.territoryPresented : true);
    }

    private onSessionRestored(): void {
        resetGuideSessionSync?.();
        newTreasureRepository?.markStale?.();
    }

    private onJump(intent: MainJumpIntent, source?: object): void {
        if (this.jumpInProgress || !(source instanceof PopupBase) || !source.isPopupOpen) return;
        void this.jump(intent, source);
    }

    private async jump(intent: MainJumpIntent, source: PopupBase): Promise<void> {
        const target = resolveMainJump(intent);
        // 静态名单锁着、但 `open` 表已判解锁的页签要放行，否则「配了表还是跳不过去」。
        if (!target || (target.kind === MainJumpKind.Tab && mainTabTarget(target.tab, this.tabs.unlockedTabs)?.kind !== MainTabTarget.Page)) {
            FW.showTip(MAIN_JUMP_TEXTS.unavailable);
            return;
        }

        const scope = source.resourceScope;
        const isCurrent = () => !this.isDisposed && source.isPopupOpen && source.resourceScope === scope && !scope.disposed;
        this.jumpInProgress = true;
        try {
            switch (target.kind) {
                case MainJumpKind.Popup: {
                    const params = { scope, layer: source.popupLayer };
                    let opened: PopupBase | null | undefined;
                    if (target.target === 'wall') {
                        opened = await this.page?.composition?.openRoleWall(isCurrent, params);
                    } else {
                        const popup: typeof PopupBase = JUMP_POPUPS[target.target];
                        if (source instanceof popup) return;
                        opened = await popup.open(params);
                    }
                    if (!isCurrent()) return;
                    if (opened === null) FW.showTip(MAIN_JUMP_TEXTS.failed);
                    else if (opened && opened.depth < source.depth) {
                        this.dismissJumpStack(this.jumpStack(source, opened.depth));
                    }
                    return;
                }
                case MainJumpKind.Tab: {
                    const stack = this.jumpStack(source);
                    const loading = this.tabs.switchTab(target.tab);
                    const revision = this.tabs.snapshot.revision;
                    await loading;
                    if (this.isDisposed || revision !== this.tabs.snapshot.revision) return;
                    if (this.tabs.snapshot.currentTab !== target.tab) {
                        if (isCurrent()) FW.showTip(MAIN_JUMP_TEXTS.failed);
                        return;
                    }
                    this.dismissJumpStack(stack);
                    if (target.focusLevel || target.focusUnlock) {
                        this.pendingFocus = {
                            intent: target.focusLevel ? TerritoryIntent.FocusLevel : TerritoryIntent.FocusNextUnlock,
                            revision,
                        };
                        this.applyTerritoryFocus();
                    }
                }
            }
        } catch (error) {
            console.warn('[MainTabsComposition] 前往失败', error);
            if (isCurrent()) FW.showTip(MAIN_JUMP_TEXTS.failed);
        } finally {
            this.jumpInProgress = false;
        }
    }

    private jumpStack(source: PopupBase, aboveDepth = -1): readonly (readonly [PopupBase, ResourceScope])[] {
        // 道具详情等入口可能叠在任务弹窗上，切到主界面时需揭开同一条弹窗路径。
        const stack = PopupManager.inst.openedPopups;
        const index = stack.indexOf(source);
        return (index < 0 ? [source] : stack.slice(aboveDepth + 1, index + 1).reverse())
            .map(popup => [popup, popup.resourceScope] as const);
    }

    private dismissJumpStack(stack: readonly (readonly [PopupBase, ResourceScope])[]): void {
        for (const [popup, scope] of stack) {
            if (popup.isPopupOpen && popup.resourceScope === scope) popup.close();
        }
    }

    private onTerritoryPresented(): void {
        this.territoryPresented = true;
        void Promise.resolve().then(() => this.applyTerritoryFocus());
    }

    /**
     * 补发「切到领地后要补的那一次聚焦」。
     *
     * 两条时机：① 同页签切页（`switchTab` 当场 resolve、不会重建页面 ⇒ 等不到 `Presented`）；
     * ② 新页面首次呈现（`territoryPresented` 由 `showPage` 复位，等 `Presented` 才发）。
     * `revision` 对不上 = 期间又切过页，这一次聚焦作废，免得镜头被上一跳拽走。
     */
    private applyTerritoryFocus(): void {
        const pending = this.pendingFocus;
        if (this.isDisposed || !pending || !this.territoryPresented) return;
        this.pendingFocus = null;
        if (pending.revision === this.tabs.snapshot.revision) {
            EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: pending.intent } });
        }
    }
    /** 构造 → 焦点 → 挂载 → 启动；任一步失败都回收半成品，包括本组合实例化的页面节点。 */
    private createPage(node: Node): MainPageComposition {
        let composition: MainPageComposition | null = null;
        // 一次性口令：与 `focusCellId` 同拍取走并清空，构造前先拿到（页面首屏就消费）。
        const returnCamera = this.host.returnCamera;
        this.host.returnCamera = null;
        try {
            composition = new MainPageComposition(this.context, node, () => this.host.resolveFirstScreen(), this.host);
            const map = composition.territory;
            if (map) {
                const focus = this.host.focusCellId;
                this.host.focusCellId = null;
                if (focus) map.setFocusCell(focus.chapterId, focus.cellId);
                if (returnCamera) map.setReturnCamera(returnCamera);
            }
            this.host.mountPage(node);
            composition.start();
            return composition;
        } catch (error) {
            this.releasePage({ composition, node });
            throw error;
        }
    }
    private releaseCurrentPage(): void {
        const page = this.page;
        const territory = this.territoryPage;
        this.page = null;
        this.territoryPage = null;
        this.releasePage(page);
        if (territory && territory !== page) this.releasePage(territory);
    }
    /** 页面唯一销毁点：先组合、后节点；两层失败都只记录，不阻断切页或退出。 */
    private releasePage(page: TabPage | null): void {
        if (!page) return;
        try { page.composition?.dispose(); }
        catch (error) { console.error('[MainTabsComposition] 页面组合释放失败', error); }
        try { if (page.node.isValid) page.node.destroy(); }
        catch (error) { console.error('[MainTabsComposition] 页面节点销毁失败', error); }
    }
    private onWarmup(): void {
        this.backgroundWarmupActive = true;
        this.scheduleBackgroundWarmup();
    }
    private scheduleBackgroundWarmup(): void {
        this.cancelBackgroundWarmup();
        if (!this.backgroundWarmupActive || this.isDisposed || this.tabs.snapshot.loadingTab !== -1) return;
        const revision = this.tabs.snapshot.revision;
        const callback = (): void => {
            this.afterDrawWarmup = null;
            if (this.isDisposed || revision !== this.tabs.snapshot.revision || this.tabs.snapshot.loadingTab !== -1) return;
            void this.warmHeroArt();
            void this.context.sessionAssets.warmup?.().catch(error => console.warn('[MainTabsComposition] 静默预下载失败', error));
        };
        this.afterDrawWarmup = callback;
        director.once(Director.EVENT_AFTER_DRAW, callback);
    }
    private cancelBackgroundWarmup(): void {
        if (this.afterDrawWarmup) director.off(Director.EVENT_AFTER_DRAW, this.afterDrawWarmup);
        this.afterDrawWarmup = null;
    }
}
