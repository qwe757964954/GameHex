import { NetRequestStatus } from '../net/RequestGuard';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';

const NAME_ILLEGAL_PATTERN = /[^A-Za-z0-9_\-\u4e00-\u9fa5]+/g;

export function sanitizePlayerName(raw: unknown): string {
    if (typeof raw !== 'string' || raw.length === 0) return '';
    return raw.replace(NAME_ILLEGAL_PATTERN, '');
}

export enum RenameInputState {
    Ok = 'ok',
    Empty = 'empty',
    Unchanged = 'unchanged',
}

export function checkRenameInput(raw: unknown, currentName: unknown): RenameInputState {
    const name = sanitizePlayerName(raw);
    if (!name) return RenameInputState.Empty;
    const current = typeof currentName === 'string' ? currentName : '';
    if (current && name === current) return RenameInputState.Unchanged;
    return RenameInputState.Ok;
}

export function formatLevel(level: unknown): string {
    const n = Number(level);
    return String(Number.isFinite(n) && n > 0 ? Math.floor(n) : 1);
}

export function formatUid(roleId: unknown): string {
    if (roleId === null || roleId === undefined) return '';
    if (typeof roleId === 'string') return roleId;
    const n = Number(roleId);
    return Number.isFinite(n) ? String(n) : '';
}

export function formatServer(serverName: unknown): string {
    return typeof serverName === 'string' ? serverName : '';
}

export function resolveSessionServerName(rawSession: unknown): string {
    if (!rawSession) return '';
    let parsed: unknown = rawSession;
    if (typeof rawSession === 'string') {
        try {
            parsed = JSON.parse(rawSession);
        } catch {
            return '';
        }
    }
    const addr = (parsed as { serverAddress?: { name?: unknown } } | null)?.serverAddress;
    return typeof addr?.name === 'string' ? addr.name.trim() : '';
}

export function formatServerDisplay(serverName: unknown, serverId: unknown): string {
    const name = formatServer(serverName).trim();
    if (name) return name;
    const id = Number(serverId);
    return Number.isFinite(id) && id > 0 ? `${Math.floor(id)}区` : '';
}

export function resolveExpMax(nextLevelRow: Record<string, unknown> | null | undefined): number {
    if (!nextLevelRow) return 0;
    for (const key of ['exp', 'roleExp', 'needExp']) {
        const v = Number(nextLevelRow[key]);
        if (Number.isFinite(v) && v > 0) return v;
    }
    return 0;
}

export function formatExpRatio(exp: unknown, expMax: unknown): string {
    const cur = clampNonNegative(exp);
    const max = clampNonNegative(expMax);
    return `${cur}/${max}`;
}

function clampNonNegative(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function expProgressOf(exp: unknown, expMax: unknown): number {
    const cur = clampNonNegative(exp);
    const max = clampNonNegative(expMax);
    if (max <= 0) return 0;
    return Math.max(0, Math.min(1, cur / max));
}

export const PLATFORM_HEAD_ID = 0;

export function isHeadUnlocked(img: unknown, ownedResIds: ReadonlySet<number> | readonly number[]): boolean {
    if (img === null || img === undefined) return false;
    if (typeof img === 'string' && img.trim() === '') return false;
    const id = Number(img);
    if (!Number.isFinite(id)) return false;
    if (id === PLATFORM_HEAD_ID) return true;
    const has = typeof (ownedResIds as ReadonlySet<number>).has === 'function'
        ? (ownedResIds as ReadonlySet<number>).has(id)
        : (ownedResIds as readonly number[]).includes(id);
    return has;
}

export function buildHeadIdList(platformImg: unknown, refHeadIds: readonly number[]): number[] {
    const out: number[] = [];
    if (typeof platformImg === 'string' && platformImg.length > 0) out.push(PLATFORM_HEAD_ID);
    for (const id of refHeadIds) {
        const n = Number(id);
        if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n);
    }
    return out;
}

export function writeFailText(result: NetRequestStatus, failedText: string): string {
    return result === NetRequestStatus.Offline ? PLAYER_INFO_TEXTS.offlineTip : failedText;
}

export function formatRenameCostConfirm(template: string, gemCost: unknown): string {
    const n = Number(gemCost);
    const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    return String(template).replace('{0}', String(safe));
}

export function isFreeRenamePage(freeRenameCount: unknown): boolean {
    const n = Number(freeRenameCount);
    return Number.isFinite(n) && n > 0;
}

export function formatFreeRenameTips(count: unknown): string {
    const n = Number(count);
    const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    return `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}${safe}`;
}

export function formatPower(power: unknown): string {
    const n = Number(power);
    return String(Number.isFinite(n) ? Math.floor(n) : 0);
}

export function formatBattleLevel(level: unknown): string {
    const n = Number(level);
    return String(Number.isFinite(n) ? Math.floor(n) : 0);
}

export function formatUnionName(unionName: unknown): string {
    return typeof unionName === 'string' ? unionName : '';
}

export function formatServerWithParen(serverName: unknown): string {
    const s = typeof serverName === 'string' ? serverName : '';
    return s ? `(${s})` : '';
}

export interface IOtherEquipEntry {
    readonly slot: number;
    readonly equipId: number;
    readonly icon: string;
    readonly quality: number;
    readonly level: number;
    readonly gemCount: number;
    readonly gemOrders?: readonly number[];
}

export enum OtherListType {
    ArmySkin = 2,
    General = 3,
    Advisor = 4,
}

export interface IOtherListEntry {
    readonly type: OtherListType;
    readonly count: number;
}

export function buildOtherListData(input: {
    readonly armySkin?: readonly unknown[] | null;
    readonly general?: readonly unknown[] | null;
    readonly advisor?: readonly unknown[] | null;
}): IOtherListEntry[] {
    const out: IOtherListEntry[] = [];
    const push = (type: OtherListType, rows: readonly unknown[] | null | undefined): void => {
        const count = Array.isArray(rows) ? rows.length : 0;
        if (count > 0) out.push({ type, count });
    };
    push(OtherListType.ArmySkin, input.armySkin);
    push(OtherListType.General, input.general);
    push(OtherListType.Advisor, input.advisor);
    return out;
}
