import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestRechargeDailyGetReward extends RequestMsg<
    CmdRechargeDailyGetRewardReqMsg,
    CmdRechargeDailyGetRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdRechargeDailyGetRewardReqMsg';
    }
}

export class RequestRechargeDailyGetAccReward extends RequestMsg<
    CmdRechargeDailyGetAccRewardReqMsg,
    CmdRechargeDailyGetAccRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdRechargeDailyGetAccRewardReqMsg';
    }
}
