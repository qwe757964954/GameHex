/**
 * 奖励**动画**用图口径 —— 纯函数层，零 `cc`。
 *
 * 2026-12-07（第 125 批）需求原话：
 *   1. *「任何种族经验都只用【种族经验球_随机】icon，动画不再细分 icon，只有奖励弹窗内细分」*；
 *   2. *「任何卡牌碎片都只用卡牌碎片的颜色（对应自己品阶的颜色，绿蓝紫金），
 *      不再使用自己的头像碎片 icon，只有奖励弹窗内细分」*。
 *
 * 为什么只在动画侧归一：
 *  · 粒子 64px、开箱喷泉 46px、飞出图标 59px —— 一屏十几颗同时动，头像碎片在这个尺寸
 *    上糊成一团，玩家读得出「绿的 / 金的」，读不出「是哪个英雄」；
 *  · 奖励弹窗（`FW.ShowReward`）与开箱揭晓页走 `common/RewardEntries.rewardEntryOf` 的
 *    `iconPath` 真源，**不经过这里** ⇒「弹窗内细分」是天然保留的，不需要加分支。
 *
 * 判定一律**表驱动**，不写 `18xxx / 16xxx` 数字段：
 *  · 卡牌碎片 = `itemdetail/ItemDetailTable.cardItemIdsOf(cardLevelUp)`（全部 `costCardID`
 *    ∪ 基础卡 `18001/18002`）—— 与奖励弹窗的品质框用的是同一份集合，不会两处走偏；
 *  · 种族经验 = `cardLevelUp.costArmyLevelID / costGeneralLevelID`（各卡升级消耗的经验）
 *    ∪ `item.icon` 落在 `icons/item/种族经验球_` 这个美术族里的行 ——
 *    后者兜住「表里没配升级行的种族」（当前 `16000 通用兵种经验` 连 icon 都没填，
 *    归一化后它终于有图可喷，而不是一颗空粒子）。
 *
 * 装备碎片（`13001..` 武器/护甲）、钥匙碎片、道具箱掉落池（`19101/19301/19350`）等
 * **都不在** `cardItemIds` 里，继续用各自原图 —— 用户说的是「卡牌碎片」，不是「所有碎片」。
 */

import { cardItemIdsOf } from '../itemdetail/ItemDetailTable';
import { TERRITORY_CARD_FRAGMENT_FX_ARTS, TERRITORY_RANDOM_GAIN_READOUT_ART } from '../ArtPaths';
import { toCount } from '../../core/value/Coerce';

/** `item.icon` 里「种族经验球」这一美术族的前缀（`种族经验球_花果 / _蘑菇 / _盆栽 / _僵尸 / _随机`）。 */
export const RACE_EXP_ICON_PREFIX = 'icons/item/种族经验球_';

/** 种族经验在**动画**里的统一图（与随机格读数同一张）。 */
export const RACE_EXP_FX_ART = TERRITORY_RANDOM_GAIN_READOUT_ART;

/** 卡牌碎片在**动画**里的统一图（下标 = 品阶 - 1）。 */
export const CARD_FRAGMENT_FX_ARTS = TERRITORY_CARD_FRAGMENT_FX_ARTS;

/**
 * 卡牌碎片的颜色档：品阶 1/2/3/4 → 绿/蓝/紫/金（`CARD_FRAGMENT_FX_ARTS` 的下标）。
 *
 * 品阶越界一律取第一档（绿）：表里脏成 0 / 负数时「有个绿碎片飞过去」比「粒子是空的」
 * 更容易被当成配置问题发现；5 以上（当前卡牌不存在这一档）也按金收口，不越界取到别的图。
 */
export function cardFragmentColorIndex(quality: unknown): number {
    const grade = Math.floor(Number(quality));
    if (!Number.isFinite(grade) || grade < 1) return 0;
    return Math.min(CARD_FRAGMENT_FX_ARTS.length - 1, grade - 1);
}

/** `item` 表一行的最小形状（只有本模块用到的三个字段）。 */
export interface IFxItemRow {
    readonly resId?: unknown;
    readonly icon?: unknown;
    readonly quality?: unknown;
}

/** `cardLevelUp` 表一行的最小形状。 */
export interface IFxCardLevelUpRow {
    readonly costCardID?: unknown;
    readonly costArmyLevelID?: unknown;
    readonly costGeneralLevelID?: unknown;
}

/** 归一化判据的数据包：由 {@link rewardFxIconQueryOf} 从两张表算一次，整批奖励共用。 */
export interface IRewardFxIconQuery {
    readonly itemRows: readonly IFxItemRow[];
    /** 「品质填的是卡牌品阶」的道具集合（碎片 + 基础卡）。 */
    readonly cardItemIds: ReadonlySet<number>;
    /** 种族经验 resId（各卡升级消耗的经验 + 只是在表里登记成经验球的行）。 */
    readonly raceExpIds: ReadonlySet<number>;
}

function iconOf(row: IFxItemRow | undefined): string {
    return typeof row?.icon === 'string' ? row.icon.trim() : '';
}

/**
 * 两张表 → 归一化判据。
 *
 * `itemRows` 只在算「表里登记成种族经验球」那一条时需要；`cardLevelUp` 同时给出
 * 卡牌碎片集合与「升级消耗的种族经验」集合。任一表缺失都不抛错 —— 拿不到就当空集，
 * 归一化退化成「不改」，动画照常播（纯表现，绝不阻断发奖）。
 */
export function rewardFxIconQueryOf(
    itemRows: readonly IFxItemRow[] | null | undefined,
    cardLevelUpRows: readonly IFxCardLevelUpRow[] | null | undefined,
): IRewardFxIconQuery {
    const rows = itemRows ?? [];
    const raceExpIds = new Set<number>();
    for (const row of cardLevelUpRows ?? []) {
        const army = toCount(row?.costArmyLevelID);
        if (army > 0) raceExpIds.add(army);
        const general = toCount(row?.costGeneralLevelID);
        if (general > 0) raceExpIds.add(general);
    }
    for (const row of rows) {
        const resId = toCount(row?.resId);
        if (resId > 0 && iconOf(row).startsWith(RACE_EXP_ICON_PREFIX)) raceExpIds.add(resId);
    }
    return { itemRows: rows, cardItemIds: cardItemIdsOf(cardLevelUpRows), raceExpIds };
}

/**
 * 奖励 resId → **动画**该用的图路径（`resources` 相对路径，交给 `spriteFramePathOf`）。
 *
 * 返回值：
 *  · `种族经验球_随机` —— 任何种族经验（判据见模块头）；
 *  · `卡牌碎片_绿/蓝/紫/金` —— 任何卡牌碎片，按 `item.quality` 取色；
 *  · **空串** —— 不归一化，调用方继续用这个 resId 自己的图（银币 / 体力 / 图纸 / 装备碎片…）。
 *
 * 同一 resId 每次返回同一个字符串（无状态），调用方可以按它当缓存键。
 */
export function rewardFxIconPathOf(resId: unknown, query: IRewardFxIconQuery | null | undefined): string {
    const id = Number(resId);
    if (!Number.isSafeInteger(id) || id <= 0 || !query) return '';
    const row = query.itemRows.find((one) => toCount(one?.resId) === id);
    if (query.raceExpIds.has(id) || iconOf(row).startsWith(RACE_EXP_ICON_PREFIX)) return RACE_EXP_FX_ART;
    if (query.cardItemIds.has(id)) return CARD_FRAGMENT_FX_ARTS[cardFragmentColorIndex(row?.quality)] ?? '';
    return '';
}
