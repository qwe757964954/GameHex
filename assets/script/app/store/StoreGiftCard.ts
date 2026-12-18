import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreGiftRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

@ccclass('StoreGiftCard')
export class StoreGiftCard extends Component {
    @property({ type: Label, tooltip: 'RebateText：返利比例' })
    rebateText: Label = null!;

    @property({ type: Label, tooltip: 'BuyCount：限购文案' })
    buyCount: Label = null!;

    @property({ type: Node, tooltip: 'BuyBtn：购买按钮' })
    buyButton: Node = null!;

    @property({ type: Sprite, tooltip: 'BuyBtn/Icon：金额前的货币图标' })
    buyButtonIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'BuyBtn/Label：金额' })
    buyButtonLabel: Label = null!;

    @property({ type: Node, tooltip: 'ChestBtn：免费宝箱按钮' })
    chestButton: Node = null!;

    @property({ type: [Sprite], tooltip: 'Reward/R0..Rn/Icon：奖励图标（按 R 序）' })
    rewardIcons: Sprite[] = [];

    @property({ type: [Sprite], tooltip: 'Reward/R0..Rn/Frame：品质框（按 R 序）' })
    rewardFrames: Sprite[] = [];

    @property([Label])
    rewardCounts: Label[] = [];

    @property({ type: Node, tooltip: 'ArrowLeft：上一档礼包' })
    prevButton: Node = null!;

    @property({ type: Node, tooltip: 'ArrowRight：下一档礼包' })
    nextButton: Node = null!;

    private page: StoreSectionPage = null!;
    private rowId = 0;
    private label = '';

    onLoad(): void {
        this.buyButton.on(Button.EventType.CLICK, this.onBuy, this);
        this.chestButton.on(Button.EventType.CLICK, this.onClaim, this);
        this.prevButton.on(Button.EventType.CLICK, this.onPrev, this);
        this.nextButton.on(Button.EventType.CLICK, this.onNext, this);
    }

    attachPage(page: StoreSectionPage): void {
        this.page = page;
    }

    render(row: IStoreGiftRow): void {
        this.rowId = row.id;
        this.label = row.title;

        this.rebateText.string = row.rebate;
        this.buyCount.string = row.buyCount;
        this.buyButtonLabel.string = row.price;
        applyStoreIcon(this.buyButtonIcon, row.priceIcon, this);
        row.rewards.forEach((reward, slot) => {
            applyStoreIcon(this.rewardIcons[slot], reward.iconPath, this);
            this.rewardCounts[slot].string = `×${reward.count}`;
        });
    }

    private onBuy(): void {
        this.intent(StoreActionKind.BuyGift);
    }

    private onClaim(): void {
        this.intent(StoreActionKind.ClaimGift);
    }

    private onPrev(): void {
        this.intent(StoreActionKind.Page, -1);
    }

    private onNext(): void {
        this.intent(StoreActionKind.Page, 1);
    }

    private intent(kind: StoreActionKind, amount?: number): void {
        const context: IStoreActionContext = { section: 'gift', rowId: this.rowId, amount, label: this.label };
        this.page.intent(kind, context);
    }
}
