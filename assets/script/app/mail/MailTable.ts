import { MS_PER_DAY } from '../../core/time/TimeMs';
import { toCount, toIdString } from '../net/RequestGuard';

export interface IMailRow {
    readonly id: string;
    readonly read: boolean;
    readonly take: boolean;
    readonly sendTime: number;
    readonly title: string;
}

export const MAIL_STATE_UNREAD = 0;
export const MAIL_STATE_READ = 1;
export const MAIL_STATE_TAKEN = 2;

const MAIL_CONFIG_MAX_NUM = 'maxMailNum';
const MAIL_CONFIG_VALID_DAYS = 'mailValid';
export const MAIL_MAX_NUM_DEFAULT = 50;
export const MAIL_VALID_DAYS_DEFAULT = 40;

export interface IMailConfig {
    readonly maxNum: number;
    readonly validDays: number;
}

export interface IMailReward {
    readonly resId: number;
    readonly number: number;
    readonly quality: number;
}

export interface IMailDetail {
    readonly id: string;
    readonly title: string;
    readonly content: string;
    readonly read: boolean;
    readonly take: boolean;
    readonly sendTime: number;
    readonly rewards: readonly IMailReward[];
}

function mailSendTimeMs(raw: unknown): number {
    const value = toCount(raw);
    return value < 1e12 ? value * 1000 : value;
}

export function normalizeMailRow(raw: unknown): IMailRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const id = toIdString(cmd.id);
    if (!id) return null;
    return {
        id,
        read: cmd.read === true,
        take: cmd.take === true,
        sendTime: mailSendTimeMs(cmd.sendTime),
        title: typeof cmd.title === 'string' ? cmd.title : '',
    };
}

export function normalizeMailRows(raw: readonly unknown[] | null | undefined): IMailRow[] {
    const out: IMailRow[] = [];
    const seen = new Set<string>();
    for (const item of raw ?? []) {
        const row = normalizeMailRow(item);
        if (!row || seen.has(row.id)) continue;
        seen.add(row.id);
        out.push(row);
    }
    return out;
}

export function sortMails(rows: readonly IMailRow[]): IMailRow[] {
    const out = Array.from(rows);
    out.sort((n1, n2) => {
        const up1 = !n1.take || !n1.read;
        const up2 = !n2.take || !n2.read;
        if (up1 !== up2) return up1 ? -1 : 1;
        return n2.sendTime - n1.sendTime;
    });
    return out;
}

export function pickTakeIds(rows: readonly IMailRow[]): string[] {
    const out: string[] = [];
    for (const row of rows) {
        if (!row.take && row.id) out.push(row.id);
    }
    return out;
}

export function pickDeletableIds(rows: readonly IMailRow[]): string[] {
    const out: string[] = [];
    for (const row of rows) {
        if (row.read && row.take && row.id) out.push(row.id);
    }
    return out;
}

export function mailStateOf(row: Pick<IMailRow, 'read' | 'take'>): number {
    if (row.take) return MAIL_STATE_TAKEN;
    return row.read ? MAIL_STATE_READ : MAIL_STATE_UNREAD;
}

export function nextDayStart(ms: number): number {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date.getTime() + MS_PER_DAY;
}

export function dayStart(ms: number): number {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

export interface IMailRowViewTexts {
    readonly remainingDays: string;
    readonly takenText: string;
    readonly rowStatus: string;
    readonly timeDays: string;
    readonly timeHours: string;
    readonly timeMinutes: string;
    readonly timeJustNow: string;
}

function fillTimeText(template: string, value: number): string {
    return typeof template === 'string' ? template.replace(/\{0\}/g, String(value)) : '';
}

function fillStatusText(template: string, ...values: readonly string[]): string {
    if (typeof template !== 'string') return '';
    return template.replace(/\{(\d+)\}/g, (raw, index: string) => {
        const value = values[Number(index)];
        return value === undefined ? raw : value;
    });
}

export interface IMailRemain {
    readonly days: number;
    readonly hours: number;
    readonly ms: number;
}

export function mailRemainOf(sendTimeMs: number, nowMs: number, validDays: number): IMailRemain {
    const valid = Number.isFinite(validDays) && validDays > 0 ? validDays : MAIL_VALID_DAYS_DEFAULT;
    if (!Number.isFinite(sendTimeMs) || sendTimeMs <= 0) return { days: 0, hours: 0, ms: 0 };
    const now = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const ms = Math.max(0, sendTimeMs + valid * MS_PER_DAY - now);
    const totalHours = Math.floor(ms / 3600000);
    return { days: Math.floor(totalHours / 24), hours: totalHours % 24, ms };
}

export function mailTimeText(sendTimeMs: number, nowMs: number, texts: IMailRowViewTexts): string {
    if (!texts) return '';
    if (!Number.isFinite(sendTimeMs) || sendTimeMs <= 0) return '';
    if (!Number.isFinite(nowMs) || nowMs <= 0) return '';
    const base = nowMs > nextDayStart(sendTimeMs) ? dayStart(sendTimeMs) : sendTimeMs;
    const diff = Math.max(0, nowMs - base);
    const totalHours = Math.floor(diff / 3600000);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    if (days > 0) return fillTimeText(texts.timeDays, days);
    if (hours > 0) return fillTimeText(texts.timeHours, hours);
    const minutes = Math.floor(diff / 60000);
    if (minutes > 0) return fillTimeText(texts.timeMinutes, minutes);
    return texts.timeJustNow;
}

export function parseMailConfig(rows: readonly unknown[] | null | undefined): IMailConfig {
    let maxNum = MAIL_MAX_NUM_DEFAULT;
    let validDays = MAIL_VALID_DAYS_DEFAULT;
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const key = typeof row.key === 'string' ? row.key : '';
        const value = toCount(row.value);
        if (key === MAIL_CONFIG_MAX_NUM && value > 0) maxNum = value;
        else if (key === MAIL_CONFIG_VALID_DAYS && value > 0) validDays = value;
    }
    return { maxNum, validDays };
}

