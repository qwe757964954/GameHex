import { findOpenRowByRefId } from './ChestEntryGate';
import {
    indexOpenRowsByRefId,
    isEntranceRowVisible,
    type EntrancePlayerState,
    type EntranceVisibleRow,
} from './MainEntranceVisible';

/** `open` 表 refId=714「成长基金」：visibleCondition 通过第 1 章格子 252 才显示。 */
export const FUND_ENTRY_OPEN_REF_ID = 714;

export function findFundEntryRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, FUND_ENTRY_OPEN_REF_ID);
}

export function isFundEntryVisible(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    const row = findFundEntryRow(openRows);
    if (!row) return true;
    return isEntranceRowVisible(row, indexOpenRowsByRefId(openRows), state);
}
