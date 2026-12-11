import { _decorator, Button, Component, Label, Layout, Node, ScrollView } from 'cc';

import { STORE_THEME_COLORS } from './StoreTheme';

const { ccclass, property } = _decorator;

/** 页签只切换展示分组，商品意图仍由各分段派发。 */
@ccclass('StorePage')
export class StorePage extends Component {
    /** 目录名大小写必须和磁盘一致；真机热更包对路径大小写敏感。 */
    static prefabPath = 'ui/Store/Store';

    @property(ScrollView)
    scroll: ScrollView = null!;

    @property(Layout)
    sections: Layout = null!;

    @property(Node)
    offers: Node = null!;

    @property(Node)
    basics: Node = null!;

    @property(Node)
    offersTab: Node = null!;

    @property(Node)
    basicsTab: Node = null!;

    @property(Node)
    offersSelected: Node = null!;

    @property(Node)
    basicsSelected: Node = null!;

    @property(Label)
    offersLabel: Label = null!;

    @property(Label)
    basicsLabel: Label = null!;

    onLoad(): void {
        this.offersTab.on(Button.EventType.CLICK, this.showOffers, this);
        this.basicsTab.on(Button.EventType.CLICK, this.showBasics, this);
        this.syncTabStyle(this.offers.active);
    }

    private showOffers(): void {
        this.select(true);
    }

    private showBasics(): void {
        this.select(false);
    }

    private select(showOffers: boolean): void {
        if (this.offers.active === showOffers) return;

        this.scroll.stopAutoScroll();
        this.offers.active = showOffers;
        this.basics.active = !showOffers;
        this.syncTabStyle(showOffers);
        this.sections.updateLayout(true);
        this.scroll.scrollToTop();
    }

    private syncTabStyle(showOffers: boolean): void {
        this.offersSelected.active = showOffers;
        this.basicsSelected.active = !showOffers;
        this.applyTabLabel(this.offersLabel, showOffers);
        this.applyTabLabel(this.basicsLabel, !showOffers);
    }

    private applyTabLabel(label: Label, selected: boolean): void {
        label.color = selected ? STORE_THEME_COLORS.tabSelectedLabel : STORE_THEME_COLORS.tabIdleLabel;
        label.enableOutline = !selected;
    }
}
