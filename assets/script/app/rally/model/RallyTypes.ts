export const RALLY_MAX_PARTY_SIZE = 4;

export enum RallyTeamState {
    Gathering = 1,
    Fighting = 2,
}

export enum RallyUnitType {
    Real = 1,
    AutoJoin = 2,
}

export enum RallyBroReason {
    Join = 1,
    Leave = 2,
    Start = 3,
    Disband = 4,
    Timeout = 5,
    LeaderChanged = 6,
}

export enum RallyAutoJoinState {
    Open = 1,
    Closed = 2,
}

export enum RallyAutoJoinReason {
    Open = 1,
    Close = 2,
    Joined = 3,
    Settled = 4,
}

export enum RallyAutoJoinCloseReason {
    Expired = 1,
    CountUsed = 2,
    Manual = 3,
}

export enum RallyTeamPhase {
    Idle = 'idle',
    Gathering = 'gathering',
    Fighting = 'fighting',
}

export interface IRallyMember {
    readonly roleId: string;
    readonly unitType: RallyUnitType;
    readonly name: string;
    readonly avatarId: string;
    readonly power: number;
    readonly level: number;
    readonly serverId: string;
}

export interface IRallyTeam {
    readonly teamId: string;
    readonly targetId: number;
    readonly leaderId: string;
    readonly capacity: number;
    readonly state: RallyTeamState;
    readonly curCount: number;
    readonly targetLevel: number;
    readonly countdownEndAt: number;
    readonly damageBonusPct: number;
    readonly members: readonly IRallyMember[];
}

export interface IRallyTeamBrief {
    readonly teamId: string;
    readonly targetId: number;
    readonly targetLevel: number;
    readonly curCount: number;
    readonly capacity: number;
    readonly remainSeconds: number;
    readonly leaderPower: number;
    readonly leaderName: string;
}

export interface IRallyListPage {
    readonly teams: readonly IRallyTeamBrief[];
    readonly hasMore: boolean;
    readonly nextCursor: string;
}

export interface IRallyAutoJoinType {
    readonly typeId: number;
    readonly name: string;
    readonly staminaCost: number;
    readonly queueCount: number;
    readonly queueMax: number;
}

export interface IRallyInvite {
    readonly inviteId: string;
    readonly inviterName: string;
    readonly inviterPower: number;
    readonly battleType: number;
    readonly battleId: number;
}

export interface IRallyInviteTarget {
    readonly roleId: string;
    readonly name: string;
    readonly level: number;
    readonly power: string;
    readonly online: boolean;
    readonly avatarId?: string;
}

export enum RallyInviteTab {
    Friend = 'friend',
    Recommend = 'recommend',
}

export interface IRallyAutoJoinServerState {
    readonly state: RallyAutoJoinState;
    readonly remainSeconds: number;
    readonly usedCount: number;
    readonly totalCount: number;
    readonly prepaidStamina: number;
    readonly joinTypes: readonly IRallyAutoJoinType[];
    readonly closeReason: number;
}

export interface IRallyAutoJoinConfigType {
    readonly typeId: number;
    readonly name: string;
}

export interface IRallyLeaderReward {
    readonly resId: number;
    readonly number: number;
}

export interface IRallyBattleConfig {
    readonly cfgId: number;
    readonly teamSize: number;
    readonly rallyScope: number;
    readonly rallyCountdownSeconds: number;
    readonly allowImmediateBattle: boolean;
    readonly rallyDamageBonusPct: number;
    readonly manualJoinEnabled: boolean;
    readonly manualJoinFilterEnabled: boolean;
    readonly manualJoinListLimit: number;
    readonly autoJoinEnabled: boolean;
    readonly allowAutoJoinWhileInRallyTeam: boolean;
    readonly maxJoinQueues: number;
    readonly allowSameLineupMultiQueue: boolean;
    readonly autoJoinTypes: readonly IRallyAutoJoinConfigType[];
    readonly autoJoinMaxCount: number;
    readonly autoJoinDurationHours: number;
    readonly autoJoinStaminaCap: number;
    readonly autoJoinRefundUnused: boolean;
    readonly staminaRefundBeforeStart: boolean;
    readonly autoJoinForbidFirstKill: boolean;
    readonly autoJoinForbidUnlock: boolean;
    readonly mercenaryAllowed: boolean;
    readonly leaderReward: readonly IRallyLeaderReward[];
    readonly leaderRewardMinMembers: number;
    readonly matchTimeoutSeconds: number;
    readonly inviteTimeoutSeconds: number;
    readonly recruitCooldownSeconds: number;
    readonly recruitKeepSeconds: number;
    readonly autoJoinDevelopInterval: number;
    readonly soloFallback: boolean;
    readonly rewardMailId: number;
}

export interface IRallyTargetConfig {
    readonly targetId: number;
    readonly targetType: number;
    readonly openRally: number;
    readonly teamSize: number;
    readonly rallyCountdownSeconds: number;
    readonly allowAutoJoin: boolean;
    readonly allowManualJoin: boolean;
    readonly staminaCostOverride: number;
    readonly leaderReward: readonly IRallyLeaderReward[];
    readonly extraReward: readonly IRallyLeaderReward[];
    readonly mailId: number;
}

export interface IRallyConfig {
    readonly battle: IRallyBattleConfig;
    readonly targets: ReadonlyMap<number, IRallyTargetConfig>;
}

export interface IRallyListFilter {
    readonly levelMin: number;
    readonly levelMax: number;
}

export interface IRallyListRow extends IRallyTeamBrief {
    readonly expiresAt: number;
}

export interface IRallyListState {
    readonly teams: readonly IRallyListRow[];
    readonly hasMore: boolean;
    readonly nextCursor: string;
    readonly loaded: boolean;
    readonly loading: boolean;
    readonly filter: IRallyListFilter;
}

export interface IRallyAutoJoinDraft {
    readonly joinTypes: readonly number[];
    readonly count: number;
    readonly attr: CmdBattleRoleAttr | null;
}