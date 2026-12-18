import { SECONDS_PER_DAY } from '../../core/time/TimeMs';
import {
    BT_TEXTS,
    BT_TYPE_LEVEL_FUND,
    BT_TYPE_LOTTERY1,
    BT_TYPE_LOTTERY2,
    BT_TYPE_PASS,
    BT_TYPE_SIGN_IN,
    btCountdownText,
    btTabLabel,
} from './BattleTokenTexts';

export const BT_TYPE_END = 1;
export { BT_TYPE_LEVEL_FUND, BT_TYPE_LOTTERY1, BT_TYPE_PASS, BT_TYPE_SIGN_IN };

export const BT_TABS: readonly IBTabDef[] = Object.freeze([
    { type: BT_TYPE_LEVEL_FUND, label: btTabLabel(BT_TYPE_LEVEL_FUND), artKey: 'djjj', x: 240 },
    { type: BT_TYPE_SIGN_IN, label: btTabLabel(BT_TYPE_SIGN_IN), artKey: 'qrdl', x: 360 },
    { type: BT_TYPE_END, label: btTabLabel(BT_TYPE_END), artKey: 'txz', x: 480 },
    { type: BT_TYPE_PASS, label: btTabLabel(BT_TYPE_PASS), artKey: 'ggl', x: 600 },
]);

export const BT_DEFAULT_TYPE = BT_TYPE_END;

export const BT_SUPPORTED_TYPES: readonly number[] = BT_TABS.map((t) => t.type);

export const BT_PLAN_FREE = 1;
export const BT_PLAN_NORMAL = 2;
export const BT_PLAN_ADVANCED = 3;

export const BT_CFG_MAX_LEVEL = 'maxLevel';
export const BT_CFG_LEVEL_UP_COST = 'levelUpCostEnd';
export const BT_CFG_RESET_COST = 'resetNeedCostEnd';

export const BT_MAX_LEVEL_EXP = 1000;

export const BT_EXP_COST_RES_ID = 9;

export const BT_FALLBACK_MAX_LEVEL = 50;

export interface IBTabDef {
    readonly type: number;
    readonly label: string;
    readonly artKey: string;
    readonly x: number;
}

export interface IPlanRow {
    readonly resId: number;
    readonly type: number;
    readonly order: number;
    readonly rmb: number;
    readonly openCostItemResId: number;
    readonly openCostItemNum: number;
    readonly rewardPlan: number;
}

export interface IRewardRow {
    readonly plan: number;
    readonly level: number;
    readonly resId: number;
    readonly number: number;
}

export interface ILevelRow {
    readonly index: number;
    readonly resIds: readonly number[];
    readonly numbers: readonly number[];
    readonly max: number;
    readonly type: number;
}

export interface IRewardSlotState {
    readonly unlocked: boolean;
    readonly taken: boolean;
    readonly claimable: boolean;
    readonly canTake: boolean;
    readonly masked: boolean;
}

export interface IJointState {
    readonly topExist: boolean;
    readonly bottomExist: boolean;
    readonly topLit: boolean;
    readonly bottomLit: boolean;
    readonly unlocked: boolean;
}

function num(v: unknown): number {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') return Number(v);
    return 0;
}

export function parsePlanRows(rows: readonly unknown[]): IPlanRow[] {
    const out: IPlanRow[] = [];
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const resId = num(r.resId);
        if (!resId) continue;
        out.push({
            resId,
            type: num(r.type),
            order: num(r.order),
            rmb: num(r.rmb),
            openCostItemResId: num(r.openCostItemResId),
            openCostItemNum: num(r.openCostItemNum),
            rewardPlan: num(r.rewardPlan),
        });
    }
    return out.sort((a, b) => a.type - b.type || a.order - b.order);
}

export function parseRewardRows(rows: readonly unknown[]): IRewardRow[] {
    const out: IRewardRow[] = [];
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const plan = num(r.plan);
        const level = num(r.level);
        if (!plan || !level) continue;
        const list = Array.isArray(r.reward) ? r.reward : [];
        const first = (list[0] ?? {}) as Record<string, unknown>;
        out.push({ plan, level, resId: num(first.resId), number: num(first.number) });
    }
    return out;
}

export function parseConfigRows(rows: readonly unknown[]): ReadonlyMap<string, unknown> {
    const map = new Map<string, unknown>();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const key = typeof r.key === 'string' ? r.key : '';
        if (key) map.set(key, r.value);
    }
    return map;
}

export function configNum(
    cfg: ReadonlyMap<string, unknown>,
    key: string,
    fallback: number,
): number {
    const v = cfg.get(key);
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    return fallback;
}

