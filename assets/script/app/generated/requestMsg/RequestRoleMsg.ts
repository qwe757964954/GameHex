import { RequestMsg } from "../../../framework/net/RequestMsg"

export class RequestRoleLogin extends RequestMsg<CmdRoleLoginReqMsg, CmdRoleLoginRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleLoginReqMsg"
    }
}

export class RequestRoleChangeName extends RequestMsg<CmdRoleChangeNameReqMsg, CmdRoleChangeNameRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleChangeNameReqMsg"
    }
}

export class RequestRoleChangeImg extends RequestMsg<CmdRoleChangeImgReqMsg, CmdRoleChangeImgRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleChangeImgReqMsg"
    }
}

export class RequestCodeExchange extends RequestMsg<CmdCodeExchangeReqMsg, CmdCodeExchangeRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdCodeExchangeReqMsg"
    }
}

export class RequestRoleWatchAdvert extends RequestMsg<CmdRoleWatchAdvertReqMsg, CmdRoleWatchAdvertRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleWatchAdvertReqMsg"
    }
}

export class RequestRoleInfoView extends RequestMsg<CmdRoleInfoViewReqMsg, CmdRoleInfoViewRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleInfoViewReqMsg"
    }
}

export class RequestRoleGuanKaGiftBuy extends RequestMsg<CmdRoleGuanKaGiftBuyReqMsg, CmdRoleGuanKaGiftBuyRspMsg>
{
    getReqMsgProtoName():ReqMsgProtoName
    {
        return "CmdRoleGuanKaGiftBuyReqMsg"
    }
}
