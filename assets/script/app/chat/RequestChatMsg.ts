import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestChatInit extends RequestMsg<CmdChatInitReqMsg, CmdChatInitRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdChatInitReqMsg';
    }
}

export class RequestChatSend extends RequestMsg<CmdChatSendReqMsg, CmdChatSendRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdChatSendReqMsg';
    }
}

export class RequestChatDelTarget extends RequestMsg<CmdChatDelTargetReqMsg, CmdChatDelTargetRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdChatDelTargetReqMsg';
    }
}

export class RequestTeamRecruitInit extends RequestMsg<CmdTeamRecruitInitReqMsg, CmdTeamRecruitInitRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTeamRecruitInitReqMsg';
    }
}
