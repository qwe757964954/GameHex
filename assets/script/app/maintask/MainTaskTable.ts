import { toCount } from '../../core/value/Coerce';

/** 主线任务判定纯函数（零 cc）：选行、进度、显隐与文案都从这里算。 */

/** 英雄任务（= 主界面「10级领取」）在 `taskMain.targetType` 里的哨兵值。 */
export const MAIN_TASK_HERO_TARGET_TYPE = 99;

/** `CmdCommonState`（值须与 `Cmd.d.ts` 一致）：0 未完成 / 1 待领 / 2 已领。 */
export const CMD_COMMON_STATE = {
    UNDONE: 0,
    FINISH: 1,
    REWARDED: 2,
} as const;

/** `taskMain` 表一行的收敛形状。 */
export interface IMainTaskRow {
    readonly resId: number;
    readonly preResId: number;
    readonly targetType: number;
    /** 进度上限（`param.count`）。 */
    readonly maxCount: number;
    /** 奖励列表（「10级领取」只取第一个）。 */
    readonly reward: readonly { readonly resId: number; readonly number: number }[];
    /** 任务名，可含 `{count}` 占位。 */
    readonly name: string;
    /** 跳转 id。 */
    readonly goto: number;
}

function str(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

/** 奖励列表解析。 */
function parseRewards(value: unknown): { resId: number; number: number }[] {
    if (!Array.isArray(value)) return [];
    const out: { resId: number; number: number }[] = [];
    for (const raw of value) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.push({ resId, number: Number.isFinite(Number(row.number)) ? toCount(row.number) : 1 });
    }
    return out;
}

export function parseMainTaskRow(raw: unknown): IMainTaskRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    const param = row.param && typeof row.param === 'object'
        ? (row.param as Record<string, unknown>)
        : null;
    return {
        resId,
        preResId: toCount(row.preResId),
        targetType: toCount(row.targetType),
        maxCount: param ? toCount(param.count) : 0,
        reward: parseRewards(row.reward),
        name: str(row.name),
        goto: toCount(row.goto),
    };
}

/** `taskMain` 全表 → `resId → IMainTaskRow`。 */
export function parseMainTaskRows(rows: readonly unknown[]): Map<number, IMainTaskRow> {
    const out = new Map<number, IMainTaskRow>();
    for (const raw of rows) {
        const row = parseMainTaskRow(raw);
        if (row) out.set(row.resId, row);
    }
    return out;
}

/** 取「10级领取」那一行（`targetType = 99`）；多行时取 resId 最小，不依赖 Map 迭代序。 */
export function pickHeroTaskRow(rows: ReadonlyMap<number, IMainTaskRow>): IMainTaskRow | null {
    let best: IMainTaskRow | null = null;
    for (const row of rows.values()) {
        if (row.targetType !== MAIN_TASK_HERO_TARGET_TYPE) continue;
        if (!best || row.resId < best.resId) best = row;
    }
    return best;
}

// 进度 / 状态

/** 进度文案 `(7/10)`；负数钳到 0。 */
export function progressTextOf(value: number, max: number): string {
    const v = Number.isFinite(value) ? Math.max(Math.floor(value), 0) : 0;
    const m = Number.isFinite(max) ? Math.max(Math.floor(max), 0) : 0;
    return `(${v}/${m})`;
}

/** 可领：`rewardState == FINISH`。 */
export function canClaimOf(rewardState: number): boolean {
    return Math.floor(rewardState) === CMD_COMMON_STATE.FINISH;
}

/** 未完成：`rewardState == UNDONE`。 */
export function isUndoneOf(rewardState: number): boolean {
    return Math.floor(rewardState) === CMD_COMMON_STATE.UNDONE;
}

/** 角标显隐：仅 UNDONE / FINISH 显示；已领取（REWARDED）整块隐藏，别改成常显。 */
export function entryVisibleOf(hasTask: boolean, rewardState: number): boolean {
    if (!hasTask) return false;
    return canClaimOf(rewardState) || isUndoneOf(rewardState);
}

/** 红点：只有可领（FINISH）时才亮。 */
export function redDotVisibleOf(rewardState: number): boolean {
    return canClaimOf(rewardState);
}

/** 主线任务在 `CmdTask` 缓存里的状态。 */
export interface IMainTaskState {
    /** 当前进度。 */
    readonly count: number;
    /** `CmdCommonState`。 */
    readonly rewardState: number;
}

/** 服务端没推过这条任务时的兜底状态（0 进度、未完成）。 */
export const EMPTY_TASK_STATE = { count: 0, rewardState: CMD_COMMON_STATE.UNDONE } as const;

/** 从 `CmdTask` 行读 `{ count, rewardState }`；`count` 是 Long，取 Number 后非法值归 0。 */
export function normalizeTaskState(raw: unknown): IMainTaskState {
    if (!raw || typeof raw !== 'object') return { ...EMPTY_TASK_STATE };
    const row = raw as Record<string, unknown>;
    const count = Number(row.count);
    const rewardState = Number(row.rewardState);
    return {
        count: Number.isFinite(count) ? count : 0,
        rewardState: Number.isFinite(rewardState) ? rewardState : CMD_COMMON_STATE.UNDONE,
    };
}

// 「当前主线任务」（详情弹窗 + 入口共用）

/** 选中的主线任务：表行 + 缓存状态。 */
export interface IMainTaskPick {
    readonly row: IMainTaskRow;
    readonly state: IMainTaskState;
}

/**
 * 选当前该展示的主线任务（`GetFirstVO()`）：排除 `targetType = 99`、只认
 * `UNDONE` / `FINISH`、按 `preResId` 升序（打平按 `resId`）。缓存里没有的行直接跳过
 * （老实现会把 `null` 塞进候选再崩），没有候选时返回 `null`（入口隐藏、弹窗不弹）。
 */
export function pickFirstTaskRow(
    rows: ReadonlyMap<number, IMainTaskRow>,
    states: ReadonlyMap<number, IMainTaskState>,
): IMainTaskPick | null {
    const candidates: { row: IMainTaskRow; state: IMainTaskState }[] = [];
    for (const row of rows.values()) {
        if (row.targetType === MAIN_TASK_HERO_TARGET_TYPE) continue;
        const state = states.get(row.resId);
        if (!state) continue;
        if (!isUndoneOf(state.rewardState) && !canClaimOf(state.rewardState)) continue;
        candidates.push({ row, state });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => (a.row.preResId - b.row.preResId) || (a.row.resId - b.row.resId));
    return candidates[0];
}

/** 任务名把 `{count}` 换成进度上限（不是当前进度）；与 `String.replace` 同口径，只换第一处。 */
export function taskTitleOf(row: IMainTaskRow): string {
    return row.name.replace('{count}', String(row.maxCount));
}

/** 详情标题 `名 (x/y)`：名与括号之间有一个空格（FGUI 原稿的占位文字没空格，以代码为准）。 */
export function taskDetailTitleOf(row: IMainTaskRow, state: IMainTaskState): string {
    return `${taskTitleOf(row)} (${state.count}/${row.maxCount})`;
}

/** 入口文案 `名\n(x/y)`：两行，靠 `\n` 换行。 */
export function taskEntryLabelOf(row: IMainTaskRow, state: IMainTaskState): string {
    return `${taskTitleOf(row)}\n(${state.count}/${row.maxCount})`;
}