export function autoDeleteArgs(config: IMailConfig): readonly [number, number] {
    return [config.validDays, config.maxNum];
}

export const MAIL_REWARD_SLOT_COUNT = 8;

export const MAIL_REWARD_LIST_WIDTH = 512;
export const MAIL_REWARD_LIST_HEIGHT = 110;
/** 公共 `RewardItem.prefab` 的格子边长（列表走 itemPrefab 模式，尺寸由公共件决定）。 */
export const MAIL_REWARD_SLOT_SIZE = 96;
export const MAIL_REWARD_SLOT_GAP = 16;

export const MAIL_LETTER_WIDTH = 530;
export const MAIL_LETTER_HEIGHT_WITH_REWARD = 254;
export const MAIL_LETTER_HEIGHT_NO_REWARD = 394;

export const MAIL_CONTENT_HEIGHT_WITH_REWARD = 192;
export const MAIL_CONTENT_HEIGHT_NO_REWARD = 332;

export function plainMailContent(content: string): string {
    return typeof content === 'string' ? content.split('<br/>').join('\n') : '';
}

export function mailRewardsOf(cmdGoodsList: unknown): IMailReward[] {
    if (!cmdGoodsList || typeof cmdGoodsList !== 'object') return [];
    const list = (cmdGoodsList as Record<string, unknown>).tlCmdGoods;
    if (!Array.isArray(list)) return [];
    const out: IMailReward[] = [];
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const goods = raw as Record<string, unknown>;
        const resId = toCount(goods.resId);
        if (resId <= 0) continue;
        out.push({
            resId,
            number: toCount(goods.number),
            quality: toCount(goods.quality),
        });
    }
    return out;
}

export function mailRewardsOfArray(raw: readonly unknown[] | null | undefined): IMailReward[] {
    const out: IMailReward[] = [];
    for (const item of raw ?? []) {
        if (!item || typeof item !== 'object') continue;
        const goods = item as Record<string, unknown>;
        const resId = toCount(goods.resId);
        if (resId <= 0) continue;
        out.push({ resId, number: toCount(goods.number), quality: toCount(goods.quality) });
    }
    return out;
}

export function normalizeMailDetail(raw: unknown): IMailDetail | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const id = toIdString(cmd.id);
    if (!id) return null;
    return {
        id,
        title: typeof cmd.title === 'string' ? cmd.title : '',
        content: typeof cmd.content === 'string' ? cmd.content : '',
        read: cmd.read === true,
        take: cmd.take === true,
        sendTime: mailSendTimeMs(cmd.sendTime),
        rewards: mailRewardsOf(cmd.cmdGoodsList),
    };
}

export function detailButtonText(take: boolean, takeText: string, deleteText: string): string {
    return take ? deleteText : takeText;
}

export interface IMailRowView {
    readonly id: string;
    readonly title: string;
    readonly timeText: string;
    readonly subText: string;
    readonly state: number;
    readonly takeable: boolean;
}

export function buildMailRowView(
    row: IMailRow,
    texts: IMailRowViewTexts,
    nowMs: number,
    validDays: number = MAIL_VALID_DAYS_DEFAULT,
): IMailRowView {
    const state = mailStateOf(row);
    const timeText = mailTimeText(row.sendTime, nowMs, texts);
    const remain = mailRemainOf(row.sendTime, nowMs, validDays);
    const statusText = state === MAIL_STATE_TAKEN ? texts.takenText : fillTimeText(texts.remainingDays, remain.days);
    return {
        id: row.id,
        title: typeof row.title === 'string' ? row.title : '',
        timeText,
        subText: fillStatusText(texts.rowStatus, timeText, statusText),
        state,
        takeable: !row.take,
    };
}
