import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { NewTreasureRepository } from './NewTreasureRepository';

/**
 * 账号会话级共享宝箱仓储：登录后拉一次，持续订阅 CmdNewTreasureInfoBroMsg，
 * 避免切回领地或战后回城反复发 CmdNewTreasureInfoListReqMsg。
 * 登出 / 切号在 ProcedureLogin / PostLoginComposition 调用 resetSession()。
 */
export const newTreasureRepository = new NewTreasureRepository((goods) => {
    EventMgr.instance.emit(CHEST_EVENTS.REWARDS, { goods });
});
