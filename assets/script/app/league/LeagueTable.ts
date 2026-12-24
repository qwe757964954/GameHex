import type { IRewardAmount } from '../../core/types/Reward';
import { GUANKA_REWARD_TABLE } from '../../core/config/TableNames';
import { SECONDS_PER_DAY } from '../../core/time/TimeMs';

import { RESOURCE_ICON_ART_ROOT } from '../ArtPaths';
import { toIdString } from '../net/RequestGuard';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { StringUtil } from '../../framework/utils/StringUtil';

export enum LeagueEntranceKey {
    LayerLeagueHall = 'LayerLeagueHall',
    LayerLeagueStore = 'LayerLeagueStore',
    LayerLeagueDiscount = 'LayerLeagueDiscount',
    LayerLeagueTask = 'LayerLeagueTask',
    LayerLeagueNorthernExpedition = 'LayerLeagueNorthernExpedition',
    LayerLeagueDonate = 'LayerLeagueDonate',
}

export enum LeagueButtonColor {
    Red = 'red',
    Brown = 'brown',
    Blue = 'blue',
    Title = 'title',
}

export interface ILeagueEntrance {
    readonly node: string;
    readonly key: LeagueEntranceKey;
    readonly label: string;
    readonly color: LeagueButtonColor;
    readonly landed: boolean;
}

export const LEAGUE_ENTRANCES: readonly ILeagueEntrance[] = [
    { node: 'BtnHall', key: LeagueEntranceKey.LayerLeagueHall, label: '大厅', color: LeagueButtonColor.Title, landed: true },
    { node: 'BtnShop', key: LeagueEntranceKey.LayerLeagueStore, label: '商店', color: LeagueButtonColor.Red, landed: true },
    { node: 'BtnSale', key: LeagueEntranceKey.LayerLeagueDiscount, label: '互助', color: LeagueButtonColor.Brown, landed: true },
    { node: 'BtnTask', key: LeagueEntranceKey.LayerLeagueTask, label: '任务', color: LeagueButtonColor.Brown, landed: true },
    { node: 'BtnFight', key: LeagueEntranceKey.LayerLeagueNorthernExpedition, label: '联盟对决', color: LeagueButtonColor.Brown, landed: true },
    { node: 'BtnDonate', key: LeagueEntranceKey.LayerLeagueDonate, label: '捐献', color: LeagueButtonColor.Blue, landed: true },
] as const;

export function leagueEntranceByNode(nodeName: string): ILeagueEntrance | null {
    for (let index = 0; index < LEAGUE_ENTRANCES.length; index += 1) {
        if (LEAGUE_ENTRANCES[index].node === nodeName) return LEAGUE_ENTRANCES[index];
    }
    return null;
}

export function landedLeagueEntrances(): readonly ILeagueEntrance[] {
    return LEAGUE_ENTRANCES.filter((entrance) => entrance.landed);
}

export function pendingLeagueEntrances(): readonly ILeagueEntrance[] {
    return LEAGUE_ENTRANCES.filter((entrance) => !entrance.landed);
}

export const LEAGUE_ENTRANCE_RED_DOT = 'RedDot';

export enum LeagueEntranceRedDotSource {
    None = 'none',
    Discount = 'discount',
    Task = 'task',
    North = 'north',
    Donate = 'donate',
}

export const LEAGUE_ENTRANCE_RED_DOT_SOURCE: Readonly<Record<LeagueEntranceKey, LeagueEntranceRedDotSource>> = Object.freeze({
    [LeagueEntranceKey.LayerLeagueHall]: LeagueEntranceRedDotSource.None,
    [LeagueEntranceKey.LayerLeagueStore]: LeagueEntranceRedDotSource.None,
    [LeagueEntranceKey.LayerLeagueDiscount]: LeagueEntranceRedDotSource.Discount,
    [LeagueEntranceKey.LayerLeagueTask]: LeagueEntranceRedDotSource.Task,
    [LeagueEntranceKey.LayerLeagueNorthernExpedition]: LeagueEntranceRedDotSource.North,
    [LeagueEntranceKey.LayerLeagueDonate]: LeagueEntranceRedDotSource.Donate,
});

export const LEAGUE_INFO_NODES = {
    banner: 'Banner',
    bannerFrame: 'Frame',
    bannerBase: 'Base',
    bannerColor: 'ColorIcon',
    name: 'LabName',
    level: 'LabLv',
    memberCount: 'LabUserCount',
    infoBg: 'InfoBg',
} as const;

export const LEAGUE_INFO_PLACEHOLDER = {
    name: '北伐中原',
    level: 'Lv.4',
    memberCount: '成员 26/46',
    leaderName: '盟主',
} as const;

export const LEAGUE_UNION_LEVEL_TABLE = 'unionLevel';

export interface ILeagueUnionLevelRow {
    readonly level: number;
    readonly maxCount: number;
    readonly exp: number;
}

export interface ILeagueLevelView {
    readonly level: number;
    readonly lvText: string;
    readonly benefitText: string;
    readonly bonusText: string;
    readonly current: boolean;
}

export interface ILeagueLevelSummaryView {
    readonly level: number;
    readonly lvText: string;
    readonly levelText: string;
    readonly capText: string;
}

export function findLeagueLevelRow(
    rows: readonly ILeagueUnionLevelRow[],
    level: number,
): ILeagueUnionLevelRow | null {
    if (!Number.isFinite(level)) return null;
    for (const row of rows) {
        if (row.level === level) return row;
    }
    return null;
}

export function leagueMaxExp(rows: readonly ILeagueUnionLevelRow[], level: number): number {
    const row = findLeagueLevelRow(rows, level);
    return row ? row.exp : 0;
}

function toInt(value: unknown): number {
    if (typeof value === 'boolean') return NaN;
    if (value === null || value === undefined || value === '') return NaN;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : NaN;
}

function intOr(value: unknown, fallback: number): number {
    const n = toInt(value);
    return Number.isFinite(n) ? n : fallback;
}

function toCount(value: unknown): number {
    const n = toInt(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

export function toRefRows(raw: unknown): Record<string, unknown>[] {
    if (Array.isArray(raw)) {
        return raw.filter((row) => row && typeof row === 'object') as Record<string, unknown>[];
    }
    if (raw && typeof raw === 'object') {
        const box = raw as { k?: unknown; v?: unknown };
        if (Array.isArray(box.k) && Array.isArray(box.v)) {
            const keys = box.k.map((x) => String(x));
            return (box.v as unknown[]).map((row) => {
                if (Array.isArray(row)) {
                    const rec: Record<string, unknown> = {};
                    for (let i = 0; i < keys.length; i += 1) rec[keys[i]] = row[i];
                    return rec;
                }
                return row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
            });
        }
    }
    return [];
}

export function parseUnionLevelRows(raw: unknown): ILeagueUnionLevelRow[] {
    const out: ILeagueUnionLevelRow[] = [];
    for (const row of toRefRows(raw)) {
        const level = toInt(row.level);
        const maxCount = toInt(row.maxCount);
        if (!Number.isFinite(level) || !Number.isFinite(maxCount)) continue;
        const exp = toInt(row.exp);
        out.push({ level, maxCount, exp: Number.isFinite(exp) ? exp : 0 });
    }
    out.sort((a, b) => a.level - b.level);
    return out;
}

export function buildLeagueLevelViews(
    rows: readonly ILeagueUnionLevelRow[],
    currentLevel = 0,
    texts: typeof LEAGUE_TEXTS.levelPreview = LEAGUE_TEXTS.levelPreview,
): ILeagueLevelView[] {
    const byLevel = new Map<number, ILeagueUnionLevelRow>();
    for (const row of rows) byLevel.set(row.level, row);
    return rows.map((row) => {
        const prev = byLevel.get(row.level - 1);
        const addCount = prev ? row.maxCount - prev.maxCount : row.maxCount;
        return {
            level: row.level,
            lvText: `${texts.lvPrefix}${row.level}`,
            benefitText: texts.rowBenefit,
            bonusText: `${texts.bonusPrefix}${addCount}`,
            current: row.level === currentLevel,
        };
    });
}

export function buildLeagueLevelSummary(
    rows: readonly ILeagueUnionLevelRow[],
    currentLevel: number,
    currentMaxCount = 0,
    texts: typeof LEAGUE_TEXTS.levelPreview = LEAGUE_TEXTS.levelPreview,
): ILeagueLevelSummaryView {
    const rawLevel = Number.isFinite(currentLevel) ? Math.trunc(currentLevel) : 0;
    const level = rawLevel > 0 ? rawLevel : 1;
    const row = findLeagueLevelRow(rows, level);
    const fallbackCap = Number.isFinite(currentMaxCount) ? Math.trunc(currentMaxCount) : 0;
    const cap = Math.max(0, row ? row.maxCount : fallbackCap);
    return {
        level,
        lvText: `${texts.lvPrefix}${level}`,
        levelText: `${texts.headerLevelPrefix}${level}${texts.levelSuffix}`,
        capText: `${texts.headerCapPrefix}${cap}${texts.capSuffix}`,
    };
}

export const LEAGUE_UNION_OFFICIAL_TABLE = 'unionOfficial';

export const LeaguePosition = {
    LEADER: 1,
    ADMIN: 2,
    MEMBER: 3,
} as const;

export interface ILeagueOfficialRow {
    readonly position: number;
    readonly name: string;
    readonly canApprove: boolean;
    readonly canEdit: boolean;
    readonly kick: readonly number[];
    readonly appointLeader: readonly number[];
    readonly appointDeputy: readonly number[];
    readonly dismiss: readonly number[];
}

function toBool(value: unknown, fallback = false): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') {
        const text = value.trim().toLowerCase();
        if (text === 'true' || text === '1') return true;
        if (text === 'false' || text === '0') return false;
    }
    return fallback;
}

