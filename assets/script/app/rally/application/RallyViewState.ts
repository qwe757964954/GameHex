import type { RallyAutoJoinModel } from '../model/RallyAutoJoinModel';
import { rallyManualJoinOpen, rallyDamageBonusFor, type IRallyDamageBonusTier } from '../model/RallyRules';
import type { RallyTeamModel } from '../model/RallyTeamModel';
import {
    RallyInviteTab,
    RallyUnitType,
    type IRallyConfig,
    type IRallyInvite,
    type IRallyInviteTarget,
    type IRallyListState,
} from '../model/RallyTypes';

export interface IRallyViewInput {
    readonly config: IRallyConfig;
    readonly team: RallyTeamModel;
    readonly autoJoin: RallyAutoJoinModel;
    readonly list: IRallyListState;
    readonly listVisible: boolean;
    readonly autoJoinVisible: boolean;
    readonly inviteVisible?: boolean;
    readonly inviteLoading?: boolean;
    readonly inviteTargets?: readonly IRallyInviteTarget[];
    readonly inviteTab?: RallyInviteTab;
    readonly invitedIds?: ReadonlySet<string>;
    readonly incomingInvite?: IRallyInvite | null;
    readonly now: number;
    readonly stamina: number;
    readonly teamBusy: boolean;
    readonly listBusy: boolean;
    readonly autoJoinBusy: boolean;
    readonly pendingTeamId: string;
    readonly targetName: (targetId: number) => string;
    readonly targetTiers: (targetId: number) => readonly IRallyDamageBonusTier[];
    readonly targetCoord?: (targetId: number) => string;
    readonly targetModelPath?: (targetId: number) => string;
    readonly lineupPower?: number | null;
}

export interface IRallyMemberView {
    readonly roleId: string;
    readonly name: string;
    readonly avatarId: string;
    readonly power: number;
    readonly level: number;
    readonly serverId: string;
    readonly unitType: RallyUnitType;
    readonly isLeader: boolean;
    readonly isSelf: boolean;
    readonly canKick: boolean;
}

export interface IRallyTeamView {
    readonly teamId: string;
    readonly targetId: number;
    readonly targetName: string;
    readonly targetLevel: number;
    readonly targetCoord: string;
    readonly targetModelPath?: string;
    readonly capacity: number;
    readonly curCount: number;
    readonly remainSeconds: number;
    readonly damageBonusPct: number;
    readonly leaderRewardReady: boolean;
    readonly isLeader: boolean;
    readonly isAutoJoinSeat: boolean;
    readonly canStart: boolean;
    readonly canDisband: boolean;
    readonly canQuit: boolean;
    readonly canInvite: boolean;
    readonly memberSlots: number;
    readonly freeSlots: number;
    readonly busy: boolean;
    readonly members: readonly IRallyMemberView[];
}

export interface IRallyListViewRow {
    readonly teamId: string;
    readonly targetId: number;
    readonly targetName: string;
    readonly targetLevel: number;
    readonly curCount: number;
    readonly capacity: number;
    readonly remainSeconds: number;
    readonly leaderName: string;
    readonly leaderPower: number;
    readonly damageBonusPct: number;
    readonly canJoin: boolean;
}

export interface IRallyListView {
    readonly visible: boolean;
    readonly loading: boolean;
    readonly loaded: boolean;
    readonly empty: boolean;
    readonly teams: readonly IRallyListViewRow[];
    readonly hasMore: boolean;
    readonly levelMin: number;
    readonly levelMax: number;
    readonly filterEnabled: boolean;
    readonly canStepFilter: boolean;
    readonly pendingTeamId: string;
    readonly canRefresh: boolean;
    readonly canLoadMore: boolean;
}

export interface IRallyAutoJoinTypeView {
    readonly typeId: number;
    readonly name: string;
    readonly staminaCost: number;
    readonly queueCount: number;
    readonly queueMax: number;
    readonly selected: boolean;
}

