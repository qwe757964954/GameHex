import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';

import { StringUtil } from '../../framework/utils/StringUtil';
import { StoreActionKind, type IStoreActionContext } from './StoreActions';
import { applyStoreIcon } from './StoreIcon';
import type { StoreSectionPage } from './StoreSectionPage';
import type { IStoreChestRow } from './StoreShopTable';

const { ccclass, property } = _decorator;

/**
 * 宝石宝箱段的一张卡（`StoreGemBox/List/Card0`、`Card1`）。
 *
 * 零件全部由 prefab 绑在 `@property` 上，不再按节点名查；点击也由本卡自己派发
 * （段页只负责把意图转给商城根页，见 `StoreSectionPage.intent`）。
 *
 * 消耗条的图标会变（钥匙够 = 钥匙图，不够 = 备选货币），所以两张 Cost/Icon 都绑了 Sprite，
 * 由段页按 `resolveDrawCost` 的结果重写；拥有条同理按固定钥匙类型判断。
 */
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

    /** 段页注入，用于把点击意图带商城根页身份派发出去。 */
    private page: StoreSectionPage = null!;
    /** 本卡的行序号，`render` 时写入；点击上下文按它拼。 */
    private index = 0;
    /** 本卡的箱子档位号（行序号 + 1），抽奖请求用它。 */
    private rowId = 0;
    /** 日志用的行名。 */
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

    /** 静态部分：文案、按钮文字色、钥匙图标、表里的消耗占位数。 */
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

    /** 拥有数量按**固定钥匙类型**算；为 0 时整条隐藏。 */
    renderOwn(count: number): void {
        this.ownNode.active = count > 0;
        if (count > 0) this.ownValue.string = StringUtil.formatNumberToKMBT(count);
    }

    /** 消耗条按**实际扣费**写；图标与数量都由段页算好。 */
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
