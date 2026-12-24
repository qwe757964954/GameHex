import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { RewardItemView, type IRewardItemData } from '../../common/RewardItemView';
import {
    ItemBattleEvent,
    type IItemBattleRewardSlot,
    type IItemBattleViewState,
} from '../application/ItemBattleEvents';
import type { ItemBattleType } from '../model/ItemBattleModel';

const { ccclass, property } = _decorator;

export interface IItemBattleOpenParams {
    readonly type: ItemBattleType;
}

/** 材料副本详情弹窗（`ui/adventure/MaterialDungeon`）：展示当前层数、进度、掉落预览、体力消耗并派发切换/挑战意图。 */
@ccclass('ItemBattlePage')
export class ItemBattlePage extends PopupBase {
    static prefabPath = 'ui/adventure/MaterialDungeon';

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TitleLabel：副本标题' })
    private titleLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/StageLabel：当前选择关卡' })
    private stageLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/ObjectiveText：通关目标' })
    private objectiveLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/ProgressText：通关进度与说明' })
    private progressLabel: Label = null!;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'Panel/DropSlots：掉落预览' })
    private dropList: VirtualScrollView = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TipText：提示文案' })
    private tipLabel: Label = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnPrev：上一关' })
    private prevButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/BtnPrev：上一关置灰' })
    private prevSprite: Sprite = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnNext：下一关' })
    private nextButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/BtnNext：下一关置灰' })
    private nextSprite: Sprite = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnPrimary：开始挑战' })
    private fightButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/BtnPrimary：挑战按钮置灰' })
    private fightSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/Label：挑战按钮文案' })
    private fightLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnPrimary/CostBg：体力费用底' })
    private fightCostRoot: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/CostLabel：体力消耗数值' })
    private fightCostLabel: Label = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnClose：关闭按钮' })
    private closeButton: Button = null!;

    private rewards: readonly IItemBattleRewardSlot[] = [];

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.prevButton.node.on(Button.EventType.CLICK, this.onPrevClick, this);
        this.nextButton.node.on(Button.EventType.CLICK, this.onNextClick, this);
        this.fightButton.node.on(Button.EventType.CLICK, this.onFightClick, this);
        this.dropList.renderItemFn = this.renderDrop;
    }

    render(state: IItemBattleViewState): void {
        this.titleLabel.string = state.title;
        this.stageLabel.string = state.stageCaption;
        this.objectiveLabel.string = state.objectiveText;
        this.progressLabel.string = `${state.progressText}\n${state.descriptionText}`;

        this.rewards = state.rewards;
        this.dropList.setTotalCount(state.rewards.length);

        this.tipLabel.string = state.tipText;
        this.tipLabel.node.active = state.tipText !== '';

        this.prevButton.interactable = state.canPrev;
        this.prevSprite.grayscale = !state.canPrev;
        this.nextButton.interactable = state.canNext;
        this.nextSprite.grayscale = !state.canNext;

        this.fightLabel.string = state.fightCaption;
        this.fightButton.interactable = state.canFight;
        this.fightSprite.grayscale = !state.canFight;

        const hasCost = Number.isFinite(state.staminaCost) && state.staminaCost > 0;
        this.fightCostLabel.string = hasCost ? String(Math.round(state.staminaCost)) : '';
        this.fightCostRoot.active = hasCost;
    }

    private readonly renderDrop = (item: Node, index: number): void => {
        const slot = this.rewards[index];
        if (!slot) return;
        const data: IRewardItemData = { resId: slot.resId, amount: slot.amount };
        item.getComponent(RewardItemView).render(data);
    };

    private onPrevClick(): void {
        EventMgr.instance.emit(ItemBattleEvent.StepLevel, -1);
    }

    private onNextClick(): void {
        EventMgr.instance.emit(ItemBattleEvent.StepLevel, 1);
    }

    private onFightClick(): void {
        EventMgr.instance.emit(ItemBattleEvent.Challenge);
    }
}
