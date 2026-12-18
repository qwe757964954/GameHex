import { RequestMsg } from '../../framework/net/RequestMsg';

export class RequestBattleTokenOpen extends RequestMsg<
    CmdBattleTokenOpenReqMsg,
    CmdBattleTokenOpenRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdBattleTokenOpenReqMsg';
    }
}

export class RequestBattleTokenTakeReward extends RequestMsg<
    CmdBattleTokenTakeRewardReqMsg,
    CmdBattleTokenTakeRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdBattleTokenTakeRewardReqMsg';
    }
}

export class RequestBattleTokenReset extends RequestMsg<
    CmdBattleTokenResetReqMsg,
    CmdBattleTokenResetRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdBattleTokenResetReqMsg';
    }
}