function toIntList(value: unknown): number[] {
    const out: number[] = [];
    const push = (item: unknown): void => {
        const n = toInt(item);
        if (Number.isFinite(n) && !out.includes(n)) out.push(n);
    };
    if (Array.isArray(value)) value.forEach(push);
    else if (typeof value === 'string') value.split(',').forEach(push);
    else if (value !== undefined && value !== null) push(value);
    return out;
}

export function parseLeagueOfficialRows(raw: unknown): ILeagueOfficialRow[] {
    const out: ILeagueOfficialRow[] = [];
    for (const row of toRefRows(raw)) {
        const position = toInt(row.position);
        if (!Number.isFinite(position) || position < 1) continue;
        out.push({
            position,
            name: typeof row.name === 'string' ? row.name : '',
            canApprove: toBool(row.canApprove),
            canEdit: toBool(row.canEdit),
            kick: toIntList(row.kick),
            appointLeader: toIntList(row.appointLeader),
            appointDeputy: toIntList(row.appointDeputy),
            dismiss: toIntList(row.dismiss),
        });
    }
    out.sort((a, b) => a.position - b.position);
    return out;
}

export function officialPowersMap(rows: readonly ILeagueOfficialRow[]): Map<number, ILeagueOfficialRow> {
    const map = new Map<number, ILeagueOfficialRow>();
    for (const row of rows) map.set(row.position, row);
    return map;
}

export interface ILeagueMemberActions {
    readonly show: boolean;
    readonly appointLeader: boolean;
    readonly appointAdmin: boolean;
    readonly dismissAdmin: boolean;
    readonly kick: boolean;
}

export function resolveLeagueMemberActions(
    myPosition: number,
    targetPosition: number,
    powers: ReadonlyMap<number, ILeagueOfficialRow>,
): ILeagueMemberActions {
    const my = powers.get(myPosition);
    if (!my) {
        return { show: true, appointLeader: false, appointAdmin: false, dismissAdmin: false, kick: false };
    }
    return {
        show: true,
        appointLeader: my.appointLeader.includes(targetPosition),
        appointAdmin: my.appointDeputy.includes(targetPosition),
        dismissAdmin: my.dismiss.includes(targetPosition),
        kick: my.kick.includes(targetPosition),
    };
}

export function canApproveJoin(myPosition: number, powers: ReadonlyMap<number, ILeagueOfficialRow>): boolean {
    return powers.get(myPosition)?.canApprove === true;
}

export function canEditUnion(myPosition: number, powers: ReadonlyMap<number, ILeagueOfficialRow>): boolean {
    return powers.get(myPosition)?.canEdit === true;
}

function toText(value: unknown, fallback = ''): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback;
    if (value && typeof value === 'object') {
        const long = value as { toString?: () => string; low?: number; high?: number };
        if (typeof long.low === 'number' && typeof long.high === 'number') {
            const text = typeof long.toString === 'function' ? long.toString() : '';
            if (text && text !== '[object Object]') return text;
            return String(long.high * 4294967296 + (long.low >>> 0));
        }
        if (typeof long.toString === 'function') {
            const text = long.toString();
            if (text && text !== '[object Object]') return text;
        }
    }
    return fallback;
}

export interface ILeagueUnionRow {
    readonly id: string;
    readonly name: string;
    readonly level: number;
    readonly icon: number;
    readonly count: number;
    readonly maxCount: number;
    readonly autoJoin: boolean;
    readonly leaderId: string;
    readonly leaderName: string;
    readonly notice: string;
    readonly declaration: string;
    readonly wxChat: string;
    readonly exp: number;
}

export function normalizeLeagueUnion(raw: unknown): ILeagueUnionRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const id = toText(cmd.id);
    if (!id || id === '0') return null;
    const level = toInt(cmd.level);
    const count = toInt(cmd.count);
    const maxCount = toInt(cmd.maxCount);
    const icon = toInt(cmd.icon);
    const exp = toInt(cmd.exp);
    return {
        id,
        name: toText(cmd.name),
        level: Number.isFinite(level) ? level : 0,
        icon: Number.isFinite(icon) ? icon : 0,
        count: Number.isFinite(count) ? count : 0,
        maxCount: Number.isFinite(maxCount) ? maxCount : 0,
        autoJoin: toBool(cmd.autoJoin),
        leaderId: toText(cmd.leaderId),
        leaderName: toText(cmd.leaderName),
        notice: toText(cmd.notice),
        declaration: toText(cmd.declaration),
        wxChat: toText(cmd.wxChat),
        exp: Number.isFinite(exp) ? exp : 0,
    };
}

export function normalizeLeagueUnions(raw: readonly unknown[] | null | undefined): ILeagueUnionRow[] {
    const out: ILeagueUnionRow[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
        const row = normalizeLeagueUnion(item);
        if (row) out.push(row);
    }
    return out;
}

export interface ILeagueMemberRow {
    readonly roleId: string;
    readonly name: string;
    readonly img: string;
    readonly headFrame: string;
    readonly level: number;
    readonly power: string;
    readonly serverId: number;
    readonly selectServerId: number;
    readonly position: number;
    readonly online: boolean;
    readonly lastOfflineTimeMs: number;
    readonly todayContribute: number;
    readonly allContribute: number;
}

export function normalizeLeagueMember(raw: unknown): ILeagueMemberRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const roleId = toText(cmd.roleId);
    if (!roleId || roleId === '0') return null;
    const level = toInt(cmd.level);
    const position = toInt(cmd.position);
    const serverId = toInt(cmd.serverId);
    const selectServerId = toInt(cmd.selectServerId);
    const today = toInt(cmd.todayContribute);
    const all = toInt(cmd.allContribute);
    const offline = toText(cmd.lastOfflineTime);
    return {
        roleId,
        name: toText(cmd.name),
        img: toText(cmd.img, '0'),
        headFrame: toText(cmd.headFrame, '0'),
        level: Number.isFinite(level) ? level : 0,
        power: toText(cmd.power, '0'),
        serverId: Number.isFinite(serverId) ? serverId : 0,
        selectServerId: Number.isFinite(selectServerId) ? selectServerId : 0,
        position: Number.isFinite(position) ? position : LeaguePosition.MEMBER,
        online: toBool(cmd.online),
        lastOfflineTimeMs: Number(offline) || 0,
        todayContribute: Number.isFinite(today) ? today : 0,
        allContribute: Number.isFinite(all) ? all : 0,
    };
}

export function normalizeLeagueMembers(raw: readonly unknown[] | null | undefined): ILeagueMemberRow[] {
    const out: ILeagueMemberRow[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
        const row = normalizeLeagueMember(item);
        if (row) out.push(row);
    }
    return out;
}

export interface ILeagueLogRow {
    readonly id: string;
    readonly name: string;
    readonly join: number;
    readonly timeMs: number;
    readonly opPosition: number;
    readonly opName: string;
}

export function normalizeLeagueLog(raw: unknown): ILeagueLogRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const id = toText(cmd.id);
    if (!id) return null;
    const join = toInt(cmd.join);
    const opPosition = toInt(cmd.opPosition);
    return {
        id,
        name: toText(cmd.name),
        join: Number.isFinite(join) ? join : 0,
        timeMs: Number(toText(cmd.time)) || 0,
        opPosition: Number.isFinite(opPosition) ? opPosition : 0,
        opName: toText(cmd.opName),
    };
}

export function normalizeLeagueLogs(raw: readonly unknown[] | null | undefined): ILeagueLogRow[] {
    const out: ILeagueLogRow[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
        const row = normalizeLeagueLog(item);
        if (row) out.push(row);
    }
    return out;
}

export interface ILeagueApplyRow {
    readonly applyId: string;
    readonly name: string;
    readonly img: string;
    readonly headFrame: string;
    readonly level: number;
    readonly power: string;
    readonly serverId: number;
    readonly selectServerId: number;
}

export function normalizeLeagueApply(raw: unknown): ILeagueApplyRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as Record<string, unknown>;
    const applyId = toText(cmd.applyId);
    if (!applyId || applyId === '0') return null;
    const level = toInt(cmd.level);
    const serverId = toInt(cmd.serverId);
    const selectServerId = toInt(cmd.selectServerId);
    return {
        applyId,
        name: toText(cmd.name),
        img: toText(cmd.img, '0'),
        headFrame: toText(cmd.headFrame, '0'),
        level: Number.isFinite(level) ? level : 0,
        power: toText(cmd.power, '0'),
        serverId: Number.isFinite(serverId) ? serverId : 0,
        selectServerId: Number.isFinite(selectServerId) ? selectServerId : 0,
    };
}

export function normalizeLeagueApplies(raw: readonly unknown[] | null | undefined): ILeagueApplyRow[] {
    const out: ILeagueApplyRow[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
        const row = normalizeLeagueApply(item);
        if (row) out.push(row);
    }
    return out;
}

function fillText(template: string, ...values: readonly (string | number)[]): string {
    if (typeof template !== 'string') return '';
    return template.replace(/\{(\d+)\}/g, (whole, index: string) => {
        const value = values[Number(index)];
        return value === undefined || value === null ? whole : String(value);
    });
}

