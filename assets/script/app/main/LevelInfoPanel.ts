import { _decorator, Button, Label, Node, Sprite, type SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RewardItemView, type IRewardItemData } from '../common/RewardItemView';
import { GuideFocusAnchor } from '../guide/ui/GuideFocusAnchor';
import { TerritoryIntent, TerritoryUiEvent } from '../territory/application/TerritoryEvents';

const { ccclass, property } = _decorator;

export interface ILevelInfoContent {
    readonly levelId: number | null;
    readonly title: string;
    readonly hasTip: boolean;
    readonly objective: string;
    readonly occupy: string;
    readonly drops: readonly IRewardItemData[];
    readonly recommend: string;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
    readonly staminaCost: number;
    readonly staminaIcon: SpriteFrame | null;
}

@ccclass('LevelInfoPanel')
export class LevelInfoPanel extends PopupBase {
    @property(GuideFocusAnchor) guideAnchor: GuideFocusAnchor = null!;
    static prefabPath = 'ui/main/LevelInfoPanel';

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TitleLabel：关卡标题' })
    private titleLabel: Label = null;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/HintIcon：感叹号 → 关卡提示' })
    private hintButton: Button = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/ObjectiveText：通关目标' })
    private objectiveLabel: Label = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/OccupyText：占据奖励' })
    private occupyLabel: Label = null;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'Panel/DropSlots：掉落奖励（VirtualScrollView，itemPrefab = common/RewardItem）' })
    private dropList: VirtualScrollView = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TipText：推荐文案' })
    private recommendLabel: Label = null;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnPrimary：开始战斗' })
    private fightButton: Button = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/Label：按钮文案' })
    private fightLabel: Label = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnPrimary/CostBg：体力费用底' })
    private fightCostRoot: Node = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BtnPrimary/CostIcon：费用图标（体力）' })
    private fightCostIcon: Sprite = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/CostLabel：体力数字' })
    private fightCostLabel: Label = null;

    private drops: readonly IRewardItemData[] = [];

    protected onInit(): void {
        this.hintButton.node.on(Button.EventType.CLICK, this.handleHint, this);
        this.fightButton.node.on(Button.EventType.CLICK, this.handleFight, this);
        this.dropList.renderItemFn = this.renderDrop;
    }

    protected onOpen(userData?: unknown): void {
        if (userData) this.applyContent(userData as ILevelInfoContent);
    }

    applyContent(content: ILevelInfoContent): void {
        this.guideAnchor.setFocus(content.levelId === null ? '' : `LevelList/Item_${content.levelId}`);
        this.titleLabel.string = content.title;
        this.hintButton.node.active = content.hasTip;
        this.objectiveLabel.string = content.objective;
        this.occupyLabel.string = content.occupy;

        this.drops = content.drops;
        this.dropList.setTotalCount(content.drops.length);

        this.recommendLabel.string = content.recommend;
        this.recommendLabel.node.active = content.recommend !== '';
        this.fightLabel.string = content.fightCaption;
        this.fightButton.interactable = content.fightEnabled;
        const hasCost = Number.isFinite(content.staminaCost) && content.staminaCost > 0;
        this.fightCostLabel.string = hasCost ? String(Math.round(content.staminaCost)) : '';
        this.fightCostRoot.active = hasCost;
        this.fightCostIcon.spriteFrame = content.staminaIcon;
        this.fightCostIcon.node.active = hasCost && content.staminaIcon !== null;
    }

    private readonly renderDrop = (item: Node, index: number): void => {
        item.getComponent(RewardItemView).render(this.drops[index]);
    }

    protected onClose(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.CloseDetail } });
    }

    private handleHint(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.OpenLevelTip } });
    }

    private handleFight(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.Battle } });
    }
}
