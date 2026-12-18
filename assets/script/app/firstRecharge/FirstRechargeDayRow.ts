import { _decorator, Component, Label, Layout, Node, SpriteFrame, UITransform } from 'cc';
import { qualityFrameName } from '../common/QualityFrameArt';
import type { IFirstRechargeItemInfo } from './FirstRechargeArt';
import { FirstRechargeSlot } from './FirstRechargeSlot';
import type { FirstRechargeDayState, IFirstRechargeReward } from './FirstRechargeTable';
import { FIRST_RECHARGE_TEXTS } from './FirstRechargeTexts';

const { ccclass, property } = _decorator;

export interface IFirstRechargeDayRowData {
    readonly day: number;
    readonly state: FirstRechargeDayState;
    readonly rewards: readonly IFirstRechargeReward[];
    readonly items: ReadonlyMap<number, IFirstRechargeItemInfo>;
    readonly iconFrames: ReadonlyMap<number, SpriteFrame>;
    readonly qualityFrames: ReadonlyMap<string, SpriteFrame>;
}

@ccclass('FirstRechargeDayRow')
export class FirstRechargeDayRow extends Component {
    @property({ type: Label, tooltip: 'DayLabel：第几天，如「第1天」' })
    dayLabel: Label = null!;

    @property({ type: Node, tooltip: 'SlotBar：奖励格容器（下面挂 3 个 FirstRechargeSlot）' })
    slotBar: Node = null!;

    @property({ tooltip: '日牌宽度相对 SlotBar 的左右留白' })
    platePaddingX = 30;

    private get slots(): FirstRechargeSlot[] {
        return this.slotBar.getComponentsInChildren(FirstRechargeSlot)
            .slice()
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    render(data: IFirstRechargeDayRowData): void {
        const texts = FIRST_RECHARGE_TEXTS;
        this.dayLabel.string = `${texts.dayPrefix}${data.day}${texts.daySuffix}`;

        const slots = this.slots;
        const count = Math.min(data.rewards.length, slots.length);

        for (let index = 0; index < slots.length; index++) {
            const slot = slots[index];
            if (index >= count) {
                slot.hide();
                continue;
            }
            const reward = data.rewards[index];
            const item = data.items.get(reward.resId);
            slot.node.active = true;
            slot.render(
                data.iconFrames.get(reward.resId) ?? null,
                item ? data.qualityFrames.get(qualityFrameName(item.quality)) ?? null : null,
            );
            slot.setDimmed(data.state === 'locked' || data.state === 'taken');
        }
        this.applyLayout();
    }

    hide(): void {
        this.node.active = false;
    }

    private applyLayout(): void {
        const layout = this.slotBar.getComponent(Layout);
        if (layout) layout.updateLayout(true);
        const bar = this.slotBar.getComponent(UITransform);
        const plate = this.node.getComponent(UITransform);
        plate.setContentSize(bar.width + this.platePaddingX, plate.height);
    }
}
