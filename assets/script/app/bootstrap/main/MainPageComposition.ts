import { sp, type Node } from 'cc';
import { OPEN_TABLE } from '../../../core/config/TableNames';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { FW } from '../../../framework/FW';
import { PopupBase } from '../../../framework/ui/PopupBase';
import type { IPopupOpenParams } from '../../../framework/ui/PopupDef';
import { AdventureEvent } from '../../adventure/application/AdventureEvents';
import {
    featureUrlForItemBattleType,
    itemBattleTypeForFeatureUrl,
    type ItemBattleType,
} from '../../adventure/model/ItemBattleModel';
import { AdventurePage } from '../../adventure/view/AdventurePage';
import { ItemBattlePage, type IItemBattleOpenParams } from '../../adventure/view/ItemBattlePage';
import { FundController } from '../../fund/FundController';
import { planFeatureLockRefresh } from '../../main/FeatureLockRefresh';
import { StaminaHarvestPage } from '../../adventure/view/StaminaHarvestPage';
import { CardLineupController } from '../../card/CardLineupController';
import { CardLineupOutput, CardLineupUiEvent, type CardLineupOutputEvent } from '../../card/CardLineupEvents';
import { CardLineupPage } from '../../card/CardLineupPage';
import type { ICardUpgradeOpenData } from '../../card/CardPresentations';
import { cardRepository } from '../../card/CardRepository';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { CardBondPage } from '../../card/CardBondPage';
import { LineupQualityBonusPage } from '../../card/LineupQualityBonusPage';
import { MineUpgradePage } from '../../mine/view/MineUpgradePage';
import { LineupBoardPage } from '../../card/LineupBoardPage';
import { CommonTips } from '../../common/CommonTips';
import { LeagueCreatePage } from '../../league/LeagueCreatePage';
import { LeagueInfoPage } from '../../league/LeagueInfoPage';
import { LeagueJoinController } from '../../league/LeagueJoinController';
import { LeagueJoinEvent, type ILeagueJoinView, type LeagueJoinOutputEvent, LeagueJoinOutput } from '../../league/LeagueJoinEvents';
import { leagueRepository } from '../../league/LeagueRepository';
import { LeagueTabController } from '../../league/LeagueTabController';
import { LeagueTabEvent, type LeagueTabOutputEvent, LeagueTabOutput } from '../../league/LeagueTabEvents';
import { LeagueTabPage } from '../../league/LeagueTabPage';
import { WALL_ENTRANCE_URL } from '../../main/MainEntranceRoute';
import {
    indexOpenRowsByRefId,
    findBlockingEntranceCondition,
    type EntranceVisibleRow,
} from '../../main/MainEntranceVisible';
import { ZCEntranceConditionType } from '../../generated/refGen/ZCConfigEnums';
import { featureLevelStageLookup, featurePlayerState, queryChapterEntryVisibleSync, queryFeatureLocksSync, queryFeatureLockSync, queryFundEntryVisibleSync } from '../../main/MainFeatureAccess';
import { isFundEntryVisible } from '../../main/FundEntryGate';
import { findOpenRowByUrl, formatStageLevelTip, resolveFeatureLock, type FeatureLockState, type FeatureOpenRow } from '../../main/FeatureUnlock';
import { ADVENTURE_CARD_FEATURE_URLS, FEATURE_LOCKED_TIP, FEATURE_URL, ROLE_NAV_FEATURE_URL } from '../../main/MainFeatureKeys';
import { MainPage } from '../../main/MainPage';
import { MainChestController } from '../../main/NewTreasureSession';
import { MAIN_JUMP_TEXTS } from '../../main/MainJump';
import { MainTabHost } from '../../main/MainTabHost';
import { readRoleRow } from '../../main/MainRoleRow';
import { MainTerritoryMap } from '../../main/MainTerritoryMap';
import { CacheMgr } from '../../cache/CacheMgr';
import { GameNet } from '../../net/GameNet';
import { toCount, toIdString, NetRequestStatus } from '../../net/RequestGuard';
import { RankMatchPage } from '../../rankMatch/view/RankMatchPage';
import { GAME_AUDIO } from '../../ResConst';
import { EquipEvolvePage } from '../../role/EquipEvolvePage';
import { MilitiaTalentPage } from '../../role/MilitiaTalentPage';
import { RoleComposePopup } from '../../role/RoleComposePopup';
import { RoleEquipWearPopup } from '../../role/RoleEquipWearPopup';
import { RoleController, type IRoleGemDialog } from '../../role/RoleController';
import type { IRoleUiPort } from '../../role/RoleUiPort';
import { RoleEquipInfoPopup } from '../../role/RoleEquipInfoPopup';
import { RoleEvent, type RoleOutputEvent, RoleOutput } from '../../role/RoleEvents';
import { RoleGemInfoPopup } from '../../role/RoleGemInfoPopup';
import { RoleGemFilterPopup } from '../../role/RoleGemFilterPopup';
import { RolePage } from '../../role/RolePage';
import { RoleSkinEvent } from '../../role/RoleSkinEvents';
import { RoleSkinPage } from '../../role/RoleSkinPage';
import { ROLE_TEXTS } from '../../role/RoleTexts';
import { roleRepository } from '../../role/RoleRepository';
import { isGemInlaySuccess } from '../../role/RoleActions';
import { type IRoleSnapshot } from '../../role/RoleTypes';
import { storeAction } from '../../store/StoreActions';
import { StoreController } from '../../store/StoreController';
import { StoreEvent, type StoreOutputEvent, StoreOutput } from '../../store/StoreEvents';
import { StorePage } from '../../store/StorePage';
import type { ITerritoryMapCamera } from '../../territory/model/TerritoryMapZoom';
import { TerritoryEntry } from '../../territory/application/TerritoryEntry';
import { TerritoryViewEvent, TerritoryCellEvent } from '../../territory/application/TerritoryEvents';
import { TowerPage } from '../../tower/TowerPage';
import { WallPage } from '../../wall/view/WallPage';
import { TreasurePage } from '../../treasure/TreasurePage';
import type { IGuideHudRefs } from '../guide/GuideComposition';
import { TerritoryHeroProgressSource } from './TerritoryHeroProgressSource';


