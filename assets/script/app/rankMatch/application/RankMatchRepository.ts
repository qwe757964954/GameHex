import { RequestMsg } from '../../../framework/net/RequestMsg';
import type { ProtoInput } from '../../../framework/net/RequestMsg';
import { CmdRankMatchReportType, CmdRankType } from '../../generated/netProto/CmdInterface';
import { RequestGetRank } from '../../generated/requestMsg/RequestRankMsg';
import { readRoleRow } from '../../main/MainRoleRow';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../../net/ScopedNetSender';
import type { ScopedRequestOutcome } from '../../net/ScopedNetSender';
import { toIdString } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG, WRITE_TIMEOUT_MS } from '../../net/Timeouts';
import { rankMatchLeaderboardFromRoles } from '../model/RankMatchModel';
import type { IRankMatchLeaderboardSnapshot } from '../model/RankMatchModel';

interface IRankMatchProtocols {
    CmdRankMatchInfoReqMsg: [CmdRankMatchInfoReqMsg, CmdRankMatchInfoRspMsg];
    CmdRankMatchListReqMsg: [CmdRankMatchListReqMsg, CmdRankMatchListRspMsg];
    CmdRankMatchReportReqMsg: [CmdRankMatchReportReqMsg, CmdRankMatchReportRspMsg];
    CmdRankMatchSeasonInfoReqMsg: [CmdRankMatchSeasonInfoReqMsg, CmdRankMatchSeasonInfoRspMsg];
}

type RankMatchRequestName = keyof IRankMatchProtocols;

class RankMatchRequest<TName extends RankMatchRequestName>
    extends RequestMsg<IRankMatchProtocols[TName][0], IRankMatchProtocols[TName][1]> {
    constructor(
        private readonly name: TName,
        data: IRankMatchProtocols[TName][0] | ProtoInput<IRankMatchProtocols[TName][0]>,
        caller: object,
        receive: (reply: IRankMatchProtocols[TName][1]) => void,
    ) {
        super(data, caller, receive);
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return this.name;
    }
}

export class RankMatchRepository {
    private readonly sender: ScopedNetSender;

    constructor(private readonly caller: object) {
        this.sender = new ScopedNetSender(() => GameNet.instance, caller);
    }

    getInfo(): Promise<ScopedRequestOutcome<CmdRankMatchInfoRspMsg>> {
        return this.send('CmdRankMatchInfoReqMsg', {});
    }

    getOpponents(): Promise<ScopedRequestOutcome<CmdRankMatchListRspMsg>> {
        return this.send('CmdRankMatchListReqMsg', {});
    }

    refreshOpponents(): Promise<ScopedRequestOutcome<CmdRankMatchListRspMsg>> {
        return this.send('CmdRankMatchListReqMsg', { refresh: true }, true);
    }

    getLeaderboard(showNum: number): Promise<ScopedRequestOutcome<IRankMatchLeaderboardSnapshot>> {
        const safeShowNum = Number.isFinite(showNum) && showNum > 0 ? Math.floor(showNum) : 100;
        const roleId = toIdString(readRoleRow()?.id);
        const payload: ProtoInput<CmdGetRankReqMsg> = {
            rankType: CmdRankType.RANK_MATCH_RANK,
            showNum: safeShowNum,
            ...(roleId ? { unionId: roleId } : {}),
        };
        return this.sender.send<CmdGetRankRspMsg>(
            receive => new RequestGetRank(payload, this.caller, receive),
            {
                timeoutMs: READ_TIMEOUT_MS_LONG,
                expiresMs: READ_TIMEOUT_MS_LONG,
                allowRetry: true,
                tag: 'CmdGetRankReqMsg',
            },
        ).then(outcome => {
            if (outcome.status !== ScopedRequestStatus.Ok) return outcome;
            const info = outcome.response?.rankInfo ?? null;
            return {
                status: ScopedRequestStatus.Ok,
                response: rankMatchLeaderboardFromRoles(info?.rankList, info?.myRank, safeShowNum),
            };
        });
    }

    getReports(type: CmdRankMatchReportType, page: number, size: number): Promise<ScopedRequestOutcome<CmdRankMatchReportRspMsg>> {
        return this.send('CmdRankMatchReportReqMsg', { type, page, size });
    }

    getSeason(): Promise<ScopedRequestOutcome<CmdRankMatchSeasonInfoRspMsg>> {
        return this.send('CmdRankMatchSeasonInfoReqMsg', {});
    }

    dispose(): void {
        this.sender.dispose();
    }

    private send<TName extends RankMatchRequestName>(
        name: TName,
        data: IRankMatchProtocols[TName][0],
        writes = false,
    ): Promise<ScopedRequestOutcome<IRankMatchProtocols[TName][1]>> {
        const timeoutMs = writes ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS_LONG;
        return this.sender.send<IRankMatchProtocols[TName][1]>(
            receive => new RankMatchRequest(name, data, this.caller, receive),
            { timeoutMs, expiresMs: timeoutMs, allowRetry: !writes, tag: name },
        );
    }
}

export type RankMatchReader = Pick<RankMatchRepository,
    'getInfo' | 'getOpponents' | 'refreshOpponents' | 'getLeaderboard' | 'getReports' | 'getSeason' | 'dispose'>;
