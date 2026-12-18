import type { IRewardAmount } from '../../core/types/Reward';

const RECHARGE_ACTIVITY_TYPE = {
    payGift: 1003,
    payGift1: 1004,
    payGift2: 1005,
} as const;

export const RECHARGE_TAB = {
    base: 3,
    advanced: 4,
} as const;

export interface IRechargeActPlanRow {
    readonly plan: number;
    readonly rechargeProcess: number;
    readonly rechargeReward: readonly IRechargeReward[];
}

export type IRechargeReward = IRewardAmount;

export interface IRechargeTabRow {
    readonly id: number;
    readonly desc: string;
}

export interface IRechargeActivityRow {
    readonly resId: number;
    readonly type: number;
    readonly plan: number;
}

export interface IRechargeActivityInfo {
    readonly id: number;
    readonly activityType: number;
    readonly plan: number;
    readonly curProcess: number;
    readonly takenProcesses: readonly number[];
    readonly hasDetail: boolean;
}

export enum RechargeRowState {
    Undone = 'undone',
    Claimable = 'claimable',
    Taken = 'taken',
}

export interface IRechargeTotalRowView {
    readonly rechargeProcess: number;
    readonly curProcess: number;
    readonly state: RechargeRowState;
    readonly rewards: readonly IRechargeReward[];
}

export interface IRechargeBoxView {
    readonly rechargeProcess: number;
    readonly curProcess: number;
    readonly taken: boolean;
    readonly touchable: boolean;
    readonly reward: IRechargeReward | null;
}

export interface IRechargeTotalPageView {
    readonly activityId: number;
    readonly rows: readonly IRechargeTotalRowView[];
    readonly boxes: readonly IRechargeBoxView[];
    readonly progressMax: number;
    readonly progressValue: number;
    readonly desc: string;
    readonly advancedTabVisible: boolean;
    readonly hasClaimable: boolean;
}

function toRewards(value: unknown): IRechargeReward[] {
    if (!Array.isArray(value)) return [];
    const out: IRechargeReward[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const resId = Number((item as { resId?: unknown }).resId);
        const number = Number((item as { number?: unknown }).number);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        out.push({ resId, number: Number.isFinite(number) ? number : 1 });
    }
    return out;
}

function toNumberArray(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    const out: number[] = [];
    for (const item of value) {
        const n = Number(item);
        if (Number.isFinite(n)) out.push(n);
    }
    return out;
}

export function parseRechargeActPlanRows(value: unknown): IRechargeActPlanRow[] {
    if (!Array.isArray(value)) return [];
    const out: IRechargeActPlanRow[] = [];
    for (const row of value) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const r = row as Record<string, unknown>;
        const plan = Number(r.plan);
        const rechargeProcess = Number(r.rechargeProcess);
        if (!Number.isSafeInteger(plan) || plan <= 0) continue;
        if (!Number.isFinite(rechargeProcess) || rechargeProcess <= 0) continue;
        out.push({ plan, rechargeProcess, rechargeReward: toRewards(r.rechargeReward) });
    }
    return out;
}

export function parseRechargeTabRows(value: unknown): Map<number, IRechargeTabRow> {
    const map = new Map<number, IRechargeTabRow>();
    if (!Array.isArray(value)) return map;
    for (const row of value) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const r = row as Record<string, unknown>;
        const id = Number(r.id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        map.set(id, {
            id,
            desc: typeof r.desc === 'string' ? r.desc : '',
        });
    }
    return map;
}

export function parseRechargeActivityRows(value: unknown): Map<number, IRechargeActivityRow> {
    const map = new Map<number, IRechargeActivityRow>();
    if (!Array.isArray(value)) return map;
    for (const row of value) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const r = row as Record<string, unknown>;
        const resId = Number(r.resId);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        map.set(resId, {
            resId,
            type: Number(r.type),
            plan: Number(r.plan),
        });
    }
    return map;
}

function readDetail(
    detail: unknown,
    activityType: number,
): { readonly curProcess: number; readonly taken: readonly number[] } | null {
    if (!detail || typeof detail !== 'object') return null;
    const d = detail as Record<string, unknown>;

    if (activityType === RECHARGE_ACTIVITY_TYPE.payGift) {
        const raw = d.rechargeGiftActDetail;
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        return { curProcess: Number(r.curRechargeProcess) || 0, taken: toNumberArray(r.tlTakeRechargeProcess) };
    }
    if (activityType === RECHARGE_ACTIVITY_TYPE.payGift1) {
        const raw = d.cmdRechargeGiftAct2Detail;
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        return { curProcess: Number(r.curProcess) || 0, taken: toNumberArray(r.tlTakeProcess) };
    }
    if (activityType === RECHARGE_ACTIVITY_TYPE.payGift2) {
        const raw = d.cmdRechargeGiftAct3Detail;
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        return { curProcess: Number(r.curProcess) || 0, taken: toNumberArray(r.tlTakeProcess) };
    }
    return null;
}

