/**
 * 章节格子进度快照（纯 TS，无引擎/网络依赖）。
 *
 * 服务端 `CmdCityChapterCellInfoRspMsg` 的 `unlockCells`（已解锁格子）与 `passCells`（已通关格子）
 * 是位图；解出来的格子列表由本类按章节缓存，供 `open` 表 `unlockCell` / `passCell` 条件同步判定。
 * 格子只会单向增加（解锁 / 通关不可逆），所以快照采用并集合并，避免「请求在途时先收到增量，
 * 后到的快照把增量冲掉」。
 */
export interface ITerritoryChapterCellSnapshot {
    readonly unlockCells: readonly number[];
    readonly passCells: readonly number[];
}

interface IChapterCells {
    readonly unlocked: Set<number>;
    readonly passed: Set<number>;
    loaded: boolean;
}

function normalizeChapterId(chapter: unknown): number {
    const n = Math.floor(Number(chapter));
    return Number.isFinite(n) && n >= 1 ? n : 0;
}

function normalizeCellId(cell: unknown): number {
    const n = Math.floor(Number(cell));
    return Number.isFinite(n) && n >= 0 ? n : -1;
}

function addCells(target: Set<number>, cells: readonly number[]): boolean {
    let changed = false;
    for (let i = 0; i < cells.length; i++) {
        const cell = normalizeCellId(cells[i]);
        if (cell < 0 || target.has(cell)) continue;
        target.add(cell);
        changed = true;
    }
    return changed;
}

export class TerritoryChapterCellProgress {
    private readonly chapters = new Map<number, IChapterCells>();

    clear(): void {
        this.chapters.clear();
    }

    hasChapter(chapter: number): boolean {
        const id = normalizeChapterId(chapter);
        return id > 0 && this.chapters.get(id)?.loaded === true;
    }

    applySnapshot(chapter: number, snapshot: ITerritoryChapterCellSnapshot): boolean {
        const id = normalizeChapterId(chapter);
        if (id <= 0) return false;
        let entry = this.chapters.get(id);
        if (!entry) {
            entry = { unlocked: new Set<number>(), passed: new Set<number>(), loaded: false };
            this.chapters.set(id, entry);
        }
        const wasLoaded = entry.loaded;
        entry.loaded = true;
        const unlockedChanged = addCells(entry.unlocked, snapshot.unlockCells);
        const passedChanged = addCells(entry.passed, snapshot.passCells);
        return !wasLoaded || unlockedChanged || passedChanged;
    }

    addUnlocked(chapter: number, cellIds: readonly number[]): boolean {
        const entry = this.ensureChapter(chapter);
        return entry != null && addCells(entry.unlocked, cellIds);
    }

    addPassed(chapter: number, cellIds: readonly number[]): boolean {
        const entry = this.ensureChapter(chapter);
        return entry != null && addCells(entry.passed, cellIds);
    }

    isCellUnlocked(chapter: number, cellId: number): boolean {
        const entry = this.entryOf(chapter);
        if (!entry) return false;
        const id = normalizeCellId(cellId);
        if (id < 0) return false;
        return entry.unlocked.has(id) || entry.passed.has(id);
    }

    isCellPassed(chapter: number, cellId: number): boolean {
        const entry = this.entryOf(chapter);
        if (!entry) return false;
        const id = normalizeCellId(cellId);
        return id >= 0 && entry.passed.has(id);
    }

    /** 已同步章节的格子全量（章节列表的「已开格 / 已通关」两套集合）；没同步过返回 `null`。 */
    readCells(chapter: number): { readonly unlocked: readonly number[]; readonly passed: readonly number[] } | null {
        const entry = this.entryOf(chapter);
        if (!entry || !entry.loaded) return null;
        return { unlocked: Array.from(entry.unlocked), passed: Array.from(entry.passed) };
    }

    private ensureChapter(chapter: number): IChapterCells | null {
        const id = normalizeChapterId(chapter);
        if (id <= 0) return null;
        let entry = this.chapters.get(id);
        if (!entry) {
            entry = { unlocked: new Set<number>(), passed: new Set<number>(), loaded: false };
            this.chapters.set(id, entry);
        }
        return entry;
    }

    private entryOf(chapter: number): IChapterCells | null {
        const id = normalizeChapterId(chapter);
        if (id <= 0) return null;
        return this.chapters.get(id) ?? null;
    }
}