/** One mounted tab owns one composition; views receive only presentation resources. */
export class MainPageComposition extends ControllerBase {
    private readonly pendingStarts: Array<() => void> = [];
    /** 上一次由领地渲染触发的导航锁重算时刻（毫秒），见 `onTerritoryRenderForLocks`。 */
    private lockRefreshAt = 0;
    /** 节流窗口内已排过一次尾部补拍（合并多次 `Render` 用）。 */
    private lockRefreshPending = false;
    /** open 表缓存未热时只补读一次配置（成长基金入口）。 */
    private fundEntryRefreshPending = false;
    private territoryView: MainTerritoryMap | null = null;
    private territoryEntry: TerritoryEntry | null = null;
    private chestController: MainChestController | null = null;
    private mainPageView: MainPage | null = null;
    private cardController: CardLineupController | null = null;
    private rolePage: RolePage | null = null;
    private adventurePage: AdventurePage | null = null;
    private adventureLocks: Map<string, FeatureLockState> | null = null;
    private roleSkinRevision = 0;
    private roleHasTower = false;
    private roleController: RoleController<IRoleSnapshot> | null = null;
    private roleUiPort: IRoleUiPort | null = null;
    private storeController: StoreController | null = null;
    private leaguePage: LeagueTabPage | null = null;
    private leagueController: LeagueTabController | null = null;
    private leagueJoin: LeagueJoinController | null = null;
    private leagueJoinView: ILeagueJoinView | null = null;
    get territory(): MainTerritoryMap | null { return this.territoryView; }
    get guideHudRefs(): IGuideHudRefs | null {
        const main = this.mainPageView;
        if (!main) return null;
        return {
            topHud: main.topHud,
            bottomHud: main.bottomHud,
            beginGame: main.startButton,
            taskEntry: main.mainTaskEntry,
            // 战斗宝箱引导 9-1 的挖孔目标（`BottomHud/ChestEntry`）。
            chestEntry: main.chestToggle,
            topEntries: main.guideTopEntries,
        };
    }

    /** 切去其他主城页签时挂起领地页：收起宝箱栏与领地弹窗，节点保活不销毁。 */
    suspendTerritory(): void {
        this.chestController?.suspend();
        this.mainPageView?.suspendForTabSwitch();
        this.territoryView?.suspendForTabSwitch();
    }

    suspendForBattle(): boolean {
        if (!this.territoryEntry?.suspendForBattle()) return false;
        this.suspendTerritory();
        return true;
    }

    resumeAfterBattle(chapterId?: number, cellId?: number, camera?: ITerritoryMapCamera): void {
        this.territoryView?.resumeFromBattle(chapterId, cellId, camera);
        this.chestController?.resume();
        this.mainPageView?.resumeFromTabSwitch();
        this.territoryEntry?.resumeAfterBattle();
        this.refreshTerritoryChapterEntry();
    }

    /** 组合层注入「引导对话是否占屏」查询（低优先级奖励飞行据此让路）。 */
    setGuideDialogActiveProvider(provider: (() => boolean) | null): void {
        this.territoryView?.setGuideDialogActiveProvider(provider);
    }

    /** 切回领地页时恢复显示：同步刷新缓存数据与开放闸门，不重发列表/地图请求。 */
    resumeTerritory(): void {
        this.territoryView?.resumeFromTabSwitch();
        this.chestController?.resume();
        this.mainPageView?.resumeFromTabSwitch();
        this.refreshTerritoryChapterEntry();
    }

    /**
     * `root` 由 `MainTabsComposition` 实例化、挂载并销毁；本对象只读取组件、注入展示资源，不销毁借来的节点。
     */
    constructor(private readonly context: IControllerContext, private readonly root: Node, private readonly presented: () => void,
        private readonly requestOwner?: MainTabHost, private readonly previewRankMatch = false) {
        super(context, 'main-page');
        this.listen(TerritoryCellEvent.StateChanged, this.onChapterCellStateChanged);
        try { this.prepareViews(root); }
        catch (error) {
            try { this.dispose(); }
            catch (cleanupError) { console.error('[MainPageComposition] 初始化失败后的清理失败', cleanupError); }
            throw error;
        }
    }
    private prepareViews(root: Node): void {
        const adventure = root.getComponent(AdventurePage);
        if (adventure) {
            this.mountAdventure(adventure);
            return;
        }

        const card = root.getComponent(CardLineupPage);
        if (card) this.mountCard(card);
        const role = root.getComponent(RolePage);
        if (role) this.mountRole(role);
        const store = root.getComponent(StorePage);
        if (store) this.mountStore(store);
        const league = root.getComponent(LeagueTabPage);
        if (league) this.mountLeague(league);
        const main = root.getComponent(MainPage);
        this.mainPageView = main;
        if (main) {
            this.registerController(new FundController(this.context));
            main.initialize(this.resources);
            this.refreshFundEntryVisible();
            this.chestController = new MainChestController(this.context, main);
            this.registerController(this.chestController);
            main.setDropFxHost(this.requestOwner?.hudTerritoryRefs?.rewardFxRoot ?? null);
        }
        this.territoryView = root.getComponentInChildren(MainTerritoryMap);
        if (this.territoryView) this.mountTerritory(this.territoryView, main);
    }

