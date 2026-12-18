export const LINEUP_GUIDE_CELL_ID = 332;

/** `11-1` 的台词组（`TerritoryModel` 通关 332 后点名请求的旁支步）。 */
export const LINEUP_GUIDE_DIALOG = 'D21';

/** `11-4` 的焦点：卡牌阵容页「队伍编辑」按钮。 */
export const LINEUP_GUIDE_FOCUS = 'CardLineup/TeamEdit';

/** 分裂菇卡牌 id（与 `pvpCard` 表的 `id` 一致）。 */
export const LINEUP_GUIDE_CARD_ID = '68014';

/** `11-1` 的焦点：卡库里的分裂菇卡（`CardLineupCard` 运行时锚点 `CardList/Card_<id>`）。 */
export const LINEUP_GUIDE_CARD_FOCUS = `CardList/Card_${LINEUP_GUIDE_CARD_ID}`;

/** `11-2` 的焦点：卡牌详情页「解锁/升级」按钮（与 `5-3` 共用的锚点）。 */
export const LINEUP_GUIDE_UNLOCK_FOCUS = 'CardDetail/BtnUpgrade';

/** `11-3` 的焦点：卡牌详情页返回按钮（`CardUpgradePage.onInit` 运行时挂锚点）。 */
export const LINEUP_GUIDE_BACK_FOCUS = 'CardDetail/Back';

/** `11-4` 点击「队伍编辑」上报的完成判据。 */
export const LINEUP_GUIDE_COND = 'teamEditTapped';

/** `11-3` 点击详情页返回按钮上报的完成判据（带卡 id：`cardDetailBackTapped:68014`）。 */
export const LINEUP_GUIDE_BACK_COND = 'cardDetailBackTapped';

/** `11-5` 在布阵弹窗里点一张卡上阵后上报的完成判据。 */
export const LINEUP_GUIDE_DEPLOY_COND = 'lineupCardDeployed';

/** 旁支步 id：解锁分裂菇（点卡 → 解锁 → 返回）→ 回卡牌页点「队伍编辑」→ 布阵弹窗弱引导。 */
export const LINEUP_GUIDE_STEP_CARD = '11-1';
export const LINEUP_GUIDE_STEP_UNLOCK = '11-2';
export const LINEUP_GUIDE_STEP_BACK = '11-3';
export const LINEUP_GUIDE_STEP_EDIT = '11-4';
export const LINEUP_GUIDE_STEP_BOARD = '11-5';
