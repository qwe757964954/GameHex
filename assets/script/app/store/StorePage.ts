import { _decorator, Button, Component, Label, Layout, Node, ScrollView } from 'cc';

import { STORE_THEME_COLORS } from './StoreTheme';

const { ccclass, property } = _decorator;

export enum StoreTab {
    Offers = 0,
    Gold = 1,
    Goods = 2,
}

@ccclass('StorePage')
export class StorePage extends Component {
    static prefabPath = 'ui/Store/Store';

    @property(ScrollView)
    scroll: ScrollView = null!;

    @property(Layout)
    sections: Layout = null!;

    @property(Node)
    offers: Node = null!;

    @property(Node)
    gold: Node = null!;

    @property(Node)
    goods: Node = null!;

    @property(Node)
    offersTab: Node = null!;

    @property(Node)
    goldTab: Node = null!;

    @property(Node)
    goodsTab: Node = null!;

    @property(Node)
    offersSelected: Node = null!;

    @property(Node)
    goldSelected: Node = null!;

    @property(Node)
    goodsSelected: Node = null!;

    @property(Label)
    offersLabel: Label = null!;

    @property(Label)
    goldLabel: Label = null!;

    @property(Label)
    goodsLabel: Label = null!;

    onLoad(): void {
        this.offersTab.on(Button.EventType.CLICK, this.showOffers, this);
        this.goldTab.on(Button.EventType.CLICK, this.showGold, this);
        this.goodsTab.on(Button.EventType.CLICK, this.showGoods, this);
        this.syncTabStyle(this.currentTab());
    }

    private currentTab(): StoreTab {
        if (this.gold.active) return StoreTab.Gold;
        if (this.goods.active) return StoreTab.Goods;
        return StoreTab.Offers;
    }

    private showOffers(): void {
        this.select(StoreTab.Offers);
    }

    private showGold(): void {
        this.select(StoreTab.Gold);
    }

    private showGoods(): void {
        this.select(StoreTab.Goods);
    }

    private select(tab: StoreTab): void {
        if (this.currentTab() === tab && this.groupOf(tab).active) return;

        this.scroll.stopAutoScroll();
        this.offers.active = tab === StoreTab.Offers;
        this.gold.active = tab === StoreTab.Gold;
        this.goods.active = tab === StoreTab.Goods;
        this.syncTabStyle(tab);
        this.sections.updateLayout(true);
        this.scroll.scrollToTop();
    }

    private groupOf(tab: StoreTab): Node {
        if (tab === StoreTab.Gold) return this.gold;
        if (tab === StoreTab.Goods) return this.goods;
        return this.offers;
    }

    private syncTabStyle(active: StoreTab): void {
        this.offersSelected.active = active === StoreTab.Offers;
        this.goldSelected.active = active === StoreTab.Gold;
        this.goodsSelected.active = active === StoreTab.Goods;
        this.applyTabLabel(this.offersLabel, active === StoreTab.Offers);
        this.applyTabLabel(this.goldLabel, active === StoreTab.Gold);
        this.applyTabLabel(this.goodsLabel, active === StoreTab.Goods);
    }

    private applyTabLabel(label: Label, selected: boolean): void {
        label.color = selected ? STORE_THEME_COLORS.tabSelectedLabel : STORE_THEME_COLORS.tabIdleLabel;
    }
}