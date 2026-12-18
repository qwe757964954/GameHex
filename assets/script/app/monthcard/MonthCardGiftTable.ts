import { parseRewardAmounts } from '../../core/table/RewardRows';
import { toCount } from '../../core/value/Coerce';
import { FALLBACK_RES_ICON_ART } from '../common/ResTypes';
import { SECONDS_PER_DAY } from '../../core/time/TimeMs';

export interface IMonthCardGiftPrivilege {
    readonly desc: string;
    readonly type: number;
    readonly value: number;
}

export interface IMonthCardGiftReward {
    readonly resId: number;
    readonly number: number;
    readonly name: string;
    readonly iconArt: string;
}

export interface IMonthCardGift {
    readonly plan: number;
    readonly type: number;
    readonly title: string;
    readonly price: number;
    readonly payId: number;
    readonly continueDays: number;
    readonly privileges: readonly IMonthCardGiftPrivilege[];
    readonly buyReward: IMonthCardGiftReward | null;
    readonly dayRewards: readonly IMonthCardGiftReward[];
}

export interface IMonthCardGiftState {
    readonly claimedToday: boolean;
    readonly activityResId: number;
}

export enum MonthCardGiftPhase {
    Unbought = 'unbought',
    Claimable = 'claimable',
    Renew = 'renew',
}

export interface IMonthCardGiftSnapshot {
    readonly gifts: readonly IMonthCardGift[];
    readonly states: ReadonlyMap<number, IMonthCardGiftState>;
    readonly endTimes: ReadonlyMap<number, number>;
    readonly now: number;
}

export interface IMonthCardGiftView {
    readonly gift: IMonthCardGift;
    readonly phase: MonthCardGiftPhase;
    readonly bought: boolean;
    readonly endTimeMs: number;
    readonly remainMs: number;
    readonly claimedToday: boolean;
    readonly layoutDy: number;
    readonly boughtTagDy: number;
}

export const MONTH_CARD_TYPE_WELFARE = 1;
export const MONTH_CARD_TYPE_PREMIUM = 2;

export const MONTHCARD_LAYOUT_DY: Readonly<Record<number, number>> = Object.freeze({
    [MONTH_CARD_TYPE_WELFARE]: -28,
    [MONTH_CARD_TYPE_PREMIUM]: -5,
});

export const MONTHCARD_BOUGHT_TAG_DY: Readonly<Record<number, number>> = Object.freeze({
    [MONTH_CARD_TYPE_WELFARE]: -2,
});

export const MONTHCARD_IMPORTED_CURRENCY_ART: readonly string[] = Object.freeze([
    FALLBACK_RES_ICON_ART.gold,
    FALLBACK_RES_ICON_ART.gem,
    FALLBACK_RES_ICON_ART.end,
    FALLBACK_RES_ICON_ART.coin,
    FALLBACK_RES_ICON_ART.exp,
]);

const MONTH_CARD_ACT_TYPE = 1002;
const MONTH_CARD_ACT_TYPE_2 = 1006;

export function formatRemain(remainMs: number): { readonly day: string; readonly isDayUnit: boolean } {
    const totalSeconds = Math.floor(Math.max(0, remainMs) / 1000);
    if (totalSeconds > SECONDS_PER_DAY) {
        return { day: String(Math.floor(totalSeconds / SECONDS_PER_DAY)), isDayUnit: true };
    }
    const hh = Math.floor(totalSeconds / 3600);
    const mm = Math.floor((totalSeconds % 3600) / 60);
    const ss = totalSeconds % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
    return { day: `${pad(hh)}:${pad(mm)}:${pad(ss)}`, isDayUnit: false };
}

function str(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function parseRewards(
    value: unknown,
    nameByResId: ReadonlyMap<number, { name: string; iconArt: string }>,
): IMonthCardGiftReward[] {
    if (!Array.isArray(value)) return [];
    const out: IMonthCardGiftReward[] = [];
    for (const reward of parseRewardAmounts(value)) {
        if (!Number.isSafeInteger(reward.resId)) continue;
        const meta = nameByResId.get(reward.resId);
        out.push({
            resId: reward.resId,
            number: reward.number,
            name: meta ? meta.name : '',
            iconArt: meta ? meta.iconArt : '',
        });
    }
    return out;
}

function parsePrivileges(value: unknown): IMonthCardGiftPrivilege[] {
    if (!Array.isArray(value)) return [];
    const out: IMonthCardGiftPrivilege[] = [];
    for (const raw of value) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const desc = str(row.desc);
        if (desc.length === 0) continue;
        const param = row.param && typeof row.param === 'object' ? (row.param as Record<string, unknown>) : {};
        out.push({ desc, type: toCount(row.type), value: toCount(param.value) });
    }
    return out;
}

function resolveIconArtForCurrency(iconName: string): string {
    return MONTHCARD_IMPORTED_CURRENCY_ART.includes(iconName) ? iconName : '';
}

