import { _decorator, Button, Label, Node, Sprite, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { FriendAvatarLoader } from '../../friend/FriendAvatar';
import { CardUnitPreview } from '../../card/CardUnitPreview';
import { loadBigMapMonsterModel } from '../../bigmap/application/BigMapArtLoader';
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
import { RALLY_TEXT, formatRallyRemain } from './RallyText';

const { ccclass, property } = _decorator;

const MEMBER_SLOT_COUNT = 4;
const TRAY_ROW_TOP_Y = 171;
const TRAY_ROW_PITCH = 114;
const MEMBER_TEXT_LEFT = -140;
const MEMBER_TEXT_WIDTH = 272;
const MEMBER_TAG_Y = 18;
const TAG_GAP = 6;
const SERVER_TAG_WIDTH = 64;
const LEADER_TAG_WIDTH = 80;
const AUTO_TAG_WIDTH = 64;

export interface IRallyTeamPopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyTeamPopup')
export class RallyTeamPopup extends PopupBase {
    static prefabPath = 'ui/RallyTeamPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private bonusLabel: Label = null!;
    @property(Label) private bonusValueLabel: Label = null!;
    @property(Label) private countdownLabel: Label = null!;
    @property(Label) private targetNameLabel: Label = null!;
    @property(Sprite) private targetPortrait: Sprite = null!;
    @property(Label) private targetLevelLabel: Label = null!;
    @property(Node) private targetCoordTag: Node = null!;
    @property(Label) private targetCoordLabel: Label = null!;
    @property(Node) private targetStateReadyTag: Node = null!;
    @property(Label) private targetStateReadyLabel: Label = null!;
    @property(Node) private targetStateWaitingTag: Node = null!;
    @property(Label) private targetStateWaitingLabel: Label = null!;

    @property({ type: [Node] }) private memberRows: Node[] = [];
    @property({ type: [Sprite] }) private memberAvatarSprites: Sprite[] = [];
    @property({ type: [Button] }) private kickButtons: Button[] = [];
    @property({ type: [Node] }) private memberLevelBadges: Node[] = [];
    @property({ type: [Label] }) private memberLevelLabels: Label[] = [];
    @property({ type: [Node] }) private memberOnlineDots: Node[] = [];
    @property({ type: [Label] }) private memberNameLabels: Label[] = [];
    @property({ type: [Node] }) private memberServerTags: Node[] = [];
    @property({ type: [Label] }) private memberServerLabels: Label[] = [];
    @property({ type: [Node] }) private memberLeaderTags: Node[] = [];
    @property({ type: [Node] }) private memberAutoTags: Node[] = [];
    @property({ type: [Label] }) private memberPowerLabels: Label[] = [];
    @property({ type: [Node] }) private memberReadyTags: Node[] = [];
    @property({ type: [Node] }) private memberAssistTags: Node[] = [];
    @property({ type: [Button] }) private disbandButtons: Button[] = [];
    @property({ type: [Button] }) private quitButtons: Button[] = [];

    @property(Button) private inviteButton: Button = null!;
    @property(Button) private autoJoinButton: Button = null!;
    @property(Button) private startButton: Button = null!;
    @property(Button) private closeButton: Button = null!;

    private eventScope = '';
    private team: IRallyTeamView | null = null;
    private kickMemberIds: string[] = [];
    private avatarSprites: Array<Sprite | null> = [];
    private avatarLoaders: FriendAvatarLoader[] = [];
    private targetPreview: CardUnitPreview | null = null;
    private targetModelPath = '';

    protected onInit(): void {
        this.targetPreview = new CardUnitPreview(this.targetPortrait, 78);
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.startButton.node.on(Button.EventType.CLICK, this.onStartButton, this);
        this.autoJoinButton.node.on(Button.EventType.CLICK, this.onAutoJoinButton, this);
        this.inviteButton.node.on(Button.EventType.CLICK, this.onInviteButton, this);
        this.bindKickButton(0);
        this.bindKickButton(1);
        this.bindKickButton(2);
        this.bindKickButton(3);
        this.bindDisbandButton(0);
        this.bindDisbandButton(1);
        this.bindDisbandButton(2);
        this.bindDisbandButton(3);
        this.bindQuitButton(0);
        this.bindQuitButton(1);
        this.bindQuitButton(2);
        this.bindQuitButton(3);
        this.avatarSprites = this.memberAvatarSprites;
        this.avatarLoaders = this.avatarSprites.map((sprite) => new FriendAvatarLoader(() => sprite));
    }

    protected onOpen(userData?: IRallyTeamPopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.targetPreview?.clear();
        this.targetModelPath = '';
        EventMgr.instance.offTarget(this);
        this.kickMemberIds = [];
        for (const loader of this.avatarLoaders) loader.invalidate();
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
        this.titleLabel.string = RALLY_TEXT.teamTitle;
        this.bonusLabel.string = RALLY_TEXT.teamBonusTitle;
        this.bonusValueLabel.string = `+${Math.max(0, team.damageBonusPct)}%`;
        this.countdownLabel.string = formatRallyRemain(team.remainSeconds);
        this.targetNameLabel.string = team.targetName;
        this.targetLevelLabel.string = `${RALLY_TEXT.levelPrefix}${team.targetLevel}`;
        this.targetCoordLabel.string = team.targetCoord;
        this.targetCoordTag.active = team.targetCoord !== '';
        this.renderTargetPortrait(team.targetModelPath ?? '');
        this.renderTargetState(team);
        this.startButton.node.active = team.isLeader;
        this.startButton.interactable = team.canStart;
        this.autoJoinButton.interactable = !team.busy;
        this.inviteButton.node.active = team.isLeader && team.freeSlots > 0;
        this.inviteButton.interactable = team.canInvite;
        const spacious = team.memberSlots <= 3;
        const rowTop = spacious ? 162 : TRAY_ROW_TOP_Y;
        const rowPitch = spacious ? 142 : TRAY_ROW_PITCH;
        const rowHeight = spacious ? 126 : 106;
        for (let index = 0; index < MEMBER_SLOT_COUNT; index += 1) {
            const row = this.memberRows[index];
            row.setPosition(0, rowTop - index * rowPitch, 0);
            row.getComponent(UITransform).setContentSize(524, rowHeight);
        }
        this.inviteButton.node.setPosition(0, rowTop - team.members.length * rowPitch, 0);
        this.inviteButton.node.getComponent(UITransform).setContentSize(524, rowHeight);
        this.renderMembers(team);
    }

    private renderEmpty(): void {
        this.renderTargetPortrait('');
        this.titleLabel.string = RALLY_TEXT.teamTitle;
        this.bonusLabel.string = '';
        this.bonusValueLabel.string = '';
        this.countdownLabel.string = '';
        this.targetNameLabel.string = '';
        this.targetLevelLabel.string = '';
        this.targetCoordTag.active = false;
        this.targetCoordLabel.string = '';
        this.targetStateReadyTag.active = false;
        this.targetStateWaitingTag.active = false;
        this.startButton.node.active = false;
        this.autoJoinButton.interactable = false;
        this.inviteButton.node.active = false;
        for (let index = 0; index < MEMBER_SLOT_COUNT; index += 1) {
            this.memberRows[index].active = false;
            this.kickButtons[index].interactable = false;
            this.quitButtons[index].node.active = false;
            this.disbandButtons[index].node.active = false;
        }
        this.kickMemberIds = [];
    }

    private renderTargetPortrait(path: string): void {
        if (this.targetModelPath === path) return;
        this.targetModelPath = path;
        this.targetPreview?.clear();
        this.targetPortrait.enabled = true;
        if (path) void this.loadTargetPortrait(path);
    }

    private async loadTargetPortrait(path: string): Promise<void> {
        const scope = this.resourceScope;
        try {
            const prefab = await loadBigMapMonsterModel(this.assets, scope, path);
            if (scope.disposed || !this.isValid || this.targetModelPath !== path) return;
            this.targetPreview?.show(prefab);
        } catch (error) {
            if (!scope.disposed && this.targetModelPath === path) console.warn('[RallyTeamPopup] 怪物模型加载失败', error);
        }
    }

    private renderTargetState(team: IRallyTeamView): void {
        const full = team.curCount >= team.capacity;
        const ready = full && team.leaderRewardReady;
        this.targetStateReadyTag.active = ready;
        this.targetStateWaitingTag.active = !ready;
        if (ready) {
            this.targetStateReadyLabel.string = `${RALLY_TEXT.teamStateFull} ${team.curCount}/${team.capacity} · ${RALLY_TEXT.teamRewardReady}`;
            return;
        }
        const missing = Math.max(0, team.capacity - team.curCount);
        this.targetStateWaitingLabel.string = full
            ? `${RALLY_TEXT.teamStateFull} ${team.curCount}/${team.capacity}`
            : `${RALLY_TEXT.teamRewardNeedPrefix} ${missing} ${RALLY_TEXT.teamRewardNeedSuffix}`;
    }

    private renderMembers(team: IRallyTeamView): void {
        this.kickMemberIds = [];
        for (let index = 0; index < MEMBER_SLOT_COUNT; index += 1) {
            const member = team.members[index];
            const row = this.memberRows[index];
            row.active = !!member;
            if (!member) {
                this.kickButtons[index].interactable = false;
                this.quitButtons[index].node.active = false;
                this.disbandButtons[index].node.active = false;
                this.memberNameLabels[index].string = '';
                this.memberPowerLabels[index].string = '';
                this.memberServerTags[index].active = false;
                this.memberLeaderTags[index].active = false;
                this.memberAutoTags[index].active = false;
                this.memberReadyTags[index].active = false;
                this.memberAssistTags[index].active = false;
                this.memberOnlineDots[index].active = false;
                this.memberLevelBadges[index].active = false;
                this.avatarLoaders[index]?.apply('');
                continue;
            }
            const isAutoJoin = member.unitType === RallyUnitType.AutoJoin;
            const canKick = member.canKick;
            this.kickMemberIds[index] = canKick ? member.roleId : '';
            this.kickButtons[index].interactable = canKick;
            this.memberNameLabels[index].string = member.name || member.roleId;
            this.memberPowerLabels[index].string = isAutoJoin
                ? `${RALLY_TEXT.teamPowerPrefix} ${member.power} · ${RALLY_TEXT.openAutoJoin}`
                : `${RALLY_TEXT.teamPowerPrefix} ${member.power}`;
            this.memberLevelLabels[index].string = member.level > 0 ? String(member.level) : '';
            this.memberLevelBadges[index].active = member.level > 0;
            this.memberOnlineDots[index].active = !isAutoJoin;
            this.renderMemberTags(index, member, isAutoJoin, team.members.find(row => row.isSelf)?.serverId ?? '');
            const showDisband = member.isLeader && team.isLeader;
            const showQuit = member.isSelf && !member.isLeader && !isAutoJoin;
            const showAssist = isAutoJoin;
            const showReady = !showDisband && !showQuit && !showAssist;
            this.disbandButtons[index].node.active = showDisband;
            this.disbandButtons[index].interactable = showDisband && team.canDisband;
            this.quitButtons[index].node.active = showQuit;
            this.quitButtons[index].interactable = showQuit && team.canQuit;
            this.memberAssistTags[index].active = showAssist;
            this.memberReadyTags[index].active = showReady;
            this.avatarLoaders[index]?.apply(member.avatarId);
        }
    }

    private renderMemberTags(index: number, member: IRallyTeamView['members'][number], isAutoJoin: boolean, selfServerId: string): void {
        const serverTag = this.memberServerTags[index];
        const leaderTag = this.memberLeaderTags[index];
        const autoTag = this.memberAutoTags[index];
        const hasServer = member.serverId !== '' && (member.isLeader || member.serverId !== selfServerId);
        serverTag.active = hasServer;
        leaderTag.active = member.isLeader;
        autoTag.active = isAutoJoin;
        if (hasServer) this.memberServerLabels[index].string = `${member.serverId}服`;
        const tagWidth = (hasServer ? SERVER_TAG_WIDTH + TAG_GAP : 0)
            + (member.isLeader ? LEADER_TAG_WIDTH + TAG_GAP : 0)
            + (isAutoJoin ? AUTO_TAG_WIDTH + TAG_GAP : 0);
        const nameWidth = MEMBER_TEXT_WIDTH - tagWidth;
        const nameNode = this.memberNameLabels[index].node;
        nameNode.getComponent(UITransform).setContentSize(nameWidth, 36);
        nameNode.setPosition(MEMBER_TEXT_LEFT + nameWidth / 2, MEMBER_TAG_Y, 0);
        let cursor = MEMBER_TEXT_LEFT + nameWidth;
        if (hasServer) {
            serverTag.setPosition(cursor + TAG_GAP + SERVER_TAG_WIDTH / 2, MEMBER_TAG_Y, 0);
            cursor += SERVER_TAG_WIDTH + TAG_GAP;
        }
        if (member.isLeader) {
            leaderTag.setPosition(cursor + TAG_GAP + LEADER_TAG_WIDTH / 2, MEMBER_TAG_Y, 0);
            cursor += LEADER_TAG_WIDTH + TAG_GAP;
        }
        if (isAutoJoin) {
            autoTag.setPosition(cursor + TAG_GAP + AUTO_TAG_WIDTH / 2, MEMBER_TAG_Y, 0);
        }
    }

    private bindKickButton(slot: number): void {
        const button = this.kickButtons[slot];
        if (!button) return;
        if (slot === 0) button.node.on(Button.EventType.CLICK, this.onKickSlot0, this);
        else if (slot === 1) button.node.on(Button.EventType.CLICK, this.onKickSlot1, this);
        else if (slot === 2) button.node.on(Button.EventType.CLICK, this.onKickSlot2, this);
        else button.node.on(Button.EventType.CLICK, this.onKickSlot3, this);
    }

    private bindDisbandButton(slot: number): void {
        const button = this.disbandButtons[slot];
        if (!button) return;
        if (slot === 0) button.node.on(Button.EventType.CLICK, this.onDisbandSlot0, this);
        else if (slot === 1) button.node.on(Button.EventType.CLICK, this.onDisbandSlot1, this);
        else if (slot === 2) button.node.on(Button.EventType.CLICK, this.onDisbandSlot2, this);
        else button.node.on(Button.EventType.CLICK, this.onDisbandSlot3, this);
    }

    private bindQuitButton(slot: number): void {
        const button = this.quitButtons[slot];
        if (!button) return;
        if (slot === 0) button.node.on(Button.EventType.CLICK, this.onQuitSlot0, this);
        else if (slot === 1) button.node.on(Button.EventType.CLICK, this.onQuitSlot1, this);
        else if (slot === 2) button.node.on(Button.EventType.CLICK, this.onQuitSlot2, this);
        else button.node.on(Button.EventType.CLICK, this.onQuitSlot3, this);
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onStartButton(): void { if (this.team?.canStart) this.sendIntent({ kind: RallyIntent.Start }); }
    private onAutoJoinButton(): void { if (this.team && !this.team.busy) this.sendIntent({ kind: RallyIntent.OpenAutoJoin }); }
    private onInviteButton(): void { if (this.team?.canInvite) this.sendIntent({ kind: RallyIntent.OpenInvite }); }
    private onKickSlot0(): void { this.kick(0); }
    private onKickSlot1(): void { this.kick(1); }
    private onKickSlot2(): void { this.kick(2); }
    private onKickSlot3(): void { this.kick(3); }
    private onDisbandSlot0(): void { this.disband(0); }
    private onDisbandSlot1(): void { this.disband(1); }
    private onDisbandSlot2(): void { this.disband(2); }
    private onDisbandSlot3(): void { this.disband(3); }
    private onQuitSlot0(): void { this.quit(0); }
    private onQuitSlot1(): void { this.quit(1); }
    private onQuitSlot2(): void { this.quit(2); }
    private onQuitSlot3(): void { this.quit(3); }

    private kick(slot: number): void {
        const memberId = this.kickMemberIds[slot];
        if (memberId) this.sendIntent({ kind: RallyIntent.Kick, memberId });
    }

    private disband(slot: number): void {
        const member = this.team?.members[slot];
        if (!member || !member.isLeader || !this.team?.canDisband) return;
        this.sendIntent({ kind: RallyIntent.Disband });
    }

    private quit(slot: number): void {
        const member = this.team?.members[slot];
        if (!member || !member.isSelf || !this.team?.canQuit) return;
        this.sendIntent({ kind: RallyIntent.Quit });
    }
}
