import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestHangGetReward extends RequestMsg<
    CmdHangGetRewardReqMsg,
    CmdHangGetRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdHangGetRewardReqMsg';
    }
}

export class RequestHangQuick extends RequestMsg<CmdHangQuickReqMsg, CmdHangQuickRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdHangQuickReqMsg';
    }
}

export class RequestHangTime extends RequestMsg<CmdHangTimeReqMsg, CmdHangTimeRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdHangTimeReqMsg';
    }
}

export class RequestBattleSweep extends RequestMsg<CmdBattleSweepReqMsg, CmdBattleSweepRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdBattleSweepReqMsg';
    }
}
