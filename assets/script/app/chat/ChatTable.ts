export enum ChatChannel {
    Recruit = 0,
    Theater = 1,
    World = 2,
    Private = 3,
    Union = 4,
}

export const CHAT_CHANNEL_ORDER: readonly ChatChannel[] = Object.freeze([
    ChatChannel.Recruit,
    ChatChannel.Theater,
    ChatChannel.World,
    ChatChannel.Private,
]);

export function channelsFor(isJoinedUnion: boolean): ChatChannel[] {
    const out = CHAT_CHANNEL_ORDER.slice() as ChatChannel[];
    if (isJoinedUnion) out.push(ChatChannel.Union);
    return out;
}

export const CHAT_DEFAULT_CHANNEL: ChatChannel = ChatChannel.Recruit;

export function isPrivateChannel(channel: number): boolean {
    return channel === ChatChannel.Private;
}

export function canSpeak(channel: number): boolean {
    return channel === ChatChannel.Theater
        || channel === ChatChannel.World
        || channel === ChatChannel.Union
        || channel === ChatChannel.Private;
}

export function isReadonlyChannel(channel: number): boolean {
    return channel === ChatChannel.Recruit;
}

export function needsAtButton(channel: number): boolean {
    return channel === ChatChannel.Theater
        || channel === ChatChannel.World
        || channel === ChatChannel.Union;
}

export interface IChatMessage {
    readonly channel: number;
    readonly id: number;
    readonly chatId: number;
    readonly content: string;
    readonly sendTime: number;
    readonly speaker: IChatSpeaker;
}

export interface IChatSpeaker {
    readonly roleId: string;
    readonly name: string;
    readonly img: string;
    readonly serverId: number;
    readonly selectServerId: number;
    readonly level: number;
    readonly power: number;
    readonly headFrame: number;
    readonly lastOfflineTime: number;
    readonly titleId: number;
}

export interface IChatRole extends IChatSpeaker {}

export function toIdString(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'string') return /^\d+$/.test(raw) ? raw : '';
    if (typeof raw === 'number') return Number.isFinite(raw) ? String(Math.trunc(raw)) : '';
    if (typeof raw === 'object') {
        const row = raw as { toString?: () => string };
        if (typeof row.toString === 'function') {
            const text = row.toString();
            if (/^\d+$/.test(text)) return text;
        }
    }
    return '';
}

function num(raw: unknown, fallback = 0): number {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string' && /^-?\d+$/.test(raw)) return Number(raw);
    if (raw && typeof raw === 'object') {
        const text = (raw as { toString?: () => string }).toString?.();
        if (typeof text === 'string' && /^-?\d+$/.test(text)) {
            const value = Number(text);
            if (Number.isFinite(value)) return value;
        }
    }
    return fallback;
}

function toRole(raw: unknown, idKey: 'roleId' | 'friendId'): IChatRole | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const roleId = toIdString(row[idKey]);
    if (!roleId) return null;
    return {
        roleId,
        name: typeof row.name === 'string' ? row.name : '',
        img: toIdString(row.img),
        serverId: num(row.serverId),
        selectServerId: num(row.selectServerId),
        level: num(row.level),
        power: num(row.power),
        headFrame: num(row.headFrame),
        lastOfflineTime: num(row.lastOfflineTime),
        titleId: num(row.titleId),
    };
}

export function normalizeSpeaker(raw: unknown): IChatSpeaker | null {
    return toRole(raw, 'roleId');
}

export function normalizeMessage(raw: unknown): IChatMessage | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const speaker = normalizeSpeaker(row.speaker);
    if (!speaker) return null;
    return {
        channel: num(row.channel),
        id: num(row.id),
        chatId: num(row.chatId),
        content: typeof row.content === 'string' ? row.content : '',
        sendTime: num(row.sendTime),
        speaker,
    };
}

export function normalizeMessages(raw: unknown): IChatMessage[] {
    if (!Array.isArray(raw)) return [];
    const out: IChatMessage[] = [];
    for (const item of raw) {
        const message = normalizeMessage(item);
        if (message) out.push(message);
    }
    return out;
}

export function isSelfMessage(message: IChatMessage, selfId: string): boolean {
    return !!selfId && message.speaker.roleId === selfId;
}

export function chatKey(channel: number, id: number = 0): string {
    if (channel === ChatChannel.Recruit
        || channel === ChatChannel.Theater
        || channel === ChatChannel.World
        || channel === ChatChannel.Union) {
        return String(channel);
    }
    return `${channel}_${id}`;
}

export function normalizeChatRole(raw: unknown): IChatRole | null {
    return toRole(raw, 'roleId');
}

export function isSystemRoleId(id: string): boolean {
    const digits = id.replace(/^0+/, '') || '0';
    if (digits.length < 5) return true;
    if (digits.length > 5) return false;
    return digits <= '09999';
}

