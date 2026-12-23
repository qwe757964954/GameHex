import type { INetRequestStatus } from '../../core/types/NetResult';
import { sys } from 'cc';

import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import {
    ChatChannel,
    chatKey,
    fallbackStageName,
    filterPrivateHeads,
    formatStageName,
    IChatMessage,
    IChatRole,
    IRecruitRow,
    isPrivateChannel,
    normalizeMessage,
    normalizeMessages,
    normalizeRecruits,
    selectPrivateRoleId,
    TF_BATTLE_TYPE_CHAPTER,
} from './ChatTable';
import {
    RequestChatDelTarget,
    RequestChatInit,
    RequestChatSend,
    RequestTeamRecruitInit,
} from './RequestChatMsg';

import { GUANKA_REWARD_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
export interface IChatPageData {
    readonly channel: number;
    readonly id: number;
    readonly page: number;
    readonly list: readonly IChatMessage[];
}

export interface IRecruitView extends IRecruitRow {
    readonly stageName: string;
}

export interface IChatSnapshot {
    readonly selfId: string;
    readonly heads: readonly IChatRole[];
    readonly selectedRoleId: string;
    readonly joinedUnion: boolean;
    readonly page: IChatPageData;
    readonly recruits: readonly IRecruitView[];
    readonly lastRead: ReadonlyMap<string, number>;
}

export type ChatRequestResult = INetRequestStatus;

export interface IChatRepository {
    load(channel: number, selectedRoleId: string): Promise<IChatSnapshot>;

    initChannel(channel: number, id: number, page: number, caller?: object): Promise<ChatRequestResult>;
    initRecruits(caller?: object): Promise<ChatRequestResult>;
    sendMessage(channel: number, id: number, content: string, caller?: object): Promise<ChatRequestResult>;
    delTarget(roleId: string, caller?: object): Promise<ChatRequestResult>;

    isInited(channel: number, id: number): boolean;
    isRecruitsFetched(): boolean;
    friendRows(): unknown[];
    messagesOf(channel: number, id: number): readonly IChatMessage[];

    listen(caller: object, onMessage: (channel: number, id: number) => void): void;
    unlisten(caller: object): void;

    readTimeOf(roleId: string): number;
    markRead(roleId: string): void;
    saveRead(): void;
    reset(): void;
}

const READ_KEY_PREFIX = 'chatReadedData';

interface IMutablePage {
    channel: number;
    id: number;
    page: number;
    list: IChatMessage[];
}

function readStorage(key: string): Record<string, number> {
    try {
        const raw = sys.localStorage.getItem(key);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object') return {};
        const out: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
        }
        return out;
    } catch (error) {
        console.warn('[Chat] 读已读缓存失败', error);
        return {};
    }
}

function writeStorage(key: string, value: Record<string, number>): void {
    try {
        sys.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.warn('[Chat] 写已读缓存失败', error);
    }
}

export class RuntimeChatRepository implements IChatRepository {
    private readonly pages = new Map<string, IMutablePage>();

    private readonly inited = new Set<string>();

    private recruitsRaw: unknown[] = [];

    private recruitsFetched = false;

    private readonly stageNames = new Map<string, string>();

    private readed: Record<string, number> | null = null;

    private readOwnerId = '';

    private readDirty = false;

    private readonly listeners = new Map<object, (channel: number, id: number) => void>();

    private broadcaster: object | null = null;

    async load(channel: number, selectedRoleId: string): Promise<IChatSnapshot> {
        const selfId = this.selfId();
        const heads = filterPrivateHeads(this.cachedChatRoles(), selfId);
        const selected = selectPrivateRoleId(heads, selectedRoleId, selfId);
        const key = chatKey(channel, isPrivateChannel(channel) ? Number(selected || 0) : 0);
        return {
            selfId,
            heads,
            selectedRoleId: selected,
            joinedUnion: this.joinedUnion(),
            page: this.pageOf(key, channel),
            recruits: await this.buildRecruits(),
            lastRead: new Map(Object.entries(this.readedMap())),
        };
    }