    private mountAdventure(adventure: AdventurePage): void {
        this.adventurePage = adventure;
        this.own(() => {
            if (this.adventurePage === adventure) this.adventurePage = null;
            this.adventureLocks = null;
        });
        this.listen(AdventureEvent.SelectEntry, this.onAdventureEntry);
        this.pendingStarts.push(() => this.refreshAdventureLocks());
    }

    private refreshAdventureLocks(): void {
        const adventure = this.adventurePage;
        if (!adventure) return;
        const urls = Object.fromEntries(ADVENTURE_CARD_FEATURE_URLS.map(url => [url, url]));
        const locks = queryFeatureLocksSync(urls);
        if (locks) {
            this.applyAdventureLocks(adventure, locks);
            return;
        }
        void this.refreshAdventureLocksFromConfig(adventure, urls);
    }

    /** open 表缓存未就绪时直接读配置表补一次，避免挑战页停在 prefab 默认的全锁态。 */
    private async refreshAdventureLocksFromConfig(
        adventure: AdventurePage,
        urls: Readonly<Record<string, string>>,
    ): Promise<void> {
        let rows: readonly FeatureOpenRow[] | null = null;
        try {
            rows = (await this.context.configs.getTable<FeatureOpenRow>(OPEN_TABLE)) ?? null;
        } catch (error) {
            console.warn('[MainPageComposition] 读 open 表失败，挑战页锁态保持现状', error);
            return;
        }
        if (this.isDisposed || this.adventurePage !== adventure || !rows) return;
        const byRefId = indexOpenRowsByRefId(rows);
        const state = featurePlayerState();
        const levelStage = featureLevelStageLookup();
        const locks = new Map<string, FeatureLockState>();
        for (const key of Object.keys(urls)) {
            const row = findOpenRowByUrl(rows, urls[key]);
            locks.set(key, resolveFeatureLock(row, byRefId, state, levelStage));
        }
        this.applyAdventureLocks(adventure, locks);
    }

    private applyAdventureLocks(adventure: AdventurePage, locks: Map<string, FeatureLockState>): void {
        if (this.previewRankMatch) locks.delete(FEATURE_URL.Ranked);
        this.adventureLocks = locks;
        adventure.applyFeatureLocks(locks);
    }

    /** 章节格子解锁 / 通关后：角色页导航锁、挑战页卡片锁、章节入口气泡一起重算。 */
    private readonly onChapterCellStateChanged = (): void => {
        this.refreshTerritoryChapterEntry();
        void this.refreshRoleFeatureLocks();
        this.refreshAdventureLocks();
    };

    private onAdventureEntry(feature: string): void {
        if (!ADVENTURE_CARD_FEATURE_URLS.includes(feature)) return;
        const resolved = this.adventureLocks?.get(feature);
        const lock = this.previewRankMatch && feature === FEATURE_URL.Ranked
            ? { locked: false, tip: '' }
            : resolved ?? queryFeatureLockSync(feature);
        if (lock.locked) {
            FW.showTip(lock.tip || FEATURE_LOCKED_TIP);
            return;
        }
        if (feature === FEATURE_URL.Stamina) {
            this.openPopup(StaminaHarvestPage);
            return;
        }
        if (feature === FEATURE_URL.Ranked) {
            this.openPopup(RankMatchPage);
            return;
        }
        const itemBattleType = itemBattleTypeForFeatureUrl(feature);
        if (itemBattleType !== null) {
            this.openPopup(ItemBattlePage, { userData: { type: itemBattleType } satisfies IItemBattleOpenParams });
            return;
        }
        FW.showTip(MAIN_JUMP_TEXTS.unavailable);
    }

    reopenRankMatch(): void {
        if (this.root.getComponent(AdventurePage)) this.onAdventureEntry(FEATURE_URL.Ranked);
    }

    reopenItemBattle(type: ItemBattleType): void {
        const featureUrl = featureUrlForItemBattleType(type);
        if (featureUrl && this.root.getComponent(AdventurePage)) {
            this.onAdventureEntry(featureUrl);
        }
    }

    private registerController(controller: { start(): void; dispose(): void }): void {
        this.own(() => controller.dispose());
        this.pendingStarts.push(() => controller.start());
    }

