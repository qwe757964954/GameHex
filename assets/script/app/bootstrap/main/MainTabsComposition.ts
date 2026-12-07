import { director, Director, instantiate, Node, Prefab } from 'cc';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { MainTabController } from '../../main/MainTabController';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import { MainTabEvent, type MainTabOutputEvent, MainTabOutput } from '../../main/MainTabEvents';
import { MainPageComposition } from './MainPageComposition';
import { MainChestRewardCoordinator } from './MainChestRewardCoordinator';
import { BigMapEntry } from '../../bigmap/application/BigMapEntry';
import { fetchFormations } from '../../card/FormationService';
import { cardRepository } from '../../card/CardRepository';
import { cardArtProvider } from '../../card/CardArtProvider';
import { deployableLineupCards, visibleIconTallies } from '../../card/CardLineupTypes';
import { checkFirstRechargeOnEnterMain } from '../../firstRecharge/FirstRechargeAutoOpen';
import { GAME_VIEW_MARK, reportGameViewClick } from '../../main/GameViewClickService';
import { GameNet } from '../../net/GameNet';

type TabPage = { readonly composition: MainPageComposition | null; readonly node: Node };

/** ProcedureMain owns this object; no view holds a controller or its teardown callback. */
export class MainTabsComposition extends ControllerBase {
    readonly tabs: MainTabController<Prefab>;
    private readonly chestRewards: MainChestRewardCoordinator | null;
    /** 当前 tab 页：节点由本组合实例化并挂载，切页 / 退出时也由本组合销毁。 */
    private page: TabPage | null = null;
    private backgroundWarmupActive = false;
    private afterDrawWarmup: (() => void) | null = null;

    constructor(private readonly context: IControllerContext, private readonly host: MainTabHost) {
        super(context, 'main-tabs-composition');
        this.tabs = this.createController();
        this.chestRewards = this.createChestRewards();
        // ResourceScope 按登记逆序逐项释放并隔离失败，这里只登记句柄，不再手写释放顺序。
        this.own(() => this.chestRewards?.dispose());
        this.own(() => this.releaseCurrentPage());
        this.own(() => this.tabs.dispose());
        this.own(() => GameNet.instance.removeCaller(this.host));
        this.own(() => this.context.sessionAssets.pauseWarmup?.());
        this.own(() => this.cancelBackgroundWarmup());
        this.listen(MainTabEvent.Warmup, this.onWarmup);
        this.listen(MainTabEvent.Output, this.onTabOutput);
    }
    private createChestRewards(): MainChestRewardCoordinator | null {
        if (typeof MainChestRewardCoordinator !== 'function') {
            console.warn('[MainTabsComposition] MainChestRewardCoordinator 未加载，宝箱奖励链被禁用');
            return null;
        }
        return new MainChestRewardCoordinator(this.context);
    }
    private createController(): MainTabController<Prefab> {
        return new MainTabController(this.context, {
            assetType: Prefab,
            world: {
                openWorld: () => BigMapEntry.shared().open(this.context.configs, {
                    parent: this.host.node,
                    navigation: this.host,
                    onClose: () => this.tabs.worldClosed(),
                }),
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
                this.showPage(output.page);
                return;
            case MainTabOutput.RenderNav:
                this.host.renderNav(output.tab);
                return;
            case MainTabOutput.Failed:
                console.warn(`[MainTabsComposition] 页面加载失败：${output.tab}`, output.error);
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
        const ready = this.tabs.switchTab(this.host.defaultTab);
        const revision = this.tabs.snapshot.revision;
        void ready.then(() => {
            if (this.isDisposed || revision !== this.tabs.snapshot.revision || !this.page || this.tabs.snapshot.loadingTab !== -1) return;
            void checkFirstRechargeOnEnterMain(this.host);
        });
    }
    private showPage(prefab: Prefab): void {
        const previous = this.page;
        const node = instantiate(prefab);
        const composition = this.createPage(node);
        this.page = { composition, node };
        this.releasePage(previous);
    }
    /** 构造 → 焦点 → 挂载 → 启动；任一步失败都回收半成品，包括本组合实例化的页面节点。 */
    private createPage(node: Node): MainPageComposition {
        let composition: MainPageComposition | null = null;
        try {
            composition = new MainPageComposition(this.context, node, () => this.host.resolveFirstScreen(), this.host);
            const map = composition.territory;
            if (map) {
                const focus = this.host.focusCellId;
                this.host.focusCellId = null;
                if (focus) map.setFocusCell(focus.chapterId, focus.cellId);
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
        this.page = null;
        this.releasePage(page);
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
