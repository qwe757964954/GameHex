import { findOpenRowByRefId, resolveOpenRowGate, type EntranceRowGate } from './ChestEntryGate';
import type { EntrancePlayerState, EntranceVisibleRow } from './MainEntranceVisible';

export const QUICK_FIND_OPEN_REF_ID = 702;

export function findQuickFindRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, QUICK_FIND_OPEN_REF_ID);
}

export function resolveQuickFindGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): EntranceRowGate {
    const gate = resolveOpenRowGate(openRows, state, QUICK_FIND_OPEN_REF_ID);
    if (!gate.rowMissing) return gate;
    console.warn(
        `[QuickFindGate] open 表里找不到 refId=${QUICK_FIND_OPEN_REF_ID} 的快速寻敌行，按钮先不显示`
        + '（运行时读 assets/remoteRef/refSmallAll.json 的 open 块，改同目录 open.json 无效）',
    );
    return gate;
}

export function isQuickFindUnlocked(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    return resolveQuickFindGate(openRows, state).unlocked;
}
