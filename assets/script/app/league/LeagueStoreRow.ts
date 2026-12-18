import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { LEAGUE_THEME_COLORS } from './LeagueTheme';
import type { ILeagueStoreRowView } from './LeagueTable';
import { LeagueRewardSlot } from './LeagueRewardSlot';

const { ccclass, property } = _decorator;

@ccclass('LeagueStoreRow')
export class LeagueStoreRow extends Component {
    @property({ type: Label, tooltip: 'labName：商品名（26px 居中）' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'labCount：限购进度「剩余/上限」（18px 右对齐）' })
    countLabel: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods：奖励格（图标 + 数量）' })
    rewardSlot: LeagueRewardSlot = null!;

    @property({ type: Node, tooltip: 'btnBuy：购买按钮' })
    buyButton: Node = null!;

    @property({ type: Label, tooltip: 'btnBuy/title：单价数字（18px）' })
    costLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'btnBuy/priceIcon：货币图标（按 priceType 换帧）' })
    priceIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'btnBuy/com_rd：红点（ 恒隐藏 —— 老端那两行是注释掉的）' })
    redDot: Node = null!;

    onBuy: ((view: ILeagueStoreRowView) => void) | null = null;

    private current: ILeagueStoreRowView | null = null;
    private bound = false;
    private buttonSprite: Sprite | null = null;

    protected onLoad(): void {
        this.buttonSprite = this.buyButton.getComponent(Sprite);
        this.bind();
    }

    protected onDestroy(): void {
        if (this.buyButton.isValid) {
            const button = this.buyButton.getComponent(Button);
            button.node.off(Button.EventType.CLICK, this.onBuyClick, this);
        }
    }

    get goodsId(): number {
        return this.current?.id ?? 0;
    }

    render(
        view: ILeagueStoreRowView | null,
        qualityFrame: SpriteFrame | null,
        iconFrame: SpriteFrame | null,
        priceFrame: SpriteFrame | null,
    ): void {
        this.current = view;

        if (!view) {
            this.hide();
            return;
        }

        this.nameLabel.string = view.desc;
        this.countLabel.string = view.limitText;

        this.rewardSlot.node.active = true;
        this.rewardSlot.render(qualityFrame, iconFrame, view.rewardNumber, true);

        this.costLabel.string = String(view.cost);
        if (priceFrame) this.priceIcon.spriteFrame = priceFrame;

        if (this.buttonSprite) this.buttonSprite.color = view.canBuy ? LEAGUE_THEME_COLORS.normal : LEAGUE_THEME_COLORS.gray;

        this.redDot.active = false;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private bind(): void {
        if (this.bound) return;
        this.bound = true;
        const button = this.buyButton.getComponent(Button);
        button.node.on(Button.EventType.CLICK, this.onBuyClick, this);
    }

    private onBuyClick(): void {
        const view = this.current;
        if (!view) return;
        if (this.onBuy) this.onBuy(view);
    }
}
