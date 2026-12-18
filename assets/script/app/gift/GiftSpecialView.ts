import { _decorator, Component, Node, SpriteFrame } from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { GiftShopRow, type IGiftShopRowView } from './GiftShopRow';
import { GiftSubTab } from './GiftSubTab';
import type { IGiftSubTab } from './GiftTable';

const { ccclass, property } = _decorator;

export interface IGiftSubTabFrames {
    readonly off: SpriteFrame | null;
    readonly on: SpriteFrame | null;
    readonly titles: ReadonlyMap<string, SpriteFrame>;
}

export interface IGiftSpecialPresentData {
    readonly subtabs: readonly IGiftSubTab[];
    readonly selectedType: number;
    readonly subTabFrames: IGiftSubTabFrames;
    readonly rows: readonly IGiftShopRowView[];
}

@ccclass('GiftSpecialView')
export class GiftSpecialView extends Component {
    @property({ type: Node, tooltip: 'SubTabBar：子页签栏（挂 3 个 GiftSubTab）' })
    subTabBar: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：商品行列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    onSelectType: ((type: number) => void) | null = null;

    onBuy: ((id: number) => void) | null = null;

    private rowViews: IGiftShopRowView[] = [];

    private tabTypes: readonly number[] = [];

    protected onLoad(): void {
        const tabs = this.tabs;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].bind(index, (clicked) => this.emitSelect(clicked));
        }
        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    present(data: IGiftSpecialPresentData): void {
        this.presentSubTabs(data);
        this.presentRows(data.rows);
    }

    private presentSubTabs(data: IGiftSpecialPresentData): void {
        const tabs = this.tabs;
        this.tabTypes = data.subtabs.map((tab) => tab.type);
        for (let index = 0; index < tabs.length; index++) {
            const tab = data.subtabs[index];
            if (!tab) {
                tabs[index].node.active = false;
                continue;
            }
            tabs[index].node.active = true;
            tabs[index].render(tab.type === data.selectedType, data.subTabFrames.off, data.subTabFrames.on);
            tabs[index].renderTitle(data.subTabFrames.titles.get(tab.artKey) ?? null);
        }
    }

    private emitSelect(index: number): void {
        const type = this.tabTypes[index];
        if (type === undefined) return;
        this.onSelectType?.(type);
    }

    private get tabs(): GiftSubTab[] {
        return this.subTabBar.getComponentsInChildren(GiftSubTab)
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private presentRows(rows: readonly IGiftShopRowView[]): void {
        this.rowViews = Array.from(rows);
        this.rowList.refreshList(this.rowViews);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const view = node.getComponent(GiftShopRow);
        view.onAction = () => {
            const current = this.rowViews[index];
            if (current) this.onBuy?.(current.id);
        };

        const row = this.rowViews[index];
        if (!row) {
            view.hide();
            return;
        }
        node.active = true;
        view.render(row);
    }
}
