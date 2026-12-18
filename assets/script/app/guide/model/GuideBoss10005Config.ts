/**
 * 第 10005 关（第一章首领关）战前 / 战后强制对话引导的单一真源。
 *
 * 两段都是 `guideStep.triggerType = event` 的旁支步（`maskType = none` 不设遮罩、
 * `requireAction = click`、`completeCond = click`：点击逐句推进，最后一下点完即关闭），
 * 由领地侧业务动作点名请求（`requestGuideEventStep`）：
 * · 战前 `12-1 / D26`：点 10005 首领格（解锁即开战）或关卡界面「开始战斗」时先播，
 *   播完（`detachedEnded`）才真正把原意图重放进 Model 开战 —— 避免云层过场把对话盖掉；
 * · 战后 `13-1 / D27`：10005 胜利结算回城（`TerritoryModel.applyStoredBattleResult`）时播。
 *
 * 两句台词组各自只播一次（`GuideProgress.playedEventSteps` 落盘）。
 */
export const BOSS_10005_LEVEL_ID = 10005;

/** 战前旁支步 id（`guideStep.stepId`）与台词组 id（`guideStep.dialogId`）。 */
export const BOSS_10005_PRE_STEP = '12-1';
export const BOSS_10005_PRE_DIALOG = 'D26';

/** 战后旁支步 id 与台词组 id。 */
export const BOSS_10005_POST_STEP = '13-1';
export const BOSS_10005_POST_DIALOG = 'D27';
