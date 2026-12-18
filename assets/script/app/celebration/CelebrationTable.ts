import type { IRewardAmount, IRewardGoodsInfo } from '../../core/types/Reward';

import { parseRewardAmounts } from '../../core/table/RewardRows';
import { parseRows } from '../../core/table/RowParse';
import { parsePayChannelBaseRows, type IPayChannelBaseRow } from '../common/PayChannelRows';

export enum ECelebrationTargetRewardType {
    Reward = 0,
    Unfinished = 1,
    Received = 2,
}

export enum ECelebrationTab {
    Target = 0,
    Rank = 1,
    Shop = 2,
}

export enum ECelebrationRankSegment {
    First = 0,
    SecondThird = 1,
    Other = 2,
}

export enum CelebrationPayBranch {
    Rmb = 'rmb',
    Cost = 'cost',
}

export type ICelebrationReward = IRewardAmount;

export interface ICelebrationConfigRow {
    readonly id: number;
    readonly start: number;
    readonly end: number;
    readonly rankType: number;
    readonly name: string;
    readonly targetGroupId: number;
    readonly rankGroupId: number;
    readonly sellGroupId: number;
    readonly goto: number;
    readonly tips: string;
}

export interface ICelebrationTargetRow {
    readonly id: number;
    readonly subId: number;
    readonly count: number;
    readonly rewards: readonly ICelebrationReward[];
}

export interface ICelebrationRankRow {
    readonly id: number;
    readonly subId: number;
    readonly start: number;
    readonly end: number;
    readonly rewards1: readonly ICelebrationReward[];
    readonly count: number;
    readonly rewards2: readonly ICelebrationReward[];
}

export interface ICelebrationShopRow {
    readonly id: number;
    readonly subId: number;
    readonly name: string;
    readonly rewards: readonly ICelebrationReward[];
    readonly rmb: number;
    readonly costType: number;
    readonly costCount: number;
    readonly limit: number;
    readonly price: number;
    readonly discount: number;
}

export type ICelebrationPayChannelRow = IPayChannelBaseRow;

export interface ICelebrationServerState {
    readonly id: number;
    readonly curValue: number;
    readonly targetInfos: readonly number[];
    readonly shopInfos: readonly number[];
}

export interface ICelebrationRankTime {
    readonly type: number;
    readonly startTimeMs: number;
    readonly endTimeMs: number;
}

export interface ICelebrationShopPricing {
    readonly branch: CelebrationPayBranch;
    readonly oldPriceText: string;
    readonly priceText: string;
    readonly costIconResId: number;
    readonly showRmbSign: boolean;
    readonly showCostIcon: boolean;
}

export type ICelebrationGoodsInfo = IRewardGoodsInfo;

export interface ICelebrationSnapshot {
    readonly now: number;
    readonly configs: readonly ICelebrationConfigRow[];
    readonly targets: readonly ICelebrationTargetRow[];
    readonly ranks: readonly ICelebrationRankRow[];
    readonly shops: readonly ICelebrationShopRow[];
    readonly payRows: readonly ICelebrationPayChannelRow[];
    readonly items: ReadonlyMap<number, ICelebrationGoodsInfo>;
    readonly resources: ReadonlyMap<number, ICelebrationGoodsInfo>;
    readonly rankTimes: ReadonlyMap<number, ICelebrationRankTime>;
    readonly server: ICelebrationServerState | null;
    readonly config: ICelebrationConfigRow | null;
    readonly rankType: number;
    readonly celebrationId: number;
    readonly curValue: number;
    readonly targetArr: readonly ICelebrationTargetRow[];
    readonly rankArr: readonly ICelebrationRankRow[];
    readonly shopArr: readonly ICelebrationShopRow[];
    readonly rd: number;
    readonly enabled: boolean;
    readonly rankTime: ICelebrationRankTime | null;
    readonly endTimeMs: number;
    readonly countdownOffsetMs: number;
}

export const CL_NOT_IN_RANK = -1;

export const CL_COUNTDOWN_LEAD_MS = 3e5;

export function toCount(value: unknown): number {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'string') {
        const n = Number(value);
        return Number.isFinite(n) ? n : 0;
    }
    return 0;
}

export function toText(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    return '';
}

export function parseRewards(raw: unknown): ICelebrationReward[] {
    return parseRewardAmounts(raw, { minNumber: 0 });
}

function asRow(raw: unknown): Record<string, unknown> | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw as Record<string, unknown>;
}

export function parseConfigRows(values: unknown): ICelebrationConfigRow[] {
    return parseRows(values, (r) => {
        const id = toCount(r.id);
        if (id <= 0) return null;
        return {
            id,
            start: toCount(r.start),
            end: toCount(r.end),
            rankType: toCount(r.rankType),
            name: toText(r.name),
            targetGroupId: toCount(r.targetGroupId),
            rankGroupId: toCount(r.rankGroupId),
            sellGroupId: toCount(r.sellGroupId),
            goto: toCount(r.goto),
            tips: toText(r.tips),
        };
    });
}

