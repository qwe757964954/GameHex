import { sys } from 'cc';
import type { INetRequestStatus } from '../../core/types/NetResult';
import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { RESOURCE_ICON_ART_ROOT } from '../ArtPaths';
import { cardRepository } from '../card/CardRepository';
import {
    RequestCodeExchange,
    RequestRoleChangeImg,
    RequestRoleChangeName,
    RequestRoleInfoView,
} from '../generated/requestMsg/RequestRoleMsg';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount, toIdString, NetRequestStatus } from '../net/RequestGuard';
import { type IEquipRow, equipPartOf, normalizeEquipRows } from '../role/RoleTable';
import { ROLE_GEM_SOCKET_COUNT } from '../role/RoleTypes';
import type { IOtherEquipEntry } from './PlayerInfoTable';
import {
    buildHeadIdList,
    isHeadUnlocked,
    resolveExpMax,
    resolveSessionServerName,
} from './PlayerInfoTable';

import { EQUIP_TABLE, GAME_CONFIG_TABLE, HEAD_TABLE, ITEM_TABLE, LEVEL_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS_SLOW as READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
export interface IPlayerInfoSnapshot {
    readonly isSelf: boolean;
    readonly roleId: string;
    readonly roleName: string;
    readonly img: number;
    readonly platformImg: string;
    readonly headFrame: number;
    readonly skinId?: number;
    readonly level: number;
    readonly exp: number;
    readonly expMax: number;
    readonly serverId: number;
    readonly serverName: string;
    readonly power: number;
    readonly battleLevel: number;
    readonly unionName: string;
    readonly freeRenameCount: number;
    readonly equip: readonly IOtherEquipEntry[];
}

export interface IHeadEntry {
    readonly id: number;
    readonly icon: string;
    readonly name: string;
    readonly unlocked: boolean;
}

export type PlayerInfoRequestResult = INetRequestStatus;

export interface IOtherInfoResult {
    readonly status: PlayerInfoRequestResult;
    readonly snapshot: IPlayerInfoSnapshot | null;
}

const EMPTY_SNAPSHOT: IPlayerInfoSnapshot = {
    isSelf: true,
    roleId: '',
    roleName: '',
    img: 0,
    platformImg: '',
    headFrame: 0,
    level: 1,
    exp: 0,
    expMax: 0,
    serverId: 0,
    serverName: '',
    power: 0,
    battleLevel: 0,
    unionName: '',
    freeRenameCount: 0,
    equip: [],
};

export interface IRenameCostInfo {
    readonly itemId: number;
    readonly gemCost: number;
    readonly coinResId: number;
    readonly itemIconPath: string;
    readonly coinIconPath: string;
}

const FALLBACK_RENAME_COST: IRenameCostInfo = {
    itemId: 10116,
    gemCost: 500,
    coinResId: 10,
    itemIconPath: '',
    coinIconPath: '',
};

function toText(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function tableNumber(value: unknown, fallback = 0): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function readTable(rows: unknown): readonly Record<string, unknown>[] {
    if (!Array.isArray(rows)) return [];
    return rows.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null);
}

function buildLevelExpMap(rows: readonly Record<string, unknown>[]): Map<number, number> {
    const out = new Map<number, number>();
    for (const row of rows) {
        const lv = tableNumber(row.level, 0);
        if (lv <= 0) continue;
        out.set(lv, resolveExpMax(row));
    }
    return out;
}

export interface IPlayerInfoRepository {
    loadSelf(): Promise<IPlayerInfoSnapshot>;
    loadOther(roleId: string, serverId: number, caller?: object): Promise<IOtherInfoResult>;
    loadHeads(ownedResIds?: ReadonlySet<number> | readonly number[] | null): Promise<readonly IHeadEntry[]>;
    loadRenameCost(): Promise<IRenameCostInfo>;
    rename(name: string, caller?: object): Promise<PlayerInfoRequestResult>;
    changeHead(resId: number, caller?: object): Promise<PlayerInfoRequestResult>;
    redeem(code: string, caller?: object): Promise<PlayerInfoRequestResult>;
}

class PlayerInfoRepositoryImpl implements IPlayerInfoRepository {
    private levelExp: { readonly source: readonly unknown[]; readonly map: Map<number, number> } | null = null;
    private equipTable: { readonly source: readonly unknown[]; readonly byResId: Map<number, IEquipRow> } | null = null;
    private renameCost: { readonly sources: readonly (readonly unknown[])[]; readonly info: IRenameCostInfo } | null = null;

    private async readRawTable(name: string): Promise<readonly unknown[] | null> {
        const cached = RefUtil.instance.tryGetRefAll(name);
        if (Array.isArray(cached)) return cached;
        const rows = await RefUtil.instance.getRefAllAsync(name);
        return Array.isArray(rows) ? rows : null;
    }

    async loadSelf(): Promise<IPlayerInfoSnapshot> {
        const row = CacheMgr.instance.getTlCmdRole()[0];
        if (!row) return { ...EMPTY_SNAPSHOT };

        const level = Math.max(1, toCount(row.lv, 1));
        const exp = Math.max(0, toCount(row.exp));
        const [expMax, power] = await Promise.all([
            this.expMaxOf(level),
            this.readSelfPower(),
        ]);
        const serverId = toCount(row.selectServerId);

        return {
            isSelf: true,
            roleId: toIdString(row.id),
            roleName: toText(row.name),
            img: toCount(row.img),
            platformImg: toText(row.platformImg),
            headFrame: toCount(row.headFrame),
            level,
            exp,
            expMax,
            serverId,
            serverName: this.readSessionServerName(),
            power,
            battleLevel: 0,
            unionName: '',
            freeRenameCount: Math.max(0, toCount(row.freeRenameCount)),
            equip: [],
        };
    }

    async loadOther(roleId: string, serverId: number, caller?: object): Promise<IOtherInfoResult> {
        const targetRoleId = toIdString(roleId);
        if (!targetRoleId) return { status: NetRequestStatus.Failed, snapshot: null };
        let rsp: CmdRoleInfoViewRspMsg | null = null;
        try {
            const status = await GameNet.sendRequest(() =>
                    new RequestRoleInfoView(
                        { roleId: targetRoleId, serverId },
                        caller,
                        (r: CmdRoleInfoViewRspMsg) => { rsp = r ?? null; },
                    ),
                { timeoutMs: READ_TIMEOUT_MS, tag: 'PlayerInfo' },
            );
            if (status !== NetRequestStatus.Ok) return { status, snapshot: null };
        } catch (error) {
            console.warn('[PlayerInfo] 请求他人信息失败', error);
            return { status: NetRequestStatus.Failed, snapshot: null };
        }

        const r = rsp;
        if (!r) return { status: NetRequestStatus.Failed, snapshot: null };

        const equip = await this.equipOf(r.tlCmdEquip);
        const respServerId = toCount(r.selectServerId);

        return {
            status: NetRequestStatus.Ok,
            snapshot: {
                isSelf: false,
                roleId: toIdString(r.roleId),
                roleName: toText(r.roleName),
                img: toCount(r.img),
                platformImg: toText(r.platformImg),
                headFrame: toCount(r.headFrame),
                skinId: toCount(r.skinId),
                level: Math.max(1, r.level ?? 1),
                exp: 0,
                expMax: 0,
                serverId: respServerId > 0 ? respServerId : serverId,
                serverName: '',
                power: r.power ?? 0,
                battleLevel: r.battleLevel ?? 0,
                unionName: toText(r.unionInfo?.name),
                freeRenameCount: 0,
                equip,
            },
        };
    }

    async loadHeads(ownedResIds?: ReadonlySet<number> | readonly number[] | null): Promise<readonly IHeadEntry[]> {
        let rows: readonly Record<string, unknown>[] = [];
        try {
            rows = readTable(await RefUtil.instance.getRefAllAsync(HEAD_TABLE));
        } catch (error) {
            console.warn('[PlayerInfo] 读 head 表失败', error);
        }

        const all: IHeadEntry[] = [];
        const ids: number[] = [];
        for (const row of rows) {
            const id = Math.floor(tableNumber(row.resId, 0));
            if (id <= 0) continue;
            ids.push(id);
            all.push({
                id,
                icon: toText(row.icon),
                name: toText(row.name),
                unlocked: ownedResIds ? isHeadUnlocked(id, ownedResIds) : true,
            });
        }
        const ordered = buildHeadIdList('', ids);
        const byId = new Map(all.map((e) => [e.id, e]));
        return ordered.map((id) => byId.get(id)).filter((e): e is IHeadEntry => !!e);
    }

    async loadRenameCost(): Promise<IRenameCostInfo> {
        let gameRows: readonly unknown[] | null = null;
        let itemRows: readonly unknown[] | null = null;
        let propRows: readonly unknown[] | null = null;
        try {
            gameRows = await this.readRawTable(GAME_CONFIG_TABLE);
        } catch (error) {
            console.warn('[PlayerInfo] 读 gameConfig 改名配置失败', error);
        }
        try {
            itemRows = await this.readRawTable(ITEM_TABLE);
        } catch (error) {
            console.warn('[PlayerInfo] 读 item 表失败', error);
        }
        try {
            propRows = await this.readRawTable(ROLE_PROPERTY_TABLE);
        } catch (error) {
            console.warn('[PlayerInfo] 读 roleProperty 表失败', error);
        }

        const cached = this.renameCost;
        if (cached && gameRows && itemRows && propRows
            && cached.sources[0] === gameRows && cached.sources[1] === itemRows && cached.sources[2] === propRows) {
            return cached.info;
        }

        const gameTable = readTable(gameRows);
        let itemId = FALLBACK_RENAME_COST.itemId;
        let gemCost = FALLBACK_RENAME_COST.gemCost;
        const itemRow = gameTable.find((row) => toText(row.key) === 'renameItemId');
        const gemRow = gameTable.find((row) => toText(row.key) === 'renameCostGem');
        itemId = tableNumber(itemRow?.value, itemId);
        gemCost = tableNumber(gemRow?.value, gemCost);

        const itemTable = readTable(itemRows);
        const iconRow = itemTable.find((row) => tableNumber(row.resId, 0) === itemId);
        const itemIconPath = toText(iconRow?.icon);

        const propTable = readTable(propRows);
        const coinRow = propTable.find((row) => toText(row.key) === 'coin');
        const coinResId = tableNumber(coinRow?.resId, FALLBACK_RENAME_COST.coinResId);
        const coinName = toText(coinRow?.icon);

        const info: IRenameCostInfo = {
            itemId,
            gemCost,
            coinResId,
            itemIconPath,
            coinIconPath: coinName ? `${RESOURCE_ICON_ART_ROOT}/${coinName}` : '',
        };
        if (gameRows && itemRows && propRows) {
            this.renameCost = { sources: [gameRows, itemRows, propRows], info };
        }
        return info;
    }

    async rename(name: string, caller?: object): Promise<PlayerInfoRequestResult> {
        return this.send(() => new RequestRoleChangeName({ name }, caller, () => undefined));
    }

    async changeHead(resId: number, caller?: object): Promise<PlayerInfoRequestResult> {
        return this.send(() => new RequestRoleChangeImg({ resId }, caller, () => undefined));
    }

    async redeem(code: string, caller?: object): Promise<PlayerInfoRequestResult> {
        return this.send(() => new RequestCodeExchange(
            { code },
            caller,
            (rsp) => FW.ShowReward(rsp?.tlReward ?? []),
        ));
    }

    private async equipOf(rawList: unknown): Promise<readonly IOtherEquipEntry[]> {
        if (!Array.isArray(rawList) || rawList.length === 0) return [];
        let source: readonly unknown[] | null;
        try {
            source = await this.readRawTable(EQUIP_TABLE);
        } catch (error) {
            console.warn('[PlayerInfo] 读 equip 表失败', error);
            return [];
        }
        if (!source) return [];
        if (!this.equipTable || this.equipTable.source !== source) {
            this.equipTable = { source, byResId: normalizeEquipRows(readTable(source)) };
        }
        const equipByResId = this.equipTable.byResId;
        const out: IOtherEquipEntry[] = [];
        for (const raw of rawList) {
            const part = equipPartOf(raw, equipByResId);
            if (!part) continue;
            const level = tableNumber((raw as Record<string, unknown> | null)?.level, 0);
            const gems = (raw as CmdEquipLook).tlCmdGemInfo;
            const gemOrders = Array.isArray(gems) ? gems.filter(gem => gem &&
                /^[1-9]\d*$/.test(toIdString(gem.gemId)) && Number.isInteger(gem.order) &&
                gem.order > 0 && gem.order <= ROLE_GEM_SOCKET_COUNT).map(gem => gem.order) : undefined;
            out.push({
                slot: part.type,
                equipId: part.equipId,
                icon: part.icon,
                quality: part.quality,
                level: Math.max(0, Math.floor(level)),
                gemCount: part.gemCount,
                ...(gemOrders ? { gemOrders } : {}),
            });
        }
        return out;
    }

    private async expMaxOf(level: number): Promise<number> {
        let source: readonly unknown[] | null;
        try {
            source = await this.readRawTable(LEVEL_TABLE);
        } catch (error) {
            console.warn('[PlayerInfo] 读 level 表失败', error);
            return 0;
        }
        if (!source) return 0;
        if (!this.levelExp || this.levelExp.source !== source) {
            this.levelExp = { source, map: buildLevelExpMap(readTable(source)) };
        }
        return this.levelExp.map.get(level + 1) ?? 0;
    }

    private readSessionServerName(): string {
        try {
            return resolveSessionServerName(sys.localStorage?.getItem('login_session'));
        } catch {
            return '';
        }
    }

    private async readSelfPower(): Promise<number> {
        const cached = cardRepository.getCachedLineupPower();
        if (cached !== null && cached > 0) return cached;
        try {
            return await cardRepository.loadLineupPower();
        } catch {
            return 0;
        }
    }

    private async send(make: () => unknown): Promise<PlayerInfoRequestResult> {
        return GameNet.sendRequest(make, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'PlayerInfo' });
    }
}

export const playerInfoRepository: IPlayerInfoRepository = new PlayerInfoRepositoryImpl();