export function readRechargeActivities(
    cmdActivityRows: unknown,
    activityTable: ReadonlyMap<number, IRechargeActivityRow>,
): IRechargeActivityInfo[] {
    const out: IRechargeActivityInfo[] = [];
    if (!Array.isArray(cmdActivityRows)) return out;

    for (const row of cmdActivityRows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const r = row as Record<string, unknown>;

        const activityRefId = Number(r.activityRefId);
        const definition = Number.isSafeInteger(activityRefId) ? activityTable.get(activityRefId) : undefined;
        if (!definition) continue;

        const activityType = definition.type;
        if (
            activityType !== RECHARGE_ACTIVITY_TYPE.payGift &&
            activityType !== RECHARGE_ACTIVITY_TYPE.payGift1 &&
            activityType !== RECHARGE_ACTIVITY_TYPE.payGift2
        ) {
            continue;
        }

        const id = Number(r.openResId);
        if (!Number.isSafeInteger(id) || id <= 0) continue;

        const progress = readDetail(r.detail, activityType);
        out.push({
            id,
            activityType,
            plan: definition.plan,
            curProcess: progress ? progress.curProcess : 0,
            takenProcesses: progress ? progress.taken : [],
            hasDetail: progress !== null,
        });
    }
    return out;
}

function pickActivityForTab(
    activities: readonly IRechargeActivityInfo[],
    tab: number,
): IRechargeActivityInfo | null {
    const wanted = tab === RECHARGE_TAB.advanced
        ? RECHARGE_ACTIVITY_TYPE.payGift1
        : RECHARGE_ACTIVITY_TYPE.payGift;
    return activities.find((activity) => activity.activityType === wanted) ?? null;
}

export function pickBoxActivity(activities: readonly IRechargeActivityInfo[]): IRechargeActivityInfo | null {
    return activities.find((a) => a.activityType === RECHARGE_ACTIVITY_TYPE.payGift2) ?? null;
}

function isAdvancedTabVisible(activities: readonly IRechargeActivityInfo[]): boolean {
    return activities.some((a) => a.activityType === RECHARGE_ACTIVITY_TYPE.payGift1);
}

function rechargeRowState(
    rechargeProcess: number,
    curProcess: number,
    takenProcesses: readonly number[],
    hasDetail: boolean,
): RechargeRowState {
    if (!hasDetail) return RechargeRowState.Undone;
    if (takenProcesses.includes(rechargeProcess)) return RechargeRowState.Taken;
    if (curProcess >= rechargeProcess) return RechargeRowState.Claimable;
    return RechargeRowState.Undone;
}

function rowsOfPlan(
    planRows: readonly IRechargeActPlanRow[],
    plan: number,
): IRechargeActPlanRow[] {
    return planRows.filter((row) => row.plan === plan);
}

function sortRechargeRows(
    rows: readonly IRechargeActPlanRow[],
    takenProcesses: readonly number[],
): IRechargeActPlanRow[] {
    const taken = new Set(takenProcesses);
    return rows.slice().sort((a, b) => {
        const aTaken = taken.has(a.rechargeProcess);
        const bTaken = taken.has(b.rechargeProcess);
        if (aTaken && !bTaken) return 1;
        if (!aTaken && bTaken) return -1;
        return a.rechargeProcess - b.rechargeProcess;
    });
}

export function buildRechargeTotalPageView(
    tab: number,
    activities: readonly IRechargeActivityInfo[],
    planRows: readonly IRechargeActPlanRow[],
    tabRows: ReadonlyMap<number, IRechargeTabRow>,
): IRechargeTotalPageView {
    const isBase = tab !== RECHARGE_TAB.advanced;
    const activity = pickActivityForTab(activities, tab);
    const tabRow = tabRows.get(tab);
    const desc = tabRow ? tabRow.desc : '';
    const advancedTabVisible = isAdvancedTabVisible(activities);

    const rows: IRechargeTotalRowView[] = [];
    let progressMax = 0;
    let progressValue = 0;
    let hasClaimable = false;

    if (activity) {
        const planRowsOfActivity = sortRechargeRows(
            rowsOfPlan(planRows, activity.plan),
            activity.takenProcesses,
        );
        for (const row of planRowsOfActivity) {
            const state = rechargeRowState(
                row.rechargeProcess,
                activity.curProcess,
                activity.takenProcesses,
                activity.hasDetail,
            );
            if (state === RechargeRowState.Claimable) hasClaimable = true;
            if (row.rechargeProcess > progressMax) progressMax = row.rechargeProcess;
            rows.push({
                rechargeProcess: row.rechargeProcess,
                curProcess: activity.curProcess,
                state,
                rewards: row.rechargeReward,
            });
        }
        progressValue = activity.curProcess;
    }

    const boxes: IRechargeBoxView[] = [];
    const boxActivity = pickBoxActivity(activities);
    if (!isBase && boxActivity) {
        const boxRows = rowsOfPlan(planRows, boxActivity.plan);
        for (const row of boxRows) {
            const taken = boxActivity.takenProcesses.includes(row.rechargeProcess);
            const touchable = boxActivity.hasDetail && boxActivity.curProcess >= row.rechargeProcess;
            if (!taken && touchable) hasClaimable = true;
            boxes.push({
                rechargeProcess: row.rechargeProcess,
                curProcess: boxActivity.curProcess,
                taken,
                touchable,
                reward: row.rechargeReward[0] ?? null,
            });
        }
    }

    return {
        activityId: activity ? activity.id : 0,
        rows,
        boxes,
        progressMax,
        progressValue,
        desc,
        advancedTabVisible,
        hasClaimable,
    };
}

export function rechargeTotalRedDot(
    activities: readonly IRechargeActivityInfo[],
    planRows: readonly IRechargeActPlanRow[],
): boolean {
    for (const tab of [RECHARGE_TAB.base, RECHARGE_TAB.advanced]) {
        const view = buildRechargeTotalPageView(tab, activities, planRows, new Map());
        if (view.hasClaimable) return true;
    }
    return false;
}
