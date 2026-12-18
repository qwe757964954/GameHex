import type { IRewardAmount } from '../../core/types/Reward';

import { parseRows, parseRowsToMap } from '../../core/table/RowParse';
import { toCount } from '../../core/value/Coerce';
import { parseRewardAmounts } from '../../core/table/RewardRows';
import { DAY_MS, startOfDay } from '../../core/time/TimeMs';
import { clamp01Finite } from '../../core/math/Scalar';
import { SEVEN_DAY_TEXTS } from './SevenDayTexts';

export type ISevenDayReward = IRewardAmount;

export interface ISevenDayTaskRow {
    readonly resId: number;
    readonly days: number;
    readonly type: number;
    readonly typeName: string;
    readonly name: string;
    readonly targetType: number;
    readonly targetCount: number;
    readonly reward: readonly ISevenDayReward[];
    readonly goto: number;
}

export interface ISevenDayShopRow {
    readonly id: number;
    readonly days: number;
    readonly type: number;
    readonly typeName: string;
    readonly name: string;
    readonly rewards: readonly ISevenDayReward[];
    readonly priceType: number;
    readonly cost: number;
    readonly originalPrice: number;
    readonly limit: number;
    readonly discount: number;
}

export interface ISevenDayPointRow {
    readonly resId: number;
    readonly point: number;
    readonly reward: readonly ISevenDayReward[];
}

export interface ISevenDayServerState {
    readonly point: number;
    readonly takenBoxIds: readonly number[];
    readonly tasks: ReadonlyMap<number, ISevenDayTaskServerState>;
    readonly shops: ReadonlyMap<number, number>;
}

export interface ISevenDayTaskServerState {
    readonly count: number;
    readonly rewardState: number;
}

export const SEVEN_DAY_STATE_UNDONE = 0;
export const SEVEN_DAY_STATE_FINISH = 1;
export const SEVEN_DAY_STATE_REWARDED = 2;

export const SEVEN_DAY_TARGET_FIGHT = 8;

export const SEVEN_DAY_TASK_TYPE = 2;

export const EMPTY_SEVEN_DAY_STATE: ISevenDayServerState = Object.freeze({
    point: 0,
    takenBoxIds: [],
    tasks: new Map(),
    shops: new Map(),
});

function asString(value: unknown, fallback: string = ''): string {
    return typeof value === 'string' ? value : fallback;
}

function parseRewards(value: unknown): ISevenDayReward[] {
    return parseRewardAmounts(value, { minNumber: 0 });
}

function asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
}

export function parseTaskRow(value: unknown): ISevenDayTaskRow | null {
    const row = asRecord(value);
    if (!row) return null;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    const param = asRecord(row.param);
    return {
        resId,
        days: toCount(row.days),
        type: toCount(row.type),
        typeName: asString(row.typeName),
        name: asString(row.name),
        targetType: toCount(row.targetType),
        targetCount: param ? toCount(param.count) : 0,
        reward: parseRewards(row.reward),
        goto: toCount(row.goto),
    };
}

export function parseShopRow(value: unknown): ISevenDayShopRow | null {
    const row = asRecord(value);
    if (!row) return null;
    const id = toCount(row.id);
    if (id <= 0) return null;
    return {
        id,
        days: toCount(row.days),
        type: toCount(row.type),
        typeName: asString(row.typeName),
        name: asString(row.name),
        rewards: parseRewards(row.rewards),
        priceType: toCount(row.priceType),
        cost: toCount(row.cost),
        originalPrice: toCount(row.originalPrice),
        limit: toCount(row.limit),
        discount: Number.isFinite(Number(row.discount)) ? toCount(row.discount) : 10,
    };
}

export function parsePointRow(value: unknown): ISevenDayPointRow | null {
    const row = asRecord(value);
    if (!row) return null;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    return { resId, point: toCount(row.point), reward: parseRewards(row.reward) };
}

export interface ISevenDayItemInfo {
    readonly resId: number;
    readonly name: string;
    readonly icon: string;
    readonly quality: number;
}

export function parseItemRow(value: unknown): ISevenDayItemInfo | null {
    const row = asRecord(value);
    if (!row) return null;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    return {
        resId,
        name: asString(row.name),
        icon: asString(row.icon),
        quality: Number.isFinite(Number(row.quality)) ? toCount(row.quality) : 1,
    };
}

export function parseItemRows(rows: readonly unknown[]): Map<number, ISevenDayItemInfo> {
    return parseRowsToMap(rows, parseItemRow, (one) => one.resId, { keep: 'first' });
}

