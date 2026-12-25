import { _decorator, Button, Label, Node } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { VScrollViewItem } from '../../../vscrollview/VScrollViewItem';
import {
    RallyIntent,
    RallyUiEvent,
    RallyViewEvent,
    type IRallyIntentEvent,
    type IRallyRenderEvent,
    type RallyIntentEvent,
} from '../application/RallyEvents';
import type { IRallyListView, IRallyViewState } from '../application/RallyViewState';
import { RALLY_TEXT, formatRallyRemain, formatRallyTeamBonus } from './RallyText';

const { ccclass, property } = _decorator;

const ROW_LABEL_NAME = 'RowLabel';
const ROW_JOIN_BUTTON_NAME = 'JoinBtn';
const FOOTER_BUTTON_PAIR_X = 141;
const FOOTER_BUTTON_Y = -370;

export interface IRallyListPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyListPopup')
export class RallyListPopup extends PopupBase {
    static prefabPath = 'ui/RallyListPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private summaryLabel: Label = null!;
    @property(Label) private emptyLabel: Label = null!;
    @property(Label) private minLabel: Label = null!;
    @property(Label) private maxLabel: Label = null!;
    @property(Button) private minDecreaseButton: Button = null!;
    @property(Button) private minIncreaseButton: Button = null!;
    @property(Button) private maxDecreaseButton: Button = null!;
    @property(Button) private maxIncreaseButton: Button = null!;
    @property(Button) private refreshButton: Button = null!;
    @property(Button) private loadMoreButton: Button = null!;
    @property(Button) private closeButton: Button = null!;
    @property(VirtualScrollView) private listScroll: VirtualScrollView = null!;

