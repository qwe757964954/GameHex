import { RequestMsg, type ProtoInput } from '../../../framework/net/RequestMsg';


export class RequestCityChapterTitleRewardInfo extends RequestMsg<
    CmdCityChapterTitleRewardInfoReqMsg,
    CmdCityChapterTitleRewardInfoRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterTitleRewardInfoReqMsg';
    }
}

export class RequestCityChapterTitleRewardGet extends RequestMsg<
    CmdCityChapterTitleRewardGetReqMsg,
    CmdCityChapterTitleRewardGetRspMsg
> {
    constructor(
        cmdReqMsg: ProtoInput<CmdCityChapterTitleRewardGetReqMsg>,
        caller?: object,
        fCallback?: (rsp: CmdCityChapterTitleRewardGetRspMsg) => void,
    ) {
        super(cmdReqMsg, caller, fCallback);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterTitleRewardGetReqMsg';
    }
}