import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestGiftShopBuy extends RequestMsg<
    CmdShopBuyReqMsg,
    CmdShopBuyRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdShopBuyReqMsg';
    }
}
