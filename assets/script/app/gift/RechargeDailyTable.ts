import type { IRewardAmount } from '../../core/types/Reward';

export type RechargeDailyState = 0 | 1 | 2 | 3;

export const RECHARGE_DAILY_STATE = {
    locked: 0,
    unlocked: 1,
    canReward: 2,
    rewarded: 3,
} as const;

export type IRechargeDailyReward = IRewardAmount;

export interface IRechargeDailyRow {
    readonly round: number;
    readonly days: number;
    readonly openGainItemNum: number;
    readonly rewards: readonly IRechargeDailyReward[];
    readonly finishRewards: readonly IRechargeDailyReward[];
}

export interface IRechargeDailyRoundProgress {
    readonly rechargeCount: number;
    readonly accDay: number;
    readonly takenIds: readonly number[];
    readonly accTakenIds: readonly number[];
}

export interface IRechargeDailyDayView {
    readonly days: number;
    readonly targetCoin: number;
    readonly currentCoin: number;
    readonly rewards: readonly IRechargeDailyReward[];
    readonly state: RechargeDailyState;
}

export interface IRechargeDailyAccRewardView {
    readonly days: number;
    readonly reward: IRechargeDailyReward;
    readonly taken: boolean;
}

export interface IRechargeDailyRoundView {
    readonly round: number;
    readonly accProgress: number;
    readonly accTotal: number;
    readonly accRewards: readonly IRechargeDailyAccRewardView[];
    readonly days: readonly IRechargeDailyDayView[];
}

function toRewards(value: unknown): IRechargeDailyReward[] {
    if (!Array.isArray(value)) return [];
    const out: IRechargeDailyReward[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const resId = Number((item as { resId?: unknown }).resId);
        const number = Number((item as { number?: unknown }).number);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        out.push({ resId, number: Number.isFinite(number) ? number : 1 });
    }
    return out;
}

export function parseRechargeDailyRows(value: unknown): IRechargeDailyRow[] {
    if (!Array.isArray(value)) return [];
    const out: IRechargeDailyRow[] = [];
    for (const row of value) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const r = row as Record<string, unknown>;
        const round = Number(r.round);
        const days = Number(r.days);
        const openGainItemNum = Number(r.openGainItemNum);
        if (!Number.isSafeInteger(round) || !Number.isSafeInteger(days) || days <= 0) continue;
        out.push({
            round,
            days,
            openGainItemNum: Number.isFinite(openGainItemNum) ? openGainItemNum : 0,
            rewards: toRewards(r.rewards),
            finishRewards: toRewards(r.finishRewards),
        });
    }
    out.sort((a, b) => a.round - b.round || a.days - b.days);
    return out;
}

export function readRoundProgresses(cmdRechargeDaily: unknown): Map<number, IRechargeDailyRoundProgress> {
    const map = new Map<number, IRechargeDailyRoundProgress>();
    if (!cmdRechargeDaily || typeof cmdRechargeDaily !== 'object') return map;
    const rechargeCount = Number((cmdRechargeDaily as { rechargeCount?: unknown }).rechargeCount ?? 0);
    const infos = (cmdRechargeDaily as { infos?: unknown }).infos;
    if (!Array.isArray(infos)) return map;
    for (const info of infos) {
        if (!info || typeof info !== 'object') continue;
        const i = info as Record<string, unknown>;
        const round = Number(i.id);
        if (!Number.isSafeInteger(round) || round <= 0) continue;
        const takenIds = Array.isArray(i.takenIds) ? i.takenIds.map(Number) : [];
        const accTakenIds = Array.isArray(i.accTakenIds) ? i.accTakenIds.map(Number) : [];
        map.set(round, {
            rechargeCount: Number.isFinite(rechargeCount) ? rechargeCount : 0,
            accDay: Number(i.accDay ?? 0),
            takenIds,
            accTakenIds,
        });
    }
    return map;
}

function clampState(value: unknown): RechargeDailyState {
    const n = Number(value);
    if (n === 1 || n === 2 || n === 3) return n as RechargeDailyState;
    return 0;
}

export function buildRoundView(
    round: number,
    rows: readonly IRechargeDailyRow[],
    progress: IRechargeDailyRoundProgress | undefined,
): IRechargeDailyRoundView {
    const myRows = rows.filter((row) => row.round === round);
    const takenIds = progress?.takenIds ?? [];
    const accTakenIds = progress?.accTakenIds ?? [];
    const rechargeCount = progress?.rechargeCount ?? 0;
    const accDay = progress?.accDay ?? 0;

    const days: IRechargeDailyDayView[] = myRows.map((row) => {
        const state = clampState(takenIds[row.days - 1]);
        return {
            days: row.days,
            targetCoin: row.openGainItemNum,
            currentCoin: state === RECHARGE_DAILY_STATE.locked ? 0 : rechargeCount,
            rewards: row.rewards,
            state,
        };
    });

    const accRewards: IRechargeDailyAccRewardView[] = [];
    for (const row of myRows) {
        if (row.finishRewards.length === 0) continue;
        accRewards.push({
            days: row.days,
            reward: row.finishRewards[0],
            taken: Number(accTakenIds[row.days - 1]) === 1,
        });
    }

    return {
        round,
        accProgress: Math.min(accDay, myRows.length),
        accTotal: myRows.length,
        accRewards,
        days,
    };
}

export enum RechargeDailyButtonKey {
    Locked = 'locked',
    Goto = 'goto',
    Claim = 'claim',
    Taken = 'taken',
}

export function dailyButtonKey(state: RechargeDailyState): RechargeDailyButtonKey {
    switch (state) {
        case RECHARGE_DAILY_STATE.unlocked:
            return RechargeDailyButtonKey.Goto;
        case RECHARGE_DAILY_STATE.canReward:
            return RechargeDailyButtonKey.Claim;
        case RECHARGE_DAILY_STATE.rewarded:
            return RechargeDailyButtonKey.Taken;
        default:
            return RechargeDailyButtonKey.Locked;
    }
}
