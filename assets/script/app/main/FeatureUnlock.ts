/**
 * 功能解锁判定（`open` 表「解锁条件」）—— 纯函数，零引擎依赖。
 *
 * 本表有两条互相独立的闸，别混用：
 *  · `visibleCondition` = **显示条件**：不满足 ⇒ 入口根本不出现（`MainEntranceVisible` 负责）；
 *  · `condition`        = **解锁条件**：不满足 ⇒ 入口照常显示、压暗挂锁，点击弹「未解锁提示」。
 *
 * 为什么分两级：主线进度类的功能要「先看见再解锁」——玩家得知道后面有什么，
 * 否则第 40 关的神器等于不存在；而活动 / 充值类入口是运营开关，没开就不该占位。
 *
 * 缺行 = 没配 = 不锁（老功能表里有大量只是登记的行，不能因为没写解锁条件就锁死）。
 */

import {
    EntranceConditionVerdict,
    evaluateEntranceCondition,
    indexOpenRowsByRefId,
    type EntranceCondition,
    type EntrancePlayerState,
    type EntranceVisibleRow,
} from './MainEntranceVisible';

/** `open` 表一行（只取本模块关心的列）。 */
export interface FeatureOpenRow extends EntranceVisibleRow {
    readonly url?: string;
    /** 解锁条件；空 = 直接开放。 */
    readonly condition?: readonly EntranceCondition[];
    /** 「未解锁提示」兜底文案（`condition` 上没写 tip 时用它）。 */
    readonly tipShow?: string;
}

export interface FeatureLockState {
    readonly locked: boolean;
    /** 点击锁格时的提示；空串 = 表和行都没配，由调用方兜底一句。 */
    readonly tip: string;
    /** 首个不满足的解锁条件（排障 / 差异日志用）。 */
    readonly blocking?: EntranceCondition;
}

/** 一关在配表里的位置：第几章第几关（`levelInfo.levelChapter` / `chapterStage`）。 */
export interface LevelStagePos {
    readonly chapter: number;
    readonly stage: number;
}

/**
 * 全局关号（`open` 表 `第 N 关`、`CmdBattleLevel.level`）→ 章节位置；
 * 查不到返回 `null`（表没热 / 配表里没有这一关），此时提示保持原样。
 */
export type LevelStageLookup = (level: number) => LevelStagePos | null;

/** 提示里的「第 N 关」；允许中间带空格（`第 30 关`）。 */
const LEVEL_TIP_PATTERN = /第\s*(\d+)\s*关/g;

/**
 * 把提示里的「第 N 关」统一改写成「第 C-S 关」（章节-关卡）。
 *
 * 表里写的是**全局关号**（`battleLevel` 条件的 `resId` 就是这个号），直接念给玩家看会有两个问题：
 * 玩家在章节地图上看到的是「第 2 章第 5 关」，全局第 15 关对不上；章节关数一旦从 10 改掉，
 * 「第 15 关」还会和界面上的 2-5 错位。所以展示层统一换成 `章节-关卡`，
 * 与领地气泡 `territoryLevelBubbleText`（`${chapterId}-${stage}`）同一口径。
 *
 * 查不到的关号（表没热、非主线行）**原样保留**：宁可显示旧格式，也不能把门槛写成「第0-0关」。
 */
export function formatStageLevelTip(tip: string, lookup: LevelStageLookup | null | undefined): string {
    if (!lookup || typeof tip !== 'string' || !tip) return tip;
    return tip.replace(LEVEL_TIP_PATTERN, (whole, digits: string) => {
        const level = Number(digits);
        const pos = Number.isFinite(level) ? lookup(level) : null;
        if (!pos || !(pos.chapter > 0) || !(pos.stage > 0)) return whole;
        return `第${pos.chapter}-${pos.stage}关`;
    });
}

export const FEATURE_UNLOCKED: FeatureLockState = Object.freeze({ locked: false, tip: '' });

/**
 * 判一行的**解锁**状态。只看 `condition`，不看 `visibleCondition`
 * （后者已经由列表过滤掉了，在这里再判一次会让「显示但上锁」永远走不到）。
 *
 * `levelStage` 只影响**文案**（「第 N 关」→「第 C-S 关」），不影响判定；
 * 不传就按表里的原样输出（纯判定场景 / 旧调用方）。
 */
