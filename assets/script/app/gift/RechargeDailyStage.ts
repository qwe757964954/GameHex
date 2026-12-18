import { _decorator, Button, Component, Label, Node, SpriteFrame } from 'cc';
import { GiftRewardSlot } from './GiftRewardSlot';

const { ccclass, property } = _decorator;

export enum RechargeStageState {
    Locked = 'locked',
    Claimable = 'claimable',
    Taken = 'taken',
}

@ccclass('RechargeDailyStage')
export class RechargeDailyStage extends Component {
    @property({ type: GiftRewardSlot, tooltip: 'Goods：奖励格（本节点 Sprite 是品质框，子节点 Icon 是道具图）' })
    goods: GiftRewardSlot = null!;

    @property({ type: Label, tooltip: 'DayLabel：下方天数文案（如「累计 2 天」）' })
    dayLabel: Label = null!;

    @property({ type: Node, tooltip: 'ClaimTip：可领奖文字（默认隐藏）' })
    claimTip: Node = null!;

    @property({ type: Node, tooltip: 'CheckMark：已领奖对勾（默认隐藏）' })
    checkMark: Node = null!;

    onAction: (() => void) | null = null;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onStageClick, this);
    }

    private onStageClick(): void {
        this.onAction?.();
    }

    render(dayText: string, state: RechargeStageState, qualityFrame: SpriteFrame | null, iconFrame: SpriteFrame | null): void {
        this.node.active = true;
        this.dayLabel.string = dayText;
        this.claimTip.active = state === RechargeStageState.Claimable;
        this.checkMark.active = state === RechargeStageState.Taken;
        this.goods.render(qualityFrame, iconFrame);
    }

    hide(): void {
        this.node.active = false;
    }
}
