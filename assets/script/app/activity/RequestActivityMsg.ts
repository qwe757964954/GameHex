import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestTakeDayChallengeActReward extends RequestMsg<
    CmdTakeDayChallengeActRewardReqMsg,
    CmdTakeDayChallengeActRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeDayChallengeActRewardReqMsg';
    }
}

export class RequestTakeDayActProgressReward extends RequestMsg<
    CmdTakeDayActProgressRewardReqMsg,
    CmdTakeDayActProgressRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeDayActProgressRewardReqMsg';
    }
}
