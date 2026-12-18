import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreGoldRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

@ccclass('StoreGoldCard')
export class StoreGoldCard extends Component {
    @property({ type: Label, tooltip: 'Name：档位名（prefab 里默认隐藏）' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Icon：元宝主图标' })
    icon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Extra/Icon：首充额外送的小图标' })
    extraIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Extra/Count：首充额外送数量' })
    extraCount: Label = null!;

    @property({ type: Label, tooltip: 'Price/Label：人民币金额' })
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
        this.cardButton.on(Button.EventType.CLICK, this.onPay, this);
        this.priceButton.on(Button.EventType.CLICK, this.onPay, this);
    }

    attachPage(page: StoreSectionPage): void {
        this.page = page;
    }

    render(row: IStoreGoldRow, index: number): void {
        this.index = index;
        this.rowId = row.id;
        this.label = row.name;

        this.nameLabel.string = row.name;
        this.extraCount.string = `x${row.coin}`;
        this.priceLabel.string = `${row.rmb}元`;
        applyStoreIcon(this.icon, row.iconPath, this);
        applyStoreIcon(this.extraIcon, row.extraIcon, this);
    }

    private onPay(): void {
        const context: IStoreActionContext = { section: 'gold', index: this.index, rowId: this.rowId, label: this.label };
        this.page.intent(StoreActionKind.Pay, context);
    }
}
