import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { SevenDayRewardSlot } from './SevenDayRewardSlot';
import type { ISevenDayRewardRowView } from './SevenDayViewState';

const { ccclass, property } = _decorator;

@ccclass('SevenDayRewardRow')
export class SevenDayRewardRow extends Component {
    @property({ type: Sprite, tooltip: 'Background：行底框（本节点上的 cc.Sprite，九宫 `sd_row_bg`）' })
    background: Sprite = null!;

    @property({ type: Label, tooltip: 'Title：任务名 / 商品名' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'Progress：进度文案，如 `(3/100)`' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'RewardBar：奖励格容器（下面挂 SevenDayRewardSlot）' })
    rewardBar: Node = null!;

    @property({ type: Node, tooltip: 'ActionBtn：右侧按钮（挂 cc.Button）' })
    actionButton: Node = null!;

    @property({ type: Label, tooltip: 'ActionBtn/Label：按钮文案' })
    actionLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'ActionBtn 的背景 Sprite（按状态换 绿/蓝/红 三张九宫图）' })
    actionBackground: Sprite = null!;

    @property({ type: RedDot, tooltip: 'ActionBtn/RedDot：可领取红点（默认隐藏）' })
    actionRedDot: RedDot = null!;

    @property({ type: Node, tooltip: 'DiscountTag：折扣角标（`{0}折`，默认隐藏）' })
    discountTag: Node = null!;

    @property({ type: Label, tooltip: 'DiscountTag/Label：折扣文案' })
    discountLabel: Label = null!;

    @property({ type: Node, tooltip: 'SoldOutIcon：已售罄角标（默认隐藏）' })
    soldOutIcon: Node = null!;

    @property({ type: Node, tooltip: 'TakenIcon：已领取角标（默认隐藏）' })
    takenIcon: Node = null!;

    @property({ type: SpriteFrame, tooltip: '按钮底图：绿（可领取 / 免费 / 前往）`sd_btn_green`' })
    buttonGreen: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '按钮底图：蓝（购买）`sd_btn_blue`' })
    buttonBlue: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '按钮底图：红（未完成，不可点）`sd_btn_red`' })
    buttonRed: SpriteFrame = null!;

    onAction: ((index: number) => void) | null = null;

    private actionIndex = -1;
    private actionButtonComp: Button = null!;
    private slotsCache: SevenDayRewardSlot[] | null = null;

    private get slots(): SevenDayRewardSlot[] {
        if (!this.slotsCache) {
            this.slotsCache = this.rewardBar.getComponentsInChildren(SevenDayRewardSlot)
                .sort((a, b) => a.node.position.x - b.node.position.x);
        }
        return this.slotsCache;
    }

    protected onLoad(): void {
        this.actionButtonComp = this.actionButton.getComponent(Button);
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
    }

    setActionIndex(index: number): void {
        this.actionIndex = index;
    }

    private emitAction(): void {
        this.onAction?.(this.actionIndex);
    }

    render(view: ISevenDayRewardRowView): void {
        this.titleLabel.string = view.title;
        this.progressLabel.string = view.progress;

        this.actionLabel.string = view.action.text;
        this.actionBackground.spriteFrame = view.action.tone === 'green'
            ? this.buttonGreen
            : view.action.tone === 'blue'
                ? this.buttonBlue
                : this.buttonRed;
        const button = this.actionButtonComp;
        button.interactable = view.action.enabled;
        this.actionRedDot.setRedDot(view.action.redDot);

        this.discountTag.active = view.discount.length > 0 && !view.soldOut && !view.taken;
        this.discountLabel.string = view.discount;
        this.soldOutIcon.active = view.soldOut;
        this.takenIcon.active = view.taken;
        this.actionButton.active = !view.soldOut && !view.taken;

        const slots = this.slots;
        for (let index = 0; index < slots.length; index++) {
            if (index === 0) {
                slots[index].node.active = true;
                slots[index].render(view.qualityFrame, view.iconFrame);
            } else {
                slots[index].hide();
            }
        }
    }

    hide(): void {
        this.node.active = false;
    }
}
