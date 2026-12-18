import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestMonthCardBuy extends RequestMsg<
    CmdCardBuyReqMsg,
    CmdCardBuyRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCardBuyReqMsg';
    }
}

export class RequestTakeMonthCardReward extends RequestMsg<
    CmdTakeMonthCardActRewardReqMsg,
    CmdTakeMonthCardActRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeMonthCardActRewardReqMsg';
    }
}
