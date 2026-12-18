import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestActivityJson extends RequestMsg<CmdActivityJsonReqMsg, CmdActivityJsonRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdActivityJsonReqMsg';
    }
}

export class RequestActivityLimitTimeInfo extends RequestMsg<
    CmdActivityLimitTimeInfoReqMsg,
    CmdActivityLimitTimeInfoRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdActivityLimitTimeInfoReqMsg';
    }
}

export class RequestActivityLimitTimeTake extends RequestMsg<
    CmdActivityLimitTimeTakeReqMsg,
    CmdActivityLimitTimeTakeRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdActivityLimitTimeTakeReqMsg';
    }
}