export interface IRallyAutoJoinView {
    readonly visible: boolean;
    readonly enabled: boolean;
    readonly open: boolean;
    readonly remainSeconds: number;
    readonly usedCount: number;
    readonly totalCount: number;
    readonly prepaidStamina: number;
    readonly refundPreview: number;
    readonly closeReason: number;
    readonly types: readonly IRallyAutoJoinTypeView[];
    readonly selectedTypes: readonly number[];
    readonly count: number;
    readonly maxCount: number;
    readonly configMaxCount: number;
    readonly selectedCost: number;
    readonly durationHours: number;
    readonly forbidFirstKill: boolean;
    readonly forbidUnlock: boolean;
    readonly prepaidPreview: number;
    readonly staminaCap: number;
    readonly hasLineup: boolean;
    readonly lineupPower?: number | null;
    readonly canStart: boolean;
    readonly canStop: boolean;
    readonly lineupLocked: boolean;
    readonly stamina: number;
    readonly pending: boolean;
}

export interface IRallyInviteTargetView {
    readonly roleId: string;
    readonly name: string;
    readonly level: number;
    readonly power: string;
    readonly online: boolean;
    readonly avatarId: string;
    readonly invited: boolean;
}

export interface IRallyInvitePickerView {
    readonly visible: boolean;
    readonly loading: boolean;
    readonly empty: boolean;
    readonly activeTab: RallyInviteTab;
    readonly targets: readonly IRallyInviteTargetView[];
    readonly canInvite: boolean;
    readonly canInviteAll: boolean;
}

export interface IRallyIncomingInviteView {
    readonly inviteId: string;
    readonly inviterName: string;
    readonly inviterPower: number;
    readonly targetId: number;
    readonly targetName: string;
    readonly busy: boolean;
}

export interface IRallyViewState {
    readonly team: IRallyTeamView | null;
    readonly list: IRallyListView;
    readonly autoJoin: IRallyAutoJoinView;
    readonly invitePicker: IRallyInvitePickerView;
    readonly incomingInvite: IRallyIncomingInviteView | null;
}

