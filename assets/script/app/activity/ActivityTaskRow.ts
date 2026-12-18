import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { ActivityRewardSlot } from './ActivityRewardSlot';

const { ccclass, property } = _decorator;

export interface IActivityRewardSlotView {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
    readonly numberText: string;
}

export interface IActivityTaskRowView {
    readonly title: string;
    readonly actionText: string;
    readonly actionFrame: SpriteFrame | null;
    readonly actionEnabled: boolean;
    readonly actionVisible: boolean;
    readonly redDot: boolean;
    readonly taken: boolean;
    readonly slots: readonly IActivityRewardSlotView[];
}

@ccclass('ActivityTaskRow')
export class ActivityTaskRow extends Component {
    @property({ type: Sprite, tooltip: 'Background：行底框（本节点上的 cc.Sprite，九宫 `act_row_bg`）' })
    background: Sprite = null!;

    @property({ type: Label, tooltip: 'Title：任务名 + 进度，如 `完成1次装备升级 (1/1)`' })
    titleLabel: Label = null;

    @property({ type: Node, tooltip: 'RewardBar：奖励格容器（下面挂 ActivityRewardSlot）' })
    rewardBar: Node = null;

    @property({ type: Node, tooltip: 'ActionBtn：右侧按钮（挂 cc.Button）' })
    actionButton: Node = null;

    @property({ type: Label, tooltip: 'ActionBtn/Label：按钮文案' })
    actionLabel: Label = null;

    @property({ type: Sprite, tooltip: 'ActionBtn/Bg：按钮底图（按状态换 绿/蓝/灰 三张九宫图）' })
    actionBackground: Sprite = null;

    @property({ type: RedDot, tooltip: 'ActionBtn/RedDot：可领取红点（工程通用红点，默认隐藏）' })
    actionRedDot: RedDot = null;

    @property({ type: Node, tooltip: 'TakenStamp：已领取印章（`act_taken_stamp`，默认隐藏）' })
    takenStamp: Node = null;

    onAction: (() => void) | null = null;

    private defaultActionFrame: SpriteFrame | null = null;

    private cachedSlots: ActivityRewardSlot[] | null = null;

    protected onLoad(): void {
        this.defaultActionFrame = this.actionBackground.spriteFrame ?? null;
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
    }

    private emitAction(): void {
        this.onAction?.();
    }

    get slotCount(): number {
        return this.slots.length;
    }

    private get slots(): ActivityRewardSlot[] {
        let slots = this.cachedSlots;
        if (!slots) {
            slots = this.rewardBar.getComponentsInChildren(ActivityRewardSlot)
                .slice()
                .sort((a, b) => a.node.position.x - b.node.position.x);
            this.cachedSlots = slots;
        }
        return slots;
    }

    render(view: IActivityTaskRowView): void {
        this.titleLabel.string = view.title;
        this.actionLabel.string = view.actionText;
        this.actionBackground.spriteFrame = view.actionFrame ?? this.defaultActionFrame;
        const button = this.actionButton.getComponent(Button);
        button.interactable = view.actionEnabled;
        this.actionRedDot.setRedDot(view.redDot);
        this.actionButton.active = view.actionVisible;
        this.takenStamp.active = view.taken;
        const slots = this.slots;
        for (let index = 0; index < slots.length; index++) {
            const slotView = view.slots[index];
            if (!slotView) {
                slots[index].hide();
                continue;
            }
            slots[index].node.active = true;
            slots[index].render(slotView.qualityFrame, slotView.iconFrame, slotView.numberText);
        }
    }

    hide(): void {
        this.node.active = false;
    }
}
