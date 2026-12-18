import { parseRewardAmounts } from '../../core/table/RewardRows';
import { toCount } from '../../core/value/Coerce';
import { formatText, GIFT_TEXTS } from './GiftTexts';

export interface IGiftReward {
    readonly resId: number;
    readonly number: number;
}

export interface IGiftShopRow {
    readonly id: number;
    readonly type: number;
    readonly desc: string;
    readonly rewards: readonly IGiftReward[];
    readonly priceType: number;
    readonly cost: number;
    readonly limit: number;
    readonly discount: number;
}

export interface IPayChannelRow {
    readonly id: number;
    readonly key: string;
    readonly type: number;
    readonly name: string;
    readonly rmb: number;
    readonly productid: number;
    readonly coin: number;
    readonly coin2: number;
    readonly path: string;
    readonly isShow: number;
}

export enum GiftShopState {
    Free = 'free',
    Buyable = 'buyable',
    SoldOut = 'soldOut',
}

export const GIFT_SHOP_TYPE = 5;

export const GIFT_TYPE_DAILY = 1;
export const GIFT_TYPE_WEEK = 2;
export const GIFT_TYPE_MONTH = 3;
export const GIFT_TYPE_ONCE = 4;

export const GIFT_SUB_TAB_ORDER: readonly number[] = Object.freeze([
    GIFT_TYPE_DAILY,
    GIFT_TYPE_WEEK,
    GIFT_TYPE_MONTH,
]);

export interface IGiftSubTab {
    readonly type: number;
    readonly name: string;
    readonly artKey: string;
}

export function giftSubTabOf(type: number): IGiftSubTab | null {
    switch (type) {
        case GIFT_TYPE_DAILY:
            return { type, name: '每日礼包', artKey: 'daily' };
        case GIFT_TYPE_WEEK:
            return { type, name: '周常礼包', artKey: 'week' };
        case GIFT_TYPE_MONTH:
            return { type, name: '月度礼包', artKey: 'month' };
        case GIFT_TYPE_ONCE:
            return { type, name: '终身礼包', artKey: 'once' };
        default:
            return null;
    }
}

export function listSubTabs(rows: readonly IGiftShopRow[]): readonly IGiftSubTab[] {
    const present = new Set<number>();
    for (const row of rows) present.add(row.type);

    const tabs: IGiftSubTab[] = [];
    for (const type of GIFT_SUB_TAB_ORDER) {
        if (!present.has(type)) continue;
        const tab = giftSubTabOf(type);
        if (tab) tabs.push(tab);
    }
    return tabs;
}

export function listGiftOfType(
    rows: readonly IGiftShopRow[],
    type: number,
): readonly IGiftShopRow[] {
    return rows.filter((row) => row.type === type);
}

function asString(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function parseRewards(value: unknown): readonly IGiftReward[] {
    return parseRewardAmounts(value);
}

export function parseGiftShopRow(raw: unknown): IGiftShopRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;

    const id = toCount(row.id);
    if (id <= 0) return null;

    const type = toCount(row.type);
    if (type <= 0) return null;

    const desc = asString(row.desc);
    if (!desc) return null;

    return {
        id,
        type,
        desc,
        rewards: parseRewards(row.rewards),
        priceType: toCount(row.priceType),
        cost: toCount(row.cost),
        limit: toCount(row.limit),
        discount: toCount(row.discount),
    };
}

export function parseGiftShopRows(rows: readonly unknown[]): readonly IGiftShopRow[] {
    const out: IGiftShopRow[] = [];
    for (const raw of rows) {
        const row = parseGiftShopRow(raw);
        if (row) out.push(row);
    }
    return out;
}

function parsePayChannelRow(raw: unknown): IPayChannelRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;

    const id = toCount(row.id);
    if (id <= 0) return null;

    const rmb = toCount(row.rmb);
    if (rmb <= 0) return null;

    return {
        id,
        key: asString(row.key),
        type: toCount(row.type),
        name: asString(row.name),
        rmb,
        productid: toCount(row.productid),
        coin: toCount(row.coin),
        coin2: toCount(row.coin2),
        path: asString(row.path),
        isShow: toCount(row.isShow),
    };
}

export function parsePayChannelRows(rows: readonly unknown[]): readonly IPayChannelRow[] {
    const out: IPayChannelRow[] = [];
    for (const raw of rows) {
        const row = parsePayChannelRow(raw);
        if (row) out.push(row);
    }
    return out;
}

export function visiblePayChannels(
    rows: readonly IPayChannelRow[],
): readonly IPayChannelRow[] {
    return rows
        .filter((row) => row.isShow === 1)
        .sort((a, b) => a.rmb - b.rmb || a.id - b.id);
}

export function giftShopStateOf(row: IGiftShopRow, buyTimes: number): GiftShopState {
    const bought = Number.isFinite(buyTimes) && buyTimes > 0 ? buyTimes : 0;
    if (row.limit > 0 && bought >= row.limit) return GiftShopState.SoldOut;
    return row.cost > 0 ? GiftShopState.Buyable : GiftShopState.Free;
}

