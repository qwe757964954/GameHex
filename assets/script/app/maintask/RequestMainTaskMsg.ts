import { RequestMsg } from '../../framework/net/RequestMsg';

/**
 * 领奖请求：`CmdTakeMainTaskRewardReqMsg { resId }` → `CmdTakeMainTaskRewardRspMsg`（MessageId 已登记）。
 * 回包后任务状态由 `CmdTask` 缓存推送更新，本类不做本地覆盖。
 */

/** 领取主线任务奖励。 */
export class RequestTakeMainTaskReward extends RequestMsg<
    CmdTakeMainTaskRewardReqMsg,
    CmdTakeMainTaskRewardRspMsg
> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdTakeMainTaskRewardReqMsg';
    }
}
