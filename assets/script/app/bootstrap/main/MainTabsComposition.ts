import { devLog } from '../../../framework/log/DevLog';
import { director, Director, instantiate, Node, Prefab, UITransform } from 'cc';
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
import { fetchFormations, getCachedFormations, FORMATION_PREFETCH_FRESH_MS } from '../../card/FormationService';
import { readRoleRow } from '../../main/MainRoleRow';
import { rallyFormationAttr, setRallyLineupProvider } from '../../rally/application/RallyLineup';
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
import {
    FEATURE_OPEN_TABLE,
    isGuideStepCompletedSync,
    queryFeatureLocksSync,
    queryFeatureUnlockPopupsSync,
    watchBattleLevel,
} from '../../main/MainFeatureAccess';
import { planFeatureLockRefresh } from '../../main/FeatureLockRefresh';
import type { FeatureLockState } from '../../main/FeatureUnlock';
import {
    featureUnlockAnnouncedStorageKey,
    featureUnlockOwnerKeyOf,
    featureUnlockPopupStorage,
    featureUnlockRevealAfterStepOf,
    parseAnnouncedFeatureUnlocks,
    serializeAnnouncedFeatureUnlocks,
    type FeatureUnlockPopupContent,
} from '../../main/FeatureUnlockPopup';
import type { ITerritoryMapCamera } from '../../territory/model/TerritoryMapZoom';
import { readTerritorySaveOwner } from '../../territory/application/TerritorySaveStoreAdapter';
import { FeatureUnlockedPopupPage } from '../../main/FeatureUnlockedPopupPage';
import { TerritoryIntent, TerritoryUiEvent, TerritoryViewEvent, TerritoryCellEvent } from '../../territory/application/TerritoryEvents';
import { LayerActivityPage } from '../../activity/LayerActivityPage';
import { BattleTokenPage } from '../../battletoken/BattleTokenPage';
import { FirstRechargePage } from '../../firstRecharge/FirstRechargePage';
import { GiftPage } from '../../gift/GiftPage';
import { HangPage } from '../../hang/HangPage';
import { LeagueDonatePage } from '../../league/LeagueDonatePage';
import { LeagueStorePage } from '../../league/LeagueStorePage';
import { EquipDecomposePopup } from '../../role/EquipDecomposePopup';
import { MilitiaTalentPage } from '../../role/MilitiaTalentPage';
import type { ItemBattleType } from '../../adventure/model/ItemBattleModel';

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
    private chestRewards: MainChestRewardCoordinator | null;
    private offers: OfferController;
    private suspendedTab: MainTab | null = null;
    private suspendedOwnerKey = '';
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
    private itemBattleReturn: { readonly revision: number; readonly type: ItemBattleType } | null = null;
    /** 切到领地后待补发的一次聚焦（快速寻敌 / 翻开地块），见 `applyTerritoryFocus`。 */
    private pendingFocus: { readonly intent: TerritoryIntent; readonly revision: number } | null = null;
    /** 待播的功能解锁弹窗（去重后的队列，一次只弹一个）。 */
    private readonly unlockPopupQueue: FeatureUnlockPopupContent[] = [];
    /** 解锁弹窗是否正在打开（同一时刻只开一个）。 */
    private unlockPopupShowing = false;
    /** 当前已从队列取出、正在播/开着的那条 refId（刷新锁态时避免把同一条重复入队 + 重复按住）。 */
    private unlockPopupCurrentRefId: number | null = null;
    /** 有弹窗挡着时排一次延迟重试，避免和奖励/结算弹窗叠在一起。 */
    private unlockPopupRetryPending = false;
    /** 已播过解锁弹窗的功能 refId（localStorage 按账号键惰性读取）。 */
    private announcedUnlocks: Set<number> | null = null;
    /** 上面这份缓存属于哪个账号（`serverId:roleId`）；换账号必须重读，不能带过来。 */
    private announcedOwnerKey = '';
    /** 功能 url → 底栏页签下标（关闭时图标飞向哪一格）。 */
    private readonly featureTabsByUrl = new Map<string, number>();
    /** 8-2 收尾奖励等到解锁弹窗播完（含图标飞到菜单栏）再执行的回调。 */
    private readonly afterUnlockPopups: (() => void)[] = [];

    constructor(
        private readonly context: IControllerContext, private readonly host: MainTabHost,
        private slgReturnHexId?: number,
    ) {
        super(context, 'main-tabs-composition');
        this.tabs = this.createController();
        this.offers = this.createOfferController();
        this.own(() => this.offers.dispose());
        this.offers.start();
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
        this.listen(TerritoryCellEvent.StateChanged, this.onChapterCellStateChanged);
        // 关卡进度一变，底栏可能有页签刚开放（先看见锁、打通后当场放开）。
        this.own(watchBattleLevel(this, this.onBattleLevelChanged));
    }
    suspendForBattle(): boolean {
        if (this.tabs.snapshot.loadingTab !== -1 || this.unlockPopupShowing) return false;
        const world = this.tabs.snapshot.worldVisible;
        if (world) {
            if (!BigMapEntry.shared().suspendForBattle()) return false;
        } else if (this.page !== this.territoryPage || !this.territoryPage?.composition?.suspendForBattle()) {
            return false;
        }
        this.suspendedTab = world ? MainTab.World : MainTab.Territory;
        this.suspendedOwnerKey = featureUnlockOwnerKeyOf(readTerritorySaveOwner());
        this.cancelBackgroundWarmup();
        this.context.sessionAssets.pauseWarmup?.();
        this.guide?.dispose();
        this.guide = null;
        this.chestRewards?.dispose();
        this.chestRewards = null;
        this.offers.dispose();
        this.afterUnlockPopups.length = 0;
        if (world) this.releaseCurrentPage();
        this.tabs.suspendForBattle(world);
        return true;
    }

    canResumeAfterBattle(tab?: number | 'territory' | 'world', chapterId?: number): boolean {
        if (this.suspendedOwnerKey !== featureUnlockOwnerKeyOf(readTerritorySaveOwner())) return false;
        if (this.suspendedTab === MainTab.World) {
            return (tab === 'world' || tab === MainTab.World) && BigMapEntry.shared().canResumeAfterBattle();
        }
        if (this.suspendedTab !== MainTab.Territory || !this.territoryPage) return false;
        return (tab === undefined || tab === 'territory' || tab === MainTab.Territory)
            && (chapterId === undefined || this.territoryPage.composition?.territory?.presentedChapterId === chapterId);
    }

    resumeAfterBattle(chapterId?: number, cellId?: number, camera?: ITerritoryMapCamera, returnHexId?: number): void {
        const tab = this.suspendedTab;
        this.suspendedTab = null;
        this.suspendedOwnerKey = '';
        this.offers = this.createOfferController();
        this.offers.start();
        this.chestRewards = this.createChestRewards();
        this.tabs.resumeAfterBattle();
        if (tab === MainTab.World) BigMapEntry.shared().resumeAfterBattle(returnHexId);
        else if (this.territoryPage) {
            this.syncGuideHost(this.territoryPage, true);
            this.territoryPage.composition?.resumeAfterBattle(chapterId, cellId, camera);
        }
        void this.refreshFeatureLocks();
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
        if (this.isDisposed || this.suspendedTab !== null) return;
        switch (output.kind) {
            case MainTabOutput.ShowPage:
                this.showPage(output.tab, output.page);
                if (this.rankMatchReturnRevision === this.tabs.snapshot.revision && output.tab === MainTab.Challenge) {
                    this.page.composition.reopenRankMatch();
                }
                if (this.itemBattleReturn?.revision === this.tabs.snapshot.revision && output.tab === MainTab.Challenge) {
                    this.page.composition.reopenItemBattle(this.itemBattleReturn.type);
                }
                this.rankMatchReturnRevision = null;
                this.itemBattleReturn = null;
                return;
            case MainTabOutput.ResumePage:
                this.resumeTerritoryPage();
                this.rankMatchReturnRevision = null;
                this.itemBattleReturn = null;
                return;
            case MainTabOutput.RenderNav:
                this.host.renderNav(output.tab);
                return;
            case MainTabOutput.Failed:
                this.rankMatchReturnRevision = null;
                this.itemBattleReturn = null;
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
            if (this.isDisposed || this.suspendedTab !== null || revision !== this.tabs.snapshot.revision) return;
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
        this.own(setRallyLineupProvider(() => {
            const role = readRoleRow();
            return role ? rallyFormationAttr(role.id, getCachedFormations()) : null;
        }));
        void fetchFormations({ label: '集结出战阵型', maxAgeMs: FORMATION_PREFETCH_FRESH_MS });
        this.tabs.start();
        void this.refreshFeatureLocks();
        const ready = this.tabs.switchTab(this.host.defaultTab);
        const revision = this.tabs.snapshot.revision;
        void ready.then(() => {
            if (this.isDisposed || revision !== this.tabs.snapshot.revision || this.tabs.snapshot.loadingTab !== -1) return;
            if (this.tabs.snapshot.worldVisible && BigMapEntry.shared().isOpen) this.host.resolveFirstScreen();
            if (!this.page) return;
            void checkFirstRechargeOnEnterMain(this.host);
        });
    }

    private readonly onBattleLevelChanged = (): void => {
        void this.refreshFeatureLocks();
    };

    /** 章节格子解锁 / 通关（服务端位图变化）后重算底栏锁态与解锁弹窗。 */
    private readonly onChapterCellStateChanged = (): void => {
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
        if (this.suspendedTab !== null) return;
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
        if (this.isDisposed || this.suspendedTab !== null) return;
        const byKey = queryFeatureLocksSync(urls);
        if (!byKey) return;
        const locks = new Map<number, FeatureLockState>();
        this.featureTabsByUrl.clear();
        for (const [key, lock] of byKey) {
            const tab = tabOfKey.get(key);
            if (tab !== undefined) locks.set(tab, lock);
            const url = urls[key];
            if (tab !== undefined && url) this.featureTabsByUrl.set(url, tab);
        }
        // 只在锁态**真的变了**时打一行：排障要能看出「是没算，还是算成锁」。
        const signature = Array.from(locks, ([tab, lock]) => `${tab}:${lock.locked ? '锁' : '开'}`).join(' ');
        if (signature !== this.lockSignature) {
            this.lockSignature = signature;
            devLog(`[MainTabsComposition] 底栏锁态：${signature}（tab 下标:锁/开）`);
        }
        // 顺序要紧：先把要弹解锁弹窗的目标页签「按住」（继续按锁着渲染），
        // 再广播新锁态；否则底栏会在弹窗刚出现时就先把图标点亮、锁演完了。
        const fresh = this.queryFreshFeatureUnlockPopups(byKey, urls);
        const queued = this.enqueueFeatureUnlockPopups(fresh);
        this.tabs.applyFeatureLocks(locks);
        // 之前因展示门槛/弹窗占位被挡下的队列，也要在每次重算时再尝试放行
        // （`5-3` 入队的角色展示等 `6-1` 完成；完成那一拍通知这里才满足门槛）。
        if (queued || this.unlockPopupQueue.length > 0) this.presentNextFeatureUnlockPopup();
    }

    /**
     * 解锁展示是否还在等前置引导步骤。角色系统在 `5-3` 完成时锁已解开，
     * 但展示页要等巡逻宝箱 1001 战斗胜利回到主界面（`6-1` 完成）才播；
     * 等待期间队列保留、目标页签保持按住挂锁，不提前点亮。
     */
    private isUnlockPopupDeferred(content: FeatureUnlockPopupContent): boolean {
        const guideStepId = featureUnlockRevealAfterStepOf(content.url);
        return !!guideStepId && !isGuideStepCompletedSync(guideStepId);
    }

    /** `open` 表 `isShowOpen=1` 且刚解锁、还没播过弹窗的功能（查询本身不改状态）。 */
    private queryFreshFeatureUnlockPopups(
        byKey: ReadonlyMap<string, FeatureLockState>,
        urls: Readonly<Record<string, string>>,
    ): FeatureUnlockPopupContent[] {
        const locksByUrl = new Map<string, FeatureLockState>();
        for (const [key, lock] of byKey) {
            const url = urls[key];
            if (url) locksByUrl.set(url, lock);
        }
        return queryFeatureUnlockPopupsSync(locksByUrl, this.announcedFeatureUnlocks()) ?? [];
    }

    /**
     * 新解锁功能入队；真正新增时才把对应页签「按住」等弹窗飞行落地。
     * 同一条正在播 / 已在队列里都跳过，避免重复按住计数泄漏。
     */
    private enqueueFeatureUnlockPopups(fresh: readonly FeatureUnlockPopupContent[]): boolean {
        let added = false;
        for (const content of fresh) {
            if (content.refId === this.unlockPopupCurrentRefId) continue;
            if (this.unlockPopupQueue.some(item => item.refId === content.refId)) continue;
            const tab = this.featureTabsByUrl.get(content.url);
            if (tab !== undefined) this.host.holdFeatureUnlock(tab);
            this.unlockPopupQueue.push(content);
            added = true;
        }
        return added;
    }

    /**
     * 当前账号已播过的 refId 集合。
     * 键按 `serverId:roleId` 隔离（2026-12-18）：换新账号后不能继承上一个账号的已播记录，
     * 否则新账号解开「角色」也不会弹窗。账号变了（同一组件实例跨账号）会重新读盘。
     */
    private announcedFeatureUnlocks(): Set<number> {
        const ownerKey = featureUnlockOwnerKeyOf(readTerritorySaveOwner());
        if (!this.announcedUnlocks || ownerKey !== this.announcedOwnerKey) {
            this.announcedOwnerKey = ownerKey;
            const storage = featureUnlockPopupStorage();
            let raw: string | null = null;
            try {
                raw = storage?.getItem(featureUnlockAnnouncedStorageKey(ownerKey)) ?? null;
            } catch (error) {
                console.warn('[MainTabsComposition] 读解锁弹窗已播记录失败', error);
            }
            this.announcedUnlocks = parseAnnouncedFeatureUnlocks(raw);
        }
        return this.announcedUnlocks;
    }

    private rememberAnnouncedUnlock(refId: number): void {
        const ids = this.announcedFeatureUnlocks();
        if (ids.has(refId)) return;
        ids.add(refId);
        try {
            featureUnlockPopupStorage()?.setItem(
                featureUnlockAnnouncedStorageKey(this.announcedOwnerKey),
                serializeAnnouncedFeatureUnlocks(ids),
            );
        } catch (error) {
            console.warn('[MainTabsComposition] 写解锁弹窗已播记录失败', error);
        }
    }

    /**
     * 8-2 收尾奖励的延后调度（2026-12-18）：
     * 先按最新锁态算一遍（刚解锁的「角色」可能正好要弹解锁弹窗），有解锁弹窗要播就先播完
     * （含关闭时图标飞向底栏），等队列清空且弹窗关闭后再执行奖励回调；没有解锁弹窗就立即放行。
     */
    private scheduleGuideFinishReward(present: () => void): void {
        if (this.isDisposed) return;
        // 先 await 取表再判锁：这一拍解锁的行必须现在就算出来，不能等 1s 节流补拍。
        void this.refreshFeatureLocks().then(() => {
            if (this.isDisposed) return;
            if (!this.unlockPopupQueue.length && !this.unlockPopupShowing) {
                present();
                return;
            }
            this.afterUnlockPopups.push(present);
            this.presentNextFeatureUnlockPopup();
        });
    }

    /** 依次播队列里的解锁弹窗；当前有别的弹窗开着 / 8-2 对话没结束就先 0.5 秒后再试。 */
    private presentNextFeatureUnlockPopup(): void {
        if (this.isDisposed || this.suspendedTab !== null || this.unlockPopupShowing) return;
        if (!this.unlockPopupQueue.length) {
            this.flushAfterUnlockPopups();
            return;
        }
        // 展示门槛未到（角色系统等 `6-1` 战斗胜利回主界面）：留在队列里等下一次进度重算，
        // 不记当前弹窗、不弹出，也不用 0.5s 轮询。
        if (this.isUnlockPopupDeferred(this.unlockPopupQueue[0])) return;
        // 8-2 收尾对话还没结束：解锁弹窗要排在对话之后，等 8-2 完成调度再生效。
        if (this.guide?.isHoldingFeatureUnlockPopup()) {
            this.scheduleUnlockPopupRetry();
            return;
        }
        if (PopupManager.inst.openedPopups.length > 0) {
            this.scheduleUnlockPopupRetry();
            return;
        }
        const content = this.unlockPopupQueue.shift()!;
        const tab = this.featureTabsByUrl.get(content.url) ?? MainTab.Role;
        const target = this.resolveFeatureTabTarget(tab);
        this.unlockPopupCurrentRefId = content.refId;
        this.unlockPopupShowing = true;
        void this.openFeatureUnlockPopup(content, target).finally(() => {
            this.unlockPopupCurrentRefId = null;
            this.unlockPopupShowing = false;
            if (this.isDisposed) return;
            // 图标已经落到（或弹窗被关闭）：这一拍才松开目标页签，底栏置灰图标变亮 + 锁抖动消失。
            const heldTab = this.featureTabsByUrl.get(content.url);
            if (heldTab !== undefined) this.host.releaseFeatureUnlock(heldTab);
            this.presentNextFeatureUnlockPopup();
        });
    }

    /**
     * 弹窗飞行终点：底栏目标页签的**图标节点**中心（世界坐标）+ 图标实际显示宽度。
     * 不能拿页签根节点：根节点中心在图标上方，落过去会被看成两个 icon 叠在一起。
     */
    private resolveFeatureTabTarget(tab: MainTab): {
        readonly targetWorld: { readonly x: number; readonly y: number; readonly z: number } | null;
        readonly targetWidth: number;
    } {
        const node = this.host.getGuideTabIconNode(tab);
        if (!node?.isValid) return { targetWorld: null, targetWidth: 0 };
        const world = node.worldPosition;
        const transform = node.getComponent(UITransform);
        const width = transform ? transform.width * Math.abs(node.worldScale.x) : 0;
        return {
            targetWorld: { x: world.x, y: world.y, z: world.z },
            targetWidth: width > 0 ? width : 0,
        };
    }

    /**
     * 打开解锁弹窗并等到它**关闭**（图标飞完、落到目标图标那一拍才 close）。
     * `open()` 的 Promise 在弹窗“打开成功”就落定，不能拿它当关闭信号；关闭走 `onClose`。
     */
    private openFeatureUnlockPopup(
        content: FeatureUnlockPopupContent,
        target: {
            readonly targetWorld: { readonly x: number; readonly y: number; readonly z: number } | null;
            readonly targetWidth: number;
        },
    ): Promise<void> {
        return new Promise<void>((resolve) => {
            let settled = false;
            const settle = (): void => {
                if (settled) return;
                settled = true;
                resolve();
            };
            void FeatureUnlockedPopupPage.open({
                userData: { content, targetWorld: target.targetWorld, targetWidth: target.targetWidth },
                onClose: () => settle(),
            }).then((popup) => {
                if (!popup) {
                    settle();
                    return;
                }
                // 真的开出来了才记「已播」：加载/开窗失败不落记录，下次刷新还能重试。
                this.rememberAnnouncedUnlock(content.refId);
            }, (error) => {
                console.warn('[MainTabsComposition] 解锁弹窗打开失败', error);
                settle();
            });
        });
    }

    /** 解锁弹窗队列清空且没有弹窗在播时，放行等待中的 8-2 收尾奖励。 */
    private flushAfterUnlockPopups(): void {
        if (this.unlockPopupQueue.length || this.unlockPopupShowing) return;
        if (!this.afterUnlockPopups.length) return;
        const pending = this.afterUnlockPopups.splice(0, this.afterUnlockPopups.length);
        for (const present of pending) {
            try {
                present();
            } catch (error) {
                console.warn('[MainTabsComposition] 解锁弹窗后置奖励回调失败', error);
            }
        }
    }

    private scheduleUnlockPopupRetry(): void {
        if (this.unlockPopupRetryPending) return;
        this.unlockPopupRetryPending = true;
        this.host.scheduleOnce(() => {
            this.unlockPopupRetryPending = false;
            if (!this.isDisposed) this.presentNextFeatureUnlockPopup();
        }, 0.5);
    }
    reopenRankMatch(): void {
        if (this.tabs.snapshot.loadingTab === MainTab.Challenge && !this.page) {
            this.rankMatchReturnRevision = this.tabs.snapshot.revision;
            return;
        }
        this.page?.composition.reopenRankMatch();
    }

    reopenItemBattle(type: ItemBattleType): void {
        if (this.tabs.snapshot.loadingTab === MainTab.Challenge && !this.page) {
            this.itemBattleReturn = { revision: this.tabs.snapshot.revision, type };
            return;
        }
        this.page?.composition.reopenItemBattle(type);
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
            this.guide = new GuideComposition(
                this.context, page.node, 'main', territory, hudRefs,
                present => this.scheduleGuideFinishReward(present),
                this.onGuideProgress,
                isTerritory ? this.territoryPresented : true,
            );
        } else {
            this.guide.setPageHost(page.node, territory, hudRefs, isTerritory ? this.territoryPresented : true);
        }
        if (!isTerritory) return;
        // 引导对话优先级高于关卡首通奖励飞行：把占屏查询注入领地页，占屏时飞行让路。
        page.composition?.setGuideDialogActiveProvider?.(() => this.guide?.isGuideDialogShowing?.() === true);
    }

    private onSessionRestored(): void {
        resetGuideSessionSync?.();
        newTreasureRepository?.markStale?.();
    }

    /**
     * 引导推进一步（含 `5-3` 完成卡牌升级引导）后重算底栏锁态与解锁弹窗：
     * 「角色」页签的解锁条件就是引导步骤完成（`open` 表 `guideStep`），引导存档在输出前已落盘。
     */
    private readonly onGuideProgress = (): void => {
        if (this.isDisposed) return;
        void this.refreshFeatureLocks();
    };

    private onJump(intent: MainJumpIntent, source?: object): void {
        if (this.suspendedTab !== null || this.jumpInProgress || !(source instanceof PopupBase) || !source.isPopupOpen) return;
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
        if (!this.backgroundWarmupActive || this.isDisposed || this.suspendedTab !== null || this.tabs.snapshot.loadingTab !== -1) return;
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