export function discountTextOf(discount: number): string {
    if (!Number.isFinite(discount)) return '';
    if (discount <= 0 || discount >= 10) return '';
    return formatText(GIFT_TEXTS.discount, discount);
}

export function limitTextOf(buyTimes: number, limit: number): string {
    if (!Number.isFinite(limit) || limit <= 0) return '';
    const bought = Number.isFinite(buyTimes) && buyTimes > 0 ? buyTimes : 0;
    return formatText(GIFT_TEXTS.limitSale, bought, limit);
}

export function sortGiftRows(
    rows: readonly IGiftShopRow[],
    buyTimesOf: (id: number) => number,
): readonly IGiftShopRow[] {
    return rows.slice().sort((a, b) => {
        const soldA = a.limit > 0 && buyTimesOf(a.id) >= a.limit;
        const soldB = b.limit > 0 && buyTimesOf(b.id) >= b.limit;
        if (soldA !== soldB) return soldA ? 1 : -1;
        return a.id - b.id;
    });
}

export function payPriceText(rmb: number): string {
    if (!Number.isFinite(rmb) || rmb <= 0) return '';
    return Number.isInteger(rmb) ? `¥${rmb}` : `¥${rmb.toFixed(2)}`;
}

export function payCoinText(coin: number): string {
    if (!Number.isFinite(coin) || coin <= 0) return '0';
    return `${Math.floor(coin)}`;
}

export function normalizeShopGoods(shop: unknown): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    if (!shop || typeof shop !== 'object') return out;

    const list = (shop as Record<string, unknown>).tlCmdShopGoods;
    if (!Array.isArray(list)) return out;

    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const id = toCount(row.id);
        if (id <= 0) continue;
        out.set(id, Math.max(0, toCount(row.buyTimes)));
    }
    return out;
}

export interface IGiftItemInfo {
    readonly resId: number;
    readonly name: string;
    readonly icon: string;
    readonly quality: number;
}

function parseGiftItemRow(raw: unknown): IGiftItemInfo | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    return {
        resId,
        name: asString(row.name),
        icon: asString(row.icon),
        quality: Number.isFinite(Number(row.quality)) ? toCount(row.quality) : 1,
    };
}

export function parseGiftItemRows(rows: readonly unknown[]): ReadonlyMap<number, IGiftItemInfo> {
    const out = new Map<number, IGiftItemInfo>();
    for (const raw of rows) {
        const row = parseGiftItemRow(raw);
        if (row && !out.has(row.resId)) out.set(row.resId, row);
    }
    return out;
}

export const GIFT_CURRENCY_RES_ID = 10;

export interface IGiftBuyButton {
    readonly text: string;
    readonly showIcon: boolean;
}

export interface IGiftBuyButtonOptions {
    readonly freeText: string;
    readonly currencyName: string;
    readonly hasCurrencyIcon: boolean;
}

export function giftBuyButtonOf(
    row: IGiftShopRow,
    buyTimes: number,
    options: IGiftBuyButtonOptions,
): IGiftBuyButton {
    if (giftShopStateOf(row, buyTimes) === GiftShopState.Free) {
        return { text: options.freeText, showIcon: false };
    }
    if (options.hasCurrencyIcon) return { text: String(row.cost), showIcon: true };
    return { text: `${row.cost}${options.currencyName}`, showIcon: false };
}

export interface IGiftLingYuCard {
    readonly row: IPayChannelRow;
    readonly firstBuy: boolean;
}

export function listLingYuCards(
    rows: readonly IPayChannelRow[],
    paidChannelIds: ReadonlySet<number> = new Set<number>(),
): readonly IGiftLingYuCard[] {
    return visiblePayChannels(rows).map((row) => ({
        row,
        firstBuy: !paidChannelIds.has(row.id),
    }));
}

export function normalizePaidChannelIds(role: unknown): ReadonlySet<number> {
    const out = new Set<number>();
    if (!role || typeof role !== 'object') return out;
    const list = (role as Record<string, unknown>).tlExtraId;
    if (!Array.isArray(list)) return out;
    for (const id of list) {
        const value = toCount(id);
        if (value > 0) out.add(value);
    }
    return out;
}

export function collectGiftRewardResIds(rows: readonly IGiftShopRow[]): readonly number[] {
    const out: number[] = [];
    const seen = new Set<number>();
    for (const row of rows) {
        for (const reward of row.rewards) {
            if (seen.has(reward.resId)) continue;
            seen.add(reward.resId);
            out.push(reward.resId);
        }
    }
    return out;
}

export enum GiftMainTabKey {
    Special = 'special',
    Total = 'total',
    Daily = 'daily',
}

export interface IGiftMainTab {
    readonly key: GiftMainTabKey;
    readonly resId: number;
}

export const GIFT_MAIN_TABS: readonly IGiftMainTab[] = Object.freeze([
    { key: GiftMainTabKey.Special, resId: 409 },
    { key: GiftMainTabKey.Total, resId: 0 },
    { key: GiftMainTabKey.Daily, resId: 0 },
]);