function pad2(value: number): string {
    return (value < 10 ? '0' : '') + value;
}

export interface ILeagueOfflineTexts {
    readonly onlineText: string;
    readonly days: string;
    readonly hours: string;
    readonly minutes: string;
}

export function leagueOfflineText(
    online: boolean,
    lastOfflineTimeMs: number,
    nowMs: number,
    texts: ILeagueOfflineTexts,
): string {
    if (online || !lastOfflineTimeMs) return texts.onlineText;
    const seconds = Math.max(0, (nowMs - lastOfflineTimeMs) / 1000);
    const totalHours = Math.floor(seconds / 3600);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    const minutes = Math.floor((seconds - totalHours * 3600) / 60);
    if (days > 0) return fillText(texts.days, days, pad2(hours), pad2(minutes));
    if (hours > 0) return fillText(texts.hours, pad2(hours), pad2(minutes));
    return fillText(texts.minutes, pad2(minutes));
}

export function formatLeagueLogTime(timeMs: number): string {
    if (!Number.isFinite(timeMs) || timeMs <= 0) return '';
    const date = new Date(timeMs);
    return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** 动态卡片右侧时刻：`HH:mm`（无则空串）。 */
export function formatLeagueLogClock(timeMs: number): string {
    if (!Number.isFinite(timeMs) || timeMs <= 0) return '';
    const date = new Date(timeMs);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 动态按天分组键：本地 `YYYY-MM-DD`（无时间返回空串）。 */
export function leagueLogDayKey(timeMs: number): string {
    if (!Number.isFinite(timeMs) || timeMs <= 0) return '';
    const date = new Date(timeMs);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export type LeagueLogTag = 'join' | 'leave';

export interface ILeagueLogView {
    readonly id: string;
    readonly ctx: string;
    /** 老口径完整时间 `MM/DD HH:mm:ss`（保留给老调用方 / 测试） */
    readonly timeText: string;
    /** 卡片右上角时刻 `HH:mm` */
    readonly clockText: string;
    /** 卡片左侧类型标签文案（加入 / 退出） */
    readonly tagText: string;
    readonly tag: LeagueLogTag;
    readonly join: boolean;
    readonly timeMs: number;
    /** 所属自然日 `YYYY-MM-DD` */
    readonly dayKey: string;
}

export interface ILeagueLogDividerView {
    readonly divider: true;
    readonly id: string;
    readonly label: string;
}

export type ILeagueLogDisplay = ILeagueLogView | ILeagueLogDividerView;

export interface ILeagueLogTexts {
    readonly join: string;
    readonly kick: string;
    readonly quit: string;
    readonly joinTag?: string;
    readonly leaveTag?: string;
}

export interface ILeagueLogDateTexts {
    readonly today: string;
    readonly yesterday: string;
}

export function buildLeagueLogViews(
    rows: readonly ILeagueLogRow[],
    texts: ILeagueLogTexts,
    sortDescending = true,
): ILeagueLogView[] {
    const joinTag = texts.joinTag ?? '';
    const leaveTag = texts.leaveTag ?? '';
    const views = rows.map((row) => {
        const isJoin = row.join === 1;
        let ctx: string;
        if (isJoin) ctx = fillText(texts.join, row.name);
        else if (row.opPosition === 1) ctx = fillText(texts.kick, row.name, row.opName);
        else ctx = fillText(texts.quit, row.name);
        return {
            id: row.id,
            ctx,
            timeText: formatLeagueLogTime(row.timeMs),
            clockText: formatLeagueLogClock(row.timeMs),
            tagText: isJoin ? joinTag : leaveTag,
            tag: (isJoin ? 'join' : 'leave') as LeagueLogTag,
            join: isJoin,
            timeMs: row.timeMs,
            dayKey: leagueLogDayKey(row.timeMs),
        };
    });
    if (sortDescending) views.sort((a, b) => b.timeMs - a.timeMs);
    return views;
}

/** 给动态流按自然日插入日期分隔条：今天 / 昨天 / `MM/DD`。 */
export function withLeagueLogDateDividers(
    views: readonly ILeagueLogView[],
    texts: ILeagueLogDateTexts,
    nowMs: number,
): ILeagueLogDisplay[] {
    const todayKey = leagueLogDayKey(nowMs);
    const yesterdayKey = leagueLogDayKey(nowMs - SECONDS_PER_DAY * 1000);
    const out: ILeagueLogDisplay[] = [];
    let lastKey: string | null = null;
    for (const view of views) {
        const key = view.dayKey;
        if (key && key !== lastKey) {
            lastKey = key;
            out.push({ divider: true, id: `divider:${key}`, label: leagueLogDayLabel(key, todayKey, yesterdayKey, texts) });
        }
        out.push(view);
    }
    return out;
}

function leagueLogDayLabel(
    dayKey: string,
    todayKey: string,
    yesterdayKey: string,
    texts: ILeagueLogDateTexts,
): string {
    if (dayKey === todayKey) return texts.today;
    if (dayKey === yesterdayKey) return texts.yesterday;
    const parts = dayKey.split('-');
    return parts.length === 3 ? `${parts[1]}/${parts[2]}` : dayKey;
}

export interface ILeagueMemberView {
    readonly roleId: string;
    readonly name: string;
    readonly levelText: string;
    readonly powerText: string;
    readonly timeText: string;
    readonly contributeText: string;
    readonly position: number;
    readonly img: string;
    readonly serverId: number;
    readonly selectServerId: number;
    readonly online: boolean;
}

export function buildLeagueMemberViews(
    rows: readonly ILeagueMemberRow[],
    nowMs: number,
    offlineTexts: ILeagueOfflineTexts,
    sortForDisplay = true,
): ILeagueMemberView[] {
    const entries: { view: ILeagueMemberView; allContribute: number }[] = rows.map((row) => ({
        view: {
            roleId: row.roleId,
            name: row.name,
            levelText: String(row.level),
            powerText: row.power,
            timeText: leagueOfflineText(row.online, row.lastOfflineTimeMs, nowMs, offlineTexts),
            contributeText: `${row.todayContribute}/${row.allContribute}`,
            position: row.position,
            img: row.img,
            serverId: row.serverId,
            selectServerId: row.selectServerId,
            online: row.online,
        },
        allContribute: row.allContribute,
    }));
    if (sortForDisplay) {
        entries.sort((a, b) => {
            if (a.view.position !== b.view.position) return a.view.position - b.view.position;
            if (a.allContribute !== b.allContribute) return b.allContribute - a.allContribute;
            return a.view.roleId < b.view.roleId ? -1 : a.view.roleId > b.view.roleId ? 1 : 0;
        });
    }
    return entries.map((entry) => entry.view);
}

export interface ILeagueUnionView {
    readonly id: string;
    readonly name: string;
    readonly levelText: string;
    readonly leaderText: string;
    readonly memberText: string;
    readonly experienceText: string;
    readonly full: boolean;
    readonly icon: number;
    readonly autoJoin: boolean;
    readonly count: number;
    readonly maxCount: number;
    readonly wxChat: string;
    readonly declaration: string;
}

export interface ILeagueUnionTexts {
    readonly levelSuffix: string;
    readonly leaderPrefix: string;
    readonly memberPrefix: string;
}

export function buildLeagueUnionViews(
    rows: readonly ILeagueUnionRow[],
    texts: ILeagueUnionTexts,
): ILeagueUnionView[] {
    return rows.map((row) => ({
        id: row.id,
        name: row.name,
        levelText: `${row.level}${texts.levelSuffix}`,
        leaderText: `${texts.leaderPrefix}${row.leaderName}`,
        memberText: `${texts.memberPrefix}${row.count}/${row.maxCount}`,
        experienceText: `${LEAGUE_TEXTS.join.experiencePrefix}${StringUtil.formatNumberToZH(Number.isFinite(row.exp) ? Math.max(0, row.exp) : 0)}`,
        full: row.maxCount > 0 && row.count >= row.maxCount,
        icon: row.icon,
        autoJoin: row.autoJoin,
        count: row.count,
        maxCount: row.maxCount,
        wxChat: row.wxChat,
        declaration: row.declaration,
    }));
}

/** 全服联盟排行行视图：`rank` = 列表下标 + 1；`powerText` = 战力（`formatNumberToZH`，不带前缀）。 */
export interface ILeagueRankView extends ILeagueUnionView {
    readonly rank: number;
    readonly powerText: string;
}

export function buildLeagueRankViews(
    rows: readonly ILeagueUnionRow[],
    texts: ILeagueUnionTexts,
): ILeagueRankView[] {
    const rankTexts: ILeagueUnionTexts = { ...texts, memberPrefix: '' };
    return rows.map((row, index) => ({
        ...buildLeagueUnionViews([row], rankTexts)[0],
        rank: index + 1,
        powerText: StringUtil.formatNumberToZH(Number.isFinite(row.exp) ? Math.max(0, row.exp) : 0),
    }));
}

export interface ILeagueMyRankView {
    readonly ranked: boolean;
    readonly rankText: string;
    readonly name: string;
    readonly levelText: string;
    readonly powerText: string;
    readonly memberText: string;
}

export interface ILeagueMyRankTexts {
    readonly rankTemplate: string;
    readonly unranked: string;
    readonly levelPrefix: string;
    readonly powerPrefix: string;
    readonly memberTemplate: string;
}

/** 全服联盟页底部「我的联盟」条：按 `unions` 顺序找自己在榜名次；找不到 / 未入盟 ⇒ 未上榜。 */
export function buildLeagueMyRankView(
    unions: readonly ILeagueUnionRow[] | null | undefined,
    myUnion: ILeagueUnionRow | null | undefined,
    texts: ILeagueMyRankTexts,
): ILeagueMyRankView {
    const list = unions ?? [];
    const id = myUnion?.id ?? '';
    let rank = 0;
    if (id) {
        for (let index = 0; index < list.length; index += 1) {
            if (list[index].id === id) {
                rank = index + 1;
                break;
            }
        }
    }
    const power = myUnion ? StringUtil.formatNumberToZH(Number.isFinite(myUnion.exp) ? Math.max(0, myUnion.exp) : 0) : '';
    return {
        ranked: !!myUnion && rank > 0,
        rankText: rank > 0 ? fillText(texts.rankTemplate, rank) : texts.unranked,
        name: myUnion?.name ?? '',
        levelText: myUnion ? `${texts.levelPrefix}${myUnion.level}` : '',
        powerText: myUnion ? `${texts.powerPrefix}${power}` : '',
        memberText: myUnion ? fillText(texts.memberTemplate, myUnion.count, myUnion.maxCount) : '',
    };
}

export function buildMemberCountText(prefix: string, count: number, maxCount: number): string {
    return `${prefix}${count}/${maxCount}`;
}

export function resolveLeagueLeaderName(
    union: Pick<ILeagueUnionRow, 'leaderName'> | null | undefined,
    members: readonly Pick<ILeagueMemberRow, 'position' | 'name'>[] | null | undefined,
    fallback: string,
): string {
    const fromUnion = union?.leaderName?.trim();
    if (fromUnion) return fromUnion;
    if (members) {
        for (let index = 0; index < members.length; index += 1) {
            const member = members[index];
            if (member.position === LeaguePosition.LEADER) {
                const name = member.name.trim();
                if (name) return name;
            }
        }
    }
    return fallback;
}

export interface ILeagueInfoView {
    readonly id: string;
    readonly name: string;
    readonly levelText: string;
    readonly leaderText: string;
    readonly idText: string;
    readonly wxText: string;
    readonly memberText: string;
    readonly declaration: string;
    readonly icon: number;
}

export interface ILeagueInfoTexts extends ILeagueUnionTexts {
    readonly idPrefix: string;
    readonly contactPrefix: string;
}

export function buildLeagueInfoView(
    union: ILeagueUnionRow | null | undefined,
    texts: ILeagueInfoTexts,
): ILeagueInfoView | null {
    if (!union) return null;
    return {
        id: union.id,
        name: union.name,
        levelText: `${union.level}${texts.levelSuffix}`,
        leaderText: `${texts.leaderPrefix}${union.leaderName}`,
        idText: `${texts.idPrefix}${union.id}`,
        wxText: `${texts.contactPrefix}${union.wxChat}`,
        memberText: buildMemberCountText(texts.memberPrefix, union.count, union.maxCount),
        declaration: union.declaration,
        icon: union.icon,
    };
}

export function buildLeagueInfoViewFromUnionView(
    view: ILeagueUnionView | null | undefined,
    texts: ILeagueInfoTexts,
): ILeagueInfoView | null {
    if (!view) return null;
    return {
        id: view.id,
        name: view.name,
        levelText: view.levelText,
        leaderText: view.leaderText,
        idText: `${texts.idPrefix}${view.id}`,
        wxText: `${texts.contactPrefix}${view.wxChat}`,
        memberText: view.memberText,
        declaration: view.declaration,
        icon: view.icon,
    };
}

export interface ILeagueMgrView {
    readonly id: string;
    readonly name: string;
    readonly idText: string;
    readonly wxText: string;
    readonly wxChat: string;
    readonly declaration: string;
    readonly notice: string;
    readonly icon: number;
    readonly autoJoin: boolean;
}

export type ILeagueMgrTexts = Pick<ILeagueInfoTexts, 'idPrefix' | 'contactPrefix'>;

export function buildLeagueMgrView(
    union: ILeagueUnionRow | null | undefined,
    texts: ILeagueMgrTexts,
): ILeagueMgrView | null {
    if (!union) return null;
    return {
        id: union.id,
        name: union.name,
        idText: `${texts.idPrefix}${union.id}`,
        wxText: `${texts.contactPrefix}${union.wxChat}`,
        wxChat: union.wxChat,
        declaration: union.declaration,
        notice: union.notice,
        icon: union.icon,
        autoJoin: union.autoJoin,
    };
}

export function leagueMgrPage(canApprove: boolean): 0 | 1 {
    return canApprove ? 1 : 0;
}

export interface ILeagueApplyView {
    readonly applyId: string;
    readonly name: string;
    readonly levelText: string;
    readonly powerText: string;
    readonly img: string;
    readonly serverId: number;
    readonly selectServerId: number;
}

export function buildLeagueApplyViews(rows: readonly ILeagueApplyRow[]): ILeagueApplyView[] {
    return rows.map((row) => ({
        applyId: row.applyId,
        name: row.name,
        levelText: String(row.level),
        powerText: row.power,
        img: row.img,
        serverId: row.serverId,
        selectServerId: row.selectServerId,
    }));
}

export function canApproveAll(rows: readonly ILeagueApplyRow[] | readonly ILeagueApplyView[]): boolean {
    return rows.length > 0;
}

export function pickUnionListForSearch(
    rows: readonly ILeagueUnionRow[],
    cached: ILeagueUnionRow | null | undefined,
): ILeagueUnionRow[] {
    return cached ? [cached] : [...rows];
}

export const LEAGUE_QUICK_JOIN_LIMIT = 5;

export function isLeagueSearchId(text: string): boolean {
    return /^[0-9]\d*$/.test(text);
}

export function pickQuickJoinUnionIds(
    rows: readonly ILeagueUnionRow[],
    limit = LEAGUE_QUICK_JOIN_LIMIT,
): string[] {
    const ids: string[] = [];
    for (const row of rows) {
        if (row.autoJoin && row.count < row.maxCount) ids.push(row.id);
        if (ids.length >= limit) break;
    }
    return ids;
}

export function findSelfMember(
    rows: readonly ILeagueMemberRow[],
    selfRoleId: string,
): ILeagueMemberRow | null {
    if (!selfRoleId) return null;
    for (const row of rows) {
        if (row.roleId === selfRoleId) return row;
    }
    return null;
}

export function findMyUnion(
    rows: readonly ILeagueUnionRow[],
    unionId: string,
): ILeagueUnionRow | null {
    if (!unionId || unionId === '0') return null;
    for (const row of rows) {
        if (row.id === unionId) return row;
    }
    return null;
}

export function sanitizeLeagueSearchInput(text: string): string {
    return isLeagueSearchId(text ?? '') ? text : '';
}

export function pickQuickJoinIdsFor(
    rows: readonly ILeagueUnionRow[],
    cached: ILeagueUnionRow | null | undefined,
    limit = LEAGUE_QUICK_JOIN_LIMIT,
): string[] {
    if (cached) return [cached.id];
    return pickQuickJoinUnionIds(rows, limit);
}

export const LEAGUE_CREATE_BANNER_COUNT = 8;

export function leagueCreateBannerIndices(count = LEAGUE_CREATE_BANNER_COUNT): number[] {
    const total = Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
    const out: number[] = [];
    for (let index = 0; index < total; index += 1) out.push(index);
    return out;
}

export const LEAGUE_CREATE_COST_RES_ID = 10;

export const LEAGUE_COIN_RES_ID = 10;

export const LEAGUE_UNION_COIN_RES_ID = 11;

export const LEAGUE_UNION_GOLD_RES_ID = 12;

export const LEAGUE_UNION_CONTRI_RES_ID = 13;

export const LEAGUE_CREATE_COST_CONFIG_KEY = 'unionCreateCost';

export const LEAGUE_CREATE_COST_FALLBACK = 100;

export function leagueCreateCost(
    rows: readonly unknown[] | null | undefined,
    key: string = LEAGUE_CREATE_COST_CONFIG_KEY,
    fallback: number = LEAGUE_CREATE_COST_FALLBACK,
): number {
    if (!Array.isArray(rows)) return fallback;
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        if (toText(row.key) !== key) continue;
        const value = toInt(row.value);
        if (Number.isFinite(value) && value > 0) return value;
    }
    return fallback;
}

export interface ILeaguePropertyRow {
    readonly resId: number;
    readonly key: string;
    readonly name: string;
    readonly icon: string;
    readonly isBig: boolean;
    readonly unenoughTips: string;
}

export function parseLeaguePropertyRows(raw: readonly unknown[] | null | undefined): ILeaguePropertyRow[] {
    const out: ILeaguePropertyRow[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const resId = toInt(row.resId);
        if (!Number.isFinite(resId) || resId <= 0) continue;
        out.push({
            resId,
            key: toText(row.key),
            name: toText(row.name),
            icon: toText(row.icon),
            isBig: toInt(row.isbig) === 1,
            unenoughTips: toText(row.unenoughTips),
        });
    }
    return out;
}

export function findLeagueProperty(
    rows: readonly ILeaguePropertyRow[],
    resId: number,
): ILeaguePropertyRow | null {
    for (const row of rows) {
        if (row.resId === resId) return row;
    }
    return null;
}

export function rolePropertyAmount(row: unknown, key: string): { text: string; value: number } {
    if (!row || typeof row !== 'object' || !key) return { text: '0', value: 0 };
    const raw = (row as Record<string, unknown>)[key];
    const text = toText(raw, '0');
    const value = Number(text);
    return { text: text === '' ? '0' : text, value: Number.isFinite(value) ? value : 0 };
}

export interface ILeagueCostView {
    readonly resId: number;
    readonly need: number;
    readonly enough: boolean;
    readonly hasText: string;
    readonly needText: string;
    readonly iconRoot: string;
    readonly iconName: string;
    readonly unenoughTips: string;
    readonly name: string;
}

export function buildLeagueCostView(
    property: ILeaguePropertyRow | null | undefined,
    has: { text: string; value: number },
    need: number,
    iconRoot = RESOURCE_ICON_ART_ROOT,
): ILeagueCostView {
    const needValue = Number.isFinite(need) && need > 0 ? Math.trunc(need) : 0;
    const hasValue = Number.isFinite(has?.value) ? has.value : 0;
    const hasText = has?.text ?? '0';
    return {
        resId: property?.resId ?? 0,
        need: needValue,
        enough: hasValue >= needValue,
        hasText: `${hasText}/`,
        needText: String(needValue),
        iconRoot,
        iconName: property?.icon ?? '',
        unenoughTips: property?.unenoughTips ?? '',
        name: property?.name ?? '',
    };
}

export function isLeagueNameUsable(name: string): boolean {
    return !!name && name !== LEAGUE_TEXTS.edit.rejectedPlaceholder;
}

export function leagueCreateBannerIndexOf(selectedIndex: number): number {
    const index = Number.isFinite(selectedIndex) ? Math.trunc(selectedIndex) : 0;
    return Math.min(Math.max(index, 0), LEAGUE_CREATE_BANNER_COUNT - 1);
}

export type ILeagueReward = IRewardAmount;

export function parseLeagueRewards(raw: unknown): ILeagueReward[] {
    if (!Array.isArray(raw)) return [];
    const out: ILeagueReward[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const box = item as { resId?: unknown; number?: unknown };
        const resId = toInt(box.resId);
        const number = toInt(box.number);
        if (!Number.isFinite(resId)) continue;
        out.push({ resId, number: Number.isFinite(number) ? number : 0 });
    }
    return out;
}

export interface ILeagueP4Config {
    readonly donateCost: number;
    readonly donateGainCoin: number;
    readonly donateGainExp: number;
    readonly donateMaxCount: number;
    readonly donateAdvCount: number;
    readonly bargainBuyCount: number;
}

export const LEAGUE_P4_CONFIG_KEYS: Readonly<Record<keyof ILeagueP4Config, string>> = Object.freeze({
    donateCost: 'unionDonateCost',
    donateGainCoin: 'unionDonateGainCoin',
    donateGainExp: 'unionDonateGainExp',
    donateMaxCount: 'unionDonateMaxCount',
    donateAdvCount: 'unionDonateAdvCount',
    bargainBuyCount: 'unionBargainBuyCount',
});

export const LEAGUE_P4_CONFIG_DEFAULTS: ILeagueP4Config = Object.freeze({
    donateCost: 0,
    donateGainCoin: 0,
    donateGainExp: 0,
    donateMaxCount: 0,
    donateAdvCount: 0,
    bargainBuyCount: 0,
});

export function parseLeagueP4Config(rows: readonly unknown[]): ILeagueP4Config {
    const found = new Map<string, unknown>();
    if (Array.isArray(rows)) {
        for (const raw of rows) {
            if (!raw || typeof raw !== 'object') continue;
            const row = raw as { key?: unknown; value?: unknown };
            if (typeof row.key === 'string') found.set(row.key, row.value);
        }
    }
    const pick = (field: keyof ILeagueP4Config): number => {
        const value = found.get(LEAGUE_P4_CONFIG_KEYS[field]);
        const n = toInt(value);
        return Number.isFinite(n) ? n : LEAGUE_P4_CONFIG_DEFAULTS[field];
    };
    return {
        donateCost: pick('donateCost'),
        donateGainCoin: pick('donateGainCoin'),
        donateGainExp: pick('donateGainExp'),
        donateMaxCount: pick('donateMaxCount'),
        donateAdvCount: pick('donateAdvCount'),
        bargainBuyCount: pick('bargainBuyCount'),
    };
}

export const LEAGUE_UNION_SHOP_TABLE = 'unionShop';

export interface ILeagueUnionShopRow {
    readonly id: number;
    readonly desc: string;
    readonly rewards: ILeagueReward[];
    readonly priceType: number;
    readonly cost: number;
    readonly limitType: number;
    readonly limitDesc: string;
    readonly freeTimes: number;
    readonly adTimes: number;
    readonly limit: number;
}

export function parseUnionShopRows(raw: unknown): ILeagueUnionShopRow[] {
    const out: ILeagueUnionShopRow[] = [];
    for (const row of toRefRows(raw)) {
        const id = toInt(row.id);
        if (!Number.isFinite(id)) continue;
        out.push({
            id,
            desc: toText(row.desc),
            rewards: parseLeagueRewards(row.rewards),
            priceType: intOr(row.priceType, 0),
            cost: intOr(row.cost, 0),
            limitType: intOr(row.limitType, 0),
            limitDesc: toText(row.limitDesc),
            freeTimes: intOr(row.freeTimes, 0),
            adTimes: intOr(row.adTimes, 0),
            limit: intOr(row.limit, 0),
        });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}

export interface ILeagueStoreRowView {
    readonly id: number;
    readonly desc: string;
    readonly limitText: string;
    readonly cost: number;
    readonly priceType: number;
    readonly rewardResId: number;
    readonly rewardNumber: number;
    readonly buyTimes: number;
    readonly soldOut: boolean;
    readonly enough: boolean;
    readonly canBuy: boolean;
}

export interface ILeagueStoreRowDeps {
    buyTimesOf(id: number): number;
    ownedOf(resId: number): number;
}

export function buildLeagueStoreRowViews(
    rows: readonly ILeagueUnionShopRow[],
    deps: ILeagueStoreRowDeps,
    limitTemplate = LEAGUE_TEXTS.store.limitTemplate,
): ILeagueStoreRowView[] {
    return rows.map((row) => {
        const rawTimes = deps.buyTimesOf(row.id);
        const buyTimes = Number.isFinite(rawTimes) && rawTimes > 0 ? Math.trunc(rawTimes) : 0;
        const limit = row.limit > 0 ? row.limit : 0;
        const clamped = limit > 0 ? Math.min(buyTimes, limit) : buyTimes;
        const remain = Math.max(0, limit - clamped);
        const reward = row.rewards[0];
        const owned = deps.ownedOf(row.priceType);
        const enough = Number.isFinite(owned) ? owned >= row.cost : false;
        const soldOut = limit > 0 && buyTimes >= limit;
        return {
            id: row.id,
            desc: row.desc,
            limitText: fillText(limitTemplate, row.limitDesc, remain, limit),
            cost: row.cost,
            priceType: row.priceType,
            rewardResId: reward?.resId ?? 0,
            rewardNumber: reward?.number ?? 0,
            buyTimes,
            soldOut,
            enough,
            canBuy: !soldOut && enough,
        };
    });
}

export function hasLeagueStoreRedDot(views: readonly ILeagueStoreRowView[]): boolean {
    return views.some((view) => view.canBuy);
}

/** 商店余额文本：非负整数 + 千分位逗号（`12850` ⇒ `12,850`）。 */
export function formatLeagueBalance(value: number): string {
    const n = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function leagueShopBuyTimesOf(rows: readonly unknown[] | null | undefined, id: number): number {
    if (!Array.isArray(rows)) return 0;
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as { id?: unknown; buyTimes?: unknown };
        if (toInt(row.id) === id) {
            const times = toInt(row.buyTimes);
            return Number.isFinite(times) && times > 0 ? times : 0;
        }
    }
    return 0;
}

export const LEAGUE_UNION_DISCOUNT_TABLE = 'unionDiscount';

export interface ILeagueUnionDiscountRow {
    readonly id: number;
    readonly rewards: ILeagueReward[];
    readonly priceType: number;
    readonly cost: number;
    readonly minPrice: number;
}

export function parseUnionDiscountRows(raw: unknown): ILeagueUnionDiscountRow[] {
    const out: ILeagueUnionDiscountRow[] = [];
    for (const row of toRefRows(raw)) {
        const id = toInt(row.id);
        if (!Number.isFinite(id)) continue;
        out.push({
            id,
            rewards: parseLeagueRewards(row.rewards),
            priceType: intOr(row.priceType, 0),
            cost: intOr(row.cost, 0),
            minPrice: intOr(row.minPrice, 0),
        });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}

export interface ILeagueDiscountRowView {
    readonly roleId: string;
    readonly name: string;
    readonly value: number;
}

export function buildLeagueDiscountRows(
    actInfo: readonly unknown[] | null | undefined,
    nameOf: (roleId: string) => string | null | undefined,
): ILeagueDiscountRowView[] {
    const out: ILeagueDiscountRowView[] = [];
    if (!Array.isArray(actInfo)) return out;
    for (const raw of actInfo) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as { roleId?: unknown; value?: unknown };
        const roleId = toText(row.roleId);
        if (!roleId || roleId === '0') continue;
        const name = nameOf(roleId);
        if (name === null || name === undefined) continue;
        out.push({ roleId, name, value: intOr(row.value, 0) });
    }
    return out;
}

export interface ILeagueDiscountView {
    readonly id: number;
    readonly price: number;
    readonly priceNow: number;
    readonly saleNum: number;
    readonly priceType: number;
    readonly rewardA: ILeagueReward | null;
    readonly rewardB: ILeagueReward | null;
    readonly resetTimeSec: number;
    readonly pageIndex: number;
}

export function buildLeagueDiscountView(
    row: ILeagueUnionDiscountRow | null | undefined,
    actInfo: readonly unknown[] | null | undefined,
    resetTimeSec: number,
    canBargain: boolean,
    canBuy: boolean,
    pages: readonly string[] = LEAGUE_TEXTS.discount.pages,
): ILeagueDiscountView | null {
    if (!row) return null;
    let saleNum = 0;
    if (Array.isArray(actInfo)) {
        for (const raw of actInfo) {
            if (!raw || typeof raw !== 'object') continue;
            saleNum += intOr((raw as { value?: unknown }).value, 0);
        }
    }
    const priceNow = Math.max(row.cost - saleNum, row.minPrice);
    return {
        id: row.id,
        price: row.cost,
        priceNow,
        saleNum,
        priceType: row.priceType,
        rewardA: row.rewards[0] ?? null,
        rewardB: row.rewards[1] ?? null,
        resetTimeSec: Number.isFinite(resetTimeSec) ? Math.trunc(resetTimeSec) : 0,
        pageIndex: leagueDiscountPageIndex(canBargain, canBuy, pages),
    };
}

export function leagueDiscountPageIndex(
    canBargain: boolean,
    canBuy: boolean,
    pages: readonly string[] = LEAGUE_TEXTS.discount.pages,
): number {
    const want = canBargain ? pages[0] : canBuy ? pages[1] : pages[2];
    const index = pages.indexOf(want);
    return index >= 0 ? index : 0;
}

export function formatLeagueCountdown(seconds: number): string {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    const day = Math.floor(total / SECONDS_PER_DAY);
    const hour = Math.floor((total % SECONDS_PER_DAY) / 3600);
    const minute = Math.floor((total % 3600) / 60);
    const second = total % 60;
    const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));
    const hms = `${pad(hour)}:${pad(minute)}:${pad(second)}`;
    return day > 0 ? `${day}天${hms}` : hms;
}

export function canLeagueBargain(todayBargainTimes: number, bargainBuyCount: number): boolean {
    return toCount(todayBargainTimes) < toCount(bargainBuyCount);
}

export function canLeagueBuyBargain(todayBuyBargainTimes: number, bargainBuyCount: number): boolean {
    return toCount(todayBuyBargainTimes) < toCount(bargainBuyCount);
}

export function hasLeagueDiscountRedDot(todayBargainTimes: number, bargainBuyCount: number): boolean {
    return canLeagueBargain(todayBargainTimes, bargainBuyCount);
}

/** 老端 hasDonateRD：广告捐献剩余次数 > 0（弹窗免费按钮红点 + 大厅入口红点同源）。 */
export function hasLeagueDonateRedDot(todayDonateAdvTimes: number, donateAdvCount: number): boolean {
    return toCount(todayDonateAdvTimes) < toCount(donateAdvCount);
}

export const LEAGUE_DISCOUNT_RESET_DAY_SECONDS = SECONDS_PER_DAY;

export const LEAGUE_TASK_UNION_TABLE = 'taskUnion';
export const LEAGUE_TASK_PROGRESS_TABLE = 'taskUnionProgress';

export const LeagueUnionTaskType = {
    leagueTask: 1,
    leagueDamage: 2,
    leagueRoleDamage: 3,
} as const;

export interface ILeagueTaskUnionRow {
    readonly resId: number;
    readonly subType: number;
    readonly targetType: number;
    readonly targetCount: number;
    readonly reward: ILeagueReward[];
    readonly name: string;
    readonly goto: number;
}

export interface ILeagueTaskProgressRow {
    readonly id: number;
    readonly count: number;
    readonly rewards: ILeagueReward[];
}

export function parseTaskUnionRows(raw: unknown): ILeagueTaskUnionRow[] {
    const out: ILeagueTaskUnionRow[] = [];
    for (const row of toRefRows(raw)) {
        const resId = toInt(row.resId);
        const subType = toInt(row.subType);
        if (!Number.isFinite(resId) || subType !== LeagueUnionTaskType.leagueTask) continue;
        const param = (row.param ?? {}) as { count?: unknown };
        const targetType = toInt(row.targetType);
        const goto = toInt(row.goto);
        out.push({
            resId,
            subType,
            targetType: Number.isFinite(targetType) ? targetType : 0,
            targetCount: toCount(param.count),
            reward: parseLeagueRewards(row.reward),
            name: typeof row.name === 'string' ? row.name : '',
            goto: Number.isFinite(goto) ? goto : 0,
        });
    }
    return out;
}

export function parseTaskUnionProgressRows(raw: unknown): ILeagueTaskProgressRow[] {
    const out: ILeagueTaskProgressRow[] = [];
    for (const row of toRefRows(raw)) {
        const id = toInt(row.id);
        if (!Number.isFinite(id)) continue;
        out.push({ id, count: toCount(row.count), rewards: parseLeagueRewards(row.rewards) });
    }
    out.sort((a, b) => a.id - b.id);
    return out;
}

export enum LeagueTaskState {
    Undone = 'undone',
    CanReward = 'canReward',
    Rewarded = 'rewarded',
}

export function leagueTaskStateOf(rewardState: number): LeagueTaskState {
    if (rewardState === 2) return LeagueTaskState.Rewarded;
    if (rewardState === 1) return LeagueTaskState.CanReward;
    return LeagueTaskState.Undone;
}

export interface ILeagueTaskRowView {
    readonly resId: number;
    readonly title: string;
    readonly state: LeagueTaskState;
    readonly value: number;
    readonly maxValue: number;
    readonly percentText: string;
    readonly rewards: readonly (ILeagueReward | null)[];
    readonly goto: number;
}

export interface ILeagueTaskCmd {
    readonly resId: number;
    readonly count: number;
    readonly rewardState: number;
}

export function buildLeagueTaskRowView(
    row: ILeagueTaskUnionRow,
    cmd: ILeagueTaskCmd | null,
): ILeagueTaskRowView {
    const state: LeagueTaskState = cmd ? leagueTaskStateOf(cmd.rewardState) : LeagueTaskState.Undone;
    const value = cmd ? toCount(cmd.count) : 0;
    const maxValue = row.targetCount;
    const percentText = maxValue > 0 ? Math.floor((Math.min(value, maxValue) / maxValue) * 100) + '%' : '';
    return {
        resId: row.resId,
        title: row.name.replace('{count}', String(maxValue)),
        state,
        value,
        maxValue,
        percentText,
        rewards: [row.reward[0] ?? null, row.reward[1] ?? null],
        goto: row.goto,
    };
}

export function buildLeagueTaskRowViews(
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
): ILeagueTaskRowView[] {
    const byId = new Map<number, ILeagueTaskCmd>();
    for (const cmd of cmds ?? []) byId.set(cmd.resId, cmd);
    const rank = (state: LeagueTaskState): number => (state === LeagueTaskState.CanReward ? 0 : state === LeagueTaskState.Undone ? 1 : 2);
    return rows
        .map((row, index) => ({ view: buildLeagueTaskRowView(row, byId.get(row.resId) ?? null), index }))
        .sort((a, b) => rank(a.view.state) - rank(b.view.state) || a.index - b.index)
        .map((x) => x.view);
}

export function leagueTaskProgress(
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
): { done: number; total: number } {
    const byId = new Map<number, ILeagueTaskCmd>();
    for (const cmd of cmds ?? []) byId.set(cmd.resId, cmd);
    let done = 0;
    let total = 0;
    for (const row of rows) {
        const cmd = byId.get(row.resId);
        if (!cmd) continue;
        total += 1;
        if (leagueTaskStateOf(cmd.rewardState) === LeagueTaskState.Rewarded) done += 1;
    }
    return { done, total };
}

export enum LeagueTaskBoxState {
    Locked = 'locked',
    CanReward = 'canReward',
    Rewarded = 'rewarded',
}

export function leagueTaskBoxState(
    boxId: number,
    done: number,
    milestone: number,
    todayTaskGetProgressCount: number,
): LeagueTaskBoxState {
    if (toCount(done) < toCount(milestone)) return LeagueTaskBoxState.Locked;
    return toCount(todayTaskGetProgressCount) >= toCount(boxId) ? LeagueTaskBoxState.Rewarded : LeagueTaskBoxState.CanReward;
}

export function hasLeagueTaskRedDot(
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
    progressRows: readonly ILeagueTaskProgressRow[],
    todayTaskGetProgressCount: number,
): boolean {
    const byId = new Map<number, ILeagueTaskCmd>();
    for (const cmd of cmds ?? []) byId.set(cmd.resId, cmd);
    for (const row of rows) {
        const cmd = byId.get(row.resId);
        if (cmd && leagueTaskStateOf(cmd.rewardState) === LeagueTaskState.CanReward) return true;
    }
    const { done } = leagueTaskProgress(rows, cmds);
    for (const box of progressRows) {
        if (leagueTaskBoxState(box.id, done, box.count, todayTaskGetProgressCount) === LeagueTaskBoxState.CanReward) return true;
    }
    return false;
}

export interface ILeagueTaskBoxView {
    readonly id: number;
    readonly milestone: number;
    readonly state: LeagueTaskBoxState;
    readonly rewards: readonly ILeagueReward[];
}

export function buildLeagueTaskBoxViews(
    progressRows: readonly ILeagueTaskProgressRow[],
    done: number,
    todayTaskGetProgressCount: number,
): ILeagueTaskBoxView[] {
    return progressRows.map((box) => ({
        id: box.id,
        milestone: box.count,
        rewards: box.rewards,
        state: leagueTaskBoxState(box.id, done, box.count, todayTaskGetProgressCount),
    }));
}

export const LEAGUE_GUANKA_REWARD_TABLE = GUANKA_REWARD_TABLE;
export const LEAGUE_UNION_RANK_AWARD_TABLE = 'bfUnionRankAward';

export const LEAGUE_NORTH_RANK_TYPE = {
    league: 24,
    progress: 22,
} as const;

export const LEAGUE_NORTH_RANK_SHOW_NUM = 50;

export enum LeagueNorthRankTab {
    Rank = 'rank',
    Progress = 'progress',
}

export enum LeagueNorthRewardTab {
    League = 'league',
    Role = 'role',
}

export const LEAGUE_NORTH_REWARD_SUB_TYPE: Readonly<Record<LeagueNorthRewardTab, number>> = Object.freeze({
    [LeagueNorthRewardTab.League]: LeagueUnionTaskType.leagueDamage,
    [LeagueNorthRewardTab.Role]: LeagueUnionTaskType.leagueRoleDamage,
});

export interface ILeagueNorthConfig {
    readonly enterMaxCount: number;
    readonly drumMaxCount: number;
    readonly openHourStart: number;
    readonly openHourEnd: number;
    readonly buffAttack: number;
    readonly buffAddValue: number;
    readonly buffHours: number;
    readonly dailyRewards: readonly ILeagueReward[];
}

export const LEAGUE_NORTH_CONFIG_KEYS = {
    enterMaxCount: 'unionBFZYEnterMaxCount',
    drumMaxCount: 'unionBFZYDrumMaxCount',
    openHour: 'unionBFZYOpenHour',
    buff: 'unionBuffConfig',
    dailyRewards: 'unionDailyChallengeRewards',
} as const;

export const LEAGUE_NORTH_CONFIG_DEFAULTS: ILeagueNorthConfig = Object.freeze({
    enterMaxCount: 2,
    drumMaxCount: 1,
    openHourStart: 9,
    openHourEnd: 23,
    buffAttack: 10,
    buffAddValue: 20,
    buffHours: 3,
    dailyRewards: [],
});

function numberList(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    const out: number[] = [];
    for (const item of value) {
        const n = toInt(item);
        if (Number.isFinite(n)) out.push(n);
    }
    return out;
}

export function parseLeagueNorthConfig(rows: readonly unknown[]): ILeagueNorthConfig {
    const found = new Map<string, unknown>();
    if (Array.isArray(rows)) {
        for (const raw of rows) {
            if (!raw || typeof raw !== 'object') continue;
            const row = raw as { key?: unknown; value?: unknown };
            if (typeof row.key === 'string') found.set(row.key, row.value);
        }
    }
    const pick = (key: string, fallback: number): number => {
        const n = toInt(found.get(key));
        return Number.isFinite(n) ? n : fallback;
    };
    const hours = numberList(found.get(LEAGUE_NORTH_CONFIG_KEYS.openHour));
    const buff = numberList(found.get(LEAGUE_NORTH_CONFIG_KEYS.buff));
    const rewards = parseLeagueRewards(found.get(LEAGUE_NORTH_CONFIG_KEYS.dailyRewards));
    return {
        enterMaxCount: pick(LEAGUE_NORTH_CONFIG_KEYS.enterMaxCount, LEAGUE_NORTH_CONFIG_DEFAULTS.enterMaxCount),
        drumMaxCount: pick(LEAGUE_NORTH_CONFIG_KEYS.drumMaxCount, LEAGUE_NORTH_CONFIG_DEFAULTS.drumMaxCount),
        openHourStart: hours.length > 0 ? hours[0] : LEAGUE_NORTH_CONFIG_DEFAULTS.openHourStart,
        openHourEnd: hours.length > 1 ? hours[1] : LEAGUE_NORTH_CONFIG_DEFAULTS.openHourEnd,
        buffAttack: buff.length > 0 ? buff[0] : LEAGUE_NORTH_CONFIG_DEFAULTS.buffAttack,
        buffAddValue: buff.length > 1 ? buff[1] : LEAGUE_NORTH_CONFIG_DEFAULTS.buffAddValue,
        buffHours: buff.length > 2 ? buff[2] : LEAGUE_NORTH_CONFIG_DEFAULTS.buffHours,
        dailyRewards: rewards,
    };
}

export function isLeagueNorthOpen(nowHour: number, config: ILeagueNorthConfig): boolean {
    if (!Number.isFinite(nowHour)) return false;
    return !(config.openHourStart > nowHour || nowHour > config.openHourEnd);
}

export function leagueNorthOpenHourText(config: ILeagueNorthConfig): string {
    return fillLeagueText(LEAGUE_TEXTS.north.openHourTemplate, config.openHourStart, config.openHourEnd);
}

export interface ILeagueActInfoRow {
    readonly roleId: string;
    readonly times: number;
    readonly value: number;
}

export function parseLeagueActInfos(raw: unknown): ILeagueActInfoRow[] {
    if (!Array.isArray(raw)) return [];
    const out: ILeagueActInfoRow[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const box = item as { roleId?: unknown; times?: unknown; value?: unknown };
        out.push({
            roleId: toIdString(box.roleId),
            times: toCount(box.times),
            value: toCount(box.value),
        });
    }
    return out;
}

export interface ILeagueActivityView {
    readonly unionId: string;
    readonly type: number;
    readonly id: number;
    readonly resetTimeSec: number;
    readonly addBuffTimes: number;
    readonly addBuffTimeMs: number;
    readonly allValue: number;
    readonly infos: readonly ILeagueActInfoRow[];
}

export function parseLeagueActivity(raw: unknown): ILeagueActivityView | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as {
        unionId?: unknown; type?: unknown; id?: unknown; resetTime?: unknown;
        addBuffTimes?: unknown; addBuffTime?: unknown; allValue?: unknown; tlCmdUnionActInfo?: unknown;
    };
    return {
        unionId: toIdString(row.unionId),
        type: toCount(row.type),
        id: toCount(row.id),
        resetTimeSec: toSecFromMsField(row.resetTime),
        addBuffTimes: toCount(row.addBuffTimes),
        addBuffTimeMs: Number.isFinite(toInt(row.addBuffTime)) ? Number(toInt(row.addBuffTime)) : 0,
        allValue: toCount(row.allValue),
        infos: parseLeagueActInfos(row.tlCmdUnionActInfo),
    };
}