    start(): void {
        for (const start of this.pendingStarts.splice(0)) start();
        if (!this.territoryView) this.presented();
    }
    private openPopup<T extends PopupBase>(
        cls: { open(params?: IPopupOpenParams): Promise<T | null> },
        params: IPopupOpenParams = {},
    ): void {
        void cls.open({ ...params, scope: this.scope }).catch(reportMainPageFailure);
    }
    private mountCard(card: CardLineupPage): void {
        this.listen(CardLineupUiEvent.Output, this.onCardOutput);
        const controller = this.createCardController(card);
        this.cardController = controller;
        this.registerController(controller);
        card.initialize(this.resources, cardRepository.getCachedLineupPower());
    }
    private mountRole(role: RolePage): void {
        this.rolePage = role;
        this.listen(RoleEvent.Output, this.onRoleOutput);
        this.listen(RoleSkinEvent.Equipped, this.onRoleSkinEquipped);
        // 领地推关不写 `CmdBattleLevel`，通关只落在领地存档里 —— 角色页导航锁要跟着它走。
        this.listen(TerritoryViewEvent.Render, this.onTerritoryRenderForLocks);
        const controller = this.createRoleController();
        this.roleController = controller;
        this.roleUiPort = controller.createUiPort(caller => roleRepository.load(caller));
        if (this.roleUiPort) role.bindPort(this.roleUiPort);
        this.registerController(controller);
        // 左侧导航的功能锁（天赋 / 金矿 / 城墙 / 守卫塔 / 宝物）：组合层读表，页面只收锁态。
        void this.refreshRoleFeatureLocks();
        CacheMgr.instance.setEventUpdate('CmdBattleLevel', this, this.onBattleLevelChanged);
        this.own(() => CacheMgr.instance.removeEventUpdate('CmdBattleLevel', this, this.onBattleLevelChanged));
        this.pendingStarts.push(() => {
            this.listen(RoleEvent.PageActiveChanged, this.onRoleActiveChanged);
            GameNet.instance.addEvent('reconnectSuccessAndLogin', this, this.onRoleSessionRestored);
            GameNet.instance.addEvent('CmdTowerDefenceActiveBroMsg', this, this.onTowerDefenceActive);
            this.own(() => GameNet.instance.removeCaller(this));
            if (role.enabledInHierarchy) void controller.refresh();
        });
    }

    /** 关卡进度一变，角色页可能有格子刚开放（先看见锁、打通后当场放开）。 */
    private readonly onBattleLevelChanged = (): void => {
        this.refreshTerritoryChapterEntry();
        void this.refreshRoleFeatureLocks();
    };

    /**
     * 领地渲染驱动的导航锁重算（1 秒节流，**尾部补拍**，规则见 `planFeatureLockRefresh`）。
     * 「刚打通那一关」由 `MainPage` 在同一帧落盘，窗口内直接丢弃会让这一拍永远等不到下一次。
     */
    private readonly onTerritoryRenderForLocks = (): void => {
        const now = Date.now();
        const plan = planFeatureLockRefresh(now, this.lockRefreshAt);
        if (!plan.runNow) {
            this.scheduleTrailingLockRefresh(plan.trailingSeconds);
            return;
        }
        this.lockRefreshAt = now;
        this.refreshTerritoryChapterEntry();
        void this.refreshRoleFeatureLocks();
    };

    /** 窗口内来的请求合并成一次补拍；锚在领地图组件上，页面销毁即作废。 */
    private scheduleTrailingLockRefresh(seconds: number): void {
        const territory = this.territoryView;
        if (this.lockRefreshPending || !territory) return;
        this.lockRefreshPending = true;
        territory.scheduleOnce(() => {
            this.lockRefreshPending = false;
            if (this.isDisposed) return;
            this.lockRefreshAt = Date.now();
            this.refreshTerritoryChapterEntry();
            void this.refreshRoleFeatureLocks();
        }, seconds);
    }

    /**
     * 起始格「章节」气泡的显示闸（open 表 refId=712 的显示条件：激活 1-9 才出现）。
     *
     * 同步判、不 await：这条跟着上面那套 1 秒节流一起走（第 179 批的尾部补拍同理），
     * 打赢 1-9 那一拍落账后最多晚一秒气泡就出来。表没热（`null`）就**不推**，
     * 让页面保持上一份值 —— 别把"表没读到"当成"未解锁"把入口藏了。
     */
    private refreshTerritoryChapterEntry(): void {
        this.refreshFundEntryVisible();
        const territory = this.territoryView;
        if (!territory) return;
        const visible = queryChapterEntryVisibleSync();
        if (visible === null) return;
        territory.setChapterEntryVisible(visible);
        this.mainPageView?.setChapterEntryVisible(visible);
    }

    /**
     * 成长基金入口显示闸（open 表 refId=714：通过第 1 章格子 252 才出现）。
     *
     * 与章节入口同口径：同步判、表没热不推（保持上一份值 / prefab 默认），
     * 另补一次异步读表避免首屏表冷时漏判。
     */
    private refreshFundEntryVisible(): void {
        const visible = queryFundEntryVisibleSync();
        if (visible !== null) {
            this.mainPageView?.setFundEntryVisible(visible);
            return;
        }
        void this.refreshFundEntryVisibleFromConfig();
    }

    private async refreshFundEntryVisibleFromConfig(): Promise<void> {
        const main = this.mainPageView;
        if (!main || this.fundEntryRefreshPending) return;
        this.fundEntryRefreshPending = true;
        let rows: readonly FeatureOpenRow[] | null = null;
        try {
            rows = (await this.context.configs.getTable<FeatureOpenRow>(OPEN_TABLE)) ?? null;
        } catch (error) {
            console.warn('[MainPageComposition] 读 open 表失败，成长基金入口显隐不更新', error);
            return;
        } finally {
            this.fundEntryRefreshPending = false;
        }
        if (this.isDisposed || this.mainPageView !== main || !rows) return;
        main.setFundEntryVisible(isFundEntryVisible(rows, featurePlayerState()));
    }

