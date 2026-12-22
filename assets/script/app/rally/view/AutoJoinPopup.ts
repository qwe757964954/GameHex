import { _decorator, Button, Label, Node } from 'cc';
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
import type { IRallyAutoJoinView, IRallyViewState } from '../application/RallyViewState';
import { RALLY_TEXT, autoJoinCloseReasonText, formatRallyRemain } from './RallyText';

const { ccclass, property } = _decorator;

export interface IAutoJoinPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('AutoJoinPopup')
export class AutoJoinPopup extends PopupBase {
    static prefabPath = 'ui/AutoJoinPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private statusLabel: Label = null!;
    @property(Label) private remainLabel: Label = null!;
    @property(Label) private countLabel: Label = null!;
    @property(Label) private prepaidLabel: Label = null!;
    @property(Label) private refundLabel: Label = null!;
    @property(Label) private lineupLabel: Label = null!;
    @property({ type: [Label] }) private typeLabels: Label[] = [];
    @property({ type: [Node] }) private typeRows: Node[] = [];
    @property({ type: [Button] }) private typeButtons: Button[] = [];
    @property(Button) private countDecreaseButton: Button = null!;
    @property(Button) private countIncreaseButton: Button = null!;
    @property(Button) private lineupButton: Button = null!;
    @property(Button) private startButton: Button = null!;
    @property(Button) private stopButton: Button = null!;
    @property(Button) private closeButton: Button = null!;

