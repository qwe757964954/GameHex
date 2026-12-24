import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RewardItemView } from '../common/RewardItemView';
import { LEAGUE_THEME_COLORS } from './LeagueTheme';
import type { ILeagueStoreRowView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueStoreRow')
export class LeagueStoreRow extends Component {
    @property({ type: Label, tooltip: 'Name：商品名（28px 左对齐）' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Count/Text：限购进度「剩余/上限」（22px 胶囊标签）' })
    countLabel: Label = null!;

    @property({ type: Node, tooltip: 'Reward：公共物品格 RewardItem.prefab 实例（RewardItemView：品质框可覆写、点击弹物品详情）' })
    rewardItem: Node = null!;

    @property({ type: Node, tooltip: 'BuyBtn：购买按钮' })
    buyButton: Node = null!;

    @property({ type: Label, tooltip: 'BuyBtn/LayoutRow/Label：单价数字（28px）' })
    costLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'BuyBtn/LayoutRow/PriceIcon：货币图标（按 priceType 换帧）' })
    priceIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'BuyBtn/RedDot：红点（ 恒隐藏 —— 老端那两行是注释掉的）' })
    redDot: Node = null!;

    onBuy: ((view: ILeagueStoreRowView) => void) | null = null;

    private current: ILeagueStoreRowView | null = null;
    private bound = false;
    private buttonSprite: Sprite | null = null;
    private rewardView: RewardItemView | null = null;

    protected onLoad(): void {
        this.buttonSprite = this.buyButton.getComponent(Sprite);
        this.rewardView = this.rewardItem.getComponent(RewardItemView);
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
        qualityFramePath: string | undefined,
        priceFrame: SpriteFrame | null,
    ): void {
        this.current = view;

        if (!view) {
            this.hide();
            return;
        }

        this.nameLabel.string = view.desc;
        this.countLabel.string = view.limitText;

        this.rewardItem.active = true;
        if (!this.rewardView) this.rewardView = this.rewardItem.getComponent(RewardItemView);
        if (this.rewardView) {
            const amount = Number.isFinite(view.rewardNumber) ? Math.trunc(view.rewardNumber) : 0;
            this.rewardView.render({
                resId: view.rewardResId,
                amount,
                amountText: amount > 0 ? `×${amount}` : '',
                framePath: qualityFramePath,
            });
        }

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