import { _decorator, Button, Color, Component, Label, Node, Sprite, UITransform } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { storeCostRowX } from './StoreCostTable';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import { STORE_GIFT_ROW, storeGoodsCardArt, type IStoreGoodsRow } from './StoreShopTable';
import { STORE_THEME_COLORS } from './StoreTheme';

const { ccclass, property } = _decorator;

@ccclass('StoreGoodsCard')
export class StoreGoodsCard extends Component {
    @property({ type: Label, tooltip: 'Name：物品名' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Bg：品质卡底' })
    cardBg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：物品图标' })
    itemIcon: Sprite = null!;

    @property({ type: UITransform, tooltip: 'Icon 的 UITransform（等比缩放尺寸盒）' })
    itemIconSize: UITransform = null!;

    @property({ type: Label, tooltip: 'Count：单次件数' })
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

    @property({ type: Node, tooltip: 'SaleTag：折扣角标' })
    saleTag: Node = null!;

    @property({ type: Label, tooltip: 'SaleTag/SaleText：折扣文案' })
    saleText: Label = null!;

    @property({ type: Node, tooltip: 'Price/SoldOut：已售罄' })
    soldOut: Node = null!;

    private page: StoreSectionPage = null!;
    private index = 0;
    private rowId = 0;
    private label = '';
    private itemIconBox: { readonly width: number; readonly height: number } | null = null;

    onLoad(): void {
        this.cardButton.on(Button.EventType.CLICK, this.onBuy, this);
        this.priceButton.on(Button.EventType.CLICK, this.onBuy, this);
        if (this.itemIconSize) this.itemIconBox = { width: this.itemIconSize.width, height: this.itemIconSize.height };
    }

    attachPage(page: StoreSectionPage): void {
        this.page = page;
    }

    render(row: IStoreGoodsRow, index: number): void {
        this.index = index;
        this.rowId = row.id;
        this.label = row.name;

        const soldOut = row.limit > 0 && row.bought >= row.limit;
        const sale = row.sale ?? '';

        this.nameLabel.string = row.name;
        this.itemCount.string = `x${row.number}`;
        this.remainLabel.string = `限购${Math.max(0, row.limit - row.bought)}/${row.limit}`;
        this.remainLabel.color = this.limitColor(row.quality);
        this.remainLabel.node.active = !soldOut;
        this.saleText.string = sale;
        this.saleTag.active = !soldOut && sale.length > 0;
        this.soldOut.active = soldOut;
        this.priceIcon.node.active = !soldOut;
        this.priceValue.node.active = !soldOut;
        this.priceValue.string = row.price;
        this.cardBg.grayscale = soldOut;
        this.itemIcon.grayscale = soldOut;
        applyStoreIcon(this.cardBg, storeGoodsCardArt(row.quality), this);
        if (this.itemIconBox) applyStoreIcon(this.itemIcon, row.iconPath, this, this.itemIconBox);
        else applyStoreIcon(this.itemIcon, row.iconPath, this);
        applyStoreIcon(this.priceIcon, STORE_GIFT_ROW.priceIcon, this);
        if (!soldOut) this.centerPriceRow();
    }

    private limitColor(quality: number): Color {
        const q = Math.min(Math.max(Math.round(quality) || 1, 1), 4);
        if (q === 1) return STORE_THEME_COLORS.limitGreen;
        if (q === 4) return STORE_THEME_COLORS.limitPurple;
        return STORE_THEME_COLORS.limitBlue;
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