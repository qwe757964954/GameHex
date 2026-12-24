
export enum CHAPTER_SELECT_STATE {
    Locked = 'locked',
    Progress = 'progress',
    Cleared = 'cleared',
}

export const CHAPTER_SELECT_CHEST_COUNT = 4;

export interface IChapterSelectRow {
    readonly chapterId: number;
    readonly index: number;
    readonly title: string;
    readonly percent: number;
    readonly count: number;
    readonly total: number;
    readonly chestLevel: number;
    readonly chestTargets: readonly number[];
    readonly state: CHAPTER_SELECT_STATE;
    readonly finalBossCells: readonly number[];
    readonly current: boolean;
    readonly reached: boolean;
    readonly claimedIndexes: readonly number[];
}

/** 服务端统计全部通关格，未同步时仅取本地地图中的已占领格。 */
export interface IChapterSelectCellState {
    readonly serverConfirmed?: boolean;
    readonly passedCells: readonly number[];
}

export interface IChapterSelectMapInfo {
    readonly name: string;
    /**
     * 分母：本章可开格并集（站点 footprint ∪ 随机资源候选格，不含起始格），
     * 由 `collectTerritoryOpenableCells` 产出，和收集进度条同源。
     */
    readonly openableCells: readonly number[];
    readonly chestTargets?: readonly number[];
    readonly finalBossCells?: readonly number[];
}

const EMPTY_CELL_STATE: IChapterSelectCellState = Object.freeze({ passedCells: [] });

export function fallbackChapterTitle(chapterId: number): string {
    return `第 ${chapterId} 章`;
}

export function chapterPassedCount(
    map: IChapterSelectMapInfo | null,
    cells: IChapterSelectCellState,
): number {
    const passed = new Set(cells.passedCells);
    if (cells.serverConfirmed) return passed.size;
    let count = 0;
    for (const id of map?.openableCells ?? []) {
        if (passed.delete(id)) count++;
    }
    return count;
}

function completionPercent(count: number, total: number): number {
    if (total <= 0) return 0;
    return count >= total ? 100 : Math.min(99, Math.round(count * 100 / total));
}

export function chapterPercentOf(
    map: IChapterSelectMapInfo | null,
    cells: IChapterSelectCellState,
): number {
    return completionPercent(chapterPassedCount(map, cells), map?.openableCells.length ?? 0);
}

export function chapterChestLevelOf(count: number, targets: readonly number[]): number {
    let level = 0;
    while (level < targets.length && count >= targets[level]) level++;
    return level;
}

export function chapterClearedOf(
    map: IChapterSelectMapInfo | null,
    passedCells: readonly number[],
): boolean {
    return isChapterCleared(map?.finalBossCells ?? [], passedCells, chapterPercentOf(map, { passedCells }));
}

function isChapterCleared(
    bossCells: readonly number[],
    passedCells: readonly number[],
    percent: number,
): boolean {
    if (!bossCells.length) return percent === 100;
    return bossCells.some(id => passedCells.includes(id));
}

function chapterProgressOf(
    count: number,
    total: number,
    targets: readonly number[],
    bossCells: readonly number[],
    passedCells: readonly number[],
): Pick<IChapterSelectRow, 'count' | 'percent' | 'chestLevel' | 'state'> {
    const percent = completionPercent(count, total);
    return {
        count,
        percent,
        chestLevel: chapterChestLevelOf(count, targets),
        state: isChapterCleared(bossCells, passedCells, percent)
            ? CHAPTER_SELECT_STATE.Cleared : CHAPTER_SELECT_STATE.Progress,
    };
}

/** 弹窗打开期间收到章节快照或通关推送，保留列表位置与已领取档位。 */
export function withChapterPassedCells(row: IChapterSelectRow, passedCells: readonly number[]): IChapterSelectRow {
    if (!row.reached) return row;
    const count = chapterPassedCount(null, { serverConfirmed: true, passedCells });
    const progress = chapterProgressOf(count, row.total, row.chestTargets, row.finalBossCells, passedCells);
    if (row.count === count && row.state === progress.state) return row;
    return { ...row, ...progress };
}

export function buildChapterSelectRows(
    availableChapters: readonly number[],
    currentChapterId: number,
    maps: ReadonlyMap<number, IChapterSelectMapInfo>,
    cellsByChapter: ReadonlyMap<number, IChapterSelectCellState>,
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
        const cells = cellsByChapter.get(chapterId) ?? EMPTY_CELL_STATE;
        const count = unlocked ? chapterPassedCount(map, cells) : 0;
        const total = map?.openableCells.length ?? 0;
        const finalBossCells = map?.finalBossCells ?? [];
        const chestTargets = map?.chestTargets ?? [];
        rows.push({
            chapterId,
            index: rows.length + 1,
            title: chapterNames.get(chapterId) ?? map?.name ?? fallbackChapterTitle(chapterId),
            total,
            chestTargets,
            finalBossCells,
            ...(unlocked
                ? chapterProgressOf(count, total, chestTargets, finalBossCells, cells.passedCells)
                : { count: 0, percent: 0, chestLevel: 0, state: CHAPTER_SELECT_STATE.Locked }),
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
        if (Number.isSafeInteger(index) && index >= 1 && index <= CHAPTER_SELECT_CHEST_COUNT) claimed.add(index);
    }
    const claimedIndexes = Array.from(claimed).sort((a, b) => a - b);
    return rows.map((row) => row.chapterId === chapterId ? { ...row, claimedIndexes } : row);
}

/** 该章当前可领取的档位（1 基升序）：已达成（index ≤ chestLevel）且未领取。 */
export function chapterClaimableIndexes(level: number, claimedIndexes: readonly number[]): number[] {
    const top = Math.min(Math.max(0, Math.floor(level)), CHAPTER_SELECT_CHEST_COUNT);
    const indexes: number[] = [];
    for (let index = 1; index <= top; index++) {
        if (!claimedIndexes.includes(index)) indexes.push(index);
    }
    return indexes;
}

export function chapterChestClaimable(level: number, claimedIndexes: readonly number[], index: number): boolean {
    if (!Number.isSafeInteger(index) || index < 1 || index > CHAPTER_SELECT_CHEST_COUNT) return false;
    return index <= level && !claimedIndexes.includes(index);
}