    isInited(channel: number, id: number): boolean {
        return this.inited.has(chatKey(channel, id));
    }

    isRecruitsFetched(): boolean {
        return this.recruitsFetched;
    }

    friendRows(): unknown[] {
        try {
            return CacheMgr.instance.getTlCmdFriend() ?? [];
        } catch (error) {
            console.warn('[Chat] 读 CmdFriend 缓存失败', error);
            return [];
        }
    }

    messagesOf(channel: number, id: number): readonly IChatMessage[] {
        return this.pageOf(chatKey(channel, id), channel).list;
    }

    private async buildRecruits(): Promise<IRecruitView[]> {
        const rows = normalizeRecruits(this.recruitsRaw);
        const out: IRecruitView[] = [];
        for (const row of rows) {
            out.push({ ...row, stageName: await this.stageNameOf(row) });
        }
        return out;
    }

    private async stageNameOf(row: IRecruitRow): Promise<string> {
        const key = `${row.battleType}_${row.battleId}`;
        const hit = this.stageNames.get(key);
        if (hit !== undefined) return hit;
        const name = await this.resolveStageName(row);
        this.stageNames.set(key, name);
        return name;
    }

    private async resolveStageName(row: IRecruitRow): Promise<string> {
        try {
            const reward = await RefUtil.instance.getRefAsync(GUANKA_REWARD_TABLE, 'level', row.battleId) as
                { chapter?: unknown; stage?: unknown } | null;
            const chapter = Number((reward?.chapter as number) ?? 0);
            const stage = Number((reward?.stage as number) ?? 0);
            if (!chapter) return fallbackStageName(row.battleId);

            if (row.battleType === TF_BATTLE_TYPE_CHAPTER) {
                const chapterRow = await RefUtil.instance.getRefAsync('guankaChapter', 'chapter', chapter) as
                    { chapterName?: unknown } | null;
                const chapterName = typeof chapterRow?.chapterName === 'string' ? chapterRow.chapterName : '';
                if (chapterName) return formatStageName(chapterName, stage);
            }
            return fallbackStageName(chapter);
        } catch (error) {
            console.warn('[Chat] 关卡名解析失败', error);
            return fallbackStageName(row.battleId);
        }
    }

    private pageOf(key: string, channel: number): IChatPageData {
        const hit = this.pages.get(key);
        if (hit) return hit;
        return { channel, id: 0, page: 0, list: [] };
    }

    private selfId(): string {
        try {
            const rows = CacheMgr.instance.getTlCmdRole() ?? [];
            for (const row of rows) {
                const id = toIdString((row as { id?: unknown } | null)?.id);
                if (id) return id;
            }
        } catch (error) {
            console.warn('[Chat] 读 CmdRole 失败', error);
        }
        return '';
    }

    private cachedChatRoles(): unknown[] {
        try {
            return CacheMgr.instance.getTlCmdChatRole() ?? [];
        } catch (error) {
            console.warn('[Chat] 读 CmdChatRole 缓存失败', error);
            return [];
        }
    }

    private joinedUnion(): boolean {
        try {
            const rows = CacheMgr.instance.getTlCmdUnion() ?? [];
            return rows.length > 0;
        } catch (error) {
            console.warn('[Chat] 读 CmdUnion 缓存失败', error);
            return false;
        }
    }

    private readedMap(): Record<string, number> {
        if (this.readed) return this.readed;
        const selfId = this.selfId();
        if (!selfId) return {};
        this.readOwnerId = selfId;
        this.readed = readStorage(READ_KEY_PREFIX + selfId);
        return this.readed;
    }

    readTimeOf(roleId: string): number {
        return this.readedMap()[roleId] ?? 0;
    }

    markRead(roleId: string): void {
        if (!roleId) return;
        this.readedMap()[roleId] = Date.now();
        this.readDirty = true;
    }

    saveRead(): void {
        if (!this.readDirty || !this.readed) return;
        const selfId = this.readOwnerId || this.selfId();
        if (!selfId) return;
        this.readDirty = false;
        writeStorage(READ_KEY_PREFIX + selfId, this.readed);
    }

