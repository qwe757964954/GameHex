import type { INetRequestStatus } from '../../core/types/NetResult';

import { GAME_CONFIG_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { friendFingerprint, IFriendConfig, IFriendPatch, IFriendRow, leftTimes, normalizeFriendRow, normalizeFriendRows, parseFriendConfig, pickPatchedCmd, readFriendCounters, SearchParseEvent, sentCount, takenCount, SearchParse } from './FriendTable';
import {
    RequestdFriendAgreeOneKey,
    RequestdFriendRefreshSuggest,
    RequestdFriendRefuseOneKey,
    RequestFriendBlackRemove,
    RequestFriendGetEnd,
    RequestFriendGetEndOneKey,
    RequestFriendsAdd,
    RequestFriendsApply,
    RequestFriendsBlack,
    RequestFriendSendEnd,
    RequestFriendSendEndOneKey,
    RequestFriendsRefuse,
    RequestFriendsRemove,
    RequestFriendsSearch,
} from './RequestFriendMsg';

export interface IFriendSnapshot {
    readonly friendRows: readonly IFriendRow[];
    readonly applyRows: readonly IFriendRow[];
    readonly blackRows: readonly IFriendRow[];
    readonly suggestRows: readonly IFriendRow[];
    readonly appliedIds: ReadonlySet<string>;
    readonly config: IFriendConfig;
    readonly leftSendTimes: number;
    readonly leftGetTimes: number;
    readonly selfId: string;
    readonly selfName: string;
    readonly now: number;
}

export type FriendRequestResult = INetRequestStatus;

export interface IFriendRepository {
    load(nowMs?: number): Promise<IFriendSnapshot>;

    apply(targetId: string, caller?: object): Promise<FriendRequestResult>;
    agree(targetId: string, caller?: object): Promise<FriendRequestResult>;
    refuse(targetId: string, caller?: object): Promise<FriendRequestResult>;
    remove(targetIds: readonly string[], caller?: object): Promise<FriendRequestResult>;
    black(targetId: string, caller?: object): Promise<FriendRequestResult>;
    blackRemove(targetId: string, caller?: object): Promise<FriendRequestResult>;

    search(parsed: SearchParseEvent, caller?: object): Promise<FriendRequestResult>;
    refreshSuggest(caller?: object): Promise<FriendRequestResult>;

    getEnd(targetId: string, caller?: object): Promise<FriendRequestResult>;
    getEndOneKey(caller?: object): Promise<FriendRequestResult>;
    sendEnd(targetId: string, caller?: object): Promise<FriendRequestResult>;
    sendEndOneKey(caller?: object): Promise<FriendRequestResult>;

    agreeOneKey(caller?: object): Promise<FriendRequestResult>;
    refuseOneKey(caller?: object): Promise<FriendRequestResult>;

    resetSession(): void;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readCacheRows(table: 'CmdFriend' | 'CmdFriendApply' | 'CmdFriendBlack'): unknown[] {
    try {
        const cache = CacheMgr.instance;
        if (table === 'CmdFriend') return cache.getTlCmdFriend();
        if (table === 'CmdFriendApply') return cache.getTlCmdFriendApply();
        return cache.getTlCmdFriendBlack();
    } catch (error) {
        console.warn(`[Friend] 读 ${table} 缓存失败`, error);
        return [];
    }
}

function readRole(): unknown {
    try {
        for (const row of CacheMgr.instance.getTlCmdRole()) {
            if (row) return row;
        }
    } catch (error) {
        console.warn('[Friend] 读 CmdRole 缓存失败', error);
    }
    return null;
}

export class RuntimeFriendRepository implements IFriendRepository {
    private suggestRaw: unknown[] = [];

    private readonly appliedIds = new Set<string>();

    private readonly localPatches = new Map<string, IFriendPatch>();

    async load(nowMs: number = Date.now()): Promise<IFriendSnapshot> {
        const config = parseFriendConfig(await readRows(GAME_CONFIG_TABLE));

        const role = readRole() as { readonly id?: unknown; readonly name?: unknown } | null;
        const selfId = toIdString(role?.id);
        const selfName = typeof role?.name === 'string' ? role.name : '';

        const friendRows = this.readPatchedRows('CmdFriend');
        const applyRows = normalizeFriendRows(readCacheRows('CmdFriendApply'));
        const blackRows = normalizeFriendRows(readCacheRows('CmdFriendBlack'));
        const suggestRows = normalizeFriendRows(this.suggestRaw);

        const counters = readFriendCounters(role);
        const usedSent = counters.sent === null ? sentCount(friendRows) : counters.sent;
        const usedTaken = counters.taken === null ? takenCount(friendRows) : counters.taken;

        return {
            friendRows,
            applyRows,
            blackRows,
            suggestRows,
            appliedIds: new Set<string>(this.appliedIds),
            config,
            leftSendTimes: leftTimes(config.sendEndTimes, usedSent),
            leftGetTimes: leftTimes(config.takeEndTimes, usedTaken),
            selfId,
            selfName,
            now: nowMs,
        };
    }

    async apply(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request(
            (id) => new RequestFriendsApply({ targetId: id }, caller, () => {
                this.appliedIds.add(id);
            }),
            targetId,
        );
    }

    async agree(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request((id) => new RequestFriendsAdd({ targetId: id }, caller), targetId);
    }

    async refuse(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request((id) => new RequestFriendsRefuse({ targetId: id }, caller), targetId);
    }

    async remove(targetIds: readonly string[], caller?: object): Promise<FriendRequestResult> {
        const ids = this.cleanIds(targetIds);
        if (ids.length === 0) return NetRequestStatus.Failed;
        return this.send(() => new RequestFriendsRemove({ targetId: ids }, caller, () => {
            for (const id of ids) {
                this.appliedIds.delete(id);
                this.localPatches.delete(id);
            }
        }));
    }

    async black(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request((id) => new RequestFriendsBlack({ targetId: id }, caller), targetId);
    }

    async blackRemove(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request((id) => new RequestFriendBlackRemove({ targetId: id }, caller), targetId);
    }

    async search(parsed: SearchParseEvent, caller?: object): Promise<FriendRequestResult> {
        if (parsed.kind !== SearchParse.Id && parsed.kind !== SearchParse.Name) return NetRequestStatus.Failed;
        const body = parsed.kind === SearchParse.Id
            ? { targetId: parsed.id, targetName: '' }
            : { targetId: '0', targetName: parsed.name };
        return this.send(() => new RequestFriendsSearch(body, caller, (rsp) => {
            this.suggestRaw = rsp?.friend ? [rsp.friend] : [];
        }));
    }

    async refreshSuggest(caller?: object): Promise<FriendRequestResult> {
        return this.send(() => new RequestdFriendRefreshSuggest({}, caller, (rsp) => {
            this.suggestRaw = Array.isArray(rsp?.suggestList) ? rsp.suggestList : [];
        }));
    }

    async getEnd(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request(
            () => new RequestFriendGetEnd({ targetId }, caller, (rsp) => this.patchOne(rsp?.friend)),
            targetId,
        );
    }

    async getEndOneKey(caller?: object): Promise<FriendRequestResult> {
        return this.send(() => new RequestFriendGetEndOneKey({}, caller, (rsp) => this.patchMany(rsp?.friendList)));
    }

    async sendEnd(targetId: string, caller?: object): Promise<FriendRequestResult> {
        return this.request(
            () => new RequestFriendSendEnd({ targetId }, caller, (rsp) => this.patchOne(rsp?.friend)),
            targetId,
        );
    }

    async sendEndOneKey(caller?: object): Promise<FriendRequestResult> {
        return this.send(() => new RequestFriendSendEndOneKey({}, caller, (rsp) => this.patchMany(rsp?.friendList)));
    }

    async agreeOneKey(caller?: object): Promise<FriendRequestResult> {
        return this.send(() => new RequestdFriendAgreeOneKey({}, caller));
    }

    async refuseOneKey(caller?: object): Promise<FriendRequestResult> {
        return this.send(() => new RequestdFriendRefuseOneKey({}, caller));
    }

    resetSession(): void {
        this.suggestRaw = [];
        this.appliedIds.clear();
        this.localPatches.clear();
    }

    private request(
        make: (id: string) => any,
        targetId: string,
    ): Promise<FriendRequestResult> {
        const id = toIdString(targetId);
        if (!id) return Promise.resolve(NetRequestStatus.Failed);
        return this.send(() => make(id));
    }

    private cleanIds(ids: readonly string[]): string[] {
        const out: string[] = [];
        for (const raw of ids) {
            const id = toIdString(raw);
            if (id && !out.includes(id)) out.push(id);
        }
        return out;
    }

    private async send(make: () => any): Promise<FriendRequestResult> {
        return GameNet.sendRequest(make, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Friend' });
    }

    private readPatchedRows(table: 'CmdFriend' | 'CmdFriendApply' | 'CmdFriendBlack'): IFriendRow[] {
        const out: IFriendRow[] = [];
        for (const item of readCacheRows(table)) {
            const id = toIdString((item as { friendId?: unknown } | null)?.friendId);
            const patch = id ? this.localPatches.get(id) : undefined;
            const picked = pickPatchedCmd(item, patch);
            if (picked.dropPatch && id) this.localPatches.delete(id);
            const row = normalizeFriendRow(picked.cmd);
            if (row) out.push(row);
        }
        return out;
    }

    private patchOne(cmd: unknown): void {
        const row = normalizeFriendRow(cmd);
        if (!row) return;
        const cached = this.findCached(row.id);
        this.localPatches.set(row.id, {
            cmd,
            baseFingerprint: cached ? friendFingerprint(cached) : '',
        });
    }

    private patchMany(list: unknown): void {
        if (!Array.isArray(list)) return;
        for (const item of list) this.patchOne(item);
    }

    private findCached(friendId: string): unknown | null {
        for (const item of readCacheRows('CmdFriend')) {
            if (toIdString((item as { friendId?: unknown } | null)?.friendId) === friendId) return item;
        }
        return null;
    }
}

export const friendRepository: IFriendRepository = new RuntimeFriendRepository();

export const FRIEND_WRITE_TIMEOUT_MS = WRITE_TIMEOUT_MS;
