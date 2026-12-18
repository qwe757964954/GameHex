import { CacheMgr } from '../cache/CacheMgr';
import { toCount } from '../net/RequestGuard';

/** 单关进度行的最小形状（协议里的 `CmdBattleLevel`）。 */
export interface BattleLevelRowLike {
    level: number;
    star?: number;
}

/** 整章进度行的最小形状（协议里的 `CmdBattleChapter`）。 */
export interface BattleChapterRowLike<TRow extends BattleLevelRowLike = BattleLevelRowLike> {
    chapterId?: number;
    tlCmdBattleLevel?: (TRow[] | null);
}

/**
 * 从整章表里挑出某一关。
 *
 * 服务端有两条通道下发关卡进度：`CmdBattleLevel`（单关表，key = level）和 `CmdBattleChapter`
 * （整章表，key = chapterId，关卡塞在 `tlCmdBattleLevel` 里）。`GameCache.addOrUpdate` 只按 key
 * 存**整条**、**不展开嵌套数组**（`framework/cache/GameCache.ts:196`）—— 所以「只推整章」那条
 * 通道不会顺带把单关表填满，只看单关表就会把「其实已经通关」判成没通过。
 *
 * 2026-12-08 抓包坐实：GM `battleLevel 0 30` 之后服务端推了 30 条 `CmdBattleChapter`
 * （chapterId 1~30，每章 `tlCmdBattleLevel` 各 1 条），底栏「世界」却仍然锁着 —— 因为
 * `CmdBattleLevel(30)` 那一行压根没进表。
 *
 * 纯函数、零引擎依赖：单测直接喂数组即可。
 */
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

/** 这一关的进度行：先认单关表，再退整章表。两处都没有返回 null。 */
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

/**
 * 关卡是否通关：`star >= 1`，主界面入口与宝箱闸门共用的唯一口径。
 *
 * 取数先认 `CmdBattleLevel`（单关表），表里没有这一关时退到 `CmdBattleChapter.tlCmdBattleLevel`
 * （整章表）—— 服务端可能只推整章，见 `findLevelRowInChapters`。读缓存失败按未通关，
 * 宁可不显示入口。
 */
export function isLevelPassed(level: number): boolean {
    try {
        const row = resolveLevelRow(level);
        return row != null && toCount(row.star) >= 1;
    } catch (error) {
        console.warn('[BattleLevelPassed] 判定失败', error);
        return false;
    }
}

/** 排障用：输出该关的原始行，区分「两处都没有」「有但 0 星」「命中整章兜底」。 */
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
