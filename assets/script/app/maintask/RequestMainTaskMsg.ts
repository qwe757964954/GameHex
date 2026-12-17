import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestTakeMainTaskReward extends RequestMsg<
    CmdTakeMainTaskRewardReqMsg,
    CmdTakeMainTaskRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeMainTaskRewardReqMsg';
    }
}
