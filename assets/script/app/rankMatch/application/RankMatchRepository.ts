import { RequestMsg } from '../../../framework/net/RequestMsg';
import type { ProtoInput } from '../../../framework/net/RequestMsg';
import { CmdRankMatchReportType } from '../../generated/netProto/CmdInterface';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender } from '../../net/RequestGuard';
import type { ScopedRequestOutcome } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG, WRITE_TIMEOUT_MS } from '../../net/Timeouts';

interface IRankMatchProtocols {
    CmdRankMatchInfoReqMsg: [CmdRankMatchInfoReqMsg, CmdRankMatchInfoRspMsg];
    CmdRankMatchListReqMsg: [CmdRankMatchListReqMsg, CmdRankMatchListRspMsg];
    CmdRankMatchRankListReqMsg: [CmdRankMatchRankListReqMsg, CmdRankMatchRankListRspMsg];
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

    getLeaderboard(page: number, size: number): Promise<ScopedRequestOutcome<CmdRankMatchRankListRspMsg>> {
        return this.send('CmdRankMatchRankListReqMsg', { page, size });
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
        // 预检过期后连队列中的请求也作废，扣费请求在发送后不得自动重发。
        return this.sender.send<IRankMatchProtocols[TName][1]>(
            receive => new RankMatchRequest(name, data, this.caller, receive),
            { timeoutMs, expiresMs: timeoutMs, allowRetry: !writes, tag: name },
        );
    }
}

export type RankMatchReader = Pick<RankMatchRepository,
    'getInfo' | 'getOpponents' | 'refreshOpponents' | 'getLeaderboard' | 'getReports' | 'getSeason' | 'dispose'>;
