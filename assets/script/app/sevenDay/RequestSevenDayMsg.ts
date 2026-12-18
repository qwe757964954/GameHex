import { RequestMsg, type ProtoInput } from '../../framework/net/RequestMsg';

export class RequestSevenDayInfo extends RequestMsg<
    CmdSevenDayInfoReqMsg,
    CmdSevenDayInfoRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSevenDayInfoReqMsg';
    }
}

export class RequestSevenDayTakeTaskReward extends RequestMsg<
    CmdSevenDayTakeTaskRewardReqMsg,
    CmdSevenDayTakeTaskRewardRspMsg
> {
    constructor(
        cmdReqMsg: ProtoInput<CmdSevenDayTakeTaskRewardReqMsg>,
        caller?: object,
        fCallback?: (rsp: CmdSevenDayTakeTaskRewardRspMsg) => void,
    ) {
        super(cmdReqMsg, caller, fCallback);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSevenDayTakeTaskRewardReqMsg';
    }
}

export class RequestSevenDayShopBuy extends RequestMsg<
    CmdSevenDayShopBuyReqMsg,
    CmdSevenDayShopBuyRspMsg
> {
    constructor(
        cmdReqMsg: ProtoInput<CmdSevenDayShopBuyReqMsg>,
        caller?: object,
        fCallback?: (rsp: CmdSevenDayShopBuyRspMsg) => void,
    ) {
        super(cmdReqMsg, caller, fCallback);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSevenDayShopBuyReqMsg';
    }
}

export class RequestSevenDayTakePointReward extends RequestMsg<
    CmdSevenDayTakePointRewardReqMsg,
    CmdSevenDayTakePointRewardRspMsg
> {
    constructor(
        cmdReqMsg: ProtoInput<CmdSevenDayTakePointRewardReqMsg>,
        caller?: object,
        fCallback?: (rsp: CmdSevenDayTakePointRewardRspMsg) => void,
    ) {
        super(cmdReqMsg, caller, fCallback);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSevenDayTakePointRewardReqMsg';
    }
}