    reset(): void {
        this.saveRead();
        this.pages.clear();
        this.inited.clear();
        this.recruitsRaw = [];
        this.recruitsFetched = false;
        this.stageNames.clear();
        this.readed = null;
        this.readOwnerId = '';
        this.readDirty = false;
        for (const caller of Array.from(this.listeners.keys())) this.unlisten(caller);
    }

    listen(caller: object, onMessage: (channel: number, id: number) => void): void {
        this.listeners.set(caller, onMessage);
        if (this.broadcaster) return;
        this.broadcaster = {};
        GameNet.instance.addEvent('CmdChatBroMsg', this.broadcaster, (msg: any) => this.onBroadcast(msg));
    }

    unlisten(caller: object): void {
        this.listeners.delete(caller);
        if (this.listeners.size === 0 && this.broadcaster) {
            GameNet.instance.removeCallerEvent(this.broadcaster);
            this.broadcaster = null;
        }
    }

    private onBroadcast(raw: any): void {
        const channel = Number(raw?.channel ?? 0);
        const message = normalizeMessage(raw?.content);
        if (!message) return;
        const objectId = Number(toIdString(raw?.id) || 0);
        const key = chatKey(channel, objectId);
        const hit = this.pages.get(key);
        if (hit) {
            hit.list.push(message);
        } else {
            this.pages.set(key, { channel, id: objectId, page: 1, list: [message] });
        }
        for (const fn of this.listeners.values()) fn(channel, objectId);
    }

    async initChannel(channel: number, id: number, page: number, caller?: object): Promise<ChatRequestResult> {
        const key = chatKey(channel, id);
        this.inited.add(key);
        try {
            const result = await this.send(() => new RequestChatInit(
                { channel, page, id: id ? String(id) : '0' } as never,
                caller,
                (rsp: any) => {
                    const rspChannel = Number(rsp?.channel ?? channel);
                    const rspId = Number(toIdString(rsp?.id) || 0) || id;
                    this.pages.set(chatKey(rspChannel, rspId), {
                        channel: rspChannel,
                        id: rspId,
                        page: Number(rsp?.page ?? page),
                        list: normalizeMessages(rsp?.list),
                    });
                },
            ), READ_TIMEOUT_MS);
            if (result !== NetRequestStatus.Ok) this.inited.delete(key);
            return result;
        } catch (error) {
            this.inited.delete(key);
            throw error;
        }
    }

    async initRecruits(caller?: object): Promise<ChatRequestResult> {
        this.recruitsFetched = true;
        try {
            const result = await this.send(() => new RequestTeamRecruitInit(
                {} as never,
                caller,
                (rsp: any) => {
                    this.recruitsRaw = rsp?.infoList?.recruitList ?? [];
                },
            ), READ_TIMEOUT_MS);
            if (result !== NetRequestStatus.Ok) this.recruitsFetched = false;
            return result;
        } catch (error) {
            this.recruitsFetched = false;
            throw error;
        }
    }

    async sendMessage(channel: number, id: number, content: string, caller?: object): Promise<ChatRequestResult> {
        const text = content.trim();
        if (!text) return NetRequestStatus.Failed;
        return this.send(() => new RequestChatSend(
            { channel, content: text, id: id ? String(id) : '0' } as never,
            caller,
        ), WRITE_TIMEOUT_MS);
    }

    async delTarget(roleId: string, caller?: object): Promise<ChatRequestResult> {
        const id = toIdString(roleId);
        if (!id) return NetRequestStatus.Failed;
        return this.send(() => new RequestChatDelTarget(
            { id } as never,
            caller,
            () => {
                const key = chatKey(ChatChannel.Private, Number(id));
                this.pages.delete(key);
                this.inited.delete(key);
            },
        ), WRITE_TIMEOUT_MS);
    }

    private async send(make: () => any, timeoutMs: number): Promise<ChatRequestResult> {
        return GameNet.sendRequest(make, { timeoutMs, tag: 'Chat' });
    }
}

export const chatRepository: IChatRepository = new RuntimeChatRepository();


