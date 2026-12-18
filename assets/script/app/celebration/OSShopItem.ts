import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import { osShopVisibility } from './CelebrationViewState';
import { OS_THEME_COLORS } from './CelebrationTheme';
import { OSRewardSlot } from './OSRewardSlot';
import { buyCountOf, purchaseStateOf, shopLimitTextOf, shopPricingOf, shopSaleTextOf, type ICelebrationShopRow, type ICelebrationSnapshot } from './CelebrationRepository';
import type { CelebrationFrames } from './CelebrationFrames';

const { ccclass, property } = _decorator;

export { osShopVisibility } from './CelebrationViewState';
export type { IOsShopVisibility } from './CelebrationViewState';

@ccclass('OSShopItem')
export class OSShopItem extends Component {
    @property({ type: OSRewardSlot, tooltip: 'Goods：奖励格（吃 rewards[0]，FGUI com_goods）' })
    goods: OSRewardSlot = null!;

    @property({ type: Label, tooltip: 'NameText：商品名（FGUI lab_name）' })
    nameText: Label = null!;

    @property({ type: Label, tooltip: 'OldPriceText：原价（FGUI lab_old_price，常显）' })
    oldPriceText: Label = null!;

    @property({ type: Label, tooltip: 'PriceText：现价（FGUI lab_price，只在可购买时显示）' })
    priceText: Label = null!;

    @property({ type: Node, tooltip: 'RmbSign2：原价的 ￥（FGUI n32，常显）' })
    rmbSignOld: Node = null!;

    @property({ type: Node, tooltip: 'RmbSign3：rmb 分支现价的 ￥（FGUI n44）' })
    rmbSignNow: Node = null!;

    @property({ type: Node, tooltip: 'RmbSign1：FGUI n39，与 RmbSign2 重叠的残留件，恒隐藏（见文件头）' })
    rmbSignRedundant: Node = null!;

    @property({ type: Sprite, tooltip: 'CostIcon2：cost 分支的货币图标（FGUI icon_cost，需宿主预加载）' })
    costIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'SoldOutText：已售罄（FGUI n41）' })
    soldOutText: Node = null!;

    @property({ type: Label, tooltip: 'LimitText：限购 限购{n}/{m}（FGUI lab_limit_buy）' })
    limitText: Label = null!;

    @property({ type: Label, tooltip: 'SaleText：折扣 5折（FGUI lab_sale）' })
    saleText: Label = null!;

    @property({ type: Node, tooltip: 'BuyBtn：购买按钮（FGUI btn_buy，售罄时置灰但仍可点）' })
    buyBtn: Node = null!;

    @property({ type: Node, tooltip: 'BuyBtn/Plate：按钮底图（置灰对象）' })
    buyPlate: Node = null!;

    @property({ type: Label, tooltip: 'BuyBtn/Title：按钮文案（置灰对象）' })
    buyTitle: Label = null!;

    onBuy: () => void = null!;

    private _buyPlate: Sprite = null!;

    protected onLoad(): void {
        this.buyBtn.on(Button.EventType.CLICK, this._emitBuy, this);
        this._buyPlate = this.buyPlate.getComponent(Sprite);
    }

    private _emitBuy(): void {
        this.onBuy();
    }

    render(snapshot: ICelebrationSnapshot, row: ICelebrationShopRow, frames: CelebrationFrames): void {
        const first = row.rewards.length > 0 ? row.rewards[0] : null;
        if (!first) {
            this.goods.hide();
        } else {
            this.goods.render(
                frames.iconOf(snapshot, first.resId),
                frames.qualityOf(snapshot, first.resId),
                first.number,
            );
        }

        this.nameText.string = row.name;
        this.saleText.string = shopSaleTextOf(row);
        this.limitText.string = shopLimitTextOf(snapshot, row);

        const pricing = shopPricingOf(snapshot, row);
        this.oldPriceText.string = pricing.oldPriceText;
        this.priceText.string = pricing.priceText;

        const purchaseState = purchaseStateOf(buyCountOf(snapshot.server, row.subId), row.limit);
        const vis = osShopVisibility(pricing.branch, purchaseState);
        this.priceText.node.active = vis.priceVisible;
        this.rmbSignNow.active = vis.rmbSignVisible;
        this.soldOutText.active = vis.soldOutVisible;
        this.oldPriceText.node.active = true;
        this.rmbSignOld.active = true;
        this.rmbSignRedundant.active = false;

        const frame = vis.costIconVisible ? frames.iconOf(snapshot, pricing.costIconResId) : null;
        this.costIcon.spriteFrame = frame;
        this.costIcon.node.active = !!frame;

        const tint = vis.buyGrayed ? OS_THEME_COLORS.tintGray : OS_THEME_COLORS.tintNormal;
        this._buyPlate.color = tint;
        this.buyTitle.color = tint;
    }
}