function toSecFromMsField(value: unknown): number {
    const n = toInt(value);
    return Number.isFinite(n) ? Math.trunc(n / 1000) : 0;
}

export function leagueActSelfStats(
    act: ILeagueActivityView | null,
    selfRoleId: string,
): { times: number; value: number } {
    let times = 0;
    let value = 0;
    if (!act || !selfRoleId) return { times, value };
    for (const info of act.infos) {
        if (info.roleId !== selfRoleId) continue;
        times += info.times;
        value += info.value;
    }
    return { times, value };
}

export interface ILeagueGuanKaRow {
    readonly level: number;
    readonly bossId: number;
}

export function parseLeagueGuanKaRows(raw: unknown): ILeagueGuanKaRow[] {
    const out: ILeagueGuanKaRow[] = [];
    for (const row of toRefRows(raw)) {
        const level = toInt(row.level);
        if (!Number.isFinite(level)) continue;
        const bosses = Array.isArray(row.tlBoss) ? row.tlBoss : [];
        const first = bosses[0] as { id?: unknown } | undefined;
        const bossId = toInt(first?.id);
        out.push({ level, bossId: Number.isFinite(bossId) ? bossId : 0 });
    }
    return out;
}

export interface ILeagueMonsterView {
    readonly id: number;
    readonly name: string;
    readonly model: string;
}

