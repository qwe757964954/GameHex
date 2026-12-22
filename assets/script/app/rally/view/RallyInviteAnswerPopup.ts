import { _decorator, Button, Label } from 'cc';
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
import type { IRallyIncomingInviteView, IRallyViewState } from '../application/RallyViewState';
import { RALLY_TEXT } from './RallyText';

const { ccclass, property } = _decorator;

export interface IRallyInviteAnswerPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyInviteAnswerPopup')
export class RallyInviteAnswerPopup extends PopupBase {
    static prefabPath = 'ui/RallyInviteAnswerPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private nameLabel: Label = null!;
    @property(Label) private detailLabel: Label = null!;
    @property(Button) private acceptButton: Button = null!;
    @property(Button) private declineButton: Button = null!;
    @property(Button) private closeButton: Button = null!;

    private eventScope = '';
    private invite: IRallyIncomingInviteView | null = null;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.acceptButton.node.on(Button.EventType.CLICK, this.onAcceptButton, this);
        this.declineButton.node.on(Button.EventType.CLICK, this.onDeclineButton, this);
    }

    protected onOpen(userData?: IRallyInviteAnswerPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        const inviteId = this.invite?.inviteId ?? '';
        this.invite = null;
        if (reason !== PopupCloseReason.Force && inviteId) this.sendIntent({ kind: RallyIntent.DismissInvite, inviteId });
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        const invite = state?.incomingInvite ?? null;
        this.invite = invite;
        this.titleLabel.string = RALLY_TEXT.inviteIncomingTitle;
        if (!invite) {
            this.nameLabel.string = '';
            this.detailLabel.string = '';
            this.acceptButton.interactable = false;
            this.declineButton.interactable = false;
            return;
        }
        const inviter = invite.inviterName || invite.inviteId;
        this.nameLabel.string = `${inviter} ${RALLY_TEXT.inviteIncomingJoined}`;
        const target = invite.targetName || `${RALLY_TEXT.inviteIncomingTarget} ${invite.targetId}`;
        this.detailLabel.string = `${target} · ${RALLY_TEXT.inviteIncomingPower} ${invite.inviterPower}`;
        this.acceptButton.interactable = !invite.busy;
        this.declineButton.interactable = !invite.busy;
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onAcceptButton(): void { this.reply(true); }
    private onDeclineButton(): void { this.reply(false); }

    private reply(agree: boolean): void {
        const invite = this.invite;
        if (!invite || invite.busy) return;
        this.sendIntent({ kind: RallyIntent.ReplyInvite, inviteId: invite.inviteId, agree });
    }
}