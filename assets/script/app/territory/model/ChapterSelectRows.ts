
export enum CHAPTER_SELECT_STATE {
    Locked = 'locked',
    Progress = 'progress',
    Cleared = 'cleared',
}

export const CHAPTER_SELECT_CHEST_TIERS: readonly number[] = Object.freeze([25, 40, 60, 80]);

export interface IChapterSelectRow {
    readonly chapterId: number;
    readonly index: number;
    readonly title: string;
    readonly percent: number;
    readonly count: number;
    readonly total: number;
    readonly chestLevel: number;
    readonly state: CHAPTER_SELECT_STATE;
    readonly current: boolean;
    readonly reached: boolean;
    readonly claimedIndexes: readonly number[];
}

export interface IChapterSelectMapInfo {
    readonly name: string;
    readonly siteCells: readonly number[];
    readonly areaGroups?: readonly (readonly number[])[];
    readonly finalBossCells?: readonly number[];
}

export function fallbackChapterTitle(chapterId: number): string {
    return `第 ${chapterId} 章`;
}

function passedCellSet(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): Set<number> {
    const owned = new Set(ownedCells);
    const passed = new Set<number>();
    for (const cellId of map?.siteCells ?? []) if (owned.has(cellId)) passed.add(cellId);
    for (const group of map?.areaGroups ?? []) {
        let touched = false;
        for (const cellId of group) {
            if (!owned.has(cellId)) continue;
            touched = true;
            break;
        }
        if (!touched) continue;
        for (const cellId of group) passed.add(cellId);
    }
    return passed;
}

export function chapterPassedCount(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): number {
    const siteCells = map?.siteCells;
    if (!siteCells || siteCells.length === 0) return 0;
    const passed = passedCellSet(map, ownedCells);
    let hit = 0;
    for (let i = 0; i < siteCells.length; i++) if (passed.has(siteCells[i])) hit++;
    return hit;
}

export function chapterPercentOf(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): number {
    const siteCells = map?.siteCells;
    if (!siteCells || siteCells.length === 0) return 0;
    return Math.max(0, Math.min(100, Math.round((chapterPassedCount(map, ownedCells) / siteCells.length) * 100)));
}

export function chapterChestLevelOf(count: number): number {
    let level = 0;
    for (let i = 0; i < CHAPTER_SELECT_CHEST_TIERS.length; i++) {
        if (count < CHAPTER_SELECT_CHEST_TIERS[i]) break;
        level = i + 1;
    }
    return level;
}

export function chapterClearedOf(
    map: IChapterSelectMapInfo | null,
    ownedCells: readonly number[],
): boolean {
    const finalBossCells = map?.finalBossCells;
    if (finalBossCells && finalBossCells.length > 0) {
        const owned = new Set(ownedCells);
        for (let i = 0; i < finalBossCells.length; i++) {
            if (owned.has(finalBossCells[i])) {
                return true;
            }
        }
        return false;
    }
    return chapterPercentOf(map, ownedCells) >= 100;
}

export function buildChapterSelectRows(
    availableChapters: readonly number[],
    currentChapterId: number,
    maps: ReadonlyMap<number, IChapterSelectMapInfo>,
    ownedCellsByChapter: ReadonlyMap<number, readonly number[]>,
    chapterNames: ReadonlyMap<number, string> = new Map(),
    totalChapters?: number,
): IChapterSelectRow[] {
    const available = new Set(availableChapters);
    let highest = 0;
    for (const chapterId of available) if (chapterId > highest) highest = chapterId;
    const upper = totalChapters ?? Math.max(highest + 1, 1);

    const rows: IChapterSelectRow[] = [];
    for (let chapterId = 1; chapterId <= upper; chapterId++) {
        const unlocked = available.has(chapterId);
        const map = maps.get(chapterId) ?? null;
        const ownedCells = ownedCellsByChapter.get(chapterId) ?? [];
        const count = unlocked ? chapterPassedCount(map, ownedCells) : 0;
        const total = map?.siteCells.length ?? 0;
        const percent = unlocked && total > 0
            ? Math.max(0, Math.min(100, Math.round((count / total) * 100)))
            : 0;
        rows.push({
            chapterId,
            index: rows.length + 1,
            title: chapterNames.get(chapterId) ?? map?.name ?? fallbackChapterTitle(chapterId),
            percent,
            count,
            total,
            chestLevel: unlocked ? chapterChestLevelOf(count) : 0,
            state: !unlocked
                ? CHAPTER_SELECT_STATE.Locked
                : chapterClearedOf(map, ownedCells) ? CHAPTER_SELECT_STATE.Cleared : CHAPTER_SELECT_STATE.Progress,
            current: chapterId === currentChapterId,
            reached: unlocked,
            claimedIndexes: [],
        });
    }
    return rows;
}

export function withChapterClaimedIndexes(
    rows: readonly IChapterSelectRow[],
    chapterId: number,
    indexes: readonly number[],
): IChapterSelectRow[] {
    const claimed = new Set<number>();
    for (let i = 0; i < indexes.length; i++) {
        const index = Math.floor(Number(indexes[i]));
        if (Number.isSafeInteger(index) && index >= 1 && index <= CHAPTER_SELECT_CHEST_TIERS.length) claimed.add(index);
    }
    const claimedIndexes = Array.from(claimed).sort((a, b) => a - b);
    return rows.map((row) => row.chapterId === chapterId ? { ...row, claimedIndexes } : row);
}

export function chapterChestClaimable(level: number, claimedIndexes: readonly number[], index: number): boolean {
    if (!Number.isSafeInteger(index) || index < 1 || index > CHAPTER_SELECT_CHEST_TIERS.length) return false;
    return index <= level && !claimedIndexes.includes(index);
}

export function chapterChestGlowIndex(level: number, claimedIndexes: readonly number[]): number {
    const top = Math.min(Math.max(0, Math.floor(level)), CHAPTER_SELECT_CHEST_TIERS.length);
    for (let index = top; index >= 1; index--) {
        if (!claimedIndexes.includes(index)) return index;
    }
    return 0;
}
