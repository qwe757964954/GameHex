import { MS_PER_DAY, startOfDay, toMillis } from '../../core/time/TimeMs';

export { startOfDay, toMillis };

export interface IFirstRechargeReward {
    readonly resId: number;
    readonly number: number;
}

export interface IFirstRechargeTier {
    readonly id: number;
    readonly rmb: number;
    readonly price: number;
    readonly desc: string;
    readonly days: readonly (readonly IFirstRechargeReward[])[];
}

export interface IFirstRechargeState {
    readonly id: number;
    readonly active: boolean;
    readonly activeTime: number;
    readonly taken: readonly number[];
}

export type FirstRechargeDayState =
    | 'unbought'
    | 'locked'
    | 'claimable'
    | 'taken';

export const FIRST_RECHARGE_DAYS = 3;

export const FIRST_RECHARGE_ALWAYS_VISIBLE_TIERS = 2;

export function dayOfActiveTime(activeTimeMs: number, nowMs: number): number {
    if (!Number.isFinite(activeTimeMs) || activeTimeMs <= 0) return 0;
    const start = startOfDay(activeTimeMs);
    if (nowMs < start) return 0;
    return Math.floor((nowMs - start) / MS_PER_DAY) + 1;
}

function parseReward(value: unknown): IFirstRechargeReward | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const resId = Number(row.resId);
    const count = Number(row.number ?? row.count ?? 1);
    if (!Number.isSafeInteger(resId) || resId <= 0) return null;
    if (!Number.isFinite(count) || count <= 0) return null;
    return { resId, number: Math.floor(count) };
}

function parseDayRewards(value: unknown): readonly IFirstRechargeReward[] {
    if (!Array.isArray(value)) return [];
    const out: IFirstRechargeReward[] = [];
    for (const entry of value) {
        const reward = parseReward(entry);
        if (reward) out.push(reward);
    }
    return out;
}

export function buildTiers(
    rows: readonly unknown[],
    priceOf: (payChannelId: number) => number,
): IFirstRechargeTier[] {
    const tiers: IFirstRechargeTier[] = [];
    const seen = new Set<number>();
    for (const value of rows) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const row = value as Record<string, unknown>;
        const id = Number(row.id);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
        seen.add(id);
        const rmb = Number(row.rmb);
        const payChannelId = Number.isSafeInteger(rmb) && rmb > 0 ? rmb : 0;
        const price = payChannelId > 0 ? priceOf(payChannelId) : 0;
        tiers.push({
            id,
            rmb: payChannelId,
            price: Number.isFinite(price) ? price : 0,
            desc: typeof row.desc === 'string' ? row.desc : '',
            days: [
                parseDayRewards(row.rewards1),
                parseDayRewards(row.rewards2),
                parseDayRewards(row.rewards3),
            ],
        });
    }
    return tiers;
}

export function buildPriceResolver(rows: readonly unknown[]): (payChannelId: number) => number {
    const prices = new Map<number, number>();
    for (const value of rows) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const row = value as Record<string, unknown>;
        const id = Number(row.id);
        const rmb = Number(row.rmb);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        if (!Number.isFinite(rmb) || rmb <= 0) continue;
        prices.set(id, rmb);
    }
    return (payChannelId: number) => prices.get(payChannelId) ?? 0;
}

export function buildStateMap(infos: readonly unknown[] | null | undefined): Map<number, IFirstRechargeState> {
    const map = new Map<number, IFirstRechargeState>();
    if (!infos) return map;
    for (const value of infos) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const row = value as Record<string, unknown>;
        const id = Number(row.id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        const taken: number[] = [];
        if (Array.isArray(row.takenIds)) {
            for (const entry of row.takenIds) {
                const count = Number(entry);
                taken.push(Number.isFinite(count) ? count : 0);
            }
        }
        map.set(id, {
            id,
            active: row.active === true,
            activeTime: toMillis(row.activeTime),
            taken,
        });
    }
    return map;
}

export function dayStateOf(
    state: IFirstRechargeState | undefined,
    day: number,
    nowMs: number,
): FirstRechargeDayState {
    if (!state || !state.active) return 'unbought';
    if (takenOf(state, day) > 0) return 'taken';
    return day <= dayOfActiveTime(state.activeTime, nowMs) ? 'claimable' : 'locked';
}

export function takenOf(state: IFirstRechargeState, day: number): number {
    if (!Number.isSafeInteger(day) || day < 1) return 0;
    const value = state.taken[day - 1];
    return Number.isFinite(value) ? value : 0;
}

export function claimableDayOf(state: IFirstRechargeState | undefined, nowMs: number): number {
    if (!state || !state.active) return 0;
    for (let day = 1; day <= FIRST_RECHARGE_DAYS; day++) {
        if (dayStateOf(state, day, nowMs) === 'claimable') return day;
    }
    return 0;
}

export function tierRedDotOf(state: IFirstRechargeState | undefined, nowMs: number): number {
    return claimableDayOf(state, nowMs) > 0 ? 1 : 0;
}

export function visibleTierIndexes(
    tiers: readonly IFirstRechargeTier[],
    states: ReadonlyMap<number, IFirstRechargeState>,
): number[] {
    const indexes: number[] = [];
    const unlockAll = tiers.length > 1 && states.get(tiers[1].id)?.active === true;
    for (let i = 0; i < tiers.length; i++) {
        if (i < FIRST_RECHARGE_ALWAYS_VISIBLE_TIERS || unlockAll) indexes.push(i);
    }
    if (indexes.length === 0 && tiers.length > 0) indexes.push(0);
    return indexes;
}

export enum FirstRechargeButtonState {
    Buy = 'buy',
    Claim = 'claim',
    Taken = 'taken',
}

export function buttonStateOf(
    state: IFirstRechargeState | undefined,
    nowMs: number,
): FirstRechargeButtonState {
    if (!state || !state.active) return FirstRechargeButtonState.Buy;
    return claimableDayOf(state, nowMs) > 0 ? FirstRechargeButtonState.Claim : FirstRechargeButtonState.Taken;
}
