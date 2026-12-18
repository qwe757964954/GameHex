import { RequestMsg } from '../../framework/net/RequestMsg';
import { RequestShopBuy } from '../net/RequestShopMsg';
import { RequestRoleWatchAdvert } from '../generated/requestMsg/RequestRoleMsg';

export class RequestUnionDetail extends RequestMsg<CmdUnionDetailReqMsg, CmdUnionDetailRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionDetailReqMsg';
    }
}

export class RequestUnionLog extends RequestMsg<CmdUnionLogReqMsg, CmdUnionLogRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionLogReqMsg';
    }
}

export class RequestUnionList extends RequestMsg<CmdUnionListReqMsg, CmdUnionListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionListReqMsg';
    }
}

export class RequestUnionApplyList extends RequestMsg<CmdUnionApplyListReqMsg, CmdUnionApplyListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionApplyListReqMsg';
    }
}

export class RequestUnionSearch extends RequestMsg<CmdUnionSearchReqMsg, CmdUnionSearchRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionSearchReqMsg';
    }
}

export class RequestUnionKick extends RequestMsg<CmdUnionKickReqMsg, CmdUnionKickRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionKickReqMsg';
    }
}

export class RequestUnionAppoint extends RequestMsg<CmdUnionAppointReqMsg, CmdUnionAppointRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionAppointReqMsg';
    }
}

export class RequestUnionApproveJoin extends RequestMsg<CmdUnionApproveJoinReqMsg, CmdUnionApproveJoinRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionApproveJoinReqMsg';
    }
}

export class RequestUnionApproveJoinOneKey extends RequestMsg<CmdUnionApproveJoinOneKeyReqMsg, CmdUnionApproveJoinOneKeyRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionApproveJoinOneKeyReqMsg';
    }
}

export class RequestUnionQuit extends RequestMsg<CmdUnionQuitReqMsg, CmdUnionQuitRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionQuitReqMsg';
    }
}

export class RequestUnionSetQuickJoin extends RequestMsg<CmdUnionSetQuickJoinReqMsg, CmdUnionSetQuickJoinRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionSetQuickJoinReqMsg';
    }
}

export class RequestUnionEdit extends RequestMsg<CmdUnionEditReqMsg, CmdUnionEditRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionEditReqMsg';
    }
}

export class RequestUnionCreate extends RequestMsg<CmdUnionCreateReqMsg, CmdUnionCreateRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionCreateReqMsg';
    }
}

export class RequestUnionJoin extends RequestMsg<CmdUnionJoinReqMsg, CmdUnionJoinRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionJoinReqMsg';
    }
}

export class RequestUnionDonate extends RequestMsg<CmdUnionDonateReqMsg, CmdUnionDonateRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionDonateReqMsg';
    }
}

export class RequestUnionBargain extends RequestMsg<CmdUnionBargainReqMsg, CmdUnionBargainRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionBargainReqMsg';
    }
}

export { RequestShopBuy };

export const LEAGUE_SHOP_TYPE_UNION = 8;

export const LeagueACT_TYPE = {
    DISCOUNT: 1,
    NORTHERN_EXPEDITION: 2,
} as const;

export class RequestUnionActList extends RequestMsg<CmdUnionActListReqMsg, CmdUnionActListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionActListReqMsg';
    }
}

export class RequestUnionActDrum extends RequestMsg<CmdUnionActDrumReqMsg, CmdUnionActDrumRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionActDrumReqMsg';
    }
}

export class RequestUnionActSweep extends RequestMsg<CmdUnionActSweepReqMsg, CmdUnionActSweepRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdUnionActSweepReqMsg';
    }
}

export { RequestRoleWatchAdvert };

export class RequestTaskUnionGetReward extends RequestMsg<CmdTaskUnionGetRewardReqMsg, CmdTaskUnionGetRewardRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTaskUnionGetRewardReqMsg';
    }
}

export class RequestTaskUnionGetProgressReward extends RequestMsg<CmdTaskUnionGetProgressRewardReqMsg, CmdTaskUnionGetProgressRewardRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTaskUnionGetProgressRewardReqMsg';
    }
}

export class RequestGetRank extends RequestMsg<CmdGetRankReqMsg, CmdGetRankRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdGetRankReqMsg';
    }
}

export const LeagueEditType = {
    NAME: 1,
    WX: 2,
    NOTICE: 3,
    DECLARATION: 4,
} as const;
