import { findOpenRowByRefId } from './ChestEntryGate';
import {
    indexOpenRowsByRefId,
    isEntranceRowVisible,
    type EntrancePlayerState,
    type EntranceVisibleRow,
} from './MainEntranceVisible';

export const CHAPTER_ENTRY_OPEN_REF_ID = 712;

export function findChapterEntryRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, CHAPTER_ENTRY_OPEN_REF_ID);
}

export function isChapterEntryVisible(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    const row = findChapterEntryRow(openRows);
    if (!row) return true;
    return isEntranceRowVisible(row, indexOpenRowsByRefId(openRows), state);
}
