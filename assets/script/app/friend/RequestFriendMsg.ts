import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestFriendsApply extends RequestMsg<CmdFriendsApplyReqMsg, CmdFriendsApplyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsApplyReqMsg';
    }
}

export class RequestFriendsAdd extends RequestMsg<CmdFriendsAddReqMsg, CmdFriendsAddRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsAddReqMsg';
    }
}

export class RequestFriendsRefuse extends RequestMsg<CmdFriendsRefuseReqMsg, CmdFriendsRefuseRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsRefuseReqMsg';
    }
}

export class RequestFriendsRemove extends RequestMsg<CmdFriendsRemoveReqMsg, CmdFriendsRemoveRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsRemoveReqMsg';
    }
}

export class RequestFriendsBlack extends RequestMsg<CmdFriendsBlackReqMsg, CmdFriendsBlackRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsBlackReqMsg';
    }
}

export class RequestFriendBlackRemove extends RequestMsg<CmdFriendBlackRemoveReqMsg, CmdFriendBlackRemoveRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendBlackRemoveReqMsg';
    }
}

export class RequestFriendsSearch extends RequestMsg<CmdFriendsSearchReqMsg, CmdFriendsSearchRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendsSearchReqMsg';
    }
}

export class RequestFriendGetEnd extends RequestMsg<CmdFriendGetEndReqMsg, CmdFriendGetEndRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendGetEndReqMsg';
    }
}

export class RequestFriendGetEndOneKey extends RequestMsg<CmdFriendGetEndOneKeyReqMsg, CmdFriendGetEndOneKeyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendGetEndOneKeyReqMsg';
    }
}

export class RequestFriendSendEnd extends RequestMsg<CmdFriendSendEndReqMsg, CmdFriendSendEndRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendSendEndReqMsg';
    }
}

export class RequestFriendSendEndOneKey extends RequestMsg<CmdFriendSendEndOneKeyReqMsg, CmdFriendSendEndOneKeyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendSendEndOneKeyReqMsg';
    }
}

export class RequestdFriendAgreeOneKey extends RequestMsg<CmdFriendAgreeOneKeyReqMsg, CmdFriendAgreeOneKeyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendAgreeOneKeyReqMsg';
    }
}

export class RequestdFriendRefuseOneKey extends RequestMsg<CmdFriendRefuseOneKeyReqMsg, CmdFriendRefuseOneKeyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendRefuseOneKeyReqMsg';
    }
}

export class RequestdFriendRefreshSuggest extends RequestMsg<CmdFriendRefreshSuggestReqMsg, CmdFriendRefreshSuggestRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdFriendRefreshSuggestReqMsg';
    }
}