export function parseLeagueMonsterRows(raw: unknown): ILeagueMonsterView[] {
    const out: ILeagueMonsterView[] = [];
    for (const row of toRefRows(raw)) {
        const id = toInt(row.id);
        if (!Number.isFinite(id)) continue;
        out.push({
            id,
            name: typeof row.name === 'string' ? row.name : '',
            model: typeof row.model === 'string' ? row.model : '',
        });
    }
    return out;
}

export function leagueNorthBossOf(
    guanKaRows: readonly ILeagueGuanKaRow[],
    monsters: readonly ILeagueMonsterView[],
    level: number,
): ILeagueMonsterView | null {
    if (!Number.isFinite(level) || level <= 0) return null;
    const stage = guanKaRows.find((row) => row.level === level);
    if (!stage || stage.bossId <= 0) return null;
    return monsters.find((m) => m.id === stage.bossId) ?? null;
}

export interface ILeagueRankRow {
    readonly rank: number;
    readonly roleId: string;
    readonly roleName: string;
    readonly value: number;
    readonly count: number;
    readonly maxCount: number;
    readonly usedSkinResId: number;
}

function toSignedNumber(value: unknown): number {
    const n = toInt(value);
    return Number.isFinite(n) ? n : 0;
}

export function parseLeagueRankRows(raw: unknown): ILeagueRankRow[] {
    if (!Array.isArray(raw)) return [];
    const out: ILeagueRankRow[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const row = item as {
            rank?: unknown; roleId?: unknown; roleName?: unknown; value?: unknown;
            count?: unknown; maxCount?: unknown; usedSkinResId?: unknown;
        };
        out.push({
            rank: toSignedNumber(row.rank),
            roleId: toIdString(row.roleId),
            roleName: typeof row.roleName === 'string' ? row.roleName : '',
            value: toCount(row.value),
            count: toCount(row.count),
            maxCount: toCount(row.maxCount),
            usedSkinResId: toCount(row.usedSkinResId),
        });
    }
    return out;
}

