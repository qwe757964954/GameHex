import { RequestMsg } from '../../../framework/net/RequestMsg';

export class RequestSlgCampSimpleInfo extends RequestMsg<CmdSlgCampSimpleInfoReqMsg, CmdSlgCampSimpleInfoRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSlgCampSimpleInfoReqMsg';
    }
}

export class RequestSlgCampInfo extends RequestMsg<CmdSlgCampInfoReqMsg, CmdSlgCampInfoRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSlgCampInfoReqMsg';
    }
}

export class RequestSlgCampRoleInfos extends RequestMsg<CmdSlgCampRoleInfosReqMsg, CmdSlgCampRoleInfosRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSlgCampRoleInfosReqMsg';
    }
}

export class RequestSlgCampMove extends RequestMsg<CmdSlgCampMoveReqMsg, CmdSlgCampMoveRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdSlgCampMoveReqMsg';
    }
}
