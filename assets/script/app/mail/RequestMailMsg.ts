import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestMailList extends RequestMsg<CmdMailListReqMsg, CmdMailListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdMailListReqMsg';
    }
}

export class RequestMailRead extends RequestMsg<CmdMailReadReqMsg, CmdMailReadRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdMailReadReqMsg';
    }
}

export class RequestMailDelete extends RequestMsg<CmdMailDeleteReqMsg, CmdMailDeleteRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdMailDeleteReqMsg';
    }
}

export class RequestMailTakeReward extends RequestMsg<CmdMailTakeRewardReqMsg, CmdMailTakeRewardRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdMailTakeRewardReqMsg';
    }
}