export interface ILeagueUnionRankAwardRow {
    readonly id: number;
    readonly minRank: number;
    readonly maxRank: number;
    readonly reward: readonly ILeagueReward[];
}

export function parseUnionRankAwardRows(raw: unknown): ILeagueUnionRankAwardRow[] {
    const out: ILeagueUnionRankAwardRow[] = [];
    for (const row of toRefRows(raw)) {
        const id = toInt(row.id);
        if (!Number.isFinite(id)) continue;
        const range = numberList(row.rank);
        out.push({
            id,
            minRank: range.length > 0 ? range[0] : 0,
            maxRank: range.length > 1 ? range[1] : (range.length > 0 ? range[0] : 0),
            reward: parseLeagueRewards(row.reward),
        });
    }
    out.sort((a, b) => a.minRank - b.minRank);
    return out;
}

export function leagueRankRewardOf(
    rows: readonly ILeagueUnionRankAwardRow[],
    rank: number,
): ILeagueUnionRankAwardRow | null {
    if (!Number.isFinite(rank)) return null;
    return rows.find((row) => rank >= row.minRank && rank <= row.maxRank) ?? null;
}

export interface ILeagueNorthRankRowView {
    readonly rank: number;
    readonly rankText: string;
    readonly leagueName: string;
    readonly powerText: string;
    readonly roleCountText: string;
    readonly userName: string;
    readonly powerAbbrText: string;
    readonly headResId: number;
    readonly rewards: readonly ILeagueReward[];
}

