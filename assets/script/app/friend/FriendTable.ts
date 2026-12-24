import { SECONDS_PER_DAY } from '../../core/time/TimeMs';
import { toCount, toIdString } from '../net/RequestGuard';

export enum FriendTab {
    List = 0,
    Add = 1,
    Black = 2,
}

export const FRIEND_TAB_KEYS: readonly string[] = Object.freeze(['list', 'add', 'black']);

export const FRIEND_TAB_COUNT = FRIEND_TAB_KEYS.length;

export interface IFriendRow {
    readonly id: string;
    readonly name: string;
    readonly level: number;
    readonly power: string;
    readonly avatarId: string;
    readonly serverId: number;
    readonly online: boolean;
    readonly lastOfflineMs: number;
    readonly todaySend: boolean;
    readonly todayReceive: boolean;
    readonly todayTake: boolean;
}

export enum FriendRowButtonKey {
    Gift = 'gift',
    Gifted = 'gifted',
    Claim = 'claim',
    Apply = 'apply',
    Applied = 'applied',
    Remove = 'remove',
}

export interface IFriendRowButton {
    readonly key: FriendRowButtonKey;
    readonly gray: boolean;
}

export function leftTimes(maxTimes: number, usedTimes: number): number {
    const max = Number.isFinite(maxTimes) ? maxTimes : 0;
    const used = Number.isFinite(usedTimes) ? usedTimes : 0;
    const rest = max - used;
    return rest > 0 ? rest : 0;
}

export function sendTimesOf(maxTimes: number, usedTimes: number): { readonly left: number; readonly max: number } {
    return { left: leftTimes(maxTimes, usedTimes), max: Number.isFinite(maxTimes) ? maxTimes : 0 };
}

export function friendRowButton(row: IFriendRow): IFriendRowButton {
    if (row.todayReceive && !row.todayTake) return { key: FriendRowButtonKey.Claim, gray: false };
    return row.todaySend ? { key: FriendRowButtonKey.Gifted, gray: true } : { key: FriendRowButtonKey.Gift, gray: false };
}

export function applyRowButton(applied: boolean): IFriendRowButton {
    return applied ? { key: FriendRowButtonKey.Applied, gray: true } : { key: FriendRowButtonKey.Apply, gray: false };
}

export function blackRowButton(): IFriendRowButton {
    return { key: FriendRowButtonKey.Remove, gray: false };
}

export function rowButtonOf(tab: FriendTab, row: IFriendRow, applied: boolean): IFriendRowButton {
    if (tab === FriendTab.Add) return applyRowButton(applied);
    if (tab === FriendTab.Black) return blackRowButton();
    return friendRowButton(row);
}

export function canSendMore(leftSendTimes: number): boolean {
    return leftSendTimes > 0;
}

export function pickGetEndRows(rows: readonly IFriendRow[]): IFriendRow[] {
    const out: IFriendRow[] = [];
    for (const row of rows) {
        if (row.todayReceive && !row.todayTake) out.push(row);
    }
    return out;
}

export function canGetEnd(rows: readonly IFriendRow[], maxTakeTimes: number): boolean {
    let canTake = 0;
    let taken = 0;
    for (const row of rows) {
        if (!row.todayReceive) continue;
        if (row.todayTake) taken += 1;
        else canTake += 1;
    }
    return canTake > 0 && taken < maxTakeTimes;
}

export function takenCount(rows: readonly IFriendRow[]): number {
    let taken = 0;
    for (const row of rows) {
        if (row.todayReceive && row.todayTake) taken += 1;
    }
    return taken;
}

export function sentCount(rows: readonly IFriendRow[]): number {
    let sent = 0;
    for (const row of rows) {
        if (row.todaySend) sent += 1;
    }
    return sent;
}

export function countOfMax(current: number, max: number): { readonly current: number; readonly max: number } {
    const safeCurrent = Number.isFinite(current) && current > 0 ? Math.floor(current) : 0;
    const safeMax = Number.isFinite(max) && max > 0 ? Math.floor(max) : 0;
    return { current: safeCurrent, max: safeMax };
}

