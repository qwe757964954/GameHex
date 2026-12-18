import type { IRewardAmount } from '../../core/types/Reward';
import { clamp01Finite } from '../../core/math/Scalar';

import { toCount } from '../net/RequestGuard';
import { TaskPhase, taskPhaseRank } from '../common/TaskOrder';
import { parseItemRows, parseRolePropertyRows, rewardGoodsOf, type IResGoodsInfo } from '../common/ResTypes';
import { parseRewardAmounts } from '../../core/table/RewardRows';
import { parseRows, asRow } from '../../core/table/RowParse';

export { parseItemRows, parseRolePropertyRows, rewardGoodsOf };
export type { IResGoodsInfo as IActivityGoodsInfo };

export const DAY_CHALLENGE_ACT_TYPE = 1001;

export const ACTIVITY_STATE_FINISH = 1;
export const ACTIVITY_STATE_REWARDED = 2;

export type IActivityReward = IRewardAmount;

export interface IActivityTaskRow {
    readonly resId: number;
    readonly plan: number;
    readonly name: string;
    readonly targetType: number;
    readonly count: number;
    readonly order: number;
    readonly unlockChapter: number;
    readonly goto: number;
    readonly rewards: readonly IActivityReward[];
}

export interface IActivityProgressRow {
    readonly id: number;
    readonly cost: number;
    readonly rewards: readonly IActivityReward[];
}

export interface IActivityTabRow {
    readonly id: number;
    readonly name: string;
    readonly types: readonly number[];
    readonly desc: string;
    readonly key: string;
}

export interface IActivityTaskState {
    readonly process: number;
    readonly state: number;
}

export interface IActivityServerState {
    readonly instanceId: number;
    readonly tasks: ReadonlyMap<number, IActivityTaskState>;
    readonly claimedBoxes: readonly number[];
    readonly coin: number;
}

export const EMPTY_ACTIVITY_STATE: IActivityServerState = Object.freeze({
    instanceId: 0,
    tasks: new Map<number, IActivityTaskState>(),
    claimedBoxes: [],
    coin: 0,
});

export { TaskPhase as ActivityTaskPhase };

export enum ActivityBoxPhase {
    Locked = 'locked',
    Claimable = 'claimable',
    Taken = 'taken',
}

export function parseRewards(raw: unknown): IActivityReward[] {
    return parseRewardAmounts(raw);
}

export function parseTaskRows(rows: readonly unknown[]): IActivityTaskRow[] {
    const out = parseRows(rows, (row) => {
        const resId = toCount(row.resId);
        const name = typeof row.name === 'string' ? row.name : '';
        if (resId <= 0 || name.length === 0) return null;
        const param = row.param && typeof row.param === 'object'
            ? (row.param as Record<string, unknown>)
            : null;
        return {
            resId,
            plan: toCount(row.plan),
            name,
            targetType: toCount(row.targetType),
            count: param ? toCount(param.count) : 0,
            order: toCount(row.order),
            unlockChapter: toCount(row.unlockChapter),
            goto: toCount(row.goto),
            rewards: parseRewards(row.reward),
        };
    });
    out.sort((a, b) => a.order - b.order || a.resId - b.resId);
    return out;
}

export function parseProgressRows(rows: readonly unknown[]): IActivityProgressRow[] {
    const out: IActivityProgressRow[] = [];
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const id = toCount(row.id);
        const cost = toCount(row.cost);
        if (id <= 0 || cost <= 0) continue;
        out.push({ id, cost, rewards: parseRewards(row.rewards) });
    }
    out.sort((a, b) => a.cost - b.cost || a.id - b.id);
    return out;
}

export function parseTabRows(rows: readonly unknown[]): IActivityTabRow[] {
    const out: IActivityTabRow[] = [];
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const id = toCount(row.id);
        if (id <= 0) continue;
        const types: number[] = [];
        if (Array.isArray(row.tlType)) {
            for (const type of row.tlType) {
                const value = toCount(type);
                if (value > 0) types.push(value);
            }
        }
        out.push({
            id,
            name: typeof row.name === 'string' ? row.name : '',
            types,
            desc: typeof row.desc === 'string' ? row.desc : '',
            key: typeof row.key === 'string' ? row.key : '',
        });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}

export function findDayChallengeTab(tabs: readonly IActivityTabRow[]): IActivityTabRow | null {
    for (const tab of tabs ?? []) {
        if (tab.types.includes(DAY_CHALLENGE_ACT_TYPE)) return tab;
    }
    return null;
}