export function buildRewardMeta(
    roleRows: readonly unknown[],
    itemRows: readonly unknown[],
): Map<number, { name: string; iconArt: string }> {
    const meta = new Map<number, { name: string; iconArt: string }>();
    for (const raw of roleRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        meta.set(resId, { name: str(row.name), iconArt: resolveIconArtForCurrency(str(row.icon)) });
    }
    for (const raw of itemRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (!Number.isSafeInteger(resId) || resId <= 0 || meta.has(resId)) continue;
        const iconPath = str(row.icon);
        meta.set(resId, {
            name: str(row.name),
            iconArt: iconPath.startsWith('icons/') ? iconPath : '',
        });
    }
    return meta;
}

export function buildPriceResolver(payRows: readonly unknown[]): (payId: number) => number {
    const priceById = new Map<number, number>();
    for (const raw of payRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = toCount(row.id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        priceById.set(id, toCount(row.rmb));
    }
    return (payId: number) => priceById.get(payId) ?? 0;
}

export function buildGifts(
    planRows: readonly unknown[],
    priceOf: (payId: number) => number,
    rewardMeta: ReadonlyMap<number, { name: string; iconArt: string }>,
): IMonthCardGift[] {
    const out: IMonthCardGift[] = [];
    for (const raw of planRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const plan = toCount(row.plan);
        const type = toCount(row.type);
        if (!Number.isSafeInteger(plan) || plan <= 0) continue;
        if (!Number.isSafeInteger(type) || type <= 0) continue;

        const payId = toCount(row.rmb);
        const buyRewards = parseRewards(row.buyReward, rewardMeta);
        out.push({
            plan,
            type,
            title: str(row.desc),
            price: priceOf(payId),
            payId,
            continueDays: toCount(row.continueDays),
            privileges: parsePrivileges(row.privilege),
            buyReward: buyRewards.length > 0 ? buyRewards[0] : null,
            dayRewards: parseRewards(row.dayReward, rewardMeta),
        });
    }
    out.sort((a, b) => a.plan - b.plan);
    return out;
}

export function buildStates(
    activityCmds: readonly unknown[],
    activityRows: readonly unknown[],
): Map<number, IMonthCardGiftState> {
    const refByResId = new Map<number, { type: number; plan: number }>();
    for (const raw of activityRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        refByResId.set(resId, { type: toCount(row.type), plan: toCount(row.plan) });
    }

    const states = new Map<number, IMonthCardGiftState>();
    for (const raw of activityCmds) {
        if (!raw || typeof raw !== 'object') continue;
        const cmd = raw as Record<string, unknown>;
        const refId = toCount(cmd.activityRefId);
        const ref = refByResId.get(refId);
        if (!ref) continue;
        if (ref.type !== MONTH_CARD_ACT_TYPE && ref.type !== MONTH_CARD_ACT_TYPE_2) continue;
        if (!Number.isSafeInteger(ref.plan) || ref.plan <= 0) continue;

        const detailWrap = cmd.detail && typeof cmd.detail === 'object'
            ? (cmd.detail as Record<string, unknown>)
            : null;
        const detailRaw = ref.type === MONTH_CARD_ACT_TYPE
            ? detailWrap?.monthCardActDetail
            : detailWrap?.monthCardActDetail2;
        const detail = detailRaw && typeof detailRaw === 'object'
            ? (detailRaw as Record<string, unknown>)
            : null;

        states.set(ref.plan, {
            claimedToday: detail?.todayTake === true,
            activityResId: toCount(cmd.openResId),
        });
    }
    return states;
}

export function phaseOf(bought: boolean, hasDayReward: boolean, claimedToday: boolean): MonthCardGiftPhase {
    if (!bought) return MonthCardGiftPhase.Unbought;
    if (hasDayReward && !claimedToday) return MonthCardGiftPhase.Claimable;
    return MonthCardGiftPhase.Renew;
}

export function layoutDyOf(type: number): number {
    return MONTHCARD_LAYOUT_DY[type] ?? 0;
}

export function boughtTagDyOf(type: number): number {
    return MONTHCARD_BOUGHT_TAG_DY[type] ?? 0;
}

export function buildView(
    gift: IMonthCardGift,
    endTimeMs: number,
    state: IMonthCardGiftState | undefined,
    nowMs: number,
): IMonthCardGiftView {
    const remainMs = endTimeMs > 0 ? endTimeMs - nowMs : 0;
    const bought = remainMs > 0;
    const claimedToday = state?.claimedToday === true;
    return {
        gift,
        bought,
        endTimeMs: bought ? endTimeMs : 0,
        remainMs: bought ? remainMs : 0,
        claimedToday,
        phase: phaseOf(bought, gift.dayRewards.length > 0, claimedToday),
        layoutDy: layoutDyOf(gift.type),
        boughtTagDy: boughtTagDyOf(gift.type),
    };
}

export function buildViews(snapshot: IMonthCardGiftSnapshot): IMonthCardGiftView[] {
    return snapshot.gifts.map((gift) =>
        buildView(
            gift,
            snapshot.endTimes.get(gift.plan) ?? 0,
            snapshot.states.get(gift.plan),
            snapshot.now,
        ),
    );
}

export function mustTakeDailyRewardFirst(
    endTimeMs: number,
    hasDayReward: boolean,
    claimedToday: boolean,
    nowMs: number,
): boolean {
    if (endTimeMs - nowMs <= 0) return false;
    if (!hasDayReward) return false;
    return !claimedToday;
}