    private eventScope = '';
    private list: IRallyListView | null = null;
    private rowCount = -1;
    private firstTeamId = '';

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.refreshButton.node.on(Button.EventType.CLICK, this.onRefreshButton, this);
        this.loadMoreButton.node.on(Button.EventType.CLICK, this.onLoadMoreButton, this);
        this.minDecreaseButton.node.on(Button.EventType.CLICK, this.onMinDecreaseButton, this);
        this.minIncreaseButton.node.on(Button.EventType.CLICK, this.onMinIncreaseButton, this);
        this.maxDecreaseButton.node.on(Button.EventType.CLICK, this.onMaxDecreaseButton, this);
        this.maxIncreaseButton.node.on(Button.EventType.CLICK, this.onMaxIncreaseButton, this);
        this.listScroll.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected onOpen(userData?: IRallyListPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.rowCount = -1;
        this.firstTeamId = '';
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: RallyIntent.CloseList });
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        const list = state?.list ?? null;
        this.list = list;
        this.titleLabel.string = RALLY_TEXT.listTitle;
        if (!list) {
            this.renderEmpty('');
            return;
        }
        const lower = list.levelMin > 0 ? `Lv.${list.levelMin}` : RALLY_TEXT.unlimited;
        const upper = list.levelMax > 0 ? `Lv.${list.levelMax}` : RALLY_TEXT.unlimited;
        this.summaryLabel.string = list.filterEnabled && (list.levelMin > 0 || list.levelMax > 0)
            ? `${RALLY_TEXT.level} ${lower} ~ ${upper}`
            : RALLY_TEXT.listFilterOff;
        this.minLabel.string = `${RALLY_TEXT.minLevel} ${lower}`;
        this.maxLabel.string = `${RALLY_TEXT.maxLevel} ${upper}`;
        this.minDecreaseButton.interactable = list.canStepFilter;
        this.minIncreaseButton.interactable = list.canStepFilter;
        this.maxDecreaseButton.interactable = list.canStepFilter;
        this.maxIncreaseButton.interactable = list.canStepFilter;
        this.renderRows(list);
        this.emptyLabel.string = list.loading ? RALLY_TEXT.listLoading : list.empty ? RALLY_TEXT.listEmpty : '';
        this.refreshButton.interactable = list.canRefresh;
        this.loadMoreButton.node.active = list.hasMore;
        this.loadMoreButton.interactable = list.canLoadMore;
        this.layoutFooterButtons(list.hasMore);
    }

    private renderEmpty(emptyText: string): void {
        this.summaryLabel.string = '';
        this.minLabel.string = `${RALLY_TEXT.minLevel} ${RALLY_TEXT.unlimited}`;
        this.maxLabel.string = `${RALLY_TEXT.maxLevel} ${RALLY_TEXT.unlimited}`;
        this.minDecreaseButton.interactable = false;
        this.minIncreaseButton.interactable = false;
        this.maxDecreaseButton.interactable = false;
        this.maxIncreaseButton.interactable = false;
        this.emptyLabel.string = emptyText;
        if (this.rowCount !== 0) {
            this.rowCount = 0;
            this.listScroll.setTotalCount(0);
        }
        this.refreshButton.interactable = false;
        this.loadMoreButton.node.active = false;
        this.loadMoreButton.interactable = false;
        this.layoutFooterButtons(false);
        this.firstTeamId = '';
    }

    private layoutFooterButtons(showLoadMore: boolean): void {
        this.refreshButton.node.setPosition(showLoadMore ? -FOOTER_BUTTON_PAIR_X : 0, FOOTER_BUTTON_Y);
    }

    private renderRows(list: IRallyListView): void {
        const count = list.teams.length;
        if (this.rowCount !== count) {
            if (this.rowCount > 0 && count > this.rowCount) this.listScroll.skipSnapToEndOnce();
            this.rowCount = count;
            this.listScroll.setTotalCount(count);
        } else {
            for (let index = 0; index < count; index += 1) this.listScroll.refreshIndex(index);
        }
        const firstTeamId = count > 0 ? list.teams[0].teamId : '';
        if (firstTeamId !== this.firstTeamId) {
            this.firstTeamId = firstTeamId;
            if (!list.loading) this.listScroll.scrollToTop(false);
        }
    }

    private renderRow(node: Node, index: number): void {
        const row = this.list?.teams[index];
        const labelNode = node.getChildByName(ROW_LABEL_NAME);
        const joinNode = node.getChildByName(ROW_JOIN_BUTTON_NAME);
        if (!row || !labelNode || !joinNode) return;
        const label = labelNode.getComponent(Label);
        const join = joinNode.getComponent(Button);
        if (!label || !join) return;
        const name = row.leaderName || row.teamId;
        const target = row.targetName || `${RALLY_TEXT.target} Lv.${row.targetLevel}`;
        label.string = `${name} · ${target} ${row.curCount}/${row.capacity} · `
            + `${RALLY_TEXT.countdown}${formatRallyRemain(row.remainSeconds)} · ${formatRallyTeamBonus(row.damageBonusPct)}`;
        join.interactable = row.canJoin;
        joinNode.off(Button.EventType.CLICK, this.onRowJoinClick, this);
        joinNode.on(Button.EventType.CLICK, this.onRowJoinClick, this);
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onRefreshButton(): void { if (this.list?.canRefresh) this.sendIntent({ kind: RallyIntent.RefreshList }); }
    private onLoadMoreButton(): void { if (this.list?.canLoadMore) this.sendIntent({ kind: RallyIntent.LoadMoreList }); }
    private onMinDecreaseButton(): void { this.stepFilter('min', -1); }
    private onMinIncreaseButton(): void { this.stepFilter('min', 1); }
    private onMaxDecreaseButton(): void { this.stepFilter('max', -1); }
    private onMaxIncreaseButton(): void { this.stepFilter('max', 1); }

    private stepFilter(field: 'min' | 'max', delta: number): void {
        if (!this.list || !this.list.canStepFilter) return;
        this.sendIntent({ kind: RallyIntent.StepListFilter, field, delta });
    }

    private onRowJoinClick(button: Button): void {
        const rowNode = button.node.parent;
        if (!rowNode) return;
        const item = rowNode.getComponent(VScrollViewItem);
        if (!item) return;
        this.join(item.dataIndex);
    }

    private join(slot: number): void {
        const row = this.list?.teams[slot];
        if (!row || !row.teamId || !row.canJoin) return;
        this.sendIntent({ kind: RallyIntent.Join, teamId: row.teamId });
    }
}