export function parseTaskRows(rows: readonly unknown[]): ISevenDayTaskRow[] {
    return parseRows(rows, parseTaskRow);
}

export function parseShopRows(rows: readonly unknown[]): ISevenDayShopRow[] {
    return parseRows(rows, parseShopRow);
}

export function parsePointRows(rows: readonly unknown[]): ISevenDayPointRow[] {
    const out = parseRows(rows, parsePointRow);
    out.sort((a, b) => a.point - b.point);
    return out;
}

export function dayStartOf(ms: number): number {
    return startOfDay(ms);
}

export function deriveCurDay(createTimeMs: number, nowMs: number): number {
    if (!(createTimeMs > 0)) return 1;
    const cur = Math.floor((dayStartOf(nowMs) - dayStartOf(createTimeMs)) / DAY_MS) + 1;
    return cur <= 0 ? 1 : cur;
}

export const SEVEN_DAY_FALLBACK_MAX_DAY = 7;

export function deriveTaskMaxDay(
    tasks: readonly ISevenDayTaskRow[],
    shops: readonly ISevenDayShopRow[],
): number {
    let max = 0;
    for (const row of tasks) if (row.days > max) max = row.days;
    for (const row of shops) if (row.days > max) max = row.days;
    return max;
}

export function deriveEndTimeMs(createTimeMs: number, maxDay: number): number {
    if (!(createTimeMs > 0)) return 0;
    return dayStartOf(createTimeMs) + maxDay * DAY_MS;
}

