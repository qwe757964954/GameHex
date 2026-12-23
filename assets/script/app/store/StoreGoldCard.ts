import { _decorator, Button, Component, Label, Node, Sprite, UITransform } from 'cc';

import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreGoldRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

const BONUS_ICON_SIZE = 26;
const BONUS_ICON_GAP = 2;

@ccclass('StoreGoldCard')
export class StoreGoldCard extends Component {
    @property({ type: Label, tooltip: 'Name：档位名（prefab 里默认隐藏）' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Icon：金币堆主图标' })
    icon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Extra/Icon：再送小图标' })
    extraIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Extra/Count：再送数量' })
    extraCount: Label = null!;

    @property({ type: UITransform, tooltip: 'Extra/Count 的 UITransform（整组居中要读宽度）' })
    extraCountSize: UITransform = null!;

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
        this.extraCount.string = String(row.coin);
        this.priceLabel.string = `￥${row.rmb}`;
        applyStoreIcon(this.icon, row.iconPath, this);
        applyStoreIcon(this.extraIcon, row.extraIcon, this);
        this.centerBonusRow();
    }

    private centerBonusRow(): void {
        this.extraCount.updateRenderData(true);
        const countWidth = this.extraCountSize.width;
        const total = countWidth + BONUS_ICON_GAP + BONUS_ICON_SIZE;
        const left = -total / 2;
        this.extraCount.node.setPosition(left + countWidth / 2, this.extraCount.node.position.y, this.extraCount.node.position.z);
        this.extraIcon.node.setPosition(left + countWidth + BONUS_ICON_GAP + BONUS_ICON_SIZE / 2, this.extraIcon.node.position.y, this.extraIcon.node.position.z);
    }

    private onPay(): void {
        const context: IStoreActionContext = { section: 'gold', index: this.index, rowId: this.rowId, label: this.label };
        this.page.intent(StoreActionKind.Pay, context);
    }
}