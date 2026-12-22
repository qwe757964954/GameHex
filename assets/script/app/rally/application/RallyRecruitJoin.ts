import { ResourceScope } from '../../../core/asset/ResourceScope';
import { ScopedRequestStatus } from '../../net/ScopedNetSender';
import { GameNetRallyGateway } from './GameNetRallyGateway';
import { resolveRallyLineupAttr } from './RallyLineup';

const UINT64_TEXT = /^[1-9]\d{0,19}$/;
const UINT64_MAX = '18446744073709551615';

export enum RallyRecruitJoinStatus {
    Ok = 'ok',
    LineupMissing = 'lineupMissing',
    Invalid = 'invalid',
    Offline = 'offline',
    Rejected = 'rejected',
    Failed = 'failed',
}

function validId(value: string): boolean {
    return UINT64_TEXT.test(value) && (value.length < 20 || value <= UINT64_MAX);
}

export async function submitRallyRecruitJoin(roleId: string): Promise<RallyRecruitJoinStatus> {
    if (typeof roleId !== 'string' || !validId(roleId)) return RallyRecruitJoinStatus.Invalid;
    const attr = resolveRallyLineupAttr();
    if (!attr) return RallyRecruitJoinStatus.LineupMissing;
    const scope = new ResourceScope('rally-recruit-join');
    const gateway = new GameNetRallyGateway(() => !scope.disposed, scope);
    try {
        const outcome = await gateway.recruitJoin(roleId, attr);
        if (outcome.status === ScopedRequestStatus.Rejected) return RallyRecruitJoinStatus.Rejected;
        if (outcome.status === ScopedRequestStatus.Offline) return RallyRecruitJoinStatus.Offline;
        if (outcome.status !== ScopedRequestStatus.Ok) return RallyRecruitJoinStatus.Failed;
        const row = outcome.response as { ret?: unknown } | null;
        if (!row || typeof row !== 'object') return RallyRecruitJoinStatus.Failed;
        const ret = Number(row.ret);
        if (!Number.isFinite(ret)) return RallyRecruitJoinStatus.Failed;
        return ret !== 0 ? RallyRecruitJoinStatus.Ok : RallyRecruitJoinStatus.Rejected;
    } catch {
        return RallyRecruitJoinStatus.Failed;
    } finally {
        gateway.dispose();
        scope.dispose();
    }
}