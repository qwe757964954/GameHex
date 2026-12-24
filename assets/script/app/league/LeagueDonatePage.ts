import { _decorator, Button, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { RewardItemView } from '../common/RewardItemView';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { LeagueAdButton } from './LeagueAdButton';
import { LeagueDonateEvent, type ILeagueDonateViewState, LeagueDonateIntent } from './LeagueDonateEvents';
import type { ILeagueDonateSnapshot } from './LeagueRepository';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { hasLeagueDonateRedDot } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueDonatePage')
export class LeagueDonatePage extends PopupBase {
    static prefabPath = 'ui/League/LeagueDonate';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Node, tooltip: 'RewardContainer/CardAllianceCoin/SlotFrame：公共物品格 RewardItem 实例' })
    coinSlot: Node = null!;

    @property({ type: Label, tooltip: 'RewardContainer/CardAllianceCoin/LblName：labName「联盟金币*300」' })
    coinName: Label = null!;

    @property({ type: Node, tooltip: 'RewardContainer/CardAllianceContrib/SlotFrame：公共物品格 RewardItem 实例' })
    expSlot: Node = null!;

    @property({ type: Label, tooltip: 'RewardContainer/CardAllianceContrib/LblName：labName「联盟贡献*10」' })
    expName: Label = null!;

    @property({ type: Label, tooltip: 'RemainInfoBar/LblRemain：剩余捐献次数' })
    countLabel: Label = null!;

    @property({ type: LeagueAdButton, tooltip: 'BtnFreeAd：免费广告捐献' })
    freeButton: LeagueAdButton = null!;

    @property({ type: LeagueAdButton, tooltip: 'BtnDiamondDonate：钻石捐献' })
    buyButton: LeagueAdButton = null!;

    private busy = false;

    protected onInit(): void {
        this.header.bindClose(this.onCloseClick);

        this.bindClick(this.freeButton, this.emitFree);
        this.bindClick(this.buyButton, this.emitCoin);
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
    }

    protected onClose(): void {
        this.busy = false;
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
    }

    private present(snapshot: ILeagueDonateSnapshot): void {
        const coinView = this.coinSlot.getComponent(RewardItemView);
        if (coinView) coinView.render({ resId: snapshot.coinResId, amount: snapshot.config.donateGainCoin });
        const expView = this.expSlot.getComponent(RewardItemView);
        if (expView) expView.render({ resId: snapshot.expResId, amount: snapshot.config.donateGainExp });

        this.coinName.string = snapshot.coinNameText;
        this.expName.string = snapshot.expNameText;

        this.countLabel.string = snapshot.remainText;

        const advLimit = snapshot.adLimit ?? snapshot.config.donateAdvCount;
        const advRest = Math.max(0, advLimit - snapshot.todayDonateAdvTimes);
        this.freeButton.setLabel(
            fillLeagueText(LEAGUE_TEXTS.donate.freeCountTemplate, advRest, advLimit),
        );
        // 老端 hasDonateRD：广告捐献剩余次数 > 0 时按钮亮红点。
        this.freeButton.setRedDot(hasLeagueDonateRedDot(snapshot.todayDonateAdvTimes, advLimit));

        this.buyButton.setCost(snapshot.config.donateCost);
        this.buyButton.setRedDot(false);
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

    private readonly onCloseClick = (): void => {
        this.closeByButton();
    };

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