export function isSupportedTab(type: number): boolean {
    return BT_SUPPORTED_TYPES.includes(type);
}

export function tabIndexOf(type: number): number {
    return BT_TABS.findIndex((t) => t.type === type);
}

export function tabPageIndex(type: number): number {
    if (type === BT_TYPE_LOTTERY1 || type === BT_TYPE_LOTTERY2) return 4;
    return type - 1;
}

export function isThreePlan(type: number): boolean {
    switch (type) {
        case BT_TYPE_SIGN_IN:
        case BT_TYPE_LEVEL_FUND:
        case BT_TYPE_PASS:
        case BT_TYPE_LOTTERY1:
        case BT_TYPE_LOTTERY2:
            return false;
        default:
            return true;
    }
}

export function slotCountOf(type: number): number {
    return isThreePlan(type) ? 3 : 2;
}

export function artKeyOf(type: number): string {
    const tab = BT_TABS.find((t) => t.type === type);
    return tab ? tab.artKey : 'txz';
}

export function battleTokenTabRdExpr(type: number): string {
    return `[RDBattleToken:${type}]`;
}

export function battleTokenRdType(raw: unknown): number {
    const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : BT_DEFAULT_TYPE;
}

export function plansOfType(plans: readonly IPlanRow[], type: number): IPlanRow[] {
    return plans.filter((p) => p.type === type).sort((a, b) => a.order - b.order);
}

export function planResId(plans: readonly IPlanRow[], type: number, order: number): number {
    const hit = plans.find((p) => p.type === type && p.order === order);
    return hit ? hit.resId : 1;
}

export function planRow(plans: readonly IPlanRow[], type: number, order: number): IPlanRow | null {
    return plans.find((p) => p.type === type && p.order === order) ?? null;
}
export enum PlanPrice {
    Rmb = 'rmb',
    Item = 'item',
    Free = 'free',
}

export interface IPlanPrice {
    readonly kind: PlanPrice.Rmb | PlanPrice.Item | PlanPrice.Free;
    readonly rmb: number;
    readonly resId: number;
    readonly num: number;
}

export function priceOf(row: IPlanRow | null): IPlanPrice {
    if (!row) return { kind: PlanPrice.Free, rmb: 0, resId: 0, num: 0 };
    if (row.rmb > 0) return { kind: PlanPrice.Rmb, rmb: row.rmb, resId: 0, num: 0 };
    if (row.openCostItemResId > 0 && row.openCostItemNum > 0) {
        return { kind: PlanPrice.Item, rmb: 0, resId: row.openCostItemResId, num: row.openCostItemNum };
    }
    return { kind: PlanPrice.Free, rmb: 0, resId: 0, num: 0 };
}

export function isMaxLevel(level: number, maxLevel: number): boolean {
    return level >= maxLevel;
}

export function expMaxOf(level: number, maxLevel: number, levelUpCostEnd: number): number {
    return isMaxLevel(level, maxLevel) ? BT_MAX_LEVEL_EXP : levelUpCostEnd;
}

export function buildLevelRows(
    plans: readonly IPlanRow[],
    rewards: readonly IRewardRow[],
    type: number,
    maxLevel: number,
): ILevelRow[] {
    const typePlans = plansOfType(plans, type);
    if (!typePlans.length) return [];

    const perPlan = typePlans.map((p) => rewards.filter((r) => r.plan === p.rewardPlan).sort((a, b) => a.level - b.level));
    const lengths = perPlan.map((l) => l.length).filter((n) => n > 0);
    if (!lengths.length) return [];

    const max = Math.min(Math.min(...lengths), maxLevel);
    const out: ILevelRow[] = [];
    for (let i = 0; i < max; i++) {
        const resIds: number[] = [];
        const numbers: number[] = [];
        for (const list of perPlan) {
            const cell = list[i];
            resIds.push(cell ? cell.resId : 0);
            numbers.push(cell ? cell.number : 0);
        }
        out.push({ index: i, resIds, numbers, max, type });
    }
    return out;
}

export function rewardSlotState(
    cmdOpen: boolean,
    takenLevels: readonly number[] | null,
    level: number,
    index: number,
): IRewardSlotState {
    const reached = level > index;
    const canTake = !!cmdOpen && reached;
    const hasList = takenLevels !== null;
    const already = hasList && takenLevels.includes(index + 1);
    return {
        unlocked: !!cmdOpen,
        taken: canTake && hasList && already,
        claimable: canTake && hasList && !already,
        canTake: canTake && !(hasList && already),
        masked: !reached,
    };
}

export function jointState(index: number, max: number, level: number): IJointState {
    const unlocked = level > index;
    const topExist = index > 0;
    const bottomExist = index < max - 1;
    return {
        topExist,
        bottomExist,
        topLit: topExist && unlocked,
        bottomLit: bottomExist && unlocked,
        unlocked,
    };
}