    /**
     * 读 `open` 表「解锁条件」→ 角色页导航锁态。
     * 表读不到就**不动**（保持上一份锁态 / 全开），宁可少锁也别把功能全锁死。
     */
    private async refreshRoleFeatureLocks(): Promise<void> {
        const page = this.rolePage;
        const controller = this.roleController;
        if (!page || !controller) return;
        let rows: readonly FeatureOpenRow[] | null = null;
        try {
            rows = (await this.context.configs.getTable<FeatureOpenRow>(OPEN_TABLE)) ?? null;
        } catch (error) {
            console.warn('[MainPageComposition] 读 open 表失败，角色页导航锁态不更新', error);
            return;
        }
        if (this.isDisposed || this.rolePage !== page || this.roleController !== controller) return;

        const byRefId = indexOpenRowsByRefId(rows);
        // 关卡进度走 `featurePlayerState()`：主线 `CmdBattleLevel` ∪ 领地已通关存档，
        // 玩家在领地地图上推过去的关也算（只认主线会让导航永远解不开）。
        const state = featurePlayerState();
        // 提示里的「第 N 关」按 `levelInfo` 换成「第 C-S 关」，与底栏 / 神器走同一个格式。
        const levelStage = featureLevelStageLookup();
        const locks = new Map<number, FeatureLockState>();
        for (const key of Object.keys(ROLE_NAV_FEATURE_URL)) {
            const navId = Number(key);
            const url = ROLE_NAV_FEATURE_URL[navId];
            if (!url) continue;
            locks.set(navId, resolveFeatureLock(findOpenRowByUrl(rows, url), byRefId, state, levelStage));
        }
        controller.setNavFeatureLocks(locks);
        page.applyNavLocks(locks);
    }
    private mountStore(store: StorePage): void {
        this.listen(StoreEvent.Output, this.onStoreOutput);
        const controller = this.createStoreController(store);
        this.storeController = controller;
        this.registerController(controller);
    }
    private mountLeague(league: LeagueTabPage): void {
        this.leaguePage = league;
        this.listen(LeagueTabEvent.Output, this.onLeagueTabOutput);
        this.listen(LeagueJoinEvent.Output, this.onLeagueJoinOutput);
        const controller = this.createLeagueController();
        this.leagueController = controller;
        this.registerController(controller);
    }
    private mountTerritory(territory: MainTerritoryMap, main: MainPage | null): void {
        this.listen(TerritoryViewEvent.Presented, this.onTerritoryPresented);
        this.listen(TerritoryViewEvent.Render, this.onTerritoryRenderForLocks);
        const entry = this.createTerritoryEntry(territory);
        this.territoryEntry = entry;
        this.registerController(entry);
        territory.initialize(entry.resources, entry.saveOwner);
        // 起始格「章节」气泡：没激活 1-9 之前不出现、也点不开章节弹窗（open 表 refId=712）。
        // 挂载时先推一次，免得首屏按「未知 = 可见」闪一下气泡。
        this.refreshTerritoryChapterEntry();
        // 未通关 PVP 气泡复用左上角玩家卡的头像 / 等级：组合层是读 `CmdRole` 的边界，
        // 页面只收纯数据。角色缓存一变就让它重取头像并补画一帧。
        territory.setPlayerProfileSource(() => {
            const role = readRoleRow();
            return { avatarId: toIdString(role?.img), level: toCount(role?.lv) };
        });
        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onTerritoryPlayerProfileChange);
        this.own(() => CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onTerritoryPlayerProfileChange));
        // 2026-11-10 需求 ③：英雄碎片进度徽标的数据源由组合层注入（页面只认接口，
        // 不反向 import `app/card`）。纯表现，没注入 ⇒ 不播徽标，发奖链路零变化。
        territory.setHeroProgressSource(new TerritoryHeroProgressSource());
        if (main) {
            // 宝箱栏的「战斗」格使用本页地图演整页过场。
            main.territoryMap = territory;
            main.hasTerritoryMap = true;
            // HUD 引用全部来自 prefab 绑定 + 底栏宿主，领地页不再运行期找节点。
            const tabs = this.requestOwner?.hudTerritoryRefs;
            territory.setHostHudRefs({
                ...main.territoryHudRefs,
                bottomNav: tabs?.navBar ?? null,
                navBarOpacity: tabs?.navBarOpacity ?? null,
                rewardFxRoot: tabs?.rewardFxRoot ?? null,
                heroTab: tabs?.heroTab ?? null,
            });
        }
    }

    private onTerritoryPlayerProfileChange(): void {
        this.territoryView?.refreshPlayerBubble();
    }

    private createCardController(card: CardLineupPage): CardLineupController {
        return new CardLineupController(this.context, {
            autoLoadDecks: card.autoLoadDecks,
            fallbackLevel: card.fallbackLevel,
            repository: cardRepository,
        });
    }
    private createRoleController(): RoleController<IRoleSnapshot> {
        const dialog = this.createRoleGemDialog();
        return new RoleController(this.context, {
            growth: {
                equip(id, partId) { return roleRepository.equipmentGrowth(id, partId); },
                washAttributes(ids, values) { return roleRepository.equipmentWashAttributes(ids, values); },
                plans() { return roleRepository.equipPlans(); },
                gem(id) { return roleRepository.gemGrowth(id); },
                filters() { return roleRepository.gemFilters(); },
                request(proto, payload, caller, apply) { return roleRepository.requestGrowth(proto, payload, caller, apply); },
            },
            gems: {
                slots() { return roleRepository.equipParts(); },
                find(id) { return roleRepository.findGem(id); },
                // 镶嵌（含替换）成功 → 通用「升级成功」音（用户 2026-11-26）。
                // 接在这一层而不是控制器里：`AudioMgr` 链上带 `cc`，控制器一引就进不了 node 用例；
                // 卸下（`down`）不播 —— 需求只要「镶嵌成功」这一拍。页面自己那几处（宝石详情）另外播。
                async change(change, caller) {
                    const status = await roleRepository.changeGem(change, caller);
                    if (status === NetRequestStatus.Ok && isGemInlaySuccess(change)) FW.playSound(GAME_AUDIO.upgradeSuccess);
                    return status;
                },
                async preview(caller) {
                    const { status, materials } = await roleRepository.previewGemCompose(caller);
                    return { status, materials: materials.map(item => ({ id: toIdString(item.id), count: item.num })) };
                },
                compose(caller) { return roleRepository.composeGems(caller); },
                decompose(ids, caller) { return roleRepository.decomposeEquips(ids, caller); },
                qualities() { return roleRepository.gemComposeQualities(); },
                showRewards: FW.ShowReward,
                dialog: dialog.open,
                cancel: dialog.cancel,
            },
            repository: {
                load(caller) { return roleRepository.load(caller); },
                reset() { roleRepository.reset(); },
            },
            reader: {
                bagEntries: tab => roleRepository.bagEntries(tab),
                findBagEntry: (kind, id) => roleRepository.findBagEntry(kind, id),
                equipRedDots: () => roleRepository.equipRedDots(),
                roleLevel: () => roleRepository.roleLevel(),
                gemSkillName: id => roleRepository.gemSkillName(id),
                decomposeCandidates: () => roleRepository.decomposeCandidates(),
                decomposeSummary: ids => roleRepository.decomposeSummary(ids),
            },
            popups: {
                equipInfo: true,
                equipEvolve: true,
                gemInfo: true,
            },
        });
    }
    private createRoleGemDialog(): {
        open(data: IRoleGemDialog): Promise<'confirm' | 'alternate' | null>;
        cancel(): void;
    } {
        const dialog = new RoleGemDialogHost(this.scope);
        return {
            open: data => dialog.open(data),
            cancel: () => dialog.cancel(),
        };
    }

    private createStoreController(store: StorePage): StoreController {
        return new StoreController(this.context, {
            action: storeAction,
            requestOwner: this.requestOwner,
            canSend: () => store.isValid,
        });
    }
    private createLeagueController(): LeagueTabController {
        return new LeagueTabController(this.context, {
            repository: {
                load: () => leagueRepository.load()
            },
        });
    }
    private createLeagueJoinController(): LeagueJoinController {
        return new LeagueJoinController(this.context, {
            repository: leagueRepository,
        });
    }
    private onCardOutput(output: CardLineupOutputEvent): void {
        switch (output.kind) {
            case CardLineupOutput.OpenEditor:
                this.openPopup(LineupBoardPage);
                return;
            case CardLineupOutput.OpenUpgrade:
                this.openPopup(CardUpgradePage, {
                    userData: { card: output.card, cardId: output.card.id, level: output.level } satisfies ICardUpgradeOpenData,
                });
                return;
            case CardLineupOutput.OpenBond:
                this.openPopup(CardBondPage, { userData: output.detail });
                return;
            case CardLineupOutput.OpenQualityBonus:
                this.openPopup(LineupQualityBonusPage, { userData: output.view });
                return;
            case CardLineupOutput.Failed:
                reportMainPageFailure(output.error);
                return;
        }
    }
    /** `rolePage` 与 `roleController` 同生共死：mountRole 先挂页面再建控制器，dispose 先摘监听再置空，走到这里页面必然已挂载。 */
    private onRoleOutput(output: RoleOutputEvent<IRoleSnapshot>): void {
        switch (output.kind) {
            case RoleOutput.Render:
                this.roleHasTower = output.snapshot.towers?.some(tower => tower.level > 0) ?? false;
                void this.rolePage.renderSnapshot(output.snapshot).catch(reportMainPageFailure);
                if (output.snapshot.leadInfo) {
                    void this.presentRoleSkin(output.snapshot.leadInfo.leadSkinSelect?.skinId)
                        .catch(reportMainPageFailure);
                }
                return;
            case RoleOutput.SelectBag:
                this.rolePage.selectBag(output.tab);
                return;
            case RoleOutput.ShowBag:
                void this.rolePage.showBag(output.tab, output.filter, output.filterName).catch(reportMainPageFailure);
                return;
            case RoleOutput.OpenSkin:
                this.openPopup(RoleSkinPage);
                return;
            case RoleOutput.OpenTalent:
                this.openPopup(MilitiaTalentPage);
                return;
            case RoleOutput.OpenWall:
                void this.openRoleWall().catch(reportMainPageFailure);
                return;
            case RoleOutput.OpenTreasure:
                this.openPopup(TreasurePage, { closeOnBlank: false });
                return;
            case RoleOutput.OpenTower:
                void this.openRoleTower().catch(reportMainPageFailure);
                return;
            case RoleOutput.OpenEquipInfo:
                this.openPopup(RoleEquipInfoPopup, {
                    userData: {
                        partId: output.partId || (output.bagUniqueId ? 0 : 1),
                        bagUniqueId: output.bagUniqueId,
                        port: this.roleUiPort,
                    },
                });
                return;
            case RoleOutput.OpenEquipEvolve:
                this.openPopup(EquipEvolvePage, { userData: { partId: output.partId, tab: output.tab, port: this.roleUiPort } });
                return;
            case RoleOutput.DecomposeDone:
                if (output.status === NetRequestStatus.Ok && output.rewards.length) FW.ShowReward([...output.rewards]);
                void this.rolePage.finishDecompose(output).catch(reportMainPageFailure);
                return;
            case RoleOutput.OpenGemInfo:
                this.openPopup(RoleGemInfoPopup, { userData: { gemId: output.gemId, port: this.roleUiPort } });
                return;
            case RoleOutput.OpenGemFilter:
                this.openPopup(RoleGemFilterPopup, {
                    userData: { filters: output.filters, selectedId: output.selectedId },
                });
                return;
            case RoleOutput.OpenMine:
                this.openPopup(MineUpgradePage, { closeOnBlank: false });
                return;
            case RoleOutput.Tip:
                FW.showTip(output.text);
                return;
            case RoleOutput.Failed:
                reportMainPageFailure(output.error);
                return;
        }
    }

    private async openRoleTower(): Promise<void> {
        const rows = await this.context.configs.getTable<EntranceVisibleRow & { url?: string; tipShow?: string }>(OPEN_TABLE);
        if (this.isDisposed || !this.rolePage?.enabledInHierarchy) return;
        const row = rows.find(entry => entry.url === 'LayerGuards');
        if (!row) throw new Error('open 表缺少防御塔入口 LayerGuards');
        const role = readRoleRow();
        if (!role) {
            FW.showTip(ROLE_TEXTS.roleDataLoading);
            return;
        }
        const blocked = findBlockingEntranceCondition(row, indexOpenRowsByRefId(rows), {
            ...featurePlayerState(),
            hasRole: true,
            roleLevel: toCount(role.lv),
            guardExists: this.roleHasTower,
        });
        if (blocked) {
            // 与底栏 / 角色页导航同一个格式：「第 N 关」→「第 C-S 关」。
            FW.showTip(formatStageLevelTip(row.tipShow || '防御塔暂未解锁', featureLevelStageLookup()));
        } else this.openPopup(TowerPage);
    }
    async openRoleWall(
        isOriginActive = () => this.rolePage?.enabledInHierarchy === true,
        params: IPopupOpenParams = { scope: this.scope },
    ): Promise<WallPage | null | undefined> {
        const rows = await this.context.configs.getTable<EntranceVisibleRow & { url?: string }>(OPEN_TABLE);
        if (this.isDisposed || !isOriginActive()) return;
        const row = rows.find(entry => entry.url === WALL_ENTRANCE_URL);
        if (!row) throw new Error('open 表缺少城墙入口 TabWalls');

        const role = readRoleRow();
        if (!role) {
            FW.showTip(ROLE_TEXTS.roleDataLoading);
            return;
        }
        const blocked = findBlockingEntranceCondition(row, indexOpenRowsByRefId(rows), {
            ...featurePlayerState(),
            hasRole: true,
            roleLevel: toCount(role.lv),
        });
        if (!blocked) {
            const wall = await WallPage.open(params);
            if (!wall && !this.isDisposed && isOriginActive()) throw new Error('城墙页面加载失败');
            return wall;
        }
        const level = blocked.param?.value;
        FW.showTip(blocked.type === ZCEntranceConditionType.RoleLevel && typeof level === 'number'
            ? ROLE_TEXTS.pageLocked(level) : ROLE_TEXTS.wallLocked);
    }
    private onStoreOutput(output: StoreOutputEvent): void {
        if (output.kind === StoreOutput.Failed) reportMainPageFailure(output.error);
    }
    private onLeagueTabOutput(output: LeagueTabOutputEvent): void {
        if (output.kind === LeagueTabOutput.Failed) {
            reportMainPageFailure(output.error);
            return;
        }
        this.disposeLeagueJoin();
        const view = this.leaguePage?.showPage(output.joined) ?? null;
        if (view) {
            this.leagueJoinView = view;
            const join = this.createLeagueJoinController();
            this.leagueJoin = join;
            join.start();
        }
    }
    private onLeagueJoinOutput(output: LeagueJoinOutputEvent): void {
        switch (output.kind) {
            case LeagueJoinOutput.Render:
                this.leagueJoinView?.render(output.rows);
                return;
            case LeagueJoinOutput.Tip:
                FW.showTip(output.text);
                return;
            case LeagueJoinOutput.Joined:
                EventMgr.instance.emit(LeagueTabEvent.Joined);
                return;
            case LeagueJoinOutput.OpenCreate:
                this.openPopup(LeagueCreatePage);
                return;
            case LeagueJoinOutput.OpenUnion:
                this.openPopup(LeagueInfoPage, { userData: { union: output.union } });
                return;
        }
    }
    private disposeLeagueJoin(): void {
        const join = this.leagueJoin;
        this.leagueJoin = null;
        this.leagueJoinView = null;
        join?.dispose();
    }
    private createTerritoryEntry(territory: MainTerritoryMap): TerritoryEntry {
        // MainTabsComposition 在页面构造后才消费焦点，地图与镜头使用同一次战斗的章节。
        const battleReturnChapterId = this.requestOwner?.focusCellId?.chapterId;
        return new TerritoryEntry(this.context, (callback, seconds) => {
            territory.schedule(callback, seconds);
            return () => territory.unschedule(callback);
        }, battleReturnChapterId);
    }
    private onRoleSkinEquipped(skinId: number | undefined): void {
        void this.presentRoleSkin(skinId).catch(reportMainPageFailure);
    }

    private async presentRoleSkin(skinId: number | undefined): Promise<void> {
        const revision = ++this.roleSkinRevision;
        const page = this.rolePage;
        if (!page) return;
        const path = skinId ? await roleRepository.leadSkinModel(skinId) : undefined;
        if (this.isDisposed || revision !== this.roleSkinRevision) return;
        const skin = path ? await this.resources.assets.load(path, sp.SkeletonData) : null;
        if (this.isDisposed || revision !== this.roleSkinRevision) return;
        page.setHeroSkin(skin);
    }

    private onTerritoryPresented(): void {
        this.presented();
    }
    private onRoleActiveChanged(active: boolean): void {
        if (active) void this.roleController.refresh();
        else {
            this.roleSkinRevision++;
            this.roleController.cancel();
        }
    }
    private onRoleSessionRestored(): void {
        if (this.rolePage?.enabledInHierarchy) void this.roleController.refresh(false);
    }
    private onTowerDefenceActive(): void {
        if (!this.rolePage || !this.rolePage.enabledInHierarchy || !this.roleController) return;
        void this.roleController.refresh(false);
    }
    dispose(): void {
        this.releaseInputs();
        this.disposeLeagueJoin();
        this.cardController = null;
        this.rolePage = null;
        this.roleController = null;
        this.roleUiPort = null;
        this.storeController = null;
        this.leaguePage = null;
        this.leagueController = null;
        this.pendingStarts.length = 0;
        this.chestController = null;
        this.mainPageView = null;
        this.territoryView = null;
        this.territoryEntry = null;
        super.dispose();
    }
}
function reportMainPageFailure(error: unknown): void { console.warn('[MainPageComposition]', error); }

