import { RequestMsg } from '../../../framework/net/RequestMsg';


export class RequestTerritoryCellInfo extends RequestMsg<
    CmdCityChapterCellInfoReqMsg,
    CmdCityChapterCellInfoRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterCellInfoReqMsg';
    }
}

export class RequestTerritoryUnlockCell extends RequestMsg<
    CmdCityChapterUnlockCellReqMsg,
    CmdCityChapterUnlockCellRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterUnlockCellReqMsg';
    }
}

export class RequestTerritoryUpMonsterBoxLv extends RequestMsg<
    CmdCityChapterUpMonsterBoxLvReqMsg,
    CmdCityChapterUpMonsterBoxLvRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterUpMonsterBoxLvReqMsg';
    }
}

export class RequestTerritoryPassCell extends RequestMsg<
    CmdCityChapterPassCellReqMsg,
    CmdCityChapterPassCellRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterPassCellReqMsg';
    }
}

export class RequestTerritorySweep extends RequestMsg<
    CmdCityChapterSweepReqMsg,
    CmdCityChapterSweepRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterSweepReqMsg';
    }
}

export class RequestTerritoryIdleReward extends RequestMsg<
    CmdCityChapterIdleRewardReqMsg,
    CmdCityChapterIdleRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterIdleRewardReqMsg';
    }
}
