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
import type { IRallyInvitePickerView, IRallyViewState } from '../application/RallyViewState';
import { RALLY_TEXT } from './RallyText';

const { ccclass, property } = _decorator;

const INVITE_ROW_HEIGHT = 66;
const INVITE_ROW_PITCH = 76;
const INVITE_CONTENT_TOP_PAD = 8;
const INVITE_CONTENT_WIDTH = 560;
const INVITE_VIEW_HEIGHT = 460;

export interface IRallyInvitePopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyInvitePopup')
export class RallyInvitePopup extends PopupBase {
    static prefabPath = 'ui/RallyInvitePopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private hintLabel: Label = null!;
    @property(Label) private emptyLabel: Label = null!;
    @property({ type: [Label] }) private rowLabels: Label[] = [];
    @property({ type: [Node] }) private listRows: Node[] = [];
    @property({ type: [Button] }) private inviteButtons: Button[] = [];
    @property(Button) private closeButton: Button = null!;
    @property(Node) private listContent: Node = null!;
    @property(ScrollView) private listScroll: ScrollView = null!;

    private eventScope = '';
    private picker: IRallyInvitePickerView | null = null;
    private rowRoleIds: string[] = [];
    private firstRoleId = '';

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        for (const button of this.inviteButtons) {
            button.node.on(Button.EventType.CLICK, this.onInviteClick, this);
        }
    }

    protected onOpen(userData?: IRallyInvitePopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.rowRoleIds = [];
        this.firstRoleId = '';
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: RallyIntent.CloseInvite });
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        const picker = state?.invitePicker ?? null;
        this.picker = picker;
        this.titleLabel.string = RALLY_TEXT.inviteTitle;
        this.hintLabel.string = RALLY_TEXT.inviteHint;
        if (!picker) {
            this.renderEmpty(RALLY_TEXT.inviteEmpty);
            return;
        }
        this.renderRows(picker);
        this.emptyLabel.string = picker.loading
            ? RALLY_TEXT.inviteLoading
            : picker.empty ? RALLY_TEXT.inviteEmpty : '';
    }

    private renderEmpty(emptyText: string): void {
        this.emptyLabel.string = emptyText;
        for (const row of this.listRows) row.active = false;
        for (const label of this.rowLabels) label.string = '';
        for (const button of this.inviteButtons) button.node.active = false;
        this.layoutContent(0);
        this.rowRoleIds = [];
        this.firstRoleId = '';
    }

    private renderRows(picker: IRallyInvitePickerView): void {
        this.rowRoleIds = [];
        const count = Math.min(picker.targets.length, this.rowLabels.length);
        for (let index = 0; index < this.rowLabels.length; index += 1) {
            const target = picker.targets[index];
            const button = this.inviteButtons[index];
            const rowNode = this.listRows[index];
            if (rowNode) rowNode.active = !!target;
            if (!target) {
                this.rowLabels[index].string = '';
                if (button) button.node.active = false;
                continue;
            }
            this.rowRoleIds[index] = target.roleId;
            const name = target.name || target.roleId;
            const state = target.online ? RALLY_TEXT.inviteOnline : RALLY_TEXT.inviteOffline;
            this.rowLabels[index].string = `${name} · Lv.${target.level} · `
                + `${RALLY_TEXT.inviteIncomingPower} ${target.power || '0'} · ${state}`;
            if (button) {
                button.node.active = true;
                button.interactable = picker.canInvite;
            }
        }
        this.layoutContent(count);
        const firstRoleId = count > 0 && picker.targets[0] ? picker.targets[0].roleId : '';
        if (firstRoleId !== this.firstRoleId) {
            this.firstRoleId = firstRoleId;
            if (!picker.loading) this.listScroll.scrollToTop(0);
        }
    }

    private layoutContent(count: number): void {
        const transform = this.listContent.getComponent(UITransform);
        if (!transform) return;
        const gap = INVITE_ROW_PITCH - INVITE_ROW_HEIGHT;
        const height = count > 0
            ? Math.max(INVITE_VIEW_HEIGHT, INVITE_CONTENT_TOP_PAD * 2 + count * INVITE_ROW_HEIGHT + (count - 1) * gap)
            : INVITE_VIEW_HEIGHT;
        transform.setContentSize(INVITE_CONTENT_WIDTH, height);
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private onCloseButton(): void { this.closeByButton(); }

    private onInviteClick(button: Button): void {
        const slot = this.inviteButtons.indexOf(button);
        if (slot < 0) return;
        this.invite(slot);
    }

    private invite(slot: number): void {
        const target = this.picker?.targets[slot];
        const roleId = this.rowRoleIds[slot];
        if (!target || !roleId || !this.picker?.canInvite) return;
        this.sendIntent({ kind: RallyIntent.Invite, targetId: roleId });
    }
}