export function filterPrivateHeads(rows: readonly unknown[], selfId: string): IChatRole[] {
    const out: IChatRole[] = [];
    for (const raw of rows) {
        const role = normalizeChatRole(raw);
        if (!role) continue;
        if (selfId && role.roleId === selfId) continue;
        if (isSystemRoleId(role.roleId)) continue;
        out.push(role);
    }
    return out;
}

export function nextPrivateRoleId(rows: readonly IChatRole[], current: string): string {
    for (const row of rows) {
        if (row.roleId === current) return current;
    }
    return rows.length > 0 ? rows[0].roleId : '';
}

export function selectPrivateRoleId(rows: readonly IChatRole[], current: string, selfId: string): string {
    const id = toIdString(current);
    if (id && id !== selfId && !isSystemRoleId(id)) return id;
    return nextPrivateRoleId(rows, id === selfId ? '' : id);
}

export function normalizeFriendAsRole(raw: unknown): IChatRole | null {
    return toRole(raw, 'friendId');
}

export function normalizeFriends(raw: unknown): IChatRole[] {
    if (!Array.isArray(raw)) return [];
    const out: IChatRole[] = [];
    for (const item of raw) {
        const role = normalizeFriendAsRole(item);
        if (role) out.push(role);
    }
    return out;
}

export const CHAT_THEATER_HEAD_ID = '70003';

export interface IRecruitRow {
    readonly roleId: string;
    readonly name: string;
    readonly img: string;
    readonly level: number;
    readonly power: number;
    readonly serverId: number;
    readonly selectServerId: number;
    readonly battleType: number;
    readonly battleId: number;
    readonly sendTime: number;
}

export const TF_BATTLE_TYPE_CHAPTER = 1;

export function normalizeRecruit(raw: unknown): IRecruitRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const roleId = toIdString(row.roleId);
    if (!roleId) return null;
    return {
        roleId,
        name: typeof row.name === 'string' ? row.name : '',
        img: toIdString(row.img),
        level: num(row.level),
        power: num(row.power),
        serverId: num(row.serverId),
        selectServerId: num(row.selectServerId),
        battleType: num(row.battleType),
        battleId: num(row.battleId),
        sendTime: num(row.sendTime),
    };
}

export function normalizeRecruits(raw: unknown): IRecruitRow[] {
    if (!Array.isArray(raw)) return [];
    const out: IRecruitRow[] = [];
    for (const item of raw) {
        const row = normalizeRecruit(item);
        if (row) out.push(row);
    }
    out.sort((a, b) => a.sendTime - b.sendTime);
    return out;
}

export function isSelfRecruit(row: IRecruitRow, selfId: string): boolean {
    return !!selfId && row.roleId === selfId;
}

export function formatStageName(chapterName: string, stage: number): string {
    if (!chapterName) return '';
    return chapterName.replace('-', `-${stage}`);
}

export function fallbackStageName(chapter: number): string {
    return `第${chapter % 10000}层`;
}

export function hasUnread(messages: readonly IChatMessage[], lastReadTime: number): boolean {
    return messages.some((message) => isAfterRead(message.sendTime, lastReadTime));
}

function isAfterRead(sendTime: number, lastReadTime: number): boolean {
    const sendMs = sendTime < 1e12 ? sendTime * 1000 : sendTime;
    const readMs = lastReadTime < 1e12 ? lastReadTime * 1000 : lastReadTime;
    return sendMs > readMs;
}

export const EMOJI_COUNT = 44;

export function emojiTags(): string[] {
    const out: string[] = [];
    for (let i = 0; i < EMOJI_COUNT; i++) out.push(String(i));
    return out;
}

export function parseEmoji(text: string, srcOf: (index: number) => string): string {
    if (!text) return '';
    return text.replace(/\[:(\d+)\]/g, (whole: string, indexText: string) => {
        const index = Number(indexText);
        if (!Number.isInteger(index) || index < 0 || index >= EMOJI_COUNT) return whole;
        const src = srcOf(index);
        return src ? `<img src='${src}'/>` : whole;
    });
}