type RoleGemDialogChoice = 'confirm' | 'alternate' | null;

class RoleGemDialogHost {
    private active: RoleGemDialogRequest | null = null;

    constructor(private readonly hostScope: ResourceScope) {}

    open(data: IRoleGemDialog): Promise<RoleGemDialogChoice> {
        this.cancel();
        if (this.hostScope.disposed) return Promise.resolve(null);
        const request = new RoleGemDialogRequest(this, this.hostScope, data);
        this.active = request;
        request.start();
        return request.promise;
    }

    cancel(): void {
        const current = this.active;
        this.active = null;
        current?.dispose();
    }

    clear(request: RoleGemDialogRequest): void {
        if (this.active === request) this.active = null;
    }
}

class RoleGemDialogRequest {
    private readonly scope = new ResourceScope('role-gem-dialog');
    private readonly detachHost: () => void;
    private resolve!: (choice: RoleGemDialogChoice) => void;
    private reject!: (error: unknown) => void;
    readonly promise: Promise<RoleGemDialogChoice>;
    private choice: RoleGemDialogChoice = null;
    private settled = false;

    constructor(
        private readonly owner: RoleGemDialogHost,
        hostScope: ResourceScope,
        private readonly data: IRoleGemDialog,
    ) {
        this.detachHost = hostScope.defer(() => this.scope.dispose());
        this.scope.defer(() => this.onScopeDisposed());
        this.promise = new Promise<RoleGemDialogChoice>((resolve, reject) => {
            this.resolve = resolve;
            this.reject = reject;
        });
    }

