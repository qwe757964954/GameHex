import { toCount, toIdString } from '../../../core/value/Coerce';
import {
    RALLY_MAX_PARTY_SIZE,
    RallyAutoJoinReason,
    RallyAutoJoinState,
    RallyBroReason,
    RallyTeamState,
    RallyUnitType,
    type IRallyAutoJoinServerState,
    type IRallyAutoJoinType,
    type IRallyInvite,
    type IRallyListPage,
    type IRallyMember,
    type IRallyTeam,
    type IRallyTeamBrief,
} from './RallyTypes';

export type RallyRsp<T> =
    | { readonly kind: 'ok'; readonly data: T }
    | { readonly kind: 'rejected' }
    | { readonly kind: 'invalid' };

export interface IRallyTeamBro {
    readonly teamId: string;
    readonly reason: RallyBroReason;
    readonly team: IRallyTeam | null;
}

export interface IRallyAutoJoinBro {
    readonly reason: RallyAutoJoinReason;
    readonly state: IRallyAutoJoinServerState;
}

type RawRow = Record<string, unknown>;

const UINT64_TEXT = /^[1-9]\d{0,19}$/;
const UINT64_MAX = '18446744073709551615';

function row(value: unknown): RawRow | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as RawRow : null;
}

function uint(value: unknown): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? value : null;
}

function optionalUint(source: RawRow, key: string): number | null {
    const value = source[key];
    if (value === undefined || value === null) return 0;
    return uint(value);
}

function uint64(value: unknown): string | null {
    const text = toIdString(value).trim();
    if (!UINT64_TEXT.test(text)) return null;
    if (text.length === 20 && text > UINT64_MAX) return null;
    return text;
}

