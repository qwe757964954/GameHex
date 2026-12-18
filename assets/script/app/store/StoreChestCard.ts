import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';

import { StringUtil } from '../../framework/utils/StringUtil';
import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreChestRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

@ccclass('StoreChestCard')
export class StoreChestCard extends Component {
    @property({ type: Label, tooltip: 'Title：保底文案' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'AdBtn/Label：广告按钮文案' })
    adLabel: Label = null!;

    @property({ type: Node, tooltip: 'AdBtn：看广告免费抽按钮' })
    adButton: Node = null!;

    @property({ type: Node, tooltip: 'Buy1：抽 1 次按钮' })
    buy1Button: Node = null!;

    @property({ type: Label, tooltip: 'Buy1/Label：抽 1 次文案（颜色按档位）' })
    buy1Label: Label = null!;

    @property({ type: Sprite, tooltip: 'Buy1/Cost/Icon：消耗货币图标' })
    buy1CostIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Buy1/Cost/Value：消耗数量' })
    buy1CostValue: Label = null!;

    @property({ type: Node, tooltip: 'Buy10：抽 10 次按钮' })
    buy10Button: Node = null!;

    @property({ type: Label, tooltip: 'Buy10/Label：抽 10 次文案（颜色按档位）' })
    buy10Label: Label = null!;

    @property({ type: Sprite, tooltip: 'Buy10/Cost/Icon：消耗货币图标' })
    buy10CostIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Buy10/Cost/Value：消耗数量' })
    buy10CostValue: Label = null!;

    @property({ type: Node, tooltip: 'Own：拥有条（数量为 0 时整条隐藏）' })
    ownNode: Node = null!;

    @property({ type: Sprite, tooltip: 'Own/Icon：钥匙图标' })
    ownIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Own/Value：拥有数量' })
    ownValue: Label = null!;

    @property({ type: Node, tooltip: 'Help：概率说明按钮' })
    helpButton: Node = null!;

    private page: StoreSectionPage = null!;
    private index = 0;
    private rowId = 0;
    private label = '';

    onLoad(): void {
        this.adButton.on(Button.EventType.CLICK, this.onAd, this);
        this.buy1Button.on(Button.EventType.CLICK, this.onBuy1, this);
        this.buy10Button.on(Button.EventType.CLICK, this.onBuy10, this);
        this.helpButton.on(Button.EventType.CLICK, this.onHelp, this);
    }

    attachPage(page: StoreSectionPage): void {
        this.page = page;
    }

    render(row: IStoreChestRow, index: number): void {
        this.index = index;
        this.rowId = index + 1;
        this.label = row.title;

        this.titleLabel.string = row.title;
        this.adLabel.string = '免费';
        this.buy1Label.color.set(row.buttonColor[0], row.buttonColor[1], row.buttonColor[2], 255);
        this.buy10Label.color.set(row.buttonColor[0], row.buttonColor[1], row.buttonColor[2], 255);
        applyStoreIcon(this.buy1CostIcon, row.keyIcon, this);
        applyStoreIcon(this.buy10CostIcon, row.keyIcon, this);
        applyStoreIcon(this.ownIcon, row.keyIcon, this);
        this.buy1CostValue.string = row.cost1;
        this.buy10CostValue.string = row.cost10;
    }

    renderOwn(count: number): void {
        this.ownNode.active = count > 0;
        if (count > 0) this.ownValue.string = StringUtil.formatNumberToKMBT(count);
    }

    renderCost(ten: boolean, iconArt: string, text: string): void {
        applyStoreIcon(ten ? this.buy10CostIcon : this.buy1CostIcon, iconArt, this);
        if (ten) this.buy10CostValue.string = text;
        else this.buy1CostValue.string = text;
    }

    private onBuy1(): void {
        this.intent(StoreActionKind.Draw, 1);
    }

    private onBuy10(): void {
        this.intent(StoreActionKind.Draw, 10);
    }

    private onAd(): void {
        this.intent(StoreActionKind.Ad);
    }

    private onHelp(): void {
        this.intent(StoreActionKind.Help);
    }

    private intent(kind: StoreActionKind, amount?: number): void {
        const context: IStoreActionContext = {
            section: 'gem', index: this.index, rowId: this.rowId, amount, label: this.label,
        };
        this.page.intent(kind, context);
    }
}