export function formatDuration(seconds: number): string {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    if (total >= SECONDS_PER_DAY) {
        const days = Math.floor(total / SECONDS_PER_DAY);
        const hours = Math.floor((total % SECONDS_PER_DAY) / 3600);
        return hours > 0 ? `${days}天${hours}小时` : `${days}天`;
    }
    if (total >= 3600) {
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        return minutes > 0 ? `${hours}小时${minutes}分` : `${hours}小时`;
    }
    if (total >= 60) return `${Math.floor(total / 60)}分`;
    return `${total}秒`;
}

export enum FriendOnlineText {
    Online = 'online',
    Offline = 'offline',
}

export type FriendOnlineTextEvent =
    | { readonly kind: FriendOnlineText.Online }
    | { readonly kind: FriendOnlineText.Offline; readonly text: string };

export function onlineTextOf(row: IFriendRow, nowMs: number): FriendOnlineTextEvent {
    if (row.online) return { kind: FriendOnlineText.Online };
    const now = Number.isFinite(nowMs) ? nowMs : 0;
    const gap = now - row.lastOfflineMs;
    if (!Number.isFinite(gap) || row.lastOfflineMs <= 0 || gap < 0) {
        return { kind: FriendOnlineText.Offline, text: '' };
    }
    return { kind: FriendOnlineText.Offline, text: formatDuration(gap / 1000) };
}

export enum SearchParse {
    Id = 'id',
    Name = 'name',
    Empty = 'empty',
    Self = 'self',
}

export type SearchParseEvent =
    | { readonly kind: SearchParse.Id; readonly id: string }
    | { readonly kind: SearchParse.Name; readonly name: string }
    | { readonly kind: SearchParse.Empty }
    | { readonly kind: SearchParse.Self };

export function parseSearch(text: string, selfId: string, selfName: string): SearchParseEvent {
    const value = text.trim();
    if (!value) return { kind: SearchParse.Empty };
    if (/^(0|[1-9]\d*)$/.test(value)) {
        if (selfId && value === selfId) return { kind: SearchParse.Self };
        return { kind: SearchParse.Id, id: value };
    }
    if (selfName && value === selfName) return { kind: SearchParse.Self };
    return { kind: SearchParse.Name, name: value };
}

export function rowsOfTab(tab: FriendTab, source: {
    readonly friendRows: readonly IFriendRow[];
    readonly suggestRows: readonly IFriendRow[];
    readonly blackRows: readonly IFriendRow[];
}): readonly IFriendRow[] {
    if (tab === FriendTab.Add) return source.suggestRows;
    if (tab === FriendTab.Black) return source.blackRows;
    return source.friendRows;
}

export function usedTimesOf(tab: FriendTab, rows: readonly IFriendRow[]): number {
    return tab === FriendTab.List ? sentCount(rows) : takenCount(rows);
}

export interface IFriendRaw {
    readonly friendId?: unknown;
    readonly name?: unknown;
    readonly level?: unknown;
    readonly power?: unknown;
    readonly img?: unknown;
    readonly headFrame?: unknown;
    readonly serverId?: unknown;
    readonly selectServerId?: unknown;
    readonly online?: unknown;
    readonly lastOfflineTime?: unknown;
    readonly todaySend?: unknown;
    readonly todayReceive?: unknown;
    readonly todayTake?: unknown;
}

export function normalizeFriendRow(raw: unknown): IFriendRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const cmd = raw as IFriendRaw;
    const id = toIdString(cmd.friendId);
    if (!id) return null;
    return {
        id,
        name: typeof cmd.name === 'string' ? cmd.name : '',
        level: toCount(cmd.level),
        power: toIdString(cmd.power),
        avatarId: toIdString(cmd.img),
        serverId: toCount(cmd.selectServerId) || toCount(cmd.serverId),
        online: cmd.online === true,
        lastOfflineMs: toCount(cmd.lastOfflineTime),
        todaySend: cmd.todaySend === true,
        todayReceive: cmd.todayReceive === true,
        todayTake: cmd.todayTake === true,
    };
}