export function buildLeagueNorthRankRowView(
    row: ILeagueRankRow,
    awardRows: readonly ILeagueUnionRankAwardRow[],
): ILeagueNorthRankRowView {
    const award = leagueRankRewardOf(awardRows, row.rank);
    return {
        rank: row.rank,
        rankText: row.rank > 0 ? String(row.rank) : '',
        leagueName: row.roleName,
        powerText: StringUtil.formatNumberToZH(row.value),
        roleCountText: `${row.count}/${row.maxCount}`,
        userName: row.roleName,
        powerAbbrText: StringUtil.numAbbr(row.value),
        headResId: row.usedSkinResId,
        rewards: award ? award.reward : [],
    };
}

export function buildLeagueNorthRankRowViews(
    rows: readonly ILeagueRankRow[],
    awardRows: readonly ILeagueUnionRankAwardRow[],
): ILeagueNorthRankRowView[] {
    return rows.map((row) => buildLeagueNorthRankRowView(row, awardRows));
}

export const LEAGUE_NORTH_REWARD_SUB_TYPES: readonly number[] = Object.freeze([
    LeagueUnionTaskType.leagueDamage,
    LeagueUnionTaskType.leagueRoleDamage,
]);

export function parseNorthTaskUnionRows(raw: unknown): ILeagueTaskUnionRow[] {
    const out: ILeagueTaskUnionRow[] = [];
    for (const row of toRefRows(raw)) {
        const resId = toInt(row.resId);
        const subType = toInt(row.subType);
        if (!Number.isFinite(resId) || !LEAGUE_NORTH_REWARD_SUB_TYPES.includes(subType)) continue;
        const param = (row.param ?? {}) as { count?: unknown };
        const targetType = toInt(row.targetType);
        const goto = toInt(row.goto);
        out.push({
            resId,
            subType,
            targetType: Number.isFinite(targetType) ? targetType : 0,
            targetCount: toCount(param.count),
            reward: parseLeagueRewards(row.reward),
            name: typeof row.name === 'string' ? row.name : '',
            goto: Number.isFinite(goto) ? goto : 0,
        });
    }
    return out;
}