export function parseRichText(text: string, srcOf: (index: number) => string): string {
    if (!text) return '';
    const safe = text.replace(/</g, '＜');
    return parseEmoji(safe, srcOf)
        .replace(/\[color=(#[0-9a-fA-F]{6})\]/g, '<color=$1>')
        .replace(/\[\/color\]/g, '</color>');
}

export function atTag(name: string): string {
    return `[color=#00ff00]@${name}[/color]`;
}

export const CHAT_BUBBLE_FONT_SIZE = 24;
export const CHAT_BUBBLE_LINE_HEIGHT = 32;
const CHAT_BUBBLE_MAX_WIDTH = 334;
const CHAT_BUBBLE_MIN_WIDTH = 120;
export const CHAT_BUBBLE_PAD_X = 22;
export const CHAT_BUBBLE_PAD_Y = 14;
const CHAT_BUBBLE_MIN_HEIGHT = 68;

function pad2(value: number): string {
    return value < 10 ? `0${value}` : String(value);
}

export function formatChatTime(sendTime: number, now = Date.now()): string {
    if (!Number.isFinite(sendTime) || sendTime <= 0) return '';
    const ms = sendTime < 1e12 ? sendTime * 1000 : sendTime;
    const date = new Date(ms);
    const today = new Date(now);
    if (!Number.isFinite(date.getTime())) return '';
    const hm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    if (date.getFullYear() === today.getFullYear()
        && date.getMonth() === today.getMonth()
        && date.getDate() === today.getDate()) return hm;
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (date.getFullYear() === yesterday.getFullYear()
        && date.getMonth() === yesterday.getMonth()
        && date.getDate() === yesterday.getDate()) return '昨天';
    if (date.getFullYear() === today.getFullYear()) return `${date.getMonth() + 1}/${date.getDate()} ${hm}`;
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function serverLabelOf(selectServerId: number): string {
    return Number.isFinite(selectServerId) && selectServerId > 0 ? `${selectServerId}服` : '';
}

function plainChatText(text: string, emojiToken = '[表情]'): string {
    if (!text) return '';
    return text
        .replace(/\[color=#[0-9a-fA-F]{6}\]/g, '')
        .replace(/\[\/color\]/g, '')
        .replace(/\[:(\d+)\]/g, emojiToken)
        .replace(/<img[^>]*\/?>/gi, emojiToken)
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ');
}

export function previewText(text: string, maxChars = 16): string {
    const plain = plainChatText(text).replace(/\s+/g, ' ').trim();
    const chars = Array.from(plain);
    if (chars.length <= maxChars) return plain;
    return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

function characterWidth(char: string, fontSize: number): number {
    if (char === ' ') return fontSize * 0.35;
    if (char === '😀') return CHAT_BUBBLE_LINE_HEIGHT;
    const code = char.codePointAt(0) ?? 0;
    return code < 0x2e80 ? fontSize * 0.62 : fontSize;
}

export function chatTextWidth(text: string, fontSize: number): number {
    let width = 0;
    let maxWidth = 0;
    for (const char of plainChatText(text, '😀')) {
        if (char === '\n') {
            maxWidth = Math.max(maxWidth, width);
            width = 0;
        } else {
            width += characterWidth(char, fontSize);
        }
    }
    return Math.max(maxWidth, width);
}

export function chatTextLines(text: string, maxWidth: number, fontSize = CHAT_BUBBLE_FONT_SIZE): number {
    const inner = Math.max(1, maxWidth);
    let lines = 1;
    let width = 0;
    for (const char of plainChatText(text, '😀')) {
        if (char === '\n') {
            lines += 1;
            width = 0;
            continue;
        }
        const next = characterWidth(char, fontSize);
        if (width > 0 && width + next > inner) {
            lines += 1;
            width = 0;
        }
        width += next;
    }
    return lines;
}

export function chatBubbleWidth(text: string, fontSize = CHAT_BUBBLE_FONT_SIZE): number {
    const content = chatTextWidth(text, fontSize) + CHAT_BUBBLE_PAD_X * 2 + 8;
    const clamped = Math.max(CHAT_BUBBLE_MIN_WIDTH, Math.ceil(content));
    return Math.min(CHAT_BUBBLE_MAX_WIDTH, clamped);
}

export function chatBubbleHeight(lines: number): number {
    return Math.max(CHAT_BUBBLE_MIN_HEIGHT, lines * CHAT_BUBBLE_LINE_HEIGHT + 32);
}

export interface IChatBubbleMetrics {
    readonly width: number;
    readonly lines: number;
    readonly height: number;
    readonly rowHeight: number;
}

export const CHAT_BUBBLE_TOP = 68;
const CHAT_BUBBLE_BOTTOM = 2;
const CHAT_BUBBLE_MIN_ROW = 166;

export function chatBubbleMetrics(text: string): IChatBubbleMetrics {
    const width = chatBubbleWidth(text);
    const lines = chatTextLines(text, width - CHAT_BUBBLE_PAD_X * 2);
    const height = chatBubbleHeight(lines);
    const rowHeight = Math.max(CHAT_BUBBLE_MIN_ROW, CHAT_BUBBLE_TOP + height + CHAT_BUBBLE_BOTTOM);
    return { width, lines, height, rowHeight };
}

export function chatBubbleRowHeight(text: string): number {
    return chatBubbleMetrics(text).rowHeight;
}

export function unreadCountOf(messages: readonly IChatMessage[], lastReadTime: number, selfId = ''): number {
    let count = 0;
    for (const message of messages) {
        if (selfId && message.speaker.roleId === selfId) continue;
        if (isAfterRead(message.sendTime, lastReadTime)) count += 1;
    }
    return count;
}


