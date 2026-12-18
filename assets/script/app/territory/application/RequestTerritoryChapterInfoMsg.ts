import { RequestMsg } from '../../../framework/net/RequestMsg';


export class RequestCityChapterInfo extends RequestMsg<
    CmdCityChapterInfoReqMsg,
    CmdCityChapterInfoRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdCityChapterInfoReqMsg';
    }
}
