/** 跨 feature 复用的配置表名；feature 私有表名不进这里。 */
export const ITEM_TABLE = 'item';
export const ROLE_PROPERTY_TABLE = 'roleProperty';
export const PAY_CHANNEL_TABLE = 'payChannel';
export const GUANKA_REWARD_TABLE = 'guankaReward';
export const HEAD_TABLE = 'head';
export const ICON_TABLE = 'icon';
export const OPEN_TABLE = 'open';
export const GAME_CONFIG_TABLE = 'gameConfig';
export const ACTIVITY_TABLE = 'activity';
export const ACTIVITY_TAB_TABLE = 'activityTab';
export const MONTH_CARD_ACT_PLAN_TABLE = 'monthCardActPlan';
export const EQUIP_TABLE = 'equip';
export const LEVEL_TABLE = 'level';

/**
 * `levelInfo`：关卡主表。`levelId` = 10000 + 全局关号，`levelChapter` / `chapterStage`
 * 是它在章节地图上的「第几章第几关」—— 功能解锁提示与领地气泡都按这个口径念关卡。
 */
export const LEVEL_INFO_TABLE = 'levelInfo';
export const PVP_CARD_TABLE = 'pvpCard';
export const PVP_BOND_TABLE = 'pvpBond';
/** 羁绊效果本体：`pvpBond.modifierId` 指向这张表的行，`pvpAttrMap` 负责词条 → statId。*/
export const PVP_SKILL_ATTR_MODIFIER_TABLE = 'skillAttrModifier';
export const PVP_ATTR_MAP_TABLE = 'pvpAttrMap';
export const PVP_SKILL_TABLE = 'pvpSkill';
export const PVP_ARTIFACT_TABLE = 'pvpArtifact';
export const MONSTER_TABLE = 'monster';

/**
 * `cardLevelUp`：卡牌升级消耗表。`costCardID` 是卡牌碎片道具的 `resId`，
 * 与 `pvpCard.id`（`id` 列）同键 —— 碎片 ↔ 卡牌的唯一关联。
 */
export const CARD_LEVEL_UP_TABLE = 'cardLevelUp';

/**
 * `mineLevelUp`：金矿升级表。与 `cardLevelUp` 同键（`id` = `pvpCard.id`），
 * 消耗是「金矿卡 + 金币」，产出是每次产金与建筑耐久。
 */
export const MINE_LEVEL_UP_TABLE = 'mineLevelUp';