export function buildRallyViewState(input: IRallyViewInput): IRallyViewState {
    const { team, autoJoin, config, list } = input;
    const current = team.team;
    let teamView: IRallyTeamView | null = null;
    if (current) {
        const rewardMinMembers = config.battle.leaderRewardMinMembers > 0
            ? config.battle.leaderRewardMinMembers : current.capacity;
        teamView = {
            teamId: current.teamId,
            targetId: current.targetId,
            targetName: input.targetName(current.targetId),
            targetLevel: current.targetLevel,
            targetCoord: input.targetCoord ? input.targetCoord(current.targetId) : '',
            targetModelPath: input.targetModelPath?.(current.targetId) ?? '',
            capacity: current.capacity,
            curCount: current.curCount,
            remainSeconds: team.remainSeconds(),
            damageBonusPct: current.damageBonusPct,
            leaderRewardReady: current.members.length >= rewardMinMembers,
            isLeader: team.isLeader,
            isAutoJoinSeat: team.isAutoJoinSeat,
            canStart: team.canStart() && !input.teamBusy,
            canDisband: team.canDisband() && !input.teamBusy,
            canQuit: team.canQuit() && !input.teamBusy,
            canInvite: team.canInvite() && !input.teamBusy,
            memberSlots: team.memberSlots,
            freeSlots: team.freeSlots,
            busy: input.teamBusy,
            members: current.members.map((member) => ({
                roleId: member.roleId,
                name: member.name,
                avatarId: member.avatarId,
                power: member.power,
                level: member.level,
                serverId: member.serverId,
                unitType: member.unitType,
                isLeader: member.roleId === current.leaderId,
                isSelf: member.roleId === team.selfRoleId,
                canKick: team.canKick(member.roleId) && !input.teamBusy,
            })),
        };
    }
    const loaded = list.loaded;
    const listView: IRallyListView = {
        visible: input.listVisible,
        loading: list.loading,
        loaded,
        empty: loaded && list.teams.length === 0,
        teams: list.teams.map((row) => {
            const remainSeconds = Math.max(0, Math.ceil(row.expiresAt - input.now));
            return {
                teamId: row.teamId,
                targetId: row.targetId,
                targetName: input.targetName(row.targetId),
                targetLevel: row.targetLevel,
                curCount: row.curCount,
                capacity: row.capacity,
                remainSeconds,
                leaderName: row.leaderName,
                leaderPower: row.leaderPower,
                damageBonusPct: rallyDamageBonusFor(input.targetTiers(row.targetId), row.curCount, config.battle.rallyDamageBonusPct),
                canJoin: !current && !autoJoin.inBattle && rallyManualJoinOpen(config.targets.get(row.targetId))
                    && !input.listBusy && input.pendingTeamId === ''
                    && remainSeconds > 0 && row.curCount < row.capacity,
            };
        }),
        hasMore: list.hasMore,
        levelMin: list.filter.levelMin,
        levelMax: list.filter.levelMax,
        filterEnabled: config.battle.manualJoinFilterEnabled,
        canStepFilter: input.listVisible && config.battle.manualJoinFilterEnabled && !list.loading && !input.listBusy,
        pendingTeamId: input.pendingTeamId,
        canRefresh: input.listVisible && !list.loading && !input.listBusy,
        canLoadMore: input.listVisible && list.hasMore && list.nextCursor !== '' && !list.loading && !input.listBusy,
    };
    const maxCount = autoJoin.maxSelectable(input.stamina);
    const selected = autoJoin.draft;
    const selectedTypes = autoJoin.isOpen
        ? autoJoin.state?.joinTypes.map(type => type.typeId) ?? [] : selected.joinTypes;
    const autoJoinView: IRallyAutoJoinView = {
        visible: input.autoJoinVisible,
        enabled: config.battle.autoJoinEnabled,
        open: autoJoin.isOpen,
        remainSeconds: autoJoin.remainSeconds(),
        usedCount: autoJoin.usedCount,
        totalCount: autoJoin.totalCount,
        prepaidStamina: autoJoin.prepaidStamina,
        refundPreview: autoJoin.refundPreview(),
        closeReason: autoJoin.closeReason,
        types: autoJoin.typeOptions().map((type) => ({
            ...type,
            selected: selectedTypes.includes(type.typeId),
        })),
        selectedTypes,
        count: selected.count,
        maxCount,
        configMaxCount: config.battle.autoJoinMaxCount,
        selectedCost: autoJoin.selectedCost(),
        durationHours: config.battle.autoJoinDurationHours,
        forbidFirstKill: config.battle.autoJoinForbidFirstKill,
        forbidUnlock: config.battle.autoJoinForbidUnlock,
        prepaidPreview: autoJoin.prepaidPreview(),
        staminaCap: config.battle.autoJoinStaminaCap,
        hasLineup: selected.hasLineup,
        lineupPower: selected.hasLineup ? input.lineupPower ?? null : null,
        canStart: autoJoin.canStart(input.stamina, true) && !input.autoJoinBusy,
        canStop: autoJoin.canStop() && !input.autoJoinBusy,
        lineupLocked: autoJoin.isOpen,
        stamina: input.stamina,
        pending: input.autoJoinBusy,
    };
    const inviteTargets = input.inviteTargets ?? [];
    const invitedIds = input.invitedIds;
    const incoming = input.incomingInvite ?? null;
    const invitePicker: IRallyInvitePickerView = {
        visible: input.inviteVisible === true,
        loading: input.inviteLoading === true,
        empty: input.inviteLoading !== true && inviteTargets.length === 0,
        activeTab: input.inviteTab ?? RallyInviteTab.Friend,
        targets: inviteTargets.map((target) => ({
            roleId: target.roleId,
            name: target.name,
            level: target.level,
            power: target.power,
            online: target.online,
            avatarId: target.avatarId ?? '',
            invited: invitedIds?.has(target.roleId) === true,
        })),
        canInvite: !!teamView && teamView.canInvite,
        canInviteAll: !!teamView && teamView.canInvite
            && inviteTargets.some((target) => target.online && invitedIds?.has(target.roleId) !== true),
    };
    const incomingInvite: IRallyIncomingInviteView | null = incoming
        ? {
            inviteId: incoming.inviteId,
            inviterName: incoming.inviterName,
            inviterPower: incoming.inviterPower,
            targetId: incoming.battleId,
            targetName: input.targetName(incoming.battleId),
            busy: input.teamBusy || input.listBusy || input.autoJoinBusy,
        }
        : null;
    return { team: teamView, list: listView, autoJoin: autoJoinView, invitePicker, incomingInvite };
}
