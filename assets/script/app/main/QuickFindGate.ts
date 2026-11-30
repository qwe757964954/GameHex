/**
 * 「快速寻敌」开启条件（纯函数）：open 表 refId=702 的 territoryLevelActivated，不认关卡号；
 * 解锁由账号级存档记住、跨章节常驻；belond=0 只作条件载体。表缺行按未解锁。
 */

import { findOpenRowByRefId, resolveOpenRowGate } from './ChestEntryGate';
import type { EntranceRowGate } from './ChestEntryGate';
import type { EntrancePlayerState, EntranceVisibleRow } from './MainEntranceVisible';

/** 「快速寻敌」在 open 表的行；belond = 0，纯条件载体。 */
export const QUICK_FIND_OPEN_REF_ID = 702;

/** 从 open 全表里捞「快速寻敌」那一行；没有返回 null。 */
export function findQuickFindRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, QUICK_FIND_OPEN_REF_ID);
}

/**
 * 快速寻敌现在开没开；openRows 传 open 全表，preResId 前置链要顺着全表往上找条件。
 */
export function resolveQuickFindGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): EntranceRowGate {
    const gate = resolveOpenRowGate(openRows, state, QUICK_FIND_OPEN_REF_ID);
    if (!gate.rowMissing) return gate;
    // 运行时只认 refSmallAll.json 的 open 块，同目录 open.json 是死文件。
    console.warn(
        `[QuickFindGate] open 表里找不到 refId=${QUICK_FIND_OPEN_REF_ID} 的快速寻敌行，按钮先不显示`
        + '（运行时读 assets/remoteRef/refSmallAll.json 的 open 块，改同目录 open.json 无效）',
    );
    return gate;
}

/** 只要「开没开」这一个布尔时的简写。 */
export function isQuickFindUnlocked(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    return resolveQuickFindGate(openRows, state).unlocked;
}
