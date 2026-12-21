import { _decorator, Label, Node, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { EnemyCardView } from '../common/EnemyCardView';
import { PanelHeader } from '../common/PanelHeader';
import { TerritoryIntent, TerritoryUiEvent } from '../territory/application/TerritoryEvents';

const { ccclass, property } = _decorator;

export interface ILevelTipEnemy {
    readonly icon: SpriteFrame | null;
    readonly name: string;
    readonly description: string;
}

export interface ILevelTipContent {
    readonly title: string;
    readonly enemies: readonly ILevelTipEnemy[];
    readonly description: string;
}

@ccclass('LevelTipPanel')
export class LevelTipPanel extends PopupBase {
    static prefabPath = 'ui/main/LevelTipPanel';

    @property({ type: PanelHeader, group: '节点引用', tooltip: 'Panel/Title：标题栏（木牌 + 标题）' })
    private header: PanelHeader = null!;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'Panel/EnemyScroll：敌军列表（横向一行虚拟列表）' })
    private enemyList: VirtualScrollView = null;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/DescText：敌军描述（当前选中敌人的技能描述）' })
    private descLabel: Label = null;

    private enemies: readonly ILevelTipEnemy[] = [];

    private fallbackDescription = '';

    private selectedIndex = -1;

    protected onInit(): void {
        this.enemyList.renderItemFn = this.renderEnemy;
        this.enemyList.onItemClickFn = this.onEnemyClick;
    }

    protected onOpen(userData?: unknown): void {
        if (userData) this.applyContent(userData as ILevelTipContent);
    }

    applyContent(content: ILevelTipContent, preserveSelection = false): void {
        this.header.setTitle(content.title);
        this.enemies = content.enemies;
        this.fallbackDescription = content.description;

        this.selectedIndex = this.enemies.length > 0
            ? (preserveSelection && this.selectedIndex >= 0 && this.selectedIndex < this.enemies.length ? this.selectedIndex : 0)
            : -1;
        this.refreshSelection();
        this.refreshDescription();

        this.enemyList.setTotalCount(content.enemies.length);
    }

    protected onClose(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.CloseLevelTip } });
    }

    private readonly renderEnemy = (card: Node, index: number): void => {
        const view = card.getComponent(EnemyCardView);
        view.render(this.enemies[index]);
        view.setSelected(index === this.selectedIndex);
    };

    private readonly onEnemyClick = (_card: Node, index: number): void => {
        if (index === this.selectedIndex) return;
        this.selectedIndex = index;
        this.refreshSelection();
        this.refreshDescription();
    };

    private refreshSelection(): void {
        const content = this.enemyList.content;
        if (!content) return;
        for (const child of content.children) {
            const item = child.getComponent('VScrollViewItem') as { dataIndex?: number } | null;
            const index = item?.dataIndex;
            if (index === undefined || index < 0) continue;
            child.getComponent(EnemyCardView).setSelected(index === this.selectedIndex);
        }
    }

    private refreshDescription(): void {
        const selected = this.selectedIndex >= 0 ? this.enemies[this.selectedIndex] : undefined;
        const text = selected?.description !== undefined && selected.description !== ''
            ? selected.description
            : this.fallbackDescription;
        this.descLabel.string = text;
        this.descLabel.node.active = text !== '';
    }
}