export function normalizeFriendRows(list: readonly unknown[]): IFriendRow[] {
    const out: IFriendRow[] = [];
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
        const row = normalizeFriendRow(raw);
        if (row) out.push(row);
    }
    return out;
}

function flagOf(value: unknown): string {
    if (value === true) return '1';
    if (value === false) return '0';
    return toIdString(value);
}

export function friendFingerprint(raw: unknown): string {
    if (!raw || typeof raw !== 'object') return '';
    const cmd = raw as IFriendRaw;
    return [
        toIdString(cmd.friendId),
        toIdString(cmd.name),
        toIdString(cmd.level),
        toIdString(cmd.power),
        toIdString(cmd.img),
        toIdString(cmd.headFrame),
        flagOf(cmd.online),
        toIdString(cmd.lastOfflineTime),
        flagOf(cmd.todaySend),
        flagOf(cmd.todayReceive),
        flagOf(cmd.todayTake),
    ].join('|');
}

export interface IFriendPatch {
    readonly cmd: unknown;
    readonly baseFingerprint: string;
}

export function pickPatchedCmd(
    cacheCmd: unknown,
    patch: IFriendPatch | null | undefined,
): { readonly cmd: unknown; readonly dropPatch: boolean } {
    if (!patch) return { cmd: cacheCmd, dropPatch: false };
    if (friendFingerprint(cacheCmd) === patch.baseFingerprint) {
        return { cmd: patch.cmd, dropPatch: false };
    }
    return { cmd: cacheCmd, dropPatch: true };
}

export interface IFriendConfig {
    readonly maxFriends: number;
    readonly maxBlacks: number;
    readonly maxApplies: number;
    readonly sendEndTimes: number;
    readonly takeEndTimes: number;
    readonly endPerTime: number;
    readonly suggestPerPage: number;
}

export const FRIEND_CONFIG_KEYS: Readonly<Record<keyof IFriendConfig, string>> = Object.freeze({
    maxFriends: 'friendMaxCount',
    maxBlacks: 'friendBlackMaxCount',
    maxApplies: 'friendApplyMaxCount',
    sendEndTimes: 'friendSendEndTimes',
    takeEndTimes: 'friendTakeEndTimes',
    endPerTime: 'friendAddEndPerTime',
    suggestPerPage: 'friendSuggestPerPage',
});

export const FRIEND_CONFIG_DEFAULTS: IFriendConfig = Object.freeze({
    maxFriends: 0,
    maxBlacks: 0,
    maxApplies: 0,
    sendEndTimes: 0,
    takeEndTimes: 0,
    endPerTime: 0,
    suggestPerPage: 0,
});

export function parseFriendConfig(rows: readonly unknown[]): IFriendConfig {
    const found = new Map<string, unknown>();
    if (Array.isArray(rows)) {
        for (const raw of rows) {
            if (!raw || typeof raw !== 'object') continue;
            const row = raw as { key?: unknown; value?: unknown };
            if (typeof row.key === 'string') found.set(row.key, row.value);
        }
    }
    const pick = (field: keyof IFriendConfig): number => {
        const value = found.get(FRIEND_CONFIG_KEYS[field]);
        if (value === undefined || value === null || value === '') return FRIEND_CONFIG_DEFAULTS[field];
        return toCount(value);
    };
    return {
        maxFriends: pick('maxFriends'),
        maxBlacks: pick('maxBlacks'),
        maxApplies: pick('maxApplies'),
        sendEndTimes: pick('sendEndTimes'),
        takeEndTimes: pick('takeEndTimes'),
        endPerTime: pick('endPerTime'),
        suggestPerPage: pick('suggestPerPage'),
    };
}

