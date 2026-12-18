import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestCelebrationGetTargetReward extends RequestMsg<
    CmdCelebrationGetTargetRewardReqMsg,
    CmdCelebrationGetTargetRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCelebrationGetTargetRewardReqMsg';
    }
}

export class RequestCelebrationBuyShop extends RequestMsg<
    CmdCelebrationBuyShopGoodsReqMsg,
    CmdCelebrationBuyShopGoodsRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCelebrationBuyShopGoodsReqMsg';
    }
}