export function parseTargetRows(values: unknown): ICelebrationTargetRow[] {
    return parseRows(values, (r) => {
        const id = toCount(r.id);
        const subId = toCount(r.subId);
        if (id <= 0 || subId <= 0) return null;
        return { id, subId, count: toCount(r.count), rewards: parseRewards(r.rewards) };
    });
}

export function parseRankRows(values: unknown): ICelebrationRankRow[] {
    return parseRows(values, (r) => {
        const id = toCount(r.id);
        const subId = toCount(r.subId);
        if (id <= 0 || subId <= 0) return null;
        return {
            id,
            subId,
            start: toCount(r.start),
            end: toCount(r.end),
            rewards1: parseRewards(r.rewards1),
            count: toCount(r.count),
            rewards2: parseRewards(r.rewards2),
        };
    });
}

export function parseShopRows(values: unknown): ICelebrationShopRow[] {
    return parseRows(values, (r) => {
        const id = toCount(r.id);
        const subId = toCount(r.subId);
        if (id <= 0 || subId <= 0) return null;
        return {
            id,
            subId,
            name: toText(r.name),
            rewards: parseRewards(r.rewards),
            rmb: toCount(r.rmb),
            costType: toCount(r.costType),
            costCount: toCount(r.costCount),
            limit: toCount(r.limit),
            price: toCount(r.price),
            discount: toCount(r.discount),
        };
    });
}

export function parsePayChannelRows(values: unknown): ICelebrationPayChannelRow[] {
    return parsePayChannelBaseRows(values);
}

export function parseRankTimes(values: unknown): Map<number, ICelebrationRankTime> {
    const map = new Map<number, ICelebrationRankTime>();
    if (!Array.isArray(values)) return map;
    for (const raw of values) {
        const r = asRow(raw);
        if (!r) continue;
        const type = toCount(r.type);
        if (type <= 0) continue;
        const show = toCount(r.showEndTime);
        const end = toCount(r.endTime);
        map.set(type, {
            type,
            startTimeMs: toCount(r.startTime) * 1000,
            endTimeMs: (show || end) * 1000,
        });
    }
    return map;
}

export function parseServerStates(values: unknown): ICelebrationServerState[] {
    return parseRows(values, (r) => {
        const id = toCount(r.id);
        if (id <= 0) return null;
        return {
            id,
            curValue: toCount(r.curValue),
            targetInfos: Array.isArray(r.targetInfos) ? r.targetInfos.map(toCount) : [],
            shopInfos: Array.isArray(r.shopInfos) ? r.shopInfos.map(toCount) : [],
        };
    });
}

function rowsOfId<T extends { readonly id: number }>(rows: readonly T[], id: number): T[] {
    const out: T[] = [];
    for (const row of rows) if (row.id === id) out.push(row);
    return out;
}

export function configOfRankType(
    configs: readonly ICelebrationConfigRow[],
    rankType: number,
): ICelebrationConfigRow | null {
    for (const row of configs) if (row.rankType === rankType) return row;
    return null;
}

export function celebrationIdOf(configs: readonly ICelebrationConfigRow[], rankType: number): number {
    return configOfRankType(configs, rankType)?.id ?? 0;
}

export function targetsOf(rows: readonly ICelebrationTargetRow[], id: number): ICelebrationTargetRow[] {
    return rowsOfId(rows, id);
}

export function ranksOf(rows: readonly ICelebrationRankRow[], id: number): ICelebrationRankRow[] {
    return rowsOfId(rows, id);
}

export function shopsOf(rows: readonly ICelebrationShopRow[], id: number): ICelebrationShopRow[] {
    return rowsOfId(rows, id);
}

export function targetOfSubId(
    rows: readonly ICelebrationTargetRow[],
    id: number,
    subId: number,
): ICelebrationTargetRow | null {
    for (const row of rows) if (row.id === id && row.subId === subId) return row;
    return null;
}

export function stateBySubId(
    targets: readonly ICelebrationTargetRow[],
    id: number,
    subId: number,
    currentValue: number,
    targetInfos: readonly number[],
): ECelebrationTargetRewardType {
    const row = targetOfSubId(targets, id, subId);
    if (!row) return ECelebrationTargetRewardType.Unfinished;
    if (row.count > currentValue) return ECelebrationTargetRewardType.Unfinished;
    const got = toCount(targetInfos[subId - 1]) !== 0;
    return got ? ECelebrationTargetRewardType.Received : ECelebrationTargetRewardType.Reward;
}

