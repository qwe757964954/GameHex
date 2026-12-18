import { _decorator, Button, Component, Label, Node, Sprite, UITransform } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { storeCostRowX } from './StoreCostTable';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import { STORE_GIFT_ROW, storeQualityFrame, type IStoreGoodsRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

@ccclass('StoreGoodsCard')
export class StoreGoodsCard extends Component {
    @property({ type: Label, tooltip: 'Name：物品名' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'ItemBox/Icon：物品图标' })
    itemIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'ItemBox/Frame：品质框' })
    itemFrame: Sprite = null!;

    @property({ type: Label, tooltip: 'ItemBox/Count：单次件数' })
    itemCount: Label = null!;

    @property({ type: Label, tooltip: 'Remain：限购次数' })
    remainLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Price/Icon：价格货币图标' })
    priceIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Price/Value：价格数字' })
    priceValue: Label = null!;

    @property({ type: UITransform, tooltip: 'Price/Icon 的 UITransform（居中要读宽度）' })
    priceIconSize: UITransform = null!;

    @property({ type: UITransform, tooltip: 'Price/Value 的 UITransform（居中要读宽度）' })
    priceValueSize: UITransform = null!;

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

    render(row: IStoreGoodsRow, index: number): void {
        this.index = index;
        this.rowId = row.id;
        this.label = row.name;

        this.nameLabel.string = row.name;
        this.itemCount.string = `×${row.number}`;
        this.remainLabel.string = `限购${row.limit - row.bought}/${row.limit}次`;
        this.priceValue.string = row.price;
        applyStoreIcon(this.itemIcon, row.iconPath, this);
        if (this.itemFrame.node.active) {
            applyStoreIcon(this.itemFrame, storeQualityFrame(row.quality), this);
        }
        applyStoreIcon(this.priceIcon, STORE_GIFT_ROW.priceIcon, this);
        this.centerPriceRow();
    }

    private centerPriceRow(): void {
        this.priceValue.updateRenderData(true);
        const x = storeCostRowX(
            this.priceIconSize.width,
            this.priceValueSize.width,
            this.priceIconSize.anchorX,
            this.priceValueSize.anchorX,
        );
        if (!x) return;
        this.priceIcon.node.setPosition(x.iconX, this.priceIcon.node.position.y, this.priceIcon.node.position.z);
        this.priceValue.node.setPosition(x.textX, this.priceValue.node.position.y, this.priceValue.node.position.z);
    }

    private onBuy(): void {
        const context: IStoreActionContext = { section: 'goods', index: this.index, rowId: this.rowId, label: this.label };
        this.page.intent(StoreActionKind.BuyGoods, context);
    }
}
