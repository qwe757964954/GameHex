import { RequestMsg } from '../../../framework/net/RequestMsg';

export class RequestRallyCreate extends RequestMsg<CmdRallyCreateReqMsg, CmdRallyCreateRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyCreateReqMsg'; }
}

export class RequestRallyList extends RequestMsg<CmdRallyListReqMsg, CmdRallyListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyListReqMsg'; }
}

export class RequestRallyJoin extends RequestMsg<CmdRallyJoinReqMsg, CmdRallyJoinRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyJoinReqMsg'; }
}

export class RequestRallyStart extends RequestMsg<CmdRallyStartReqMsg, CmdRallyStartRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyStartReqMsg'; }
}

export class RequestRallyDisband extends RequestMsg<CmdRallyDisbandReqMsg, CmdRallyDisbandRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyDisbandReqMsg'; }
}

export class RequestRallyQuit extends RequestMsg<CmdRallyQuitReqMsg, CmdRallyQuitRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyQuitReqMsg'; }
}

export class RequestRallyKick extends RequestMsg<CmdRallyKickReqMsg, CmdRallyKickRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdRallyKickReqMsg'; }
}

export class RequestAutoJoinSet extends RequestMsg<CmdAutoJoinSetReqMsg, CmdAutoJoinSetRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdAutoJoinSetReqMsg'; }
}

export class RequestAutoJoinStop extends RequestMsg<CmdAutoJoinStopReqMsg, CmdAutoJoinStopRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdAutoJoinStopReqMsg'; }
}

export class RequestTeamInvite extends RequestMsg<CmdTeamInviteReqMsg, CmdTeamInviteRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdTeamInviteReqMsg'; }
}

export class RequestTeamReplyInvite extends RequestMsg<CmdTeamReplyInviteReqMsg, CmdTeamReplyInviteRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdTeamReplyInviteReqMsg'; }
}

export class RequestTeamRecruitSend extends RequestMsg<CmdTeamRecruitSendReqMsg, CmdTeamRecruitSendRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdTeamRecruitSendReqMsg'; }
}

export class RequestTeamRecruitJoin extends RequestMsg<CmdTeamRecruitJoinReqMsg, CmdTeamRecruitJoinRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdTeamRecruitJoinReqMsg'; }
}