export function readFriendCounters(role: unknown): { readonly sent: number | null; readonly taken: number | null } {
    if (!role || typeof role !== 'object') return { sent: null, taken: null };
    const cmd = role as { sendFriendEndCount?: unknown; takeFriendEndCount?: unknown };
    return {
        sent: cmd.sendFriendEndCount === undefined || cmd.sendFriendEndCount === null ? null : toCount(cmd.sendFriendEndCount),
        taken: cmd.takeFriendEndCount === undefined || cmd.takeFriendEndCount === null ? null : toCount(cmd.takeFriendEndCount),
    };
}

export interface IFriendRowTexts {
    readonly gift: string;
    readonly gifted: string;
    readonly apply: string;
    readonly applied: string;
    readonly remove: string;
    readonly take: string;
    readonly claim: string;
    readonly blocked: string;
    readonly powerPrefix: string;
    readonly powerInline: string;
    readonly online: string;
    readonly offlineAgoTemplate: string;
    readonly endNumTemplate: string;
}

export type FriendActionColor = 'green' | 'yellow' | 'tan';

export type FriendAvatarFrame = 'blue' | 'red' | 'green' | 'muted';

const FRIEND_AVATAR_FRAMES: readonly FriendAvatarFrame[] = Object.freeze(['blue', 'red', 'green']);

export function friendAvatarFrameOf(row: IFriendRow, isBlack: boolean): FriendAvatarFrame {
    if (isBlack) return 'muted';
    let hash = 0;
    for (let index = 0; index < row.id.length; index++) {
        hash = (hash * 31 + row.id.charCodeAt(index)) >>> 0;
    }
    return FRIEND_AVATAR_FRAMES[hash % FRIEND_AVATAR_FRAMES.length] ?? 'blue';
}

export interface IFriendRowView {
    readonly id: string;
    readonly serverId: number;
    readonly name: string;
    readonly level: string;
    readonly powerText: string;
    readonly avatarId: string;
    readonly durationText: string;
    readonly actionText: string;
    readonly actionGray: boolean;
    readonly actionColor: FriendActionColor;
    readonly actionEnabled: boolean;
    readonly frameColor: FriendAvatarFrame;
    readonly showOnlineDot: boolean;
    readonly online: boolean;
    readonly showChat: boolean;
    readonly showAction: boolean;
    readonly showCheck: boolean;
    readonly showDelete: boolean;
    readonly checkSelected: boolean;
    readonly endNumText: string;
}

export interface IFriendRowViewOptions {
    readonly nowMs: number;
    readonly deleteMode: boolean;
    readonly checked: boolean;
    readonly applied: boolean;
    readonly leftSendTimes: number;
    readonly leftGetTimes: number;
    readonly chatAvailable: boolean;
    readonly endNum?: number;
}

export function buildFriendRowView(
    kind: FriendTab | 'take',
    row: IFriendRow,
    texts: IFriendRowTexts,
    options: IFriendRowViewOptions,
): IFriendRowView {
    const isTake = kind === 'take';
    const isList = kind === FriendTab.List;
    const isAdd = kind === FriendTab.Add;
    const isBlack = kind === FriendTab.Black;

    const claimable = isList && row.todayReceive && !row.todayTake;

    let actionText: string = texts.remove;
    let actionGray = false;
    if (isList) {
        actionText = claimable ? texts.claim : row.todaySend ? texts.gifted : texts.gift;
        actionGray = !claimable && row.todaySend;
    } else if (isAdd) {
        actionText = options.applied ? texts.applied : texts.apply;
        actionGray = options.applied;
    } else if (isTake) {
        actionText = texts.take;
    }

    let actionEnabled = true;
    if (isList) actionEnabled = claimable ? options.leftGetTimes > 0 : !row.todaySend && canSendMore(options.leftSendTimes);
    else if (isAdd) actionEnabled = !options.applied;

    const duration = onlineTextOf(row, options.nowMs);
    let durationText = isBlack ? texts.blocked : '';
    if (isList) {
        durationText = duration.kind === FriendOnlineText.Online
            ? texts.online
            : duration.text ? formatOne(texts.offlineAgoTemplate, duration.text) : '';
    }

    const powerNumber = row.power === '' ? '0' : row.power;
    const inlinePower = `${texts.powerInline}${powerNumber}`;
    const colonPower = `${texts.powerPrefix}${powerNumber}`;

    let actionColor: FriendActionColor = 'green';
    if (claimable) actionColor = 'yellow';
    else if (isBlack) actionColor = 'tan';

    return {
        id: row.id,
        serverId: row.serverId,
        name: row.name,
        level: String(row.level),
        powerText: isList || isBlack ? inlinePower : colonPower,
        avatarId: row.avatarId,
        durationText,
        actionText,
        actionGray,
        actionColor,
        actionEnabled,
        frameColor: friendAvatarFrameOf(row, isBlack),
        showOnlineDot: isList,
        online: row.online,
        showChat: isList && !options.deleteMode && options.chatAvailable,
        showAction: !(isList && options.deleteMode),
        showCheck: isList && options.deleteMode,
        showDelete: isList && options.deleteMode,
        checkSelected: options.checked,
        endNumText: isTake ? formatOne(texts.endNumTemplate, options.endNum ?? 0) : '',
    };
}

