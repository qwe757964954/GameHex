import type { RallyInviteTab } from '../model/RallyTypes';
import type { IRallyViewState } from './RallyViewState';

export const RallyUiEvent = Object.freeze({
    Intent: 'rally:ui-intent',
    Ready: 'rally:view-ready',
    Disposed: 'rally:view-disposed',
});

export const RallyViewEvent = Object.freeze({
    Render: 'rally:render',
    Command: 'rally:view-command',
});

let nextRallyEventScopeId = 0;

export function createRallyEventScope(): string {
    nextRallyEventScopeId += 1;
    return `rally-session-${nextRallyEventScopeId}`;
}

export enum RallyIntent {
    Start = 'start',
    Disband = 'disband',
    Quit = 'quit',
    Kick = 'kick',
    OpenList = 'openList',
    SetListFilter = 'setListFilter',
    StepListFilter = 'stepListFilter',
    RefreshList = 'refreshList',
    LoadMoreList = 'loadMoreList',
    Join = 'join',
    CloseList = 'closeList',
    OpenAutoJoin = 'openAutoJoin',
    ToggleAutoJoinType = 'toggleAutoJoinType',
    SetAutoJoinCount = 'setAutoJoinCount',
    RefreshAutoJoinLineup = 'refreshAutoJoinLineup',
    EditAutoJoinLineup = 'editAutoJoinLineup',
    StartAutoJoin = 'startAutoJoin',
    StopAutoJoin = 'stopAutoJoin',
    CloseAutoJoin = 'closeAutoJoin',
    Recruit = 'recruit',
    Invite = 'invite',
    InviteAllOnline = 'inviteAllOnline',
    SetInviteTab = 'setInviteTab',
    OpenInvite = 'openInvite',
    CloseInvite = 'closeInvite',
    DismissInvite = 'dismissInvite',
    ReplyInvite = 'replyInvite',
    RecruitJoin = 'recruitJoin',
}

export type RallyIntentEvent =
    | { readonly kind: RallyIntent.EditAutoJoinLineup }
    | { readonly kind: RallyIntent.Start | RallyIntent.Disband | RallyIntent.Quit | RallyIntent.RefreshList | RallyIntent.LoadMoreList | RallyIntent.CloseList | RallyIntent.OpenAutoJoin | RallyIntent.RefreshAutoJoinLineup | RallyIntent.StartAutoJoin | RallyIntent.StopAutoJoin | RallyIntent.CloseAutoJoin | RallyIntent.Recruit | RallyIntent.InviteAllOnline | RallyIntent.OpenInvite | RallyIntent.CloseInvite }
    | { readonly kind: RallyIntent.SetInviteTab; readonly tab: RallyInviteTab }
    | { readonly kind: RallyIntent.Kick; readonly memberId: string }
    | { readonly kind: RallyIntent.OpenList | RallyIntent.SetListFilter; readonly levelMin: number; readonly levelMax: number }
    | { readonly kind: RallyIntent.StepListFilter; readonly field: 'min' | 'max'; readonly delta: number }
    | { readonly kind: RallyIntent.Join; readonly teamId: string }
    | { readonly kind: RallyIntent.ToggleAutoJoinType; readonly typeId: number }
    | { readonly kind: RallyIntent.SetAutoJoinCount; readonly count: number }
    | { readonly kind: RallyIntent.Invite; readonly targetId: string }
    | { readonly kind: RallyIntent.DismissInvite; readonly inviteId: string }
    | { readonly kind: RallyIntent.ReplyInvite; readonly inviteId: string; readonly agree: boolean }
    | { readonly kind: RallyIntent.RecruitJoin; readonly roleId: string };

export interface IRallyIntentEvent {
    readonly intent: RallyIntentEvent;
    readonly scope?: string;
}

export enum RallyNotice {
    RequestInvalid = 'requestInvalid',
    RequestBusy = 'requestBusy',
    RequestOffline = 'requestOffline',
    RequestUnconfirmed = 'requestUnconfirmed',
    ActionUnavailable = 'actionUnavailable',
    TeamUnavailable = 'teamUnavailable',
    TeamDisbanded = 'teamDisbanded',
    TeamTimeout = 'teamTimeout',
    RemovedFromTeam = 'removedFromTeam',
    LineupMissing = 'lineupMissing',
    LineupLocked = 'lineupLocked',
    AutoJoinDisabled = 'autoJoinDisabled',
    AutoJoinCountInvalid = 'autoJoinCountInvalid',
    ListDisabled = 'listDisabled',
    BattleStartFailed = 'battleStartFailed',
    AutoJoinExpired = 'autoJoinExpired',
    AutoJoinCountUsed = 'autoJoinCountUsed',
    AutoJoinStopped = 'autoJoinStopped',
    InviteSent = 'inviteSent',
    InviteAllSent = 'inviteAllSent',
    InviteAllNone = 'inviteAllNone',
    InviteFailed = 'inviteFailed',
    RecruitSent = 'recruitSent',
    RecruitFailed = 'recruitFailed',
    InviteReplyFailed = 'inviteReplyFailed',
    RecruitJoinFailed = 'recruitJoinFailed',
}

export enum RallyViewCommand {
    Notice = 'notice',
    EditLineup = 'editLineup',
}

export type RallyViewCommandEvent =
    | { readonly kind: RallyViewCommand.EditLineup }
    | { readonly kind: RallyViewCommand.Notice; readonly notice: RallyNotice };

export interface IRallyViewCommandEvent {
    readonly command: RallyViewCommandEvent;
    readonly scope?: string;
}

export interface IRallyRenderEvent {
    readonly state: IRallyViewState;
    readonly scope?: string;
}
