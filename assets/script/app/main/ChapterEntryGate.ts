/**
 * 「章节」气泡（领地地图起始格那颗）的显示闸：open 表 refId=712 的 **visibleCondition**。
 *
 * 需求（2026-12-10）：*「章节气泡隐藏，在玩家激活 1-9 后再显示，才可以点击打开章节弹窗，
 * 也同步进功能开放表内」*。
 *
 * 为什么用 `visibleCondition` 而不是 `condition`：
 *  · `visibleCondition` 不满足 ⇒ 入口**根本不出现**（`MainEntranceVisible` 口径）；
 *  · `condition` 不满足 ⇒ 入口照常出现、压暗挂锁、点了弹提示。
 * 气泡没有「压暗挂锁」这种形态，玩家要的就是「没到 1-9 之前看不见」——所以门槛放显示条件。
 *
 * 缺行 / 空表 = 没配 = **不隐藏**（与 `FeatureUnlock` 同口径：老功能表里大量只是登记的行，
 * 不能因为没写条件就把入口藏掉）。
 */

import { findOpenRowByRefId } from './ChestEntryGate';
import {
    indexOpenRowsByRefId,
    isEntranceRowVisible,
    type EntrancePlayerState,
    type EntranceVisibleRow,
} from './MainEntranceVisible';

/** 「章节入口」在 open 表的行；belond = 0，纯条件载体（表里配 `territoryLevelActivated {"resId":10009}` = 激活 1-9）。 */
export const CHAPTER_ENTRY_OPEN_REF_ID = 712;

/** 从 open 全表里捞「章节入口」那一行；没有返回 null。 */
export function findChapterEntryRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, CHAPTER_ENTRY_OPEN_REF_ID);
}

/**
 * 起始格「章节」气泡现在该不该出现。
 *
 * `openRows` 传 open 全表（`preResId` 前置链要顺着全表往上找条件）；
 * 条件里出现不认识的 `type` 按「没判定结论」处理，不因此隐藏（`isEntranceRowVisible` 只认 `Fail`）。
 */
export function isChapterEntryVisible(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    const row = findChapterEntryRow(openRows);
    if (!row) return true;
    return isEntranceRowVisible(row, indexOpenRowsByRefId(openRows), state);
}