function formatOne(template: string, value: string | number): string {
    return template.replace('{0}', String(value));
}

function formatTwo(template: string, a: number, b: number): string {
    return template.replace('{0}', String(a)).replace('{1}', String(b));
}

export interface IFriendLayout {
    readonly showFriendCount: boolean;
    readonly friendCountText: string;
    readonly showBlackCount: boolean;
    readonly blackCountText: string;
    readonly showSendTimes: boolean;
    readonly sendTimesText: string;
    readonly showRemoveCount: boolean;
    readonly removeCountText: string;
    readonly showBatchRemove: boolean;
    readonly batchRemoveText: string;
    readonly showSendOneKey: boolean;
    readonly showGetEnd: boolean;
    readonly showRemoveOneKey: boolean;
    readonly showRefresh: boolean;
    readonly showApplyList: boolean;
    readonly showTagRow: boolean;
    readonly showSearch: boolean;
}

export interface IFriendLayoutInput {
    readonly tab: FriendTab;
    readonly deleteMode: boolean;
    readonly friendCount: number;
    readonly friendMax: number;
    readonly blackCount: number;
    readonly blackMax: number;
    readonly removeCount: number;
    readonly leftSendTimes: number;
    readonly leftGetTimes: number;
    readonly texts: {
        readonly friendCount: string;
        readonly blackCount: string;
        readonly sendTimes: string;
        readonly removeSelect: string;
        readonly batchRemove: string;
        readonly batchRemoveBack: string;
    };
}

export function resolveFriendLayout(input: IFriendLayoutInput): IFriendLayout {
    const { tab, deleteMode, texts } = input;
    const isList = tab === FriendTab.List;
    const isAdd = tab === FriendTab.Add;
    const isBlack = tab === FriendTab.Black;

    return {
        showFriendCount: isList,
        friendCountText: isList ? countText(texts.friendCount, input.friendCount, input.friendMax) : '',
        showBlackCount: isBlack,
        blackCountText: isBlack ? countText(texts.blackCount, input.blackCount, input.blackMax) : '',
        showSendTimes: isList && !deleteMode,
        sendTimesText: isList ? formatOne(texts.sendTimes, input.leftSendTimes) : '',
        showRemoveCount: isList && deleteMode,
        removeCountText: isList ? formatOne(texts.removeSelect, input.removeCount) : '',
        showBatchRemove: isList,
        batchRemoveText: deleteMode ? texts.batchRemoveBack : texts.batchRemove,
        showSendOneKey: isList && !deleteMode,
        showGetEnd: isList && !deleteMode,
        showRemoveOneKey: isList && deleteMode,
        showRefresh: isAdd,
        showApplyList: isAdd,
        showTagRow: isAdd,
        showSearch: isAdd,
    };
}

export function countText(template: string, current: number, max: number): string {
    const pair = countOfMax(current, max);
    return formatTwo(template, pair.current, pair.max);
}
