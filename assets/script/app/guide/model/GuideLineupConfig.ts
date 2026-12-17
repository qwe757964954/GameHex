/**
 * 「更换阵容」引导（§232）：激活领地图 332 格后播一次旁支步 `11-1` / 台词组 `D21`。
 *
 * - 触发：`TerritoryModel.applyFixedResourcePass` 通关回包成功且格号 = 332 ⇒
 *   `requestGuideEventStep(LINEUP_GUIDE_DIALOG)`（服务端按本步 `completeCond` 只认完成上报）。
 * - 目标：`CardLineupPage` 运行时给「队伍编辑」按钮挂 `GuideFocusAnchor`（key = {@link LINEUP_GUIDE_FOCUS}），
 *   点击该按钮由页面上报 {@link LINEUP_GUIDE_COND}。
 * - 跨页：激活时人在领地页，步骤焦点退回底栏 `Main/CardEntry`（英雄页签）；切页后旁支步按存档
 *   `pendingEventStepId` 续播，光圈落到阵容页的「队伍编辑」上。
 */

/** 触发格：第 1 章固定资源点 332（站分裂菇模型）。 */
export const LINEUP_GUIDE_CELL_ID = 332;

/** 台词组 id（`guideDialog.group`），同时是业务侧点名旁支步的请求名。 */
export const LINEUP_GUIDE_DIALOG = 'D21';

/** 引导要挖孔的控件（`GuideFocusAnchor.key`，锚点由 `CardLineupPage` 运行时挂上）。 */
export const LINEUP_GUIDE_FOCUS = 'CardLineup/TeamEdit';

/**
 * 新伙伴卡牌：分裂菇（`pvpCard.id` 68014，332 格预告卡）；换阵引导里与「队伍编辑」一起高亮。
 *
 * 2026-12-17：第 1 章 332 / 249 的奖励与模型对换（332 = 分裂菇 3002、249 = 水手菇 3001）后，
 * 换阵引导的展示卡从水手菇 68011 改为分裂菇 68014（与 332 格站在格上的形象一致）。
 */
export const LINEUP_GUIDE_CARD_ID = '68014';

/** 与 {@link LINEUP_GUIDE_FOCUS} 同时挖孔的卡牌焦点 key（`CardLineupCard` 运行时挂 `CardList/Card_<id>`）。 */
export const LINEUP_GUIDE_CARD_FOCUS = `CardList/Card_${LINEUP_GUIDE_CARD_ID}`;

/** 完成判据（`guideStep.completeCond`）：点了「队伍编辑」按钮。 */
export const LINEUP_GUIDE_COND = 'teamEditTapped';
