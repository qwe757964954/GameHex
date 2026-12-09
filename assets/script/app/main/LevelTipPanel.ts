import { _decorator, Label, Node, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { EnemyCardView } from '../common/EnemyCardView';
import { PanelHeader } from '../common/PanelHeader';
import { TerritoryIntent, TerritoryUiEvent } from '../territory/application/TerritoryEvents';

const { ccclass, property } = _decorator;

/** 一个敌军卡位（头像 + 名字 + 技能描述）。 */
export interface ILevelTipEnemy {
    readonly icon: SpriteFrame | null;
    readonly name: string;
    /** 该敌人的技能描述；空串 = 没有描述。 */
    readonly description: string;
}

/** 「关卡提示」内容。 */
export interface ILevelTipContent {
    readonly title: string;
    readonly enemies: readonly ILevelTipEnemy[];
    /** 描述框的兜底文案（所有敌人都没描述时用）。 */
    readonly description: string;
}

/**
 * 「关卡提示」弹窗（关卡界面右上角感叹号打开）：走 PopupBase，压在关卡界面上由弹窗深度栈负责。
 * 敌军用横向虚拟列表（可能超过 3），描述框跟随选中敌人，选中框由 EnemyCardView 开关。
 * 顺序：先 active 再 setTotalCount；renderItemFn / onItemClickFn 只能代码赋值。
 */
@ccclass('LevelTipPanel')
export class LevelTipPanel extends PopupBase {
    /** 目录名必须与磁盘一致（`assets/resources/ui/main/`）。 */
    static prefabPath = 'ui/main/LevelTipPanel';

    @property({ type: PanelHeader, group: '节点引用', tooltip: 'Panel/Title：标题栏（木牌 + 标题）' })
    private header: PanelHeader = null!;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'Panel/EnemyScroll：敌军列表（横向一行虚拟列表）' })
    private enemyList: VirtualScrollView = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/DescText：敌军描述（当前选中敌人的技能描述）' })
    private descLabel: Label = null;

    /** 当前这批敌军（`renderItemFn` 按下标取）。 */
    private enemies: readonly ILevelTipEnemy[] = [];

    /** 描述兜底文案；必须存字段，切到没描述的敌人时还要用它。 */
    private fallbackDescription = '';

    /** 当前选中的敌军下标；`-1` = 没选（描述框空）。 */
    private selectedIndex = -1;

    protected onInit(): void {
        this.enemyList.renderItemFn = this.renderEnemy;
        this.enemyList.onItemClickFn = this.onEnemyClick;
    }

    protected onOpen(userData?: unknown): void {
        if (userData) this.applyContent(userData as ILevelTipContent);
    }

    /** 已开着时换内容（`openAsync` 单实例去重，不重走 `onOpen`）。 */
    applyContent(content: ILevelTipContent, preserveSelection = false): void {
        this.header.setTitle(content.title);
        this.enemies = content.enemies;
        this.fallbackDescription = content.description;

        // 选中复位到第一张；换内容时旧下标可能越界，钳回合法范围。
        this.selectedIndex = this.enemies.length > 0
            ? (preserveSelection && this.selectedIndex >= 0 && this.selectedIndex < this.enemies.length ? this.selectedIndex : 0)
            : -1;
        this.refreshSelection();
        this.refreshDescription();

        // 此时节点已激活，槽位建得出来（顺序反了 `setTotalCount` 静默无效）
        this.enemyList.setTotalCount(content.enemies.length);
    }

    protected onClose(): void {
        // 只派发提示自己的关闭：`DETAIL_CLOSE` 会把下面的关卡界面一起收掉
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.CloseLevelTip } });
    }

    /** 单卡渲染：缺图只关图标（「有框没图」是美术缺图，「整格消失」会被读成没有这个敌人）。 */

    private readonly renderEnemy = (card: Node, index: number): void => {
        // 卡是独立预制体，`EnemyCardView` 一定在（`itemPrefab` 焊死），下标也不会越界（`setTotalCount` 就是它的长度）
        const view = card.getComponent(EnemyCardView);
        view.render(this.enemies[index]);
        // 选中框跟着当前下标走（槽位是复用的，改下标时要重刷所有卡）
        view.setSelected(index === this.selectedIndex);
    };

    /** 点卡：切选中 ⇒ 描述框换文案 + 选中框重刷。 */
    private readonly onEnemyClick = (_card: Node, index: number): void => {
        if (index === this.selectedIndex) return;
        this.selectedIndex = index;
        this.refreshSelection();
        this.refreshDescription();
    };

    /**
     * 刷新选中框：槽位池化复用，要按 VScrollViewItem.dataIndex 反查每张卡自己的下标。
     */
    private refreshSelection(): void {
        const content = this.enemyList.content;
        if (!content) return;
        for (const child of content.children) {
            const item = child.getComponent('VScrollViewItem') as { dataIndex?: number } | null;
            const index = item?.dataIndex;
            // `dataIndex` 取不到 = 不是池化槽位，前面已跳过；能取到就一定是 `itemPrefab` 的实例，
            // `EnemyCardView` 焊死在上面（与 `renderEnemy` 同一套不变量），不再重复判空。
            if (index === undefined || index < 0) continue;
            child.getComponent(EnemyCardView).setSelected(index === this.selectedIndex);
        }
    }

    /** 描述框：优先显示选中敌人的描述；它没描述时退回兜底文案。 */
    private refreshDescription(): void {
        const selected = this.selectedIndex >= 0 ? this.enemies[this.selectedIndex] : undefined;
        const text = selected?.description !== undefined && selected.description !== ''
            ? selected.description
            : this.fallbackDescription;
        this.descLabel.string = text;
        this.descLabel.node.active = text !== '';
    }
}