function count(value: unknown): number | null {
    if (value === undefined || value === null) return 0;
    const parsed = toCount(value, Number.NaN);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function text(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function succOf(source: RawRow): 0 | 1 | null {
    const value = uint(source.succ);
    return value === 0 || value === 1 ? value : null;
}

function normalizeMember(value: unknown): IRallyMember | null {
    const source = row(value);
    if (!source) return null;
    const roleId = uint64(source.roleId);
    const unitType = uint(source.unitType);
    if (!roleId || (unitType !== RallyUnitType.Real && unitType !== RallyUnitType.AutoJoin)) return null;
    const role = source.role === undefined || source.role === null ? null : row(source.role);
    if (source.role !== undefined && source.role !== null && !role) return null;
    const power = role ? count(role.power) : 0;
    if (power === null) return null;
    const level = role ? count(role.level) : 0;
    if (level === null) return null;
    const serverId = role ? toIdString(role.selectServerId ?? role.serverId ?? '').trim() : '';
    return {
        roleId,
        unitType,
        name: role ? text(role.name) : '',
        avatarId: role ? toIdString(role.img ?? '') : '',
        power,
        level,
        serverId,
    };
}

function normalizeMembers(value: unknown): readonly IRallyMember[] | null {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) return null;
    const members: IRallyMember[] = [];
    const ids = new Set<string>();
    for (const entry of value) {
        const member = normalizeMember(entry);
        if (!member || ids.has(member.roleId)) return null;
        ids.add(member.roleId);
        members.push(member);
    }
    return members;
}

export function normalizeRallyTeam(value: unknown): IRallyTeam | null {
    const source = row(value);
    if (!source) return null;
    const teamId = uint64(source.teamId);
    const targetId = uint(source.targetId);
    const leaderId = uint64(source.leaderId);
    const capacity = uint(source.capacity);
    const state = uint(source.state);
    const targetLevel = optionalUint(source, 'targetLevel');
    const countdownEndAt = optionalUint(source, 'countdownEndAt');
    const damageBonusPct = optionalUint(source, 'damageBonusPct');
    const members = normalizeMembers(source.members);
    if (!teamId || !targetId || !leaderId || capacity === null || capacity < 1 || capacity > RALLY_MAX_PARTY_SIZE
        || (state !== RallyTeamState.Gathering && state !== RallyTeamState.Fighting)
        || targetLevel === null || countdownEndAt === null || damageBonusPct === null || !members
        || members.length > capacity) return null;
    const rawCount = source.curCount;
    const curCount = rawCount === undefined || rawCount === null ? members.length : uint(rawCount);
    if (curCount === null || curCount > capacity) return null;
    if (members.length > 0 && curCount !== members.length) return null;
    return {
        teamId, targetId, leaderId, capacity, state, curCount, targetLevel,
        countdownEndAt, damageBonusPct, members,
    };
}

function normalizeBrief(value: unknown): IRallyTeamBrief | null {
    const source = row(value);
    if (!source) return null;
    const teamId = uint64(source.teamId);
    const targetId = uint(source.targetId);
    const targetLevel = optionalUint(source, 'targetLevel');
    const curCount = uint(source.curCount);
    const capacity = uint(source.capacity);
    const remainSeconds = optionalUint(source, 'remainSeconds');
    const leaderPower = count(source.leaderPower);
    if (!teamId || !targetId || targetLevel === null || curCount === null || capacity === null
        || capacity < 1 || capacity > RALLY_MAX_PARTY_SIZE || curCount > capacity
        || remainSeconds === null || leaderPower === null) return null;
    return {
        teamId, targetId, targetLevel, curCount, capacity, remainSeconds, leaderPower,
        leaderName: text(source.leaderName),
    };
}

function normalizeAutoJoinType(value: unknown): IRallyAutoJoinType | null {
    const source = row(value);
    if (!source) return null;
    const typeId = uint(source.typeId);
    if (!typeId) return null;
    const staminaCost = optionalUint(source, 'staminaCost');
    const queueCount = optionalUint(source, 'queueCount');
    const queueMax = optionalUint(source, 'queueMax');
    if (staminaCost === null || queueCount === null || queueMax === null) return null;
    return { typeId, name: text(source.name), staminaCost, queueCount, queueMax };
}

export function normalizeAutoJoinState(value: unknown): IRallyAutoJoinServerState | null {
    const source = row(value);
    if (!source) return null;
    const state = uint(source.state);
    const remainSeconds = optionalUint(source, 'remainSeconds');
    const usedCount = optionalUint(source, 'usedCount');
    const totalCount = optionalUint(source, 'totalCount');
    const prepaidStamina = optionalUint(source, 'prepaidStamina');
    const closeReason = optionalUint(source, 'closeReason');
    if ((state !== RallyAutoJoinState.Open && state !== RallyAutoJoinState.Closed)
        || remainSeconds === null || usedCount === null || totalCount === null
        || prepaidStamina === null || closeReason === null) return null;
    if (usedCount > totalCount) return null;
    const rawTypes = source.joinTypes;
    if (rawTypes !== undefined && rawTypes !== null && !Array.isArray(rawTypes)) return null;
    const joinTypes: IRallyAutoJoinType[] = [];
    for (const entry of Array.isArray(rawTypes) ? rawTypes : []) {
        const type = normalizeAutoJoinType(entry);
        if (!type) return null;
        joinTypes.push(type);
    }
    return { state, remainSeconds, usedCount, totalCount, prepaidStamina, joinTypes, closeReason };
}

export function normalizeRallyTeamRsp(value: unknown): RallyRsp<IRallyTeam> {
    const source = row(value);
    if (!source) return { kind: 'invalid' };
    const succ = succOf(source);
    if (succ === null) return { kind: 'invalid' };
    if (succ === 0) return { kind: 'rejected' };
    const team = normalizeRallyTeam(source.team);
    return team ? { kind: 'ok', data: team } : { kind: 'invalid' };
}

export function normalizeRallyAckRsp(value: unknown): RallyRsp<null> {
    const source = row(value);
    if (!source) return { kind: 'invalid' };
    const succ = succOf(source);
    if (succ === null) return { kind: 'invalid' };
    return succ === 1 ? { kind: 'ok', data: null } : { kind: 'rejected' };
}

export function normalizeRallyListRsp(value: unknown): RallyRsp<IRallyListPage> {
    const source = row(value);
    if (!source) return { kind: 'invalid' };
    const succ = succOf(source);
    if (succ === null) return { kind: 'invalid' };
    if (succ === 0) return { kind: 'rejected' };
    const rawTeams = source.teams;
    if (rawTeams !== undefined && rawTeams !== null && !Array.isArray(rawTeams)) return { kind: 'invalid' };
    const teams: IRallyTeamBrief[] = [];
    const ids = new Set<string>();
    for (const entry of Array.isArray(rawTeams) ? rawTeams : []) {
        const brief = normalizeBrief(entry);
        if (!brief || ids.has(brief.teamId)) return { kind: 'invalid' };
        ids.add(brief.teamId);
        teams.push(brief);
    }
    const hasMoreValue = source.hasMore;
    const hasMore = hasMoreValue === undefined || hasMoreValue === null ? 0 : uint(hasMoreValue);
    if (hasMore === null || hasMore > 1) return { kind: 'invalid' };
    let nextCursor = '';
    if (hasMore === 1) {
        const cursor = uint64(source.nextCursor);
        if (!cursor) return { kind: 'invalid' };
        nextCursor = cursor;
    }
    return { kind: 'ok', data: { teams, hasMore: hasMore === 1, nextCursor } };
}

export function normalizeAutoJoinRsp(value: unknown): RallyRsp<IRallyAutoJoinServerState> {
    const source = row(value);
    if (!source) return { kind: 'invalid' };
    const succ = succOf(source);
    if (succ === null) return { kind: 'invalid' };
    if (succ === 0) return { kind: 'rejected' };
    const state = normalizeAutoJoinState(source.state);
    return state ? { kind: 'ok', data: state } : { kind: 'invalid' };
}

export function normalizeRallyTeamBro(value: unknown): IRallyTeamBro | null {
    const source = row(value);
    if (!source) return null;
    const teamId = uint64(source.teamId);
    const reason = uint(source.reason);
    if (!teamId || reason === null || reason < RallyBroReason.Join || reason > RallyBroReason.LeaderChanged) return null;
    if (source.team === undefined || source.team === null) return { teamId, reason, team: null };
    const team = normalizeRallyTeam(source.team);
    if (!team || team.teamId !== teamId) return null;
    return { teamId, reason, team };
}

export function normalizeTeamInviteBro(value: unknown): IRallyInvite | null {
    const source = row(value);
    const info = source ? row(source.info) : null;
    const invite = info ? row(info.invite) : null;
    if (!info || !invite) return null;
    const inviteId = uint64(invite.roleId);
    const battleType = uint(info.battleType);
    const battleId = uint(info.battleId);
    const power = count(invite.power);
    if (!inviteId || !battleType || !battleId || power === null) return null;
    return { inviteId, inviterName: text(invite.name), inviterPower: power, battleType, battleId };
}

export function normalizeAutoJoinBro(value: unknown): IRallyAutoJoinBro | null {
    const source = row(value);
    if (!source) return null;
    const reason = uint(source.reason);
    if (reason === null || reason < RallyAutoJoinReason.Open || reason > RallyAutoJoinReason.Settled) return null;
    const state = normalizeAutoJoinState(source.state);
    if (!state) return null;
    return { reason, state };
}