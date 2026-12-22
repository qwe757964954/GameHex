import { ResourceScope } from '../../../core/asset/ResourceScope';
import { ScopedRequestStatus, type ScopedRequestOutcome } from '../../net/ScopedNetSender';
import {
    normalizeAutoJoinRsp,
    normalizeRallyAckRsp,
    normalizeRallyListRsp,
    normalizeRallyTeamRsp,
    type RallyRsp,
} from '../model/RallyProtocol';
import type {
    IRallyAutoJoinServerState,
    IRallyConfig,
    IRallyListFilter,
    IRallyListPage,
    IRallyListRow,
    IRallyListState,
    IRallyTeam,
} from '../model/RallyTypes';

export type IRallyGatewayOutcome = ScopedRequestOutcome<unknown>;

export interface IRallyGateway {
    dispose?(): void;
    create(targetId: number): Promise<IRallyGatewayOutcome>;
    list(levelMin: number, levelMax: number, cursor: string): Promise<IRallyGatewayOutcome>;
    join(teamId: string): Promise<IRallyGatewayOutcome>;
    start(teamId: string): Promise<IRallyGatewayOutcome>;
    disband(teamId: string): Promise<IRallyGatewayOutcome>;
    quit(teamId: string): Promise<IRallyGatewayOutcome>;
    kick(teamId: string, memberId: string): Promise<IRallyGatewayOutcome>;
    setAutoJoin(joinTypes: readonly number[], count: number, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome>;
    stopAutoJoin(): Promise<IRallyGatewayOutcome>;
    invite(targetId: string, battleType: number, battleId: number, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome>;
    replyInvite(inviteId: string, agree: boolean, attr: CmdBattleRoleAttr | null): Promise<IRallyGatewayOutcome>;
    recruitSend(battleType: number, battleId: number, attr: CmdBattleRoleAttr | null): Promise<IRallyGatewayOutcome>;
    recruitJoin(roleId: string, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome>;
}

export enum RallyRequestStatus {
    Ok = 'ok',
    Rejected = 'rejected',
    Invalid = 'invalid',
    Busy = 'busy',
    Offline = 'offline',
    Unconfirmed = 'unconfirmed',
    Disposed = 'disposed',
}

export type RallyResult<T> =
    | { readonly ok: true; readonly status: RallyRequestStatus.Ok; readonly data: T }
    | { readonly ok: false; readonly status: Exclude<RallyRequestStatus, RallyRequestStatus.Ok> };

const UINT64_TEXT = /^[1-9]\d{0,19}$/;
const UINT64_MAX = '18446744073709551615';
const CURSOR_TEXT = /^\d{1,20}$/;

function validId(value: string): boolean {
    return UINT64_TEXT.test(value) && (value.length < 20 || value <= UINT64_MAX);
}

function validCursor(value: string): boolean {
    return CURSOR_TEXT.test(value);
}

function validUint(value: number): boolean {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

function fail<T>(status: Exclude<RallyRequestStatus, RallyRequestStatus.Ok>): RallyResult<T> {
    return { ok: false, status };
}

function accepted<T>(data: T): RallyResult<T> {
    return { ok: true, status: RallyRequestStatus.Ok, data };
}

function mapRsp<T>(response: RallyRsp<T>): RallyResult<T> {
    if (response.kind === 'ok') return accepted(response.data);
    return fail(response.kind === 'rejected' ? RallyRequestStatus.Rejected : RallyRequestStatus.Invalid);
}

function emptyList(filter: IRallyListFilter): IRallyListState {
    return { teams: [], hasMore: false, nextCursor: '', loaded: false, loading: false, filter };
}

export class RallyRepository {
    readonly scope: ResourceScope;
    private list: IRallyListState = emptyList({ levelMin: 0, levelMax: 0 });
    private listTask: Promise<RallyResult<IRallyListPage>> | null = null;
    private listRevision = 0;
    private readonly listeners = new Set<() => void>();

    constructor(
        private readonly gateway: IRallyGateway,
        private readonly config: IRallyConfig,
        private readonly now: () => number,
        scope?: ResourceScope,
    ) {
        this.scope = scope ?? new ResourceScope('rally-repository');
        this.scope.defer(() => {
            this.gateway.dispose?.();
            this.listTask = null;
            this.listeners.clear();
        });
    }

    get listState(): IRallyListState {
        return this.list;
    }

    onListChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    async create(targetId: number): Promise<RallyResult<IRallyTeam>> {
        if (!validUint(targetId) || targetId === 0) return fail(RallyRequestStatus.Invalid);
        return this.teamCall(() => this.gateway.create(targetId));
    }

    async join(teamId: string): Promise<RallyResult<IRallyTeam>> {
        if (!validId(teamId)) return fail(RallyRequestStatus.Invalid);
        return this.teamCall(() => this.gateway.join(teamId));
    }

    start(teamId: string): Promise<RallyResult<null>> {
        if (!validId(teamId)) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.ackCall(() => this.gateway.start(teamId));
    }

    disband(teamId: string): Promise<RallyResult<null>> {
        if (!validId(teamId)) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.ackCall(() => this.gateway.disband(teamId));
    }

    quit(teamId: string): Promise<RallyResult<null>> {
        if (!validId(teamId)) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.ackCall(() => this.gateway.quit(teamId));
    }

    kick(teamId: string, memberId: string): Promise<RallyResult<null>> {
        if (!validId(teamId) || !validId(memberId)) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.ackCall(() => this.gateway.kick(teamId, memberId));
    }

    loadList(filter: IRallyListFilter): Promise<RallyResult<IRallyListPage>> {
        const normalized = this.normalizeFilter(filter);
        if (!normalized || !this.listEnabled()) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.fetchList(normalized, '0', true);
    }

    loadMore(): Promise<RallyResult<IRallyListPage>> {
        if (!this.listEnabled()) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        if (!this.list.hasMore || !this.list.nextCursor) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.fetchList(this.list.filter, this.list.nextCursor, false);
    }

    refreshList(): Promise<RallyResult<IRallyListPage>> {
        if (!this.listEnabled()) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.fetchList(this.list.filter, '0', true);
    }

    resetList(): void {
        this.listRevision += 1;
        this.listTask = null;
        this.list = emptyList(this.list.filter);
        this.emit();
    }

    async setAutoJoin(joinTypes: readonly number[], count: number, attr: CmdBattleRoleAttr | null): Promise<RallyResult<IRallyAutoJoinServerState>> {
        const types = Array.from(new Set(joinTypes));
        if (types.length === 0 || types.some((id) => !validUint(id) || id === 0)) return fail(RallyRequestStatus.Invalid);
        if (!validUint(count) || count === 0 || !attr) return fail(RallyRequestStatus.Invalid);
        const outcome = await this.request(() => this.gateway.setAutoJoin(types, count, attr));
        return this.autoJoinResult(outcome);
    }

    async stopAutoJoin(): Promise<RallyResult<IRallyAutoJoinServerState>> {
        const outcome = await this.request(() => this.gateway.stopAutoJoin());
        return this.autoJoinResult(outcome);
    }

    invite(targetId: string, battleType: number, battleId: number, attr: CmdBattleRoleAttr): Promise<RallyResult<boolean>> {
        if (!validId(targetId) || !validUint(battleType) || battleType === 0 || !validUint(battleId) || battleId === 0 || !attr) {
            return Promise.resolve(fail(RallyRequestStatus.Invalid));
        }
        return this.retCall(() => this.gateway.invite(targetId, battleType, battleId, attr));
    }

    replyInvite(inviteId: string, agree: boolean, attr: CmdBattleRoleAttr | null): Promise<RallyResult<boolean>> {
        if (!validId(inviteId)) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.retCall(() => this.gateway.replyInvite(inviteId, agree, attr));
    }

    recruitSend(battleType: number, battleId: number, attr: CmdBattleRoleAttr | null): Promise<RallyResult<boolean>> {
        if (!validUint(battleType) || battleType === 0 || !validUint(battleId) || battleId === 0) {
            return Promise.resolve(fail(RallyRequestStatus.Invalid));
        }
        return this.retCall(() => this.gateway.recruitSend(battleType, battleId, attr));
    }

    recruitJoin(roleId: string, attr: CmdBattleRoleAttr): Promise<RallyResult<boolean>> {
        if (!validId(roleId) || !attr) return Promise.resolve(fail(RallyRequestStatus.Invalid));
        return this.retCall(() => this.gateway.recruitJoin(roleId, attr));
    }

    dispose(): void {
        this.scope.dispose();
    }

    private listEnabled(): boolean {
        const battle = this.config.battle;
        return battle.manualJoinEnabled && battle.manualJoinListLimit > 0;
    }

    private normalizeFilter(filter: IRallyListFilter): IRallyListFilter | null {
        if (!this.config.battle.manualJoinFilterEnabled) return { levelMin: 0, levelMax: 0 };
        const levelMin = filter.levelMin;
        const levelMax = filter.levelMax;
        if (!validUint(levelMin) || !validUint(levelMax)) return null;
        if (levelMin > 0 && levelMax > 0 && levelMin > levelMax) return null;
        return { levelMin, levelMax };
    }

    private async fetchList(filter: IRallyListFilter, cursor: string, replace: boolean): Promise<RallyResult<IRallyListPage>> {
        if (this.scope.disposed) return fail(RallyRequestStatus.Disposed);
        if (this.listTask) return fail(RallyRequestStatus.Busy);
        if (!validCursor(cursor)) return fail(RallyRequestStatus.Invalid);
        const revision = ++this.listRevision;
        this.list = { ...this.list, loading: true };
        this.emit();
        const task = this.runList(filter, cursor, replace, revision);
        this.listTask = task;
        try {
            return await task;
        } finally {
            if (this.listTask === task) this.listTask = null;
        }
    }

    private async runList(
        filter: IRallyListFilter,
        cursor: string,
        replace: boolean,
        revision: number,
    ): Promise<RallyResult<IRallyListPage>> {
        const outcome = await this.request(() => this.gateway.list(filter.levelMin, filter.levelMax, cursor));
        if (this.scope.disposed) return fail(RallyRequestStatus.Disposed);
        if (revision !== this.listRevision) return fail(RallyRequestStatus.Unconfirmed);
        const result = this.decodeList(outcome, filter, cursor, replace);
        this.list = { ...this.list, loading: false };
        this.emit();
        return result;
    }

    private decodeList(
        outcome: IRallyGatewayOutcome,
        filter: IRallyListFilter,
        cursor: string,
        replace: boolean,
    ): RallyResult<IRallyListPage> {
        if (outcome.status !== ScopedRequestStatus.Ok) return fail(this.statusOf(outcome.status));
        const page = mapRsp(normalizeRallyListRsp(outcome.response));
        if (!page.ok) return page;
        const limit = this.config.battle.manualJoinListLimit;
        if (page.data.teams.length > limit) return fail(RallyRequestStatus.Invalid);
        if (!replace && cursor !== this.list.nextCursor) return fail(RallyRequestStatus.Invalid);
        const now = this.now();
        const rows: IRallyListRow[] = page.data.teams.map((team) => ({ ...team, expiresAt: now + team.remainSeconds }));
        const merged = replace ? rows : mergeRows(this.list.teams, rows);
        this.list = {
            teams: merged,
            hasMore: page.data.hasMore,
            nextCursor: page.data.hasMore ? page.data.nextCursor : '',
            loaded: true,
            loading: false,
            filter,
        };
        return page;
    }

    private async teamCall(call: () => Promise<IRallyGatewayOutcome>): Promise<RallyResult<IRallyTeam>> {
        const outcome = await this.request(call);
        if (outcome.status !== ScopedRequestStatus.Ok) return fail(this.statusOf(outcome.status));
        return mapRsp(normalizeRallyTeamRsp(outcome.response));
    }

    private async ackCall(call: () => Promise<IRallyGatewayOutcome>): Promise<RallyResult<null>> {
        const outcome = await this.request(call);
        if (outcome.status !== ScopedRequestStatus.Ok) return fail(this.statusOf(outcome.status));
        return mapRsp(normalizeRallyAckRsp(outcome.response));
    }

    private async autoJoinResult(outcome: IRallyGatewayOutcome): Promise<RallyResult<IRallyAutoJoinServerState>> {
        if (outcome.status !== ScopedRequestStatus.Ok) return fail(this.statusOf(outcome.status));
        return mapRsp(normalizeAutoJoinRsp(outcome.response));
    }

    private async retCall(call: () => Promise<IRallyGatewayOutcome>): Promise<RallyResult<boolean>> {
        const outcome = await this.request(call);
        if (outcome.status !== ScopedRequestStatus.Ok) return fail(this.statusOf(outcome.status));
        const row = outcome.response as { ret?: unknown } | null;
        if (!row || typeof row !== 'object') return fail(RallyRequestStatus.Invalid);
        const ret = Number(row.ret);
        if (!Number.isFinite(ret)) return fail(RallyRequestStatus.Invalid);
        return accepted(ret !== 0);
    }

    private async request(call: () => Promise<IRallyGatewayOutcome>): Promise<IRallyGatewayOutcome> {
        if (this.scope.disposed) return { status: ScopedRequestStatus.Offline };
        try {
            const outcome = await call();
            if (this.scope.disposed) return { status: ScopedRequestStatus.Unconfirmed };
            return outcome;
        } catch {
            return { status: ScopedRequestStatus.Unconfirmed };
        }
    }

    private statusOf(status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok>): Exclude<RallyRequestStatus, RallyRequestStatus.Ok> {
        if (status === ScopedRequestStatus.Rejected) return RallyRequestStatus.Rejected;
        if (status === ScopedRequestStatus.Offline) return RallyRequestStatus.Offline;
        return RallyRequestStatus.Unconfirmed;
    }

    private emit(): void {
        for (const listener of this.listeners) listener();
    }
}

function mergeRows(existing: readonly IRallyListRow[], incoming: readonly IRallyListRow[]): readonly IRallyListRow[] {
    const seen = new Set(existing.map((row) => row.teamId));
    const merged = [...existing];
    for (const row of incoming) {
        if (seen.has(row.teamId)) continue;
        seen.add(row.teamId);
        merged.push(row);
    }
    return merged;
}