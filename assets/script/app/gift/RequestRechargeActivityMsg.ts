import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestTakeRechargeGiftActReward extends RequestMsg<
    CmdTakeRechargeGiftActRewardReqMsg,
    CmdTakeRechargeGiftActRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeRechargeGiftActRewardReqMsg';
    }
}
