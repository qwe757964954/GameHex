import { CacheMgr } from '../cache/CacheMgr';
import { toCount } from '../net/RequestGuard';

export interface BattleLevelRowLike {
    level: number;
    star?: number;
}

export interface BattleChapterRowLike<TRow extends BattleLevelRowLike = BattleLevelRowLike> {
    chapterId?: number;
    tlCmdBattleLevel?: (TRow[] | null);
}

export function findLevelRowInChapters<TRow extends BattleLevelRowLike>(
    chapters: ReadonlyArray<BattleChapterRowLike<TRow> | null | undefined> | null | undefined,
    level: number,
): TRow | null {
    if (!chapters || chapters.length === 0) return null;
    for (const chapter of chapters) {
        const rows = chapter?.tlCmdBattleLevel;
        if (!rows || rows.length === 0) continue;
        for (const row of rows) {
            if (row != null && toCount(row.level) === level) return row;
        }
    }
    return null;
}

function resolveLevelRow(level: number): BattleLevelRowLike | null {
    try {
        const direct = CacheMgr.instance.getCmdBattleLevel(level);
        if (direct != null) return direct as BattleLevelRowLike;
    } catch (error) {
        console.warn('[BattleLevelPassed] 读 CmdBattleLevel 失败', error);
    }
    try {
        const chapters = CacheMgr.instance.getTlCmdBattleChapter();
        return findLevelRowInChapters(chapters, level) as BattleLevelRowLike | null;
    } catch (error) {
        console.warn('[BattleLevelPassed] 读 CmdBattleChapter 失败', error);
        return null;
    }
}

export function isLevelPassed(level: number): boolean {
    try {
        const row = resolveLevelRow(level);
        return row != null && toCount(row.star) >= 1;
    } catch (error) {
        console.warn('[BattleLevelPassed] 判定失败', error);
        return false;
    }
}

export function battleLevelPassDetail(level: number): string {
    try {
        const direct = CacheMgr.instance.getCmdBattleLevel(level);
        if (direct != null) return `CmdBattleLevel(${level}).star=${toCount(direct.star)}`;
    } catch (error) {
        return `读 CmdBattleLevel(${level}) 抛错：${String(error)}`;
    }
    try {
        const chapters = CacheMgr.instance.getTlCmdBattleChapter();
        const row = findLevelRowInChapters(chapters, level);
        if (row != null) {
            return `CmdBattleLevel 里没有 level=${level}，但 CmdBattleChapter 里有（star=${toCount(row.star)}）`;
        }
        return `CmdBattleLevel 与 CmdBattleChapter 里都没有 level=${level}`;
    } catch (error) {
        return `读 CmdBattleChapter 抛错：${String(error)}`;
    }
}
