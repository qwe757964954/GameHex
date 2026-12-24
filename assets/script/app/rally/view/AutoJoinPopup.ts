import { _decorator, Button, EventTouch, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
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

const SLIDER_SPAN = 332;
const SLIDER_LEFT = -166;
const QUEUE_ROW_COUNT = 4;
const TYPE_SLOT_COUNT = 4;
const _touchWorld = new Vec3();

export interface IAutoJoinPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('AutoJoinPopup')
export class AutoJoinPopup extends PopupBase {
    static prefabPath = 'ui/AutoJoinPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Node) private settingsRoot: Node = null!;
    @property(Node) private settingsTray: Node = null!;
    @property(Node) private settingsCard: Node = null!;
    @property(Node) private lineupCard: Node = null!;
    @property(Label) private statusLabel: Label = null!;
    @property(Label) private countLabel: Label = null!;
    @property(Label) private maxLimitLabel: Label = null!;
    @property(Button) private countDecreaseButton: Button = null!;
    @property(Button) private countIncreaseButton: Button = null!;
    @property(Node) private sliderTrack: Node = null!;
    @property(Sprite) private sliderFill: Sprite = null!;
    @property(Node) private sliderHandle: Node = null!;
    @property(Label) private prepaidLabel: Label = null!;
    @property(Label) private lineupTitleLabel: Label = null!;
    @property(Label) private lineupValueLabel: Label = null!;
    @property(Button) private lineupButton: Button = null!;
    @property(Label) private typesTitleLabel: Label = null!;
    @property({ type: [Node] }) private typeRows: Node[] = [];
    @property({ type: [Button] }) private typeButtons: Button[] = [];
    @property({ type: [Sprite] }) private typeCheckboxes: Sprite[] = [];
    @property({ type: [Label] }) private typeNameLabels: Label[] = [];
    @property({ type: [Label] }) private typeCostLabels: Label[] = [];
    @property({ type: [Node] }) private typeCostIcons: Node[] = [];
    @property(Button) private startButton: Button = null!;
    @property(Label) private footnoteLabel: Label = null!;

    @property(Node) private runningRoot: Node = null!;
    @property(Label) private runStatusLabel: Label = null!;
    @property(Label) private remainLabel: Label = null!;
    @property(Label) private summaryCountLabel: Label = null!;
    @property(Label) private summaryPrepaidLabel: Label = null!;
    @property(Label) private queueTitleLabel: Label = null!;
    @property({ type: [Node] }) private queueRows: Node[] = [];
    @property({ type: [Label] }) private queueNameLabels: Label[] = [];
    @property({ type: [Label] }) private queueDescLabels: Label[] = [];
    @property({ type: [Label] }) private queueCountLabels: Label[] = [];
    @property(Label) private noticeLabel: Label = null!;
    @property(Button) private runningLineupButton: Button = null!;
    @property(Button) private stopButton: Button = null!;
    @property(Button) private closeButton: Button = null!;
    @property(SpriteFrame) private checkboxUncheckedFrame: SpriteFrame = null!;
    @property(SpriteFrame) private checkboxCheckedFrame: SpriteFrame = null!;

    private eventScope = '';
    private view: IRallyAutoJoinView | null = null;
    private typeIds: number[] = [];
    private dragCount: number | null = null;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.countDecreaseButton.node.on(Button.EventType.CLICK, this.onCountDecreaseButton, this);
        this.countIncreaseButton.node.on(Button.EventType.CLICK, this.onCountIncreaseButton, this);
        this.lineupButton.node.on(Button.EventType.CLICK, this.onLineupButton, this);
        this.runningLineupButton.node.on(Button.EventType.CLICK, this.onLineupButton, this);
        this.startButton.node.on(Button.EventType.CLICK, this.onStartButton, this);
        this.stopButton.node.on(Button.EventType.CLICK, this.onStopButton, this);
        this.sliderTrack.on(Node.EventType.TOUCH_START, this.onSliderTouchStart, this);
        this.sliderTrack.on(Node.EventType.TOUCH_MOVE, this.onSliderTouchMove, this);
        this.sliderTrack.on(Node.EventType.TOUCH_END, this.onSliderTouchEnd, this);
        this.sliderTrack.on(Node.EventType.TOUCH_CANCEL, this.onSliderTouchCancel, this);
        this.bindTypeButton(0);
        this.bindTypeButton(1);
        this.bindTypeButton(2);
        this.bindTypeButton(3);
    }

    protected onOpen(userData?: IAutoJoinPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.typeIds = [];
        this.dragCount = null;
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
        this.settingsRoot.active = !view.open;
        this.runningRoot.active = view.open;
        this.startButton.interactable = view.canStart;
        this.lineupButton.interactable = !view.pending && !view.open;
        this.runningLineupButton.interactable = false;
        this.stopButton.interactable = view.canStop;
        if (view.open) {
            this.dragCount = null;
            this.renderRunning(view);
        } else {
            this.renderSettings(view);
        }
    }

    private renderEmpty(): void {
        this.settingsRoot.active = false;
        this.runningRoot.active = false;
        this.statusLabel.string = '';
        this.countLabel.string = '';
        this.maxLimitLabel.string = '';
        this.prepaidLabel.string = '';
        this.lineupValueLabel.string = '';
        this.remainLabel.string = '';
        this.summaryCountLabel.string = '';
        this.summaryPrepaidLabel.string = '';
        this.noticeLabel.string = '';
        for (let index = 0; index < TYPE_SLOT_COUNT; index += 1) {
            this.typeRows[index].active = false;
            this.typeButtons[index].interactable = false;
        }
        for (let index = 0; index < QUEUE_ROW_COUNT; index += 1) this.queueRows[index].active = false;
        this.countDecreaseButton.interactable = false;
        this.countIncreaseButton.interactable = false;
        this.startButton.interactable = false;
        this.stopButton.interactable = false;
        this.lineupButton.interactable = false;
        this.runningLineupButton.interactable = false;
        this.typeIds = [];
    }

    private renderSettings(view: IRallyAutoJoinView): void {
        this.layoutSettings(view.types.length);
        const closeText = autoJoinCloseReasonText(view.closeReason);
        this.statusLabel.string = closeText ? `当前状态：${closeText}` : RALLY_TEXT.autoJoinStatusOff;
        this.maxLimitLabel.string = `${RALLY_TEXT.autoJoinSingleCap} ${view.configMaxCount} ${RALLY_TEXT.autoJoinCountSuffix}`;
        this.lineupTitleLabel.string = RALLY_TEXT.autoJoinLineupTitle;
        this.lineupValueLabel.string = view.hasLineup
            ? view.lineupPower != null ? `当前阵容 · 战力 ${view.lineupPower}` : RALLY_TEXT.autoJoinLineupReady
            : RALLY_TEXT.autoJoinLineupMissing;
        this.typesTitleLabel.string = RALLY_TEXT.autoJoinTypesTitle;
        this.footnoteLabel.string = view.durationHours > 0
            ? `${RALLY_TEXT.autoJoinFootnote}（持续${view.durationHours}小时）`
            : RALLY_TEXT.autoJoinFootnote;
        const count = this.dragCount ?? view.count;
        this.countDecreaseButton.interactable = !view.pending && count > 0;
        this.countIncreaseButton.interactable = !view.pending && count < view.maxCount;
        this.renderSlider(view, count);
        this.renderTypes(view);
    }

    private layoutSettings(typeCount: number): void {
        const compact = typeCount > 1;
        this.settingsTray.setPosition(0, -8, 0);
        this.settingsTray.getComponent(UITransform).setContentSize(556, 604);
        this.settingsCard.setPosition(0, compact ? 202 : 164, 0);
        this.settingsCard.setScale(1, compact ? 0.8 : 1, 1);
        this.lineupCard.setPosition(0, compact ? 65 : -27, 0);
        this.lineupCard.setScale(1, compact ? 0.8 : 1, 1);
        this.typesTitleLabel.node.setPosition(-106, compact ? 0 : -127, 0);
        for (let index = 0; index < TYPE_SLOT_COUNT; index += 1) {
            const row = this.typeRows[index];
            row.setPosition(0, compact ? -50 - index * 70 : -210 - index * 109, 0);
            row.getComponent(UITransform).setContentSize(524, compact ? 66 : 106);
        }
    }

    private renderSlider(view: IRallyAutoJoinView, count: number): void {
        const max = Math.max(1, view.maxCount);
        const ratio = view.maxCount > 0 ? Math.min(1, Math.max(0, count / max)) : 0;
        const fillWidth = ratio * SLIDER_SPAN;
        this.sliderHandle.setPosition(SLIDER_LEFT + fillWidth, 0, 0);
        const fillTransform = this.sliderFill.node.getComponent(UITransform);
        if (fillTransform) fillTransform.setContentSize(fillWidth, fillTransform.height);
        this.sliderFill.node.active = fillWidth > 0;
        this.countLabel.string = `${RALLY_TEXT.autoJoinCount} ${count}/${view.maxCount}`;
        const raw = count * view.selectedCost;
        const preview = view.staminaCap > 0 ? Math.min(raw, view.staminaCap) : raw;
        const cap = view.staminaCap > 0
            ? `/${view.staminaCap}${preview === view.staminaCap ? RALLY_TEXT.autoJoinCapSuffix : ''}` : '';
        this.prepaidLabel.string = `${RALLY_TEXT.autoJoinPrepaid} ${preview}${cap}`;
    }

    private renderTypes(view: IRallyAutoJoinView): void {
        this.typeIds = [];
        for (let index = 0; index < TYPE_SLOT_COUNT; index += 1) {
            const option = view.types[index];
            const row = this.typeRows[index];
            row.active = !!option;
            const button = this.typeButtons[index];
            if (!option) {
                button.interactable = false;
                this.typeNameLabels[index].string = '';
                this.typeCostLabels[index].string = '';
                this.typeCostIcons[index].active = false;
                continue;
            }
            this.typeIds[index] = option.typeId;
            this.typeCheckboxes[index].spriteFrame = option.selected ? this.checkboxCheckedFrame : this.checkboxUncheckedFrame;
            this.typeNameLabels[index].string = option.name || `#${option.typeId}`;
            this.typeCostIcons[index].active = option.staminaCost > 0;
            this.typeCostLabels[index].string = `${RALLY_TEXT.autoJoinCost} ${option.staminaCost}`;
            button.interactable = !view.open && !view.pending;
        }
    }

    private renderRunning(view: IRallyAutoJoinView): void {
        this.runStatusLabel.string = RALLY_TEXT.autoJoinRunning;
        this.remainLabel.string = formatRallyRemain(view.remainSeconds);
        this.summaryCountLabel.string = `${RALLY_TEXT.autoJoinCount} ${view.usedCount}/${view.totalCount}`;
        this.summaryPrepaidLabel.string = `${RALLY_TEXT.autoJoinPrepaidPrefix} ${view.prepaidStamina}`;
        this.queueTitleLabel.string = RALLY_TEXT.autoJoinQueueTitle;
        const queueOptions = view.types.filter((option) => option.selected || option.queueCount > 0);
        const compact = queueOptions.length > 2;
        for (let index = 0; index < QUEUE_ROW_COUNT; index += 1) {
            const option = queueOptions[index];
            const row = this.queueRows[index];
            row.active = !!option;
            if (!option) continue;
            row.setPosition(0, compact ? 145 - index * 79 : 132 - index * 114, 0);
            row.getComponent(UITransform).setContentSize(524, compact ? 73 : 102);
            this.queueNameLabels[index].string = option.name || `#${option.typeId}`;
            this.queueDescLabels[index].string = `${RALLY_TEXT.autoJoinCost} ${option.staminaCost} · 奖励邮件发放`;
            this.queueCountLabels[index].string = `${RALLY_TEXT.autoJoinQueue} ${option.queueCount}/${option.queueMax}`;
        }
        this.noticeLabel.string = this.noticeText(view);
    }

    private noticeText(view: IRallyAutoJoinView): string {
        const parts: string[] = [];
        if (view.forbidFirstKill) parts.push(RALLY_TEXT.autoJoinForbidFirstKill);
        if (view.forbidUnlock) parts.push(RALLY_TEXT.autoJoinForbidUnlock);
        const prefix = parts.length > 0 ? `${RALLY_TEXT.autoJoinForbidLead}${parts.join('与')}；` : '';
        return `${prefix}${RALLY_TEXT.autoJoinNoticeBase}`;
    }

    private updateSliderFromTouch(event: EventTouch): void {
        const view = this.view;
        if (!view || view.open || view.pending || view.maxCount <= 0) return;
        const transform = this.sliderTrack.getComponent(UITransform);
        if (!transform) return;
        const ui = event.getUILocation();
        const local = transform.convertToNodeSpaceAR(_touchWorld.set(ui.x, ui.y, 0));
        const ratio = Math.min(1, Math.max(0, (local.x - SLIDER_LEFT) / SLIDER_SPAN));
        const count = Math.round(ratio * view.maxCount);
        this.dragCount = count;
        this.countDecreaseButton.interactable = !view.pending && count > 0;
        this.countIncreaseButton.interactable = !view.pending && count < view.maxCount;
        this.renderSlider(view, count);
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
        if (!typeId || !this.view || this.view.pending || this.view.open) return;
        this.sendIntent({ kind: RallyIntent.ToggleAutoJoinType, typeId });
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onSliderTouchStart(event: EventTouch): void { this.updateSliderFromTouch(event); }
    private onSliderTouchMove(event: EventTouch): void { this.updateSliderFromTouch(event); }
    private onSliderTouchEnd(): void {
        const count = this.dragCount;
        this.dragCount = null;
        if (count === null || !this.view || this.view.open || this.view.pending) return;
        this.sendIntent({ kind: RallyIntent.SetAutoJoinCount, count });
    }
    private onSliderTouchCancel(): void {
        if (this.dragCount === null) return;
        this.dragCount = null;
        if (this.view && !this.view.open) this.renderSlider(this.view, this.view.count);
    }
    private onCountDecreaseButton(): void { if (this.view && this.view.count > 0) this.sendIntent({ kind: RallyIntent.SetAutoJoinCount, count: this.view.count - 1 }); }
    private onCountIncreaseButton(): void { if (this.view && this.view.count < this.view.maxCount) this.sendIntent({ kind: RallyIntent.SetAutoJoinCount, count: this.view.count + 1 }); }
    private onLineupButton(): void { this.sendIntent({ kind: RallyIntent.EditAutoJoinLineup }); }
    private onStartButton(): void { if (this.view?.canStart) this.sendIntent({ kind: RallyIntent.StartAutoJoin }); }
    private onStopButton(): void { if (this.view?.canStop) this.sendIntent({ kind: RallyIntent.StopAutoJoin }); }
    private onTypeSlot0(): void { this.toggleType(0); }
    private onTypeSlot1(): void { this.toggleType(1); }
    private onTypeSlot2(): void { this.toggleType(2); }
    private onTypeSlot3(): void { this.toggleType(3); }
}