    start(): void {
        const onSure = () => {
            this.choice = 'confirm';
        };
        const onCancel = () => {
            this.choice = this.data.cancelText ? 'alternate' : null;
        };
        const onClose = () => {
            this.finish();
        };
        const onOpened = (opened: PopupBase | null) => {
            if (!opened) this.finish();
        };
        const onFailed = (error: unknown) => {
            this.fail(error);
        };

        // 一键合成：图标台账版弹窗（部位 × 品质），不走通用文本清单。
        if (this.data.compose) {
            void RoleComposePopup.open({
                scope: this.scope,
                userData: {
                    view: this.data.compose,
                    title: this.data.title,
                    sureText: this.data.sureText,
                    confirmAgainText: this.data.confirmAgainText,
                    onConfirm: onSure,
                    onCancel,
                },
                onClose,
            }).then(onOpened, onFailed);
            return;
        }

        if (this.data.equipAction) {
            void RoleEquipWearPopup.open({
                scope: this.scope,
                userData: {
                    view: this.data.equipAction,
                    title: this.data.title,
                    sureText: this.data.sureText,
                    cancelText: this.data.cancelText,
                    onConfirm: onSure,
                    onCancel,
                },
                onClose,
            }).then(onOpened, onFailed);
            return;
        }

        void CommonTips.open({
            scope: this.scope,
            cache: false,
            allowMultiple: true,
            userData: {
                ...this.data,
                content: this.data.content ?? '',
                showCancel: !!this.data.sureText,
                onSure,
                onCancel,
            },
            onClose,
        }).then(onOpened, onFailed);
    }

    dispose(): void {
        this.scope.dispose();
    }

    private onScopeDisposed(): void {
        this.choice = null;
        this.finish();
    }

    private finish(): void {
        if (this.settled) return;
        this.settled = true;
        this.detachHost();
        this.owner.clear(this);
        this.resolve(this.choice);
    }

    private fail(error: unknown): void {
        if (this.settled) return;
        this.settled = true;
        this.detachHost();
        this.owner.clear(this);
        this.scope.dispose();
        this.reject(error);
    }
}