export function formatRemain(ms: number): string {
    if (!(ms > 0)) return SEVEN_DAY_TEXTS.remainEnded;
    const totalSec = Math.floor(ms / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    if (days > 0) {
        return SEVEN_DAY_TEXTS.remainDay.replace('{0}', String(days)).replace('{1}', pad(hours));
    }
    if (hours > 0) {
        return SEVEN_DAY_TEXTS.remainHour.replace('{0}', String(hours)).replace('{1}', pad(minutes));
    }
    return SEVEN_DAY_TEXTS.remainMinute.replace('{0}', pad(minutes)).replace('{1}', pad(seconds));
}

export interface ISevenDayTabGroup {
    readonly typeName: string;
    readonly index: number;
}

export function listDayTabs(
    tasks: readonly ISevenDayTaskRow[],
    shops: readonly ISevenDayShopRow[],
    day: number,
): ISevenDayTabGroup[] {
    const names: string[] = [];
    for (const row of tasks) {
        if (row.days !== day || row.typeName.length === 0) continue;
        if (names.indexOf(row.typeName) < 0) names.push(row.typeName);
    }
    for (const row of shops) {
        if (row.days !== day || row.typeName.length === 0) continue;
        if (names.indexOf(row.typeName) < 0) names.push(row.typeName);
    }
    return names.map((typeName, index) => ({ typeName, index }));
}
export enum SevenDayListRow {
    Task = 'task',
    Shop = 'shop',
}

export type SevenDayListRowEvent =
    | { readonly kind: SevenDayListRow.Task; readonly task: ISevenDayTaskRow }
    | { readonly kind: SevenDayListRow.Shop; readonly shop: ISevenDayShopRow };

export function listRowsOfDay(
    tasks: readonly ISevenDayTaskRow[],
    day: number,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): SevenDayListRowEvent[] {
    const out: SevenDayListRowEvent[] = [];
    for (const task of tasks) {
        if (task.days === day && task.type === SEVEN_DAY_TASK_TYPE) out.push({ kind: SevenDayListRow.Task, task });
    }
    out.sort((a, b) => sortKeyOf(a, state) - sortKeyOf(b, state));
    return out;
}

export function listRowsOfTab(
    tasks: readonly ISevenDayTaskRow[],
    shops: readonly ISevenDayShopRow[],
    day: number,
    typeName: string,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): SevenDayListRowEvent[] {
    const out: SevenDayListRowEvent[] = [];
    for (const task of tasks) {
        if (task.days === day && task.typeName === typeName) out.push({ kind: SevenDayListRow.Task, task });
    }
    for (const shop of shops) {
        if (shop.days === day && shop.typeName === typeName) out.push({ kind: SevenDayListRow.Shop, shop });
    }
    out.sort((a, b) => sortKeyOf(a, state) - sortKeyOf(b, state));
    return out;
}

export function sortKeyOf(row: SevenDayListRowEvent, state: ISevenDayServerState): number {
    if (row.kind === SevenDayListRow.Task) {
        const server = state.tasks.get(row.task.resId);
        const tier = !server
            ? 9
            : server.rewardState === SEVEN_DAY_STATE_FINISH
                ? 1
                : server.rewardState === SEVEN_DAY_STATE_UNDONE
                    ? 4
                    : 9;
        return tier * 1e8 + row.task.resId;
    }
    const buyTimes = state.shops.get(row.shop.id) ?? 0;
    const tier = buyTimes >= row.shop.limit && row.shop.limit > 0 ? 1 : 2;
    return tier * 1e8 + row.shop.id;
}

export enum SevenDayTaskState {
    Undone = 'undone',
    Goto = 'goto',
    Claimable = 'claimable',
    Taken = 'taken',
}

export function taskStateOf(
    row: ISevenDayTaskRow,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): SevenDayTaskState {
    const server = state.tasks.get(row.resId);
    if (server) {
        if (server.rewardState === SEVEN_DAY_STATE_FINISH) return SevenDayTaskState.Claimable;
        if (server.rewardState === SEVEN_DAY_STATE_REWARDED) return SevenDayTaskState.Taken;
    }
    return row.goto > 0 ? SevenDayTaskState.Goto : SevenDayTaskState.Undone;
}

export enum SevenDayShopState {
    Free = 'free',
    Buyable = 'buyable',
    SoldOut = 'soldOut',
}

export function shopStateOf(
    row: ISevenDayShopRow,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): SevenDayShopState {
    const buyTimes = state.shops.get(row.id) ?? 0;
    if (row.limit > 0 && buyTimes >= row.limit) return SevenDayShopState.SoldOut;
    if (row.cost <= 0) return SevenDayShopState.Free;
    return SevenDayShopState.Buyable;
}

export enum SevenDayBoxState {
    Locked = 'locked',
    Claimable = 'claimable',
    Taken = 'taken',
}

export function boxStateOf(
    box: ISevenDayPointRow,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): SevenDayBoxState {
    if (state.takenBoxIds.indexOf(box.resId) >= 0) return SevenDayBoxState.Taken;
    return state.point >= box.point ? SevenDayBoxState.Claimable : SevenDayBoxState.Locked;
}

export function boxProgressOf(
    index: number,
    boxes: readonly ISevenDayPointRow[],
    currentPoint: number,
): number {
    const box = boxes[index];
    if (!box || box.point <= 0) return 0;
    if (index === 0) return clamp01Finite(currentPoint / box.point);
    const last = boxes[index - 1];
    if (!last) return clamp01Finite(currentPoint / box.point);
    if (currentPoint < last.point) return 0;
    if (currentPoint >= box.point) return 1;
    const span = box.point - last.point;
    if (span <= 0) return currentPoint >= box.point ? 1 : 0;
    return clamp01Finite((currentPoint - last.point) / span);
}

export function isDayUnlocked(day: number, curDay: number): boolean {
    return day <= curDay;
}

export function dayHasRedDot(
    tasks: readonly ISevenDayTaskRow[],
    day: number,
    curDay: number,
    state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE,
): boolean {
    if (day > curDay) return false;
    for (const task of tasks) {
        if (task.days !== day) continue;
        const server = state.tasks.get(task.resId);
        if (server && server.rewardState === SEVEN_DAY_STATE_FINISH) return true;
    }
    return false;
}

export function taskProgressText(
    row: ISevenDayTaskRow,
    state: ISevenDayServerState,
    templates: { readonly progress: string; readonly fight: string; readonly unFight: string },
    fightLabel: (level: number) => string | null,
): string {
    const server = state.tasks.get(row.resId);
    if (row.targetType === SEVEN_DAY_TARGET_FIGHT) {
        if (server && server.rewardState !== SEVEN_DAY_STATE_UNDONE) return '';
        const level = server ? Number(server.count) : 0;
        const label = level > 0 ? fightLabel(level) : null;
        return label ? templates.fight.replace('{0}', label) : templates.unFight;
    }
    const count = server ? Number(server.count) : 0;
    return templates.progress
        .replace('{0}', String(count))
        .replace('{1}', String(row.targetCount));
}

export function discountText(discount: number, template: string): string {
    if (!(discount > 0) || discount >= 10) return '';
    return template.replace('{0}', String(discount));
}

export function dayLabelOf(day: number, prefix: string, suffix: string): string {
    return `${prefix}${day}${suffix}`;
}
