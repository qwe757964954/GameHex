import { toCount } from '../../core/value/Coerce';

export const MAIN_TASK_HERO_TARGET_TYPE = 99;

export const CMD_COMMON_STATE = {
    UNDONE: 0,
    FINISH: 1,
    REWARDED: 2,
} as const;

export interface IMainTaskRow {
    readonly resId: number;
    readonly preResId: number;
    readonly targetType: number;
    readonly maxCount: number;
    readonly reward: readonly { readonly resId: number; readonly number: number }[];
    readonly name: string;
    readonly goto: number;
}

function str(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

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

export function parseMainTaskRows(rows: readonly unknown[]): Map<number, IMainTaskRow> {
    const out = new Map<number, IMainTaskRow>();
    for (const raw of rows) {
        const row = parseMainTaskRow(raw);
        if (row) out.set(row.resId, row);
    }
    return out;
}

export function pickHeroTaskRow(rows: ReadonlyMap<number, IMainTaskRow>): IMainTaskRow | null {
    let best: IMainTaskRow | null = null;
    for (const row of rows.values()) {
        if (row.targetType !== MAIN_TASK_HERO_TARGET_TYPE) continue;
        if (!best || row.resId < best.resId) best = row;
    }
    return best;
}

export function progressTextOf(value: number, max: number): string {
    const v = Number.isFinite(value) ? Math.max(Math.floor(value), 0) : 0;
    const m = Number.isFinite(max) ? Math.max(Math.floor(max), 0) : 0;
    return `(${v}/${m})`;
}

export function canClaimOf(rewardState: number): boolean {
    return Math.floor(rewardState) === CMD_COMMON_STATE.FINISH;
}

export function isUndoneOf(rewardState: number): boolean {
    return Math.floor(rewardState) === CMD_COMMON_STATE.UNDONE;
}

export function entryVisibleOf(hasTask: boolean, rewardState: number): boolean {
    if (!hasTask) return false;
    return canClaimOf(rewardState) || isUndoneOf(rewardState);
}

export function redDotVisibleOf(rewardState: number): boolean {
    return canClaimOf(rewardState);
}

export interface IMainTaskState {
    readonly count: number;
    readonly rewardState: number;
}

export const EMPTY_TASK_STATE = { count: 0, rewardState: CMD_COMMON_STATE.UNDONE } as const;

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

export interface IMainTaskPick {
    readonly row: IMainTaskRow;
    readonly state: IMainTaskState;
}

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

export function taskTitleOf(row: IMainTaskRow): string {
    return row.name.replace('{count}', String(row.maxCount));
}

export function taskDetailTitleOf(row: IMainTaskRow, state: IMainTaskState): string {
    return `${taskTitleOf(row)} (${state.count}/${row.maxCount})`;
}

export function taskEntryLabelOf(row: IMainTaskRow, state: IMainTaskState): string {
    return `${taskTitleOf(row)}\n(${state.count}/${row.maxCount})`;
}
