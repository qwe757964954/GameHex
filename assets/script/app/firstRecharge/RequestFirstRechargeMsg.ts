import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestFirstRechargeBuy extends RequestMsg<
    CmdFirstRechargesBuyReqMsg,
    CmdFirstRechargesBuyRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFirstRechargesBuyReqMsg';
    }
}

export class RequestFirstRechargeReward extends RequestMsg<
    CmdFirstRechargeRewardReqMsg,
    CmdFirstRechargeRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFirstRechargeRewardReqMsg';
    }
}

export class RequestFirstRechargeOpen extends RequestMsg<
    CmdFirstRechargeOpenReqMsg,
    CmdFirstRechargeOpenRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFirstRechargeOpenReqMsg';
    }
}
