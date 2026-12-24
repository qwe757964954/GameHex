import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { _decorator, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { leagueStoreSlotFramePath } from './LeagueArt';
import {
    leagueRepository,
    type ILeagueRepository,
    type ILeagueStoreSnapshot,
    type LeagueRequestResult,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import { settleLeagueWrite } from './LeagueWriteFlow';
import { LeagueStoreRow } from './LeagueStoreRow';
import { type ILeagueStoreRowView, formatLeagueBalance } from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';

const { ccclass, property } = _decorator;

@ccclass('LeagueStorePage')
export class LeagueStorePage extends PopupBase {
    static prefabPath = 'ui/League/LeagueStore';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'StoreListView：商品列表（虚拟列表 + Mask）' })
    storeList: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'SilverPill/SilverValue：联盟银币余额' })
    silverLabel: Label = null!;

    @property({ type: Label, tooltip: 'GoldPill/GoldValue：联盟金币余额' })
    goldLabel: Label = null!;

    private rows: ILeagueStoreRowView[] = [];

    private art: ILeagueRewardArt | null = null;

    private snapshot: ILeagueStoreSnapshot | null = null;

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        EventMgr.instance.on(LeagueRewardEvent.Store.completed, this.onRewardCompleted, this);
        this.header.bindClose(() => this.onCloseClick());

        this.storeList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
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
        return LEAGUE_TEXTS.store.title;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repository.loadStore();
        if (!this.alive || revision !== this.revision) return;

        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.rows = snapshot.rows.slice();
        this.art = art;
        this.present();
    }

    private async loadArtFrames(snapshot: ILeagueStoreSnapshot): Promise<ILeagueRewardArt> {
        const priceTypes = new Set<number>();
        for (const row of snapshot.rows) priceTypes.add(row.priceType);
        return loadLeagueRewardArt(priceTypes, snapshot.items, snapshot.resources);
    }

    private present(): void {
        const snapshot = this.snapshot;
        this.silverLabel.string = formatLeagueBalance(snapshot?.silverBalance ?? 0);
        this.goldLabel.string = formatLeagueBalance(snapshot?.goldBalance ?? 0);
        this.storeList.refreshList(this.rows);
        this.storeList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueStoreRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        const art = this.art;
        const info = this.snapshot?.items.get(view.rewardResId) ?? this.snapshot?.resources.get(view.rewardResId) ?? null;
        const framePath = info ? leagueStoreSlotFramePath(info.quality) : undefined;
        row.render(view, framePath, art ? art.iconFrameOf(view.priceType) : null);
        row.onBuy = (current) => void this.buy(current);
    }

    private async buy(view: ILeagueStoreRowView): Promise<void> {
        if (view.soldOut) {
            FW.showTip(LEAGUE_TEXTS.store.soldOut);
            return;
        }
        if (!view.enough) {
            FW.showTip(this.notEnoughTip(view.priceType));
            return;
        }
        if (!this.beginWrite()) return;
        EventMgr.instance.emit(LeagueRewardEvent.Store.intent, { action: { kind: LeagueRewardAction.Store, id: view.id } } satisfies ILeagueRewardIntent);
    }

    private notEnoughTip(priceType: number): string {
        const info = this.snapshot?.resources.get(priceType);
        return fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, info?.name ?? '');
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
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

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
