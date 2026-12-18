import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { _decorator, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { settleLeagueWrite } from './LeagueWriteFlow';
import { LeagueNorthRewardRow } from './LeagueNorthRewardRow';
import { LeagueNorthTab, LEAGUE_NORTH_TAB_ART_NAMES } from './LeagueNorthTab';
import {
    leagueRepository,
    type ILeagueNorthRewardSnapshot,
    type ILeagueRepository,
    type LeagueRequestResult,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import type { ILeagueNorthRewardRowView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { LeagueNorthRewardTab } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueNorthRewardPage')
export class LeagueNorthRewardPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueNorthReward';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Node, tooltip: 'TabLeague：「联盟奖励」页签（默认选中）' })
    tabLeague: Node = null;

    @property({ type: Node, tooltip: 'TabRole：「个人奖励」页签' })
    tabRole: Node = null;

    @property({ type: VirtualScrollView, tooltip: 'RewardList：奖励列表（虚拟列表）' })
    rewardList: VirtualScrollView = null!;

    private tab: LeagueNorthRewardTab = LeagueNorthRewardTab.League;

    private tabLeagueRef: LeagueNorthTab = null!;
    private tabRoleRef: LeagueNorthTab = null!;

    private snapshot: ILeagueNorthRewardSnapshot | null = null;

    private rows: ILeagueNorthRewardRowView[] = [];

    private art: ILeagueRewardArt | null = null;

    private tabFramesReady = false;

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        EventMgr.instance.on(LeagueRewardEvent.NorthReward.completed, this.onRewardCompleted, this);
        this.header.bindClose(() => this.onCloseClick());

        this.tabLeagueRef = this.tabLeague.getComponent(LeagueNorthTab);
        this.tabRoleRef = this.tabRole.getComponent(LeagueNorthTab);

        this.rewardList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.tabLeagueRef.onTabClick = () => this.onTabClick(LeagueNorthRewardTab.League);
        this.tabRoleRef.onTabClick = () => this.onTabClick(LeagueNorthRewardTab.Role);
        this.tabLeagueRef.setTitle(LEAGUE_TEXTS.north.tabRewardLeague);
        this.tabRoleRef.setTitle(LEAGUE_TEXTS.north.tabRewardRole);
        this.applyTabPage();
    }

    protected async onOpen(): Promise<void> {
        await this.loadTabFrames();
        if (!this.alive) return;
        this.applyTabPage();
        await this.reload();
    }

    protected onClose(): void {
        this.busy = false;
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.north.rewardTitle;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onTabClick(tab: LeagueNorthRewardTab): void {
        if (tab === this.tab) return;
        this.tab = tab;
        this.applyTabPage();
        this.presentRows();
    }

    private applyTabPage(): void {
        this.tabLeagueRef.setSelected(this.tab === LeagueNorthRewardTab.League);
        this.tabLeagueRef.setRedDot(!!this.snapshot?.leagueRedDot);
        this.tabRoleRef.setSelected(this.tab === LeagueNorthRewardTab.Role);
        this.tabRoleRef.setRedDot(!!this.snapshot?.roleRedDot);
    }

    private async loadTabFrames(): Promise<void> {
        if (this.tabFramesReady) return;
        const names = LEAGUE_NORTH_TAB_ART_NAMES;
        const frames = await Promise.all(names.map((name) => loadArt(name, LEAGUE_ART_ROOT)));
        if (!this.alive) return;
        this.tabFramesReady = true;
        const payload = { normal: frames[0] ?? null, selected: frames[1] ?? null };
        this.tabLeagueRef.setFrames(payload);
        this.tabRoleRef.setFrames(payload);
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repository.loadNorthReward();
        if (!this.alive || revision !== this.revision) return;

        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.art = art;
        this.applyTabPage();
        this.presentRows();
    }

    private loadArtFrames(snapshot: ILeagueNorthRewardSnapshot): Promise<ILeagueRewardArt> {
        const resIds = new Set<number>();
        for (const row of snapshot.leagueRows) if (row.reward) resIds.add(row.reward.resId);
        for (const row of snapshot.roleRows) if (row.reward) resIds.add(row.reward.resId);
        return loadLeagueRewardArt(resIds, snapshot.items, snapshot.resources);
    }

    private presentRows(): void {
        const snapshot = this.snapshot;
        this.rows = snapshot
            ? (this.tab === LeagueNorthRewardTab.League ? snapshot.leagueRows.slice() : snapshot.roleRows.slice())
            : [];
        this.rewardList.refreshList(this.rows);
        this.rewardList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueNorthRewardRow);
        const view = this.rows[index];
        row.onClaim = (target) => void this.onClaim(target);
        row.render(view ?? null, this.art);
    }

    private async onClaim(view: ILeagueNorthRewardRowView): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        EventMgr.instance.emit(LeagueRewardEvent.NorthReward.intent, { action: { kind: LeagueRewardAction.Task, resId: view.resId } } satisfies ILeagueRewardIntent);
    }

    private readonly onRewardCompleted = async (event: ILeagueRewardCompletion): Promise<void> => {
        try {
            await this.afterWrite(event.status);
        } finally {
            this.busy = false;
        }
    };

    private async afterWrite(result: LeagueRequestResult): Promise<void> {
        await settleLeagueWrite(result, this.alive, () => this.reload());
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
