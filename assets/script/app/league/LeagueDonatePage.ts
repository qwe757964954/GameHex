import { _decorator, Button, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { LeagueAdButton, LeagueAdButtonPage } from './LeagueAdButton';
import { LeagueDonateEvent, type ILeagueDonateViewState, LeagueDonateIntent } from './LeagueDonateEvents';
import type { ILeagueDonateSnapshot } from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { LEAGUE_COIN_RES_ID } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueDonatePage')
export class LeagueDonatePage extends PopupBase {
    static prefabPath = 'ui/League/LeagueDonate';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'ItemCoin/Reward：铜币奖励格' })
    coinSlot: LeagueRewardSlot = null!;

    @property({ type: Label, tooltip: 'ItemCoin/Name：labName「联盟金币*300」' })
    coinName: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'ItemExp/Reward：贡献奖励格' })
    expSlot: LeagueRewardSlot = null!;

    @property({ type: Label, tooltip: 'ItemExp/Name：labName「联盟贡献*10」' })
    expName: Label = null!;

    @property({ type: Label, tooltip: 'LabCount：剩余捐献次数' })
    countLabel: Label = null!;

    @property({ type: LeagueAdButton, tooltip: 'BtnFree：免费捐献（广告未接入 ⇒ 只提示）' })
    freeButton: LeagueAdButton = null!;

    @property({ type: LeagueAdButton, tooltip: 'BtnBuy：金币捐献' })
    buyButton: LeagueAdButton = null!;

    private art: ILeagueRewardArt | null = null;
    private artSnapshot: ILeagueDonateSnapshot | null = null;
    private artRequestSnapshot: ILeagueDonateSnapshot | null = null;

    private busy = false;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        this.bindClick(this.freeButton, () => this.emitFree());
        this.bindClick(this.buyButton, () => this.emitCoin());
    }

    protected async onOpen(): Promise<void> {
        this.art = null;
        this.artSnapshot = null;
        this.artRequestSnapshot = null;
        this.busy = false;
    }

    protected onClose(): void {
        this.busy = false;
        this.artRequestSnapshot = null;
    }

    onDestroy(): void {
        super.onDestroy();
    }

    private emitFree(): void {
        if (this.busy) return;
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: LeagueDonateIntent.Free });
    }

    private emitCoin(): void {
        if (this.busy) return;
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: LeagueDonateIntent.Coin });
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.donate.title;
    }

    render(state: ILeagueDonateViewState): void {
        this.busy = state.busy;
        const snapshot = state.snapshot;
        if (!snapshot) return;
        this.present(snapshot);
        void this.applyArt(snapshot);
    }

    private present(snapshot: ILeagueDonateSnapshot): void {
        this.coinName.string = snapshot.coinNameText;
        this.expName.string = snapshot.expNameText;

        this.countLabel.string = snapshot.remainText;

        this.freeButton.setPage(LeagueAdButtonPage.Free);
        const advRest = Math.max(0, snapshot.config.donateAdvCount - snapshot.todayDonateAdvTimes);
        this.freeButton.setFreeLabel(
            fillLeagueText(LEAGUE_TEXTS.donate.freeCountTemplate, advRest, snapshot.config.donateAdvCount),
        );
        this.freeButton.setRedDot(false);

        this.buyButton.setPage(LeagueAdButtonPage.Coin);
        this.buyButton.setCost(snapshot.config.donateCost);
        this.buyButton.setRedDot(false);
    }

    private async applyArt(snapshot: ILeagueDonateSnapshot): Promise<void> {
        if (this.artSnapshot === snapshot && this.art) {
            this.paintArt(snapshot, this.art);
            return;
        }
        if (this.artRequestSnapshot === snapshot) return;
        this.artRequestSnapshot = snapshot;
        const art = await loadLeagueRewardArt(
            [snapshot.coinResId, snapshot.expResId, LEAGUE_COIN_RES_ID],
            snapshot.items,
            snapshot.resources,
        );
        if (!this.alive || this.artRequestSnapshot !== snapshot) return;
        this.art = art;
        this.artSnapshot = snapshot;
        this.paintArt(snapshot, art);
    }

    private paintArt(snapshot: ILeagueDonateSnapshot, art: ILeagueRewardArt): void {
        const coinFrames = art.framesOf(snapshot.coinResId);
        this.coinSlot.render(coinFrames.frame, coinFrames.icon, snapshot.config.donateGainCoin, true);
        const expFrames = art.framesOf(snapshot.expResId);
        this.expSlot.render(expFrames.frame, expFrames.icon, snapshot.config.donateGainExp, true);
        this.buyButton.setCostIcon(art.iconFrameOf(LEAGUE_COIN_RES_ID));
    }

    private bindClick(button: LeagueAdButton | null, handler: () => void): void {
        if (!button) {
            console.warn('[LeagueDonate] 广告按钮缺失，点击不会生效');
            return;
        }
        const node = button.node;
        const comp = node.getComponent(Button);
        if (!comp) {
            console.warn('[LeagueDonate] 广告按钮缺少 cc.Button，点击不会生效');
            return;
        }
        comp.node.on(Button.EventType.CLICK, handler, this);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
