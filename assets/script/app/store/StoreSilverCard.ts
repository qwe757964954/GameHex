import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreSilverRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

@ccclass('StoreSilverCard')
export class StoreSilverCard extends Component {
    @property({ type: Label, tooltip: 'Name：银币数量文案' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Icon：铜钱图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'SaleText：折扣文案（只有打折的卡有这个节点）' })
    saleText: Label | null = null;

    @property({ type: Label, tooltip: 'Price/Label：价格文案' })
    priceLabel: Label = null!;

    @property({ type: Node, tooltip: '卡根：整卡按钮' })
    cardButton: Node = null!;

    @property({ type: Node, tooltip: 'Price：价格条按钮' })
    priceButton: Node = null!;

    private page: StoreSectionPage = null!;
    private index = 0;
    private rowId = 0;
    private label = '';

    onLoad(): void {
        this.cardButton.on(Button.EventType.CLICK, this.onBuy, this);
        this.priceButton.on(Button.EventType.CLICK, this.onBuy, this);
    }

    attachPage(page: StoreSectionPage): void {
        this.page = page;
    }

    render(row: IStoreSilverRow, index: number): void {
        this.index = index;
        this.rowId = row.id;
        this.label = row.name;

        this.nameLabel.string = row.name.replace(/^银币[x×]/i, '');
        this.priceLabel.string = row.price;
        if (row.sale && this.saleText) this.saleText.string = row.sale;
        applyStoreIcon(this.icon, row.iconPath, this);
    }

    private onBuy(): void {
        const context: IStoreActionContext = { section: 'silver', index: this.index, rowId: this.rowId, label: this.label };
        this.page.intent(StoreActionKind.BuyCoin, context);
    }
}