export function resolveFeatureLock(
    row: FeatureOpenRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null | undefined,
    state: EntrancePlayerState,
    levelStage?: LevelStageLookup | null,
): FeatureLockState {
    if (!row) return FEATURE_UNLOCKED;

    const conditions = row.condition ?? [];
    if (!conditions.length) return FEATURE_UNLOCKED;

    for (const condition of conditions) {
        if (evaluateEntranceCondition(condition, state) !== EntranceConditionVerdict.Fail) continue;
        const tip = formatStageLevelTip(tipOf(row, condition, conditions), levelStage);
        return { locked: true, tip, blocking: condition };
    }
    return FEATURE_UNLOCKED;

    // `byRefId` 参与签名是为了与 `isEntranceRowVisible` 同形：解锁条件**不继承前置链**，
    // 前置系统的条件已经落在显示条件里了，再继承一次会把「父级没开」误算成「功能锁」。
    // 保留形参，调用方不必为两条闸准备两套参数。
}

/**
 * 提示文案：**先取不满足的那条**条件自带的 `tip`（`condition#tip` 列）——
 * 玩家卡在哪一条就该看到哪一条的门槛，不能拿别的条件的文案糊过去；
 * 没写再退回行级 `tipShow`，最后退回其它条件的 tip；全空交调用方兜底，不在数据层编中文。
 */
function tipOf(
    row: FeatureOpenRow,
    blocking: EntranceCondition,
    conditions: readonly EntranceCondition[],
): string {
    const own = typeof blocking?.tip === 'string' ? blocking.tip.trim() : '';
    if (own) return own;
    const fallback = typeof row.tipShow === 'string' ? row.tipShow.trim() : '';
    if (fallback) return fallback;
    for (const condition of conditions) {
        const tip = typeof condition?.tip === 'string' ? condition.tip.trim() : '';
        if (tip) return tip;
    }
    return '';
}

/** 按 `url`（界面名，表里就是功能的稳定键）在表里找行；重复配取第一条。 */
export function findOpenRowByUrl(
    rows: readonly FeatureOpenRow[] | null | undefined,
    url: string,
): FeatureOpenRow | null {
    const key = typeof url === 'string' ? url.trim() : '';
    if (!key) return null;
    for (const row of rows ?? []) {
        if (!row) continue;
        if (typeof row.url === 'string' && row.url.trim() === key) return row;
    }
    return null;
}

// ============================================================
// 「第 N 关通关」的双口径
// ============================================================

/**
 * 领地关卡 id（`levelInfo.levelId`）的编码基数：**全局关序号 + 10000**。
 *
 * 依据配表实测对应关系：第 1 章 10001~10010、第 2 章 10011~10020、第 3 章 10021~10030、
 * 第 4 章 10031~10040 —— 即 `10000 + 第几关`（`guankaReward.level` 同一个号）。
 */
export const TERRITORY_LEVEL_ID_BASE = 10000;

/** 全局关序号（`CmdBattleLevel.level` / `guankaReward.level`）→ 领地关卡 id（`levelInfo.levelId`）。 */
export function territoryLevelIdOf(level: number): number {
    return TERRITORY_LEVEL_ID_BASE + level;
}

/**
 * 「第 N 关通关」——**两个数据源取或**，任一为真即算过。
 *
 * 为什么必须两个都认：Demo3.8 的推关入口是领地地图（章节格 `stage`/`boss`），
 * 通关记录落在领地侧（`passCells` / `owned` → `TerritorySaveStore`），
 * 服务端对据点**不写** `CmdBattleLevel`；而 `battleLevel` 条件原本只查主线那张表，
 * 结果就是「玩家明明打过了，功能还是锁着」。
 *
 * 两个源都是「真的通关」的强信号，取或不会误放；反过来只认一个就一定漏。
 */
export function isLevelPassedAnywhere(
    level: number,
    mainPassed: (level: number) => boolean,
    territoryPassed: (levelId: number) => boolean,
): boolean {
    if (!Number.isFinite(level) || level <= 0) return false;
    if (mainPassed(level)) return true;
    return territoryPassed(territoryLevelIdOf(level));
}

/**
 * 一次判一组功能：`urls` 是「功能键 → 表里 url」的映射（键用于调用方取结果）。
 * 没配的行按开放处理。
 */
export function resolveFeatureLocks(
    rows: readonly FeatureOpenRow[] | null | undefined,
    urls: Readonly<Record<string, string>>,
    state: EntrancePlayerState,
    levelStage?: LevelStageLookup | null,
): Map<string, FeatureLockState> {
    const byRefId = indexOpenRowsByRefId(rows as readonly EntranceVisibleRow[] | null | undefined);
    const out = new Map<string, FeatureLockState>();
    for (const key of Object.keys(urls)) {
        out.set(key, resolveFeatureLock(findOpenRowByUrl(rows, urls[key]), byRefId, state, levelStage));
    }
    return out;
}
