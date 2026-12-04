import { _decorator, Button, Label, Node, Sprite, type SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RewardItemView, type IRewardItemData } from '../common/RewardItemView';
import { TerritoryUiEvent, TerritoryIntent } from '../territory/application/TerritoryEvents';
import { GuideFocusAnchor } from '../guide/ui/GuideFocusAnchor';

const { ccclass, property } = _decorator;

/** 「关卡界面」内容。 */
export interface ILevelInfoContent {
    readonly levelId: number | null;
    readonly title: string;
    /** 有没有敌军提示（false ⇒ 隐藏右上角感叹号）。 */
    readonly hasTip: boolean;
    /** 通关目标（如「第一名成功通过关卡」）。 */
    readonly objective: string;
    /** 占据奖励（硬币 / 按天）。 */
    readonly occupy: string;
    readonly drops: readonly IRewardItemData[];
    /** 推荐文案；空串 = 整行隐藏（没有数据源时不放假话）。 */
    readonly recommend: string;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
    readonly staminaCost: number;
    /** 费用图标（体力），由页面加载后透传；null 只藏图标、数字照常。 */
    readonly staminaIcon: SpriteFrame | null;
}

/**
 * 「关卡界面」弹窗（领地页点关卡 / 首领据点）：走 PopupBase，尺寸 / 遮罩 / 层级交给 PopupManager。
 * 右上角只有感叹号，点面板外空白关闭；感叹号与开始战斗只派发 TerritoryUiEvent 意图。
 */
@ccclass('LevelInfoPanel')
export class LevelInfoPanel extends PopupBase {
    @property(GuideFocusAnchor) guideAnchor: GuideFocusAnchor = null!;
    /** 目录名必须与磁盘一致（`assets/resources/ui/main/`）。 */
    static prefabPath = 'ui/main/LevelInfoPanel';

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TitleLabel：关卡标题' })
    private titleLabel: Label = null;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/HintIcon：感叹号 → 关卡提示' })
    private hintButton: Button = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/ObjectiveText：通关目标' })
    private objectiveLabel: Label = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/OccupyText：占据奖励' })
    private occupyLabel: Label = null;

    /** 掉落奖励：**公共格子 `ui/common/RewardItem.prefab`** 的 3 列网格虚拟列表。 */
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

    /** 费用图标：prefab 里的硬币只是占位，运行时换成页面透传的体力图标。 */
    @property({ type: Sprite, group: '节点引用', tooltip: 'BtnPrimary/CostIcon：费用图标（体力）' })
    private fightCostIcon: Sprite = null;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnPrimary/CostLabel：体力数字' })
    private fightCostLabel: Label = null;

    /** 本趟要铺的掉落（`renderItemFn` 按下标取）。 */
    private drops: readonly IRewardItemData[] = [];

    protected onInit(): void {
        this.hintButton.node.on(Button.EventType.CLICK, this.handleHint, this);
        this.fightButton.node.on(Button.EventType.CLICK, this.handleFight, this);
        // 格子是公共 `RewardItem`，这里只负责按条数喂数据；列表配置全在 prefab 的 Inspector 上
        this.dropList.renderItemFn = this.renderDrop;
    }

    protected onOpen(userData?: unknown): void {
        if (userData) this.applyContent(userData as ILevelInfoContent);
    }

    /** 面板已开着时换内容（openAsync 同类单实例去重，不会重走 onOpen）。 */
    applyContent(content: ILevelInfoContent): void {
        this.guideAnchor.key = content.levelId === null ? '' : `LevelList/Item_${content.levelId}`;
        this.titleLabel.string = content.title;
        // 没有敌军提示就把感叹号藏起来（点空白仍可关闭）
        this.hintButton.node.active = content.hasTip;
        this.objectiveLabel.string = content.objective;
        this.occupyLabel.string = content.occupy;

        // 条数交给虚拟列表（它按 itemPrefab 的尺寸铺 3 列、超出可滚）；`renderItemFn` 按下标取
        this.drops = content.drops;
        this.dropList.setTotalCount(content.drops.length);

        this.recommendLabel.string = content.recommend;
        this.recommendLabel.node.active = content.recommend !== '';
        this.fightLabel.string = content.fightCaption;
        this.fightButton.interactable = content.fightEnabled;
        const hasCost = Number.isFinite(content.staminaCost) && content.staminaCost > 0;
        this.fightCostLabel.string = hasCost ? String(Math.round(content.staminaCost)) : '';
        this.fightCostRoot.active = hasCost;
        // 没有费用整块隐藏；有费用但图没加载到只少图标，数字照常（CostIcon 不随 costRoot 一起关）。
        this.fightCostIcon.spriteFrame = content.staminaIcon;
        this.fightCostIcon.node.active = hasCost && content.staminaIcon !== null;
    }

    /** 单格渲染：数据按当前下标现取，不在回调里闭包捕获某一趟的 content。 */
    private readonly renderDrop = (item: Node, index: number): void => {
        // 组件由 `itemPrefab` 焊死、下标由 `setTotalCount` 限死，两处都不可能为空
        item.getComponent(RewardItemView).render(this.drops[index]);
    }

    protected onClose(): void {
        // Presenter 靠这条清 `detailSite`（页面订阅后调 closeDetail，幂等）
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.CloseDetail } });
    }

    private handleHint(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.OpenLevelTip } });
    }

    private handleFight(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.Battle } });
    }
}
