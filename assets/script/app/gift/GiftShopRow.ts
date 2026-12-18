import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { GiftRewardSlot } from './GiftRewardSlot';

const { ccclass, property } = _decorator;

export interface IGiftRewardView {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export interface IGiftShopRowView {
    readonly id: number;
    readonly title: string;
    readonly limitText: string;
    readonly discountText: string;
    readonly soldOut: boolean;
    readonly buyText: string;
    readonly showIcon: boolean;
    readonly currencyFrame: SpriteFrame | null;
    readonly rewards: readonly IGiftRewardView[];
}

@ccclass('GiftShopRow')
export class GiftShopRow extends Component {
    @property({ type: Label, tooltip: 'Title：商品名（`giftShop.desc`）' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'Limit：限购文案（`限购 0/1`）；空串时整块隐藏' })
    limitLabel: Label = null!;

    @property({ type: Node, tooltip: 'RewardBar：奖励格容器（挂 4 个 GiftRewardSlot）' })
    rewardBar: Node = null!;

    @property({ type: Node, tooltip: 'ActionBtn：购买按钮（挂 cc.Button）' })
    actionButton: Node = null!;

    @property({ type: Label, tooltip: 'ActionBtn/Label：按钮文案；无图标时居中' })
    actionLabel: Label = null!;

    @property({ group: '购买按钮', tooltip: '带货币图时 Label 的 x 偏移（让开左侧 34px 的图标）' })
    actionLabelIconX = 16;

    @property({ type: Sprite, tooltip: 'ActionBtn/Icon：按钮左侧货币图标（`免费` 时隐藏）' })
    actionIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'DiscountTag：折扣角标（售罄时隐藏）' })
    discountTag: Node = null!;

    @property({ type: Label, tooltip: 'DiscountTag/Label：折扣文案（`5折`）' })
    discountLabel: Label = null!;

    @property({ type: Node, tooltip: 'SoldOutIcon：已售罄标（售罄时按钮整块让位给它）' })
    soldOutIcon: Node = null!;

    onAction: (() => void) | null = null;

    private slots: GiftRewardSlot[] = [];

    protected onLoad(): void {
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
        this.slots = this.rewardBar.getComponentsInChildren(GiftRewardSlot)
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private emitAction(): void {
        this.onAction?.();
    }

    render(view: IGiftShopRowView): void {
        this.titleLabel.string = view.title;

        this.limitLabel.string = view.limitText;
        this.limitLabel.node.active = view.limitText.length > 0;

        this.discountLabel.string = view.discountText;
        this.discountTag.active = view.discountText.length > 0 && !view.soldOut;

        this.soldOutIcon.active = view.soldOut;
        this.actionButton.active = !view.soldOut;

        this.actionLabel.string = view.buyText;
        this.actionLabel.node.setPosition(view.showIcon ? this.actionLabelIconX : 0, 0);
        this.actionIcon.spriteFrame = view.currencyFrame;
        this.actionIcon.node.active = view.showIcon && view.currencyFrame != null;

        for (let index = 0; index < this.slots.length; index++) {
            const reward = view.rewards[index];
            if (!reward) {
                this.slots[index].hide();
                continue;
            }
            this.slots[index].node.active = true;
            this.slots[index].render(reward.qualityFrame, reward.iconFrame);
        }
    }

    hide(): void {
        this.node.active = false;
    }
}
