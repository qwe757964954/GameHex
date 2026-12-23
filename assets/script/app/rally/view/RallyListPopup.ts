import { _decorator, Button, Label, Node, ScrollView, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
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

const LIST_ROW_HEIGHT = 104;
const LIST_ROW_PITCH = 112;
const LIST_CONTENT_TOP_PAD = 8;
const LIST_CONTENT_WIDTH = 536;
const LIST_VIEW_HEIGHT = 440;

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
    @property({ type: [Label] }) private rowLabels: Label[] = [];
    @property({ type: [Node] }) private listRows: Node[] = [];
    @property({ type: [Button] }) private joinButtons: Button[] = [];
    @property(Button) private minDecreaseButton: Button = null!;
    @property(Button) private minIncreaseButton: Button = null!;
    @property(Button) private maxDecreaseButton: Button = null!;
    @property(Button) private maxIncreaseButton: Button = null!;
    @property(Button) private refreshButton: Button = null!;
    @property(Button) private loadMoreButton: Button = null!;
    @property(Button) private closeButton: Button = null!;
    @property(Node) private listContent: Node = null!;
    @property(ScrollView) private listScroll: ScrollView = null!;

    private eventScope = '';
    private list: IRallyListView | null = null;
    private rowTeamIds: string[] = [];
    private firstTeamId = '';

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.refreshButton.node.on(Button.EventType.CLICK, this.onRefreshButton, this);
        this.loadMoreButton.node.on(Button.EventType.CLICK, this.onLoadMoreButton, this);
        this.minDecreaseButton.node.on(Button.EventType.CLICK, this.onMinDecreaseButton, this);
        this.minIncreaseButton.node.on(Button.EventType.CLICK, this.onMinIncreaseButton, this);
        this.maxDecreaseButton.node.on(Button.EventType.CLICK, this.onMaxDecreaseButton, this);
        this.maxIncreaseButton.node.on(Button.EventType.CLICK, this.onMaxIncreaseButton, this);
        for (const button of this.joinButtons) {
            button.node.on(Button.EventType.CLICK, this.onJoinClick, this);
        }
    }

    protected onOpen(userData?: IRallyListPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.rowTeamIds = [];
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
        for (const row of this.listRows) row.active = false;
        for (const label of this.rowLabels) label.string = '';
        for (const button of this.joinButtons) button.node.active = false;
        this.layoutContent(0);
        this.refreshButton.interactable = false;
        this.loadMoreButton.node.active = false;
        this.loadMoreButton.interactable = false;
        this.rowTeamIds = [];
        this.firstTeamId = '';
    }

    private renderRows(list: IRallyListView): void {
        this.rowTeamIds = [];
        const count = Math.min(list.teams.length, this.rowLabels.length);
        for (let index = 0; index < this.rowLabels.length; index += 1) {
            const row = list.teams[index];
            const join = this.joinButtons[index];
            const rowNode = this.listRows[index];
            if (rowNode) rowNode.active = !!row;
            if (!row) {
                this.rowLabels[index].string = '';
                if (join) join.node.active = false;
                continue;
            }
            this.rowTeamIds[index] = row.teamId;
            const name = row.leaderName || row.teamId;
            const target = row.targetName || `${RALLY_TEXT.target} Lv.${row.targetLevel}`;
            this.rowLabels[index].string = `${name} · ${target} ${row.curCount}/${row.capacity} · `
                + `${RALLY_TEXT.countdown}${formatRallyRemain(row.remainSeconds)} · ${formatRallyTeamBonus(row.damageBonusPct)}`;
            if (join) {
                join.node.active = true;
                join.interactable = row.canJoin;
            }
        }
        this.layoutContent(count);
        const firstTeamId = count > 0 ? list.teams[0].teamId : '';
        if (firstTeamId !== this.firstTeamId) {
            this.firstTeamId = firstTeamId;
            if (!list.loading) this.listScroll.scrollToTop(0);
        }
    }

    private layoutContent(count: number): void {
        const transform = this.listContent.getComponent(UITransform);
        if (!transform) return;
        const gap = LIST_ROW_PITCH - LIST_ROW_HEIGHT;
        const height = count > 0
            ? Math.max(LIST_VIEW_HEIGHT, LIST_CONTENT_TOP_PAD * 2 + count * LIST_ROW_HEIGHT + (count - 1) * gap)
            : LIST_VIEW_HEIGHT;
        transform.setContentSize(LIST_CONTENT_WIDTH, height);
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

    private onJoinClick(button: Button): void {
        const slot = this.joinButtons.indexOf(button);
        if (slot < 0) return;
        this.join(slot);
    }

    private join(slot: number): void {
        const row = this.list?.teams[slot];
        const teamId = this.rowTeamIds[slot];
        if (!row || !teamId || !row.canJoin) return;
        this.sendIntent({ kind: RallyIntent.Join, teamId });
    }
}