    private eventScope = '';
    private view: IRallyAutoJoinView | null = null;
    private typeIds: number[] = [];
    private typeActionLabels: Array<Label | null> = [];

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.countDecreaseButton.node.on(Button.EventType.CLICK, this.onCountDecreaseButton, this);
        this.countIncreaseButton.node.on(Button.EventType.CLICK, this.onCountIncreaseButton, this);
        this.lineupButton.node.on(Button.EventType.CLICK, this.onLineupButton, this);
        this.startButton.node.on(Button.EventType.CLICK, this.onStartButton, this);
        this.stopButton.node.on(Button.EventType.CLICK, this.onStopButton, this);
        this.bindTypeButton(0);
        this.bindTypeButton(1);
        this.bindTypeButton(2);
        this.bindTypeButton(3);
        this.typeActionLabels = this.typeButtons.map((button) => button.node.getComponentInChildren(Label));
    }

    protected onOpen(userData?: IAutoJoinPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.typeIds = [];
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: RallyIntent.CloseAutoJoin });
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        const view = state?.autoJoin ?? null;
        this.view = view;
        this.titleLabel.string = RALLY_TEXT.autoJoinTitle;
        if (!view) {
            this.renderEmpty();
            return;
        }
        const closeText = view.open ? '' : autoJoinCloseReasonText(view.closeReason);
        this.statusLabel.string = view.open ? RALLY_TEXT.autoJoinOpen : closeText || RALLY_TEXT.autoJoinNotOpen;
        this.remainLabel.string = view.open ? `${RALLY_TEXT.autoJoinEndAt} ${formatRallyRemain(view.remainSeconds)}` : '';
        this.countLabel.string = view.open
            ? `${RALLY_TEXT.autoJoinUsed} ${view.usedCount}/${view.totalCount}`
            : `${RALLY_TEXT.autoJoinCount} ${view.count}/${view.maxCount}`;
        const cap = !view.open && view.staminaCap > 0 ? `/${view.staminaCap}` : '';
        this.prepaidLabel.string = `${RALLY_TEXT.autoJoinPrepaid} ${view.open ? view.prepaidStamina : view.prepaidPreview}${cap}`;
        this.refundLabel.string = view.open ? `${RALLY_TEXT.autoJoinRefund} ${view.refundPreview}` : '';
        this.lineupLabel.string = view.hasLineup ? RALLY_TEXT.autoJoinLineupReady : RALLY_TEXT.autoJoinLineupMissing;
        this.renderTypes(view);
        this.countDecreaseButton.node.active = !view.open;
        this.countDecreaseButton.interactable = !view.open && !view.pending && view.count > 0;
        this.countIncreaseButton.node.active = !view.open;
        this.countIncreaseButton.interactable = !view.open && !view.pending && view.count < view.maxCount;
        this.lineupButton.interactable = !view.pending;
        this.startButton.node.active = !view.open;
        this.startButton.interactable = view.canStart;
        this.stopButton.node.active = view.open;
        this.stopButton.interactable = view.canStop;
    }

    private renderEmpty(): void {
        this.statusLabel.string = '';
        this.remainLabel.string = '';
        this.countLabel.string = '';
        this.prepaidLabel.string = '';
        this.refundLabel.string = '';
        this.lineupLabel.string = '';
        for (const row of this.typeRows) row.active = false;
        for (const label of this.typeLabels) label.string = '';
        for (const button of this.typeButtons) button.node.active = false;
        this.countDecreaseButton.node.active = false;
        this.countIncreaseButton.node.active = false;
        this.lineupButton.interactable = false;
        this.startButton.node.active = false;
        this.stopButton.node.active = false;
        this.typeIds = [];
    }

    private renderTypes(view: IRallyAutoJoinView): void {
        this.typeIds = [];
        for (let index = 0; index < this.typeLabels.length; index += 1) {
            const option = view.types[index];
            const button = this.typeButtons[index];
            const row = this.typeRows[index];
            if (!option) {
                this.typeLabels[index].string = '';
                if (row) row.active = false;
                if (button) button.node.active = false;
                continue;
            }
            if (row) row.active = true;
            this.typeIds[index] = option.typeId;
            const parts = [option.name || `#${option.typeId}`];
            if (option.staminaCost > 0) parts.push(`消耗${option.staminaCost}`);
            if (view.open) parts.push(`${RALLY_TEXT.autoJoinQueue} ${option.queueCount}/${option.queueMax}`);
            else if (option.selected) parts.push('已选');
            this.typeLabels[index].string = parts.join(' · ');
            if (button) {
                button.node.active = true;
                button.interactable = !view.open && !view.pending;
                const caption = this.typeActionLabels[index];
                if (caption) caption.string = option.selected ? '已选' : '选择';
            }
        }
    }

    private bindTypeButton(slot: number): void {
        const button = this.typeButtons[slot];
        if (!button) return;
        if (slot === 0) button.node.on(Button.EventType.CLICK, this.onTypeSlot0, this);
        else if (slot === 1) button.node.on(Button.EventType.CLICK, this.onTypeSlot1, this);
        else if (slot === 2) button.node.on(Button.EventType.CLICK, this.onTypeSlot2, this);
        else button.node.on(Button.EventType.CLICK, this.onTypeSlot3, this);
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private toggleType(slot: number): void {
        const typeId = this.typeIds[slot];
        if (!typeId || !this.view || this.view.pending) return;
        this.sendIntent({ kind: RallyIntent.ToggleAutoJoinType, typeId });
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onCountDecreaseButton(): void { if (this.view && this.view.count > 0) this.sendIntent({ kind: RallyIntent.SetAutoJoinCount, count: this.view.count - 1 }); }
    private onCountIncreaseButton(): void { if (this.view && this.view.count < this.view.maxCount) this.sendIntent({ kind: RallyIntent.SetAutoJoinCount, count: this.view.count + 1 }); }
    private onLineupButton(): void { this.sendIntent({ kind: RallyIntent.RefreshAutoJoinLineup }); }
    private onStartButton(): void { if (this.view?.canStart) this.sendIntent({ kind: RallyIntent.StartAutoJoin }); }
    private onStopButton(): void { if (this.view?.canStop) this.sendIntent({ kind: RallyIntent.StopAutoJoin }); }
    private onTypeSlot0(): void { this.toggleType(0); }
    private onTypeSlot1(): void { this.toggleType(1); }
    private onTypeSlot2(): void { this.toggleType(2); }
    private onTypeSlot3(): void { this.toggleType(3); }
}