export interface ILeagueNorthRewardRowView {
    readonly resId: number;
    readonly nameText: string;
    readonly reward: ILeagueReward | null;
    readonly now: number;
    readonly maxValue: number;
    readonly progress: number;
    readonly progressText: string;
    readonly state: LeagueTaskState;
}

export function buildLeagueNorthRewardRowView(
    row: ILeagueTaskUnionRow,
    cmd: ILeagueTaskCmd | null,
): ILeagueNorthRewardRowView {
    const state: LeagueTaskState = cmd ? leagueTaskStateOf(cmd.rewardState) : LeagueTaskState.Undone;
    const now = cmd ? toCount(cmd.count) : 0;
    const maxValue = row.targetCount;
    const ratio = maxValue > 0 ? Math.max(0, Math.min(1, now / maxValue)) : 0;
    return {
        resId: row.resId,
        nameText: row.name.replace('{count}', String(maxValue)),
        reward: row.reward[0] ?? null,
        now,
        maxValue,
        progress: ratio * 100,
        progressText: `${StringUtil.formatNumberToZH(now)}/${StringUtil.formatNumberToZH(maxValue)}`,
        state,
    };
}

export function buildLeagueNorthRewardRowViews(
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
): ILeagueNorthRewardRowView[] {
    const byId = new Map<number, ILeagueTaskCmd>();
    for (const cmd of cmds ?? []) byId.set(cmd.resId, cmd);
    const rankOf = (state: LeagueTaskState): number => (state === LeagueTaskState.CanReward ? 0 : state === LeagueTaskState.Undone ? 1 : 2);
    return rows
        .map((row, index) => ({ row, index, state: leagueTaskStateOf(byId.get(row.resId)?.rewardState ?? 0) }))
        .sort((a, b) => (rankOf(a.state) - rankOf(b.state)) || (a.index - b.index))
        .map((item) => buildLeagueNorthRewardRowView(item.row, byId.get(item.row.resId) ?? null));
}

export function northRewardRowsOf(
    rows: readonly ILeagueTaskUnionRow[],
    tab: LeagueNorthRewardTab,
): ILeagueTaskUnionRow[] {
    const subType = LEAGUE_NORTH_REWARD_SUB_TYPE[tab];
    return rows.filter((row) => row.subType === subType);
}

export function hasLeagueNorthChallengeRedDot(
    act: ILeagueActivityView | null,
    selfRoleId: string,
    enterMaxCount: number,
): boolean {
    if (!act) return false;
    const { times } = leagueActSelfStats(act, selfRoleId);
    return times < enterMaxCount;
}

export function hasLeagueNorthRewardRedDot(
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
    tab: LeagueNorthRewardTab,
): boolean {
    const byId = new Map<number, ILeagueTaskCmd>();
    for (const cmd of cmds ?? []) byId.set(cmd.resId, cmd);
    for (const row of northRewardRowsOf(rows, tab)) {
        const cmd = byId.get(row.resId);
        if (cmd && leagueTaskStateOf(cmd.rewardState) === LeagueTaskState.CanReward) return true;
    }
    return false;
}

export function hasLeagueNorthRedDot(
    act: ILeagueActivityView | null,
    selfRoleId: string,
    enterMaxCount: number,
    rows: readonly ILeagueTaskUnionRow[],
    cmds: readonly ILeagueTaskCmd[] | null | undefined,
): boolean {
    if (hasLeagueNorthChallengeRedDot(act, selfRoleId, enterMaxCount)) return true;
    return hasLeagueNorthRewardRedDot(rows, cmds, LeagueNorthRewardTab.League)
        || hasLeagueNorthRewardRedDot(rows, cmds, LeagueNorthRewardTab.Role);
}

export const LEAGUE_NORTH_BUFF_MAX_LAYER = 10;

export function leagueNorthBuffLayerText(addBuffTimes: number): string {
    const n = Number.isFinite(addBuffTimes) ? Math.max(0, Math.floor(addBuffTimes)) : 0;
    return `${n}/${LEAGUE_NORTH_BUFF_MAX_LAYER}层`;
}

export function leagueNorthBuffText(config: ILeagueNorthConfig, addBuffTimes: number): string {
    return `${LEAGUE_TEXTS.north.attrAttack}${StringUtil.formatNumberToZH(config.buffAttack * Math.max(0, addBuffTimes))}`;
}

export function leagueNorthTimesText(config: ILeagueNorthConfig, used: number): string {
    const max = Math.max(0, config.enterMaxCount);
    const left = Math.max(0, max - Math.max(0, used));
    return `${LEAGUE_TEXTS.north.enterCountPrefix}${left}/${max}`;
}

export function leagueNorthBuffRemainSec(
    config: ILeagueNorthConfig,
    addBuffTimeMs: number,
    nowMs: number,
): number {
    if (!Number.isFinite(addBuffTimeMs) || !Number.isFinite(nowMs)) return 0;
    const end = addBuffTimeMs + config.buffHours * 3600 * 1000;
    return Math.max(0, Math.floor((end - nowMs) / 1000));
}

export function leagueNorthResetRemainSec(resetTimeSec: number, nowMs: number): number {
    if (!Number.isFinite(resetTimeSec) || !Number.isFinite(nowMs)) return 0;
    const deadlineMs = (resetTimeSec + LEAGUE_DISCOUNT_RESET_DAY_SECONDS) * 1000;
    return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000));
}

export function leagueNorthHms(seconds: number): string {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