export function normalizeActivityState(
    activityCmds: readonly unknown[],
    activityRows: readonly unknown[],
): IActivityServerState {
    const typeByResId = new Map<number, number>();
    for (const raw of activityRows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        typeByResId.set(resId, toCount(row.type));
    }
    for (const raw of activityCmds ?? []) {
        const cmd = asRow(raw);
        if (!cmd) continue;
        if (typeByResId.get(toCount(cmd.activityRefId)) !== DAY_CHALLENGE_ACT_TYPE) continue;
        const detailWrap = cmd.detail && typeof cmd.detail === 'object'
            ? (cmd.detail as Record<string, unknown>)
            : null;
        const detailRaw = detailWrap?.dayChallengeActDetail;
        const detail = detailRaw && typeof detailRaw === 'object'
            ? (detailRaw as Record<string, unknown>)
            : null;
        const tasks = new Map<number, IActivityTaskState>();
        if (Array.isArray(detail?.tlDayChallengeTask)) {
            for (const item of detail.tlDayChallengeTask as unknown[]) {
                const row = asRow(item);
                if (!row) continue;
                const resId = toCount(row.resId);
                if (resId <= 0) continue;
                tasks.set(resId, { process: toCount(row.process), state: toCount(row.state) });
            }
        }
        const claimedBoxes: number[] = [];
        if (Array.isArray(detail?.tlProgressInfo)) {
            for (const value of detail.tlProgressInfo as unknown[]) claimedBoxes.push(toCount(value));
        }
        return {
            instanceId: toCount(cmd.openResId),
            tasks,
            claimedBoxes,
            coin: 0,
        };
    }
    return EMPTY_ACTIVITY_STATE;
}

export function activityCoinOf(roleRows: readonly unknown[]): number {
    for (const raw of roleRows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const coin = toCount(row.activityCoin);
        if (coin > 0) return coin;
    }
    return 0;
}

export function taskPhaseOf(task: IActivityTaskRow, state: IActivityServerState): TaskPhase {
    const server = state.tasks.get(task.resId);
    if (!server) return task.goto > 0 ? TaskPhase.Goto : TaskPhase.Undone;
    if (server.state === ACTIVITY_STATE_REWARDED) return TaskPhase.Taken;
    if (server.state === ACTIVITY_STATE_FINISH) return TaskPhase.Claimable;
    return task.goto > 0 ? TaskPhase.Goto : TaskPhase.Undone;
}

export function taskProgressText(
    task: IActivityTaskRow,
    state: IActivityServerState,
    template: string,
): string {
    const process = state.tasks.get(task.resId)?.process ?? 0;
    return task.name + template.replace('{0}', String(process)).replace('{1}', String(task.count));
}

export function taskHasRedDot(task: IActivityTaskRow, state: IActivityServerState): boolean {
    return taskPhaseOf(task, state) === TaskPhase.Claimable;
}

export function sortTasksForDisplay(
    tasks: readonly IActivityTaskRow[],
    state: IActivityServerState,
): IActivityTaskRow[] {
    const rankOf = (task: IActivityTaskRow): number => taskPhaseRank(taskPhaseOf(task, state));
    return (tasks ?? []).slice().sort((a, b) => rankOf(a) - rankOf(b) || a.order - b.order);
}

export function boxClaimed(index: number, state: IActivityServerState): boolean {
    const raw = state.claimedBoxes[index];
    return toCount(raw) === 1;
}

export function boxPhaseOf(
    row: IActivityProgressRow,
    index: number,
    state: IActivityServerState,
): ActivityBoxPhase {
    if (boxClaimed(index, state)) return ActivityBoxPhase.Taken;
    return state.coin >= row.cost ? ActivityBoxPhase.Claimable : ActivityBoxPhase.Locked;
}

export function lastBoxCost(rows: readonly IActivityProgressRow[]): number {
    let max = 0;
    for (const row of rows ?? []) {
        if (row.cost > max) max = row.cost;
    }
    return max;
}

export function chestRatioOf(row: IActivityProgressRow, costMax: number): number {
    if (!(costMax > 0)) return 0;
    return clamp01Finite(row.cost / costMax);
}

export function barRatioOf(state: IActivityServerState, rows: readonly IActivityProgressRow[]): number {
    const max = lastBoxCost(rows);
    if (!(max > 0)) return 0;
    return clamp01Finite(state.coin / max);
}

export function stateSignatureOf(state: IActivityServerState): string {
    const parts: string[] = [String(state.instanceId), String(state.coin)];
    const ids = Array.from(state.tasks.keys()).sort((a, b) => a - b);
    for (const id of ids) {
        const row = state.tasks.get(id);
        parts.push(`${id}:${row.process}:${row.state}`);
    }
    parts.push(`box:${state.claimedBoxes.join(',')}`);
    return parts.join('|');
}
