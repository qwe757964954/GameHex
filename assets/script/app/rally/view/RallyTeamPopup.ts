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
import type { IRallyTeamView, IRallyViewState } from '../application/RallyViewState';
import { RallyUnitType } from '../model/RallyTypes';
import { RALLY_TEXT, formatRallyRemain, formatRallyTeamBonus } from './RallyText';

const { ccclass, property } = _decorator;

export interface IRallyTeamPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyTeamPopup')
export class RallyTeamPopup extends PopupBase {
    static prefabPath = 'ui/RallyTeamPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private targetLabel: Label = null!;
    @property(Label) private countdownLabel: Label = null!;
    @property(Label) private bonusLabel: Label = null!;
    @property(Label) private stateLabel: Label = null!;
    @property({ type: [Label] }) private memberLabels: Label[] = [];
    @property({ type: [Node] }) private memberRows: Node[] = [];
    @property({ type: [Button] }) private kickButtons: Button[] = [];
    @property(Button) private closeButton: Button = null!;
    @property(Button) private startButton: Button = null!;
    @property(Button) private disbandButton: Button = null!;
    @property(Button) private quitButton: Button = null!;
    @property(Button) private inviteButton: Button = null!;
    @property(Button) private recruitButton: Button = null!;

    private eventScope = '';
    private team: IRallyTeamView | null = null;
    private kickMemberIds: string[] = [];

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.startButton.node.on(Button.EventType.CLICK, this.onStartButton, this);
        this.disbandButton.node.on(Button.EventType.CLICK, this.onDisbandButton, this);
        this.quitButton.node.on(Button.EventType.CLICK, this.onQuitButton, this);
        this.inviteButton.node.on(Button.EventType.CLICK, this.onInviteButton, this);
        this.recruitButton.node.on(Button.EventType.CLICK, this.onRecruitButton, this);
        this.bindKickButton(0);
        this.bindKickButton(1);
        this.bindKickButton(2);
    }

    protected onOpen(userData?: IRallyTeamPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(_reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.kickMemberIds = [];
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        const team = state?.team ?? null;
        this.team = team;
        if (!team) {
            this.renderEmpty();
            return;
        }
        this.titleLabel.string = team.targetName ? `${RALLY_TEXT.teamTitle} · ${team.targetName}` : RALLY_TEXT.teamTitle;
        this.targetLabel.string = `${RALLY_TEXT.target} Lv.${team.targetLevel}　${team.curCount}/${team.capacity}`;
        this.countdownLabel.string = `${RALLY_TEXT.countdown} ${formatRallyRemain(team.remainSeconds)}`;
        this.bonusLabel.string = formatRallyTeamBonus(team.damageBonusPct);
        this.stateLabel.string = team.isAutoJoinSeat
            ? RALLY_TEXT.autoJoinSeat
            : team.remainSeconds > 0 ? RALLY_TEXT.teamWaiting : RALLY_TEXT.teamStarted;
        this.startButton.node.active = team.isLeader;
        this.startButton.interactable = team.canStart;
        this.disbandButton.node.active = team.isLeader;
        this.disbandButton.interactable = team.canDisband;
        this.quitButton.node.active = !team.isLeader;
        this.quitButton.interactable = team.canQuit;
        this.inviteButton.node.active = team.isLeader;
        this.inviteButton.interactable = team.canInvite;
        this.recruitButton.node.active = team.isLeader;
        this.recruitButton.interactable = team.canInvite;
        this.renderMembers(team);
    }

    private renderEmpty(): void {
        this.titleLabel.string = RALLY_TEXT.teamTitle;
        this.targetLabel.string = '';
        this.countdownLabel.string = '';
        this.bonusLabel.string = '';
        this.stateLabel.string = '';
        this.startButton.node.active = false;
        this.disbandButton.node.active = false;
        this.quitButton.node.active = false;
        this.inviteButton.node.active = false;
        this.recruitButton.node.active = false;
        for (const row of this.memberRows) row.active = false;
        for (const label of this.memberLabels) label.string = '';
        for (const button of this.kickButtons) button.node.active = false;
        this.kickMemberIds = [];
    }

    private renderMembers(team: IRallyTeamView): void {
        this.kickMemberIds = [];
        for (let index = 0; index < this.memberLabels.length; index += 1) {
            const member = team.members[index];
            this.memberLabels[index].string = member ? this.memberText(member) : '';
            const row = this.memberRows[index];
            if (row) row.active = !!member;
        }
        const others = team.members.filter((member) => !member.isLeader);
        for (let slot = 0; slot < this.kickButtons.length; slot += 1) {
            const member = others[slot];
            const canKick = !!member && member.canKick;
            this.kickMemberIds[slot] = canKick && member ? member.roleId : '';
            this.kickButtons[slot].node.active = canKick;
            this.kickButtons[slot].interactable = canKick;
        }
    }

    private memberText(member: IRallyTeamView['members'][number]): string {
        const tags: string[] = [];
        if (member.isLeader) tags.push(RALLY_TEXT.leader);
        if (member.isSelf) tags.push('我');
        if (member.unitType === RallyUnitType.AutoJoin) tags.push(RALLY_TEXT.autoJoinSeat);
        const name = member.name || member.roleId;
        return tags.length > 0 ? `${name}（${tags.join('·')}）` : name;
    }

    private bindKickButton(slot: number): void {
        const button = this.kickButtons[slot];
        if (!button) return;
        if (slot === 0) button.node.on(Button.EventType.CLICK, this.onKickSlot0, this);
        else if (slot === 1) button.node.on(Button.EventType.CLICK, this.onKickSlot1, this);
        else button.node.on(Button.EventType.CLICK, this.onKickSlot2, this);
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onStartButton(): void { if (this.team?.canStart) this.sendIntent({ kind: RallyIntent.Start }); }
    private onDisbandButton(): void { if (this.team?.canDisband) this.sendIntent({ kind: RallyIntent.Disband }); }
    private onQuitButton(): void { if (this.team?.canQuit) this.sendIntent({ kind: RallyIntent.Quit }); }
    private onInviteButton(): void { if (this.team?.canInvite) this.sendIntent({ kind: RallyIntent.OpenInvite }); }
    private onRecruitButton(): void { if (this.team?.canInvite) this.sendIntent({ kind: RallyIntent.Recruit }); }
    private onKickSlot0(): void { this.kick(0); }
    private onKickSlot1(): void { this.kick(1); }
    private onKickSlot2(): void { this.kick(2); }

    private kick(slot: number): void {
        const memberId = this.kickMemberIds[slot];
        if (memberId) this.sendIntent({ kind: RallyIntent.Kick, memberId });
    }
}