import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestHeartbeat extends RequestMsg<CmdSystemSyncTimeReqMsg, CmdSystemSyncTimeRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSystemSyncTimeReqMsg';
    }
}