export function currentClaimLv(rows: readonly ILevelRow[], level: number, cmdOpenFlags: readonly boolean[], takenLevels: readonly (readonly number[] | null)[]): number {
    for (const row of rows) {
        for (let plan = 0; plan < cmdOpenFlags.length; plan++) {
            if (!cmdOpenFlags[plan]) continue;
            if (!(level > row.index)) continue;
            const taken = takenLevels[plan];
            if (!taken || !taken.includes(row.index + 1)) return row.index + 1;
        }
    }
    return level;
}

export function scrollTargetIndex(claimLv: number, max: number): number {
    const lv = claimLv < 3 ? 0 : claimLv;
    return Math.min(max - 1, lv);
}

export function hasClaimableRedDot(
    rows: readonly ILevelRow[],
    level: number,
    cmdOpenFlags: readonly boolean[],
    takenLevels: readonly (readonly number[] | null)[],
): boolean {
    for (const row of rows) {
        for (let plan = 0; plan < cmdOpenFlags.length; plan++) {
            if (!cmdOpenFlags[plan]) continue;
            if (!(level > row.index)) continue;
            const taken = takenLevels[plan];
            if (taken && !taken.includes(row.index + 1)) return true;
        }
    }
    return false;
}

export function rewardTotals(
    rewards: readonly IRewardRow[],
    plan: number,
    maxLevel: number,
): { resId: number; number: number }[] {
    const sum = new Map<number, number>();
    for (const r of rewards) {
        if (r.plan !== plan) continue;
        if (r.level > maxLevel) continue;
        sum.set(r.resId, (sum.get(r.resId) ?? 0) + r.number);
    }
    return Array.from(sum.entries()).map(([resId, number]) => ({ resId, number }));
}

export function formatCountdown(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return BT_TEXTS.activityEnd;
    const total = Math.floor(seconds);
    const day = Math.floor(total / SECONDS_PER_DAY);
    const hour = Math.floor((total % SECONDS_PER_DAY) / 3600);
    const minute = Math.floor((total % 3600) / 60);
    const second = total % 60;
    const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
    const hms = `${pad(hour)}:${pad(minute)}:${pad(second)}`;
    return day > 0 ? `${day}天${hms}` : hms;
}

export function endSecondsOf(endTimeRaw: unknown): number {
    if (endTimeRaw === null || endTimeRaw === undefined) return 0;
    if (typeof endTimeRaw === 'number') return endTimeRaw / 1000;
    const s = typeof endTimeRaw === 'string' ? endTimeRaw : toIdStringSafe(endTimeRaw);
    const ms = Number(s);
    return Number.isFinite(ms) ? ms / 1000 : 0;
}

function toIdStringSafe(v: unknown): string {
    if (v && typeof v === 'object' && typeof (v as { toString?: unknown }).toString === 'function') {
        const s = String(v);
        return s === '[object Object]' ? '' : s;
    }
    return v === null || v === undefined ? '' : String(v);
}

export function remainSeconds(endSeconds: number, nowSeconds: number): number {
    if (!Number.isFinite(endSeconds) || endSeconds <= 0) return 0;
    return endSeconds - nowSeconds;
}

export function countdownText(endSeconds: number, nowSeconds: number): string {
    const remain = remainSeconds(endSeconds, nowSeconds);
    if (remain < 0) return BT_TEXTS.activityEnd;
    return btCountdownText(formatCountdown(remain));
}

export function pageHintOf(type: number): string {
    switch (type) {
        case BT_TYPE_SIGN_IN:
            return '持续登录 每日领取丰厚奖励';
        case BT_TYPE_LEVEL_FUND:
            return '努力提升角色等级 \n解锁丰厚奖励';
        case BT_TYPE_PASS:
            return '努力通过更多层 \n解锁丰厚奖励';
        default:
            return '消耗体力来提升战令等级！';
    }
}

export interface IHeadBox {
    readonly w: number;
    readonly h: number;
}

export function hintBoxOf(type: number): IHeadBox {
    switch (type) {
        case BT_TYPE_END:
            return { w: 230, h: 71 };
        case BT_TYPE_LEVEL_FUND:
            return { w: 251, h: 79 };
        case BT_TYPE_PASS:
            return { w: 221, h: 79 };
        default:
            return { w: 425, h: 42 };
    }
}

export const BT_QIPAO_H = 195;

export function qipaoBoxOf(type: number): IHeadBox {
    return { w: type === BT_TYPE_SIGN_IN ? 378 : 330, h: BT_QIPAO_H };
}
