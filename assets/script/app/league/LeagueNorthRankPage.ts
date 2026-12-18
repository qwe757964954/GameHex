import { _decorator, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { LeagueNorthRankRow } from './LeagueNorthRankRow';
import { LeagueNorthTab, LEAGUE_NORTH_TAB_ART_NAMES } from './LeagueNorthTab';
import {
    leagueRepository,
    type ILeagueNorthRankSnapshot,
    type ILeagueRepository,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import type { ILeagueNorthRankRowView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { LeagueNorthRankTab } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueNorthRankPage')
export class LeagueNorthRankPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueNorthRank';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Node, tooltip: 'TabRank：「联盟排名」页签（默认选中）' })
    tabRank: Node = null;

    @property({ type: Node, tooltip: 'TabProgress：「盟内进度」页签' })
    tabProgress: Node = null;

    @property({ type: VirtualScrollView, tooltip: 'RankList：名次列表（虚拟列表）' })
    rankList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'MyBg：我的名次底板（n13，594×160）' })
    myBg: Node = null!;

    @property({ type: Node, tooltip: 'HeroItem：我的名次那一行的节点（挂 LeagueNorthRankRow）' })
    heroItem: Node = null!;

    @property({ type: Node, tooltip: 'HeaderRank：联盟排名页的表头（n15，随页签显隐）' })
    headerRank: Node = null!;

    @property({ type: Node, tooltip: 'HeaderProgress：盟内进度页的表头（n16，随页签显隐）' })
    headerProgress: Node = null!;

    @property({ type: Label, tooltip: 'AwardTip：发奖说明（n12，静态文案）' })
    awardTip: Label = null!;

    private tab: LeagueNorthRankTab = LeagueNorthRankTab.Rank;

    private tabRankRef: LeagueNorthTab = null!;
    private tabProgressRef: LeagueNorthTab = null!;

    private rows: ILeagueNorthRankRowView[] = [];

    private art: ILeagueRewardArt | null = null;

    private tabFramesReady = false;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        this.tabRankRef = this.tabRank.getComponent(LeagueNorthTab);
        this.tabProgressRef = this.tabProgress.getComponent(LeagueNorthTab);

        this.rankList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.tabRankRef.onTabClick = () => void this.onTabClick(LeagueNorthRankTab.Rank);
        this.tabProgressRef.onTabClick = () => void this.onTabClick(LeagueNorthRankTab.Progress);
        this.awardTip.string = LEAGUE_TEXTS.north.rankAwardTip;
        this.tabRankRef.setTitle(LEAGUE_TEXTS.north.tabRank);
        this.tabProgressRef.setTitle(LEAGUE_TEXTS.north.tabProgress);
        this.applyTabPage();
    }

    protected async onOpen(): Promise<void> {
        await this.loadTabFrames();
        if (!this.alive) return;
        this.applyTabPage();
        await this.reload();
    }

    protected onClose(): void {
    }

    onDestroy(): void {
        super.onDestroy();
    }

    static get titleText(): string {
        return '排名';
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private async onTabClick(tab: LeagueNorthRankTab): Promise<void> {
        if (tab === this.tab) return;
        this.tab = tab;
        this.rows = [];
        this.myRow = null;
        this.art = null;
        this.applyTabPage();
        this.refreshList();
        await this.reload();
    }

    private applyTabPage(): void {
        this.tabRankRef.setSelected(this.tab === LeagueNorthRankTab.Rank);
        this.tabProgressRef.setSelected(this.tab === LeagueNorthRankTab.Progress);
        this.headerRank.active = this.tab === LeagueNorthRankTab.Rank;
        this.headerProgress.active = this.tab === LeagueNorthRankTab.Progress;
        this.presentHero();
    }

    private async loadTabFrames(): Promise<void> {
        if (this.tabFramesReady) return;
        const names = LEAGUE_NORTH_TAB_ART_NAMES;
        const frames = await Promise.all(names.map((name) => loadArt(name, LEAGUE_ART_ROOT)));
        if (!this.alive) return;
        this.tabFramesReady = true;
        const payload = { normal: frames[0] ?? null, selected: frames[1] ?? null };
        this.tabRankRef.setFrames(payload);
        this.tabProgressRef.setFrames(payload);
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const tab = this.tab;

        const snapshot = await this.repository.loadNorthRank(tab, this);
        if (!this.alive || revision !== this.revision || tab !== this.tab) return;

        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision || tab !== this.tab) return;

        if (snapshot.ok) {
            this.art = art;
            this.rows = snapshot.rows.slice();
            this.presentMyRank(snapshot.myRow);
        } else {
            FW.showTip(LEAGUE_TEXTS.tip.failed);
        }

        this.refreshList();
        this.presentHero();
    }

    private loadArtFrames(snapshot: ILeagueNorthRankSnapshot): Promise<ILeagueRewardArt> {
        const resIds = new Set<number>();
        for (const row of snapshot.rows) {
            for (const reward of row.rewards) resIds.add(reward.resId);
        }
        if (snapshot.myRow) {
            for (const reward of snapshot.myRow.rewards) resIds.add(reward.resId);
        }
        return loadLeagueRewardArt(resIds, snapshot.items, snapshot.resources);
    }

    private presentMyRank(myRow: ILeagueNorthRankRowView | null): void {
        this.myRow = myRow;
        this.presentHero();
    }

    private presentHero(): void {
        const visible = !!this.myRow;
        this.myBg.active = visible;
        this.heroItem.active = visible;
        if (!visible) return;
        const hero = this.heroItem.getComponent(LeagueNorthRankRow);
        hero.render(this.myRow, this.tab, this.art, false);
    }

    private refreshList(): void {
        this.rankList.refreshList(this.rows);
        this.rankList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueNorthRankRow);
        const view = this.rows[index];
        if (!view) {
            row.render(null, this.tab, this.art, true);
            return;
        }
        row.render(view, this.tab, this.art, true);
    }

    private myRow: ILeagueNorthRankRowView | null = null;

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