export function rdOf(
    ranks: readonly ICelebrationRankRow[],
    targets: readonly ICelebrationTargetRow[],
    id: number,
    currentValue: number,
    targetInfos: readonly number[],
): number {
    for (const row of ranks) {
        if (row.id !== id) continue;
        if (stateBySubId(targets, id, row.subId, currentValue, targetInfos) === ECelebrationTargetRewardType.Reward) {
            return 1;
        }
    }
    return 0;
}

export function sortTargetsByState(
    rows: readonly ICelebrationTargetRow[],
    stateOf: (subId: number) => number,
): ICelebrationTargetRow[] {
    return rows.slice().sort((a, b) => stateOf(a.subId) - stateOf(b.subId));
}

export function rankSegmentOf(start: number, end: number): ECelebrationRankSegment {
    if (start === 1) return ECelebrationRankSegment.First;
    if (start >= 2 && end <= 3) return ECelebrationRankSegment.SecondThird;
    return ECelebrationRankSegment.Other;
}

export function rankTextOf(start: number, end: number): string {
    return start === end ? `第${start}名` : `${start}-${end}名`;
}

export function myRankTextOf(rank: number, notInRankText: string, positionTemplate: string): string {
    if (rank === CL_NOT_IN_RANK) return notInRankText;
    return positionTemplate.replace('{0}', String(rank));
}

export function rankReachedOf(currentValue: number, count: number): boolean {
    return currentValue >= count;
}

function fill(template: string, args: readonly (string | number)[]): string {
    return template.replace(/\{(\d+)\}/g, (whole, index: string) => {
        const i = Number(index);
        return Number.isInteger(i) && i >= 0 && i < args.length ? String(args[i]) : whole;
    });
}

export function conditionTextOf(propertyName: string, count: number, template: string): string {
    return fill(template, [propertyName, count]);
}

export function propertyWantTextOf(propertyName: string, titleSuffix: string): string {
    return `${propertyName}${titleSuffix}`;
}

export function saleTextOf(discount: number, suffix: string): string {
    return `${discount / 100}${suffix}`;
}

export function limitBuyTextOf(buyCount: number, limit: number, template: string): string {
    return fill(template, [buyCount, limit]);
}

export function purchaseStateOf(buyCount: number, limit: number): number {
    return buyCount >= limit ? 1 : 0;
}

export function buyCountOf(server: ICelebrationServerState | null, subId: number): number {
    if (!server) return 0;
    return toCount(server.shopInfos[subId - 1]);
}

export function realRmbOf(payRows: readonly ICelebrationPayChannelRow[], rmbId: number): number {
    for (const row of payRows) if (row.id === rmbId) return row.rmb > 0 ? row.rmb : rmbId;
    return rmbId;
}

export function pricingOf(
    row: ICelebrationShopRow,
    payRows: readonly ICelebrationPayChannelRow[],
): ICelebrationShopPricing {
    if (row.rmb > 0) {
        return {
            branch: CelebrationPayBranch.Rmb,
            oldPriceText: String(row.price),
            priceText: String(realRmbOf(payRows, row.rmb)),
            costIconResId: 0,
            showRmbSign: true,
            showCostIcon: false,
        };
    }
    return {
        branch: CelebrationPayBranch.Cost,
        oldPriceText: String(row.price),
        priceText: String(row.costCount),
        costIconResId: row.costType,
        showRmbSign: false,
        showCostIcon: true,
    };
}

export function rankActiveOf(time: ICelebrationRankTime | null, nowMs: number): boolean {
    if (!time) return false;
    if (time.startTimeMs <= 0) return false;
    return nowMs >= time.startTimeMs && nowMs <= time.endTimeMs;
}

export function enabledOf(
    rankTime: ICelebrationRankTime | null,
    server: ICelebrationServerState | null,
    nowMs: number,
): boolean {
    if (!server) return false;
    return rankActiveOf(rankTime, nowMs);
}

export function countdownOffsetOf(endTimeMs: number, nowMs: number): number {
    return endTimeMs - CL_COUNTDOWN_LEAD_MS - nowMs;
}

export function pickActiveServer(
    servers: readonly ICelebrationServerState[],
    rankTimes: ReadonlyMap<number, ICelebrationRankTime>,
    nowMs: number,
): ICelebrationServerState | null {
    for (const s of servers) {
        if (rankActiveOf(rankTimes.get(s.id) ?? null, nowMs)) return s;
    }
    return null;
}

export { formatCelebrationRankAmount as numAbbrOf } from '../../core/math/CompactNumber';

function pad2(n: number): string {
    return n < 10 ? `0${n}` : `${n}`;
}

export function countdownHmsOf(ms: number): string {
    const total = Math.ceil(Math.max(0, ms) / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}
