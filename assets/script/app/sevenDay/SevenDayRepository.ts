import type { INetRequestStatus } from '../../core/types/NetResult';

import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount, toIdString, NetRequestStatus } from '../net/RequestGuard';
import {
    RequestSevenDayInfo,
    RequestSevenDayShopBuy,
    RequestSevenDayTakePointReward,
    RequestSevenDayTakeTaskReward,
} from './RequestSevenDayMsg';
import type {
    ISevenDayItemInfo,
    ISevenDayPointRow,
    ISevenDayServerState,
    ISevenDayShopRow,
    ISevenDayTaskRow,
    ISevenDayTaskServerState,
} from './SevenDayTable';
import {
    deriveCurDay,
    deriveEndTimeMs,
    deriveTaskMaxDay,
    EMPTY_SEVEN_DAY_STATE,
    parseItemRows,
    parsePointRows,
    parseShopRows,
    parseTaskRows,
    SEVEN_DAY_FALLBACK_MAX_DAY,
} from './SevenDayTable';

import { ITEM_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
export interface ISevenDaySnapshot {
    readonly tasks: readonly ISevenDayTaskRow[];
    readonly shops: readonly ISevenDayShopRow[];
    readonly boxes: readonly ISevenDayPointRow[];
    readonly items: ReadonlyMap<number, ISevenDayItemInfo>;
    readonly state: ISevenDayServerState;
    readonly curDay: number;
    readonly taskMaxDay: number;
    readonly endTimeMs: number;
    readonly now: number;
    readonly version: number;
}

export type SevenDayRequestResult = INetRequestStatus;

export interface ISevenDayWriteResult {
    readonly status: SevenDayRequestResult;
    readonly goods: CmdGoods[];
    readonly aligned: boolean;
}

interface ISevenDayWriteResponse {
    readonly cmdSevenDayInfo?: unknown;
    readonly tlCmdGoods?: CmdGoods[] | null;
}

export interface ISevenDayRepository {
    load(nowMs?: number): Promise<ISevenDaySnapshot>;
    refreshFromServer(caller?: object): Promise<boolean>;
    claimTaskReward(day: number, caller?: object): Promise<ISevenDayWriteResult>;
    buyShop(id: number, caller?: object): Promise<ISevenDayWriteResult>;
    claimBox(resId: number, caller?: object): Promise<ISevenDayWriteResult>;
    reset(): void;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readCreateTimeMs(): number {
    try {
        const rows = CacheMgr.instance.getTlCmdRole() ?? [];
        for (const row of rows) {
            if (!row) continue;
            const ms = Number(toIdString(row.createTime));
            if (Number.isFinite(ms) && ms > 0) return ms;
        }
    } catch (error) {
        console.warn('[SevenDay] 读 CmdRole 缓存失败', error);
    }
    return 0;
}

export function normalizeServerState(info: unknown): ISevenDayServerState {
    if (!info || typeof info !== 'object') return EMPTY_SEVEN_DAY_STATE;
    const raw = info as Record<string, unknown>;

    const pointRaw = (raw.cmdSevenDayPoint ?? null) as Record<string, unknown> | null;
    const point = pointRaw ? toCount(pointRaw.point) : 0;
    const takenBoxIds: number[] = [];
    const ids = pointRaw?.tlIds;
    if (Array.isArray(ids)) {
        for (const id of ids) takenBoxIds.push(toCount(id));
    }

    const tasks = new Map<number, ISevenDayTaskServerState>();
    const taskList = raw.tlCmdTask;
    if (Array.isArray(taskList)) {
        for (const item of taskList) {
            if (!item || typeof item !== 'object') continue;
            const row = item as Record<string, unknown>;
            const resId = toCount(row.resId);
            if (resId <= 0) continue;
            tasks.set(resId, { count: toCount(row.count), rewardState: toCount(row.rewardState) });
        }
    }

    const shops = new Map<number, number>();
    const shopList = raw.tlCmdSevenDayShop;
    if (Array.isArray(shopList)) {
        for (const item of shopList) {
            if (!item || typeof item !== 'object') continue;
            const row = item as Record<string, unknown>;
            const id = toCount(row.id);
            if (id <= 0) continue;
            shops.set(id, toCount(row.buyTimes));
        }
    }

    return { point, takenBoxIds, tasks, shops };
}

export class RuntimeSevenDayRepository implements ISevenDayRepository {
    private state: ISevenDayServerState = EMPTY_SEVEN_DAY_STATE;
    private version = 0;
    private itemRowsSource: readonly unknown[] | null = null;
    private itemsCache: ReadonlyMap<number, ISevenDayItemInfo> | null = null;

    async load(nowMs: number = Date.now()): Promise<ISevenDaySnapshot> {
        const [taskRows, shopRows, pointRows, itemRows] = await Promise.all([
            readRows('sevenDayTask'),
            readRows('sevenDayShop'),
            readRows('sevenDayPoint'),
            readRows(ITEM_TABLE),
        ]);

        const tasks = parseTaskRows(taskRows);
        const shops = parseShopRows(shopRows);
        const boxes = parsePointRows(pointRows);
        const createTimeMs = readCreateTimeMs();
        const taskMaxDay = deriveTaskMaxDay(tasks, shops);

        return {
            tasks,
            shops,
            boxes,
            items: this.parseItems(itemRows),
            state: this.state,
            curDay: deriveCurDay(createTimeMs, nowMs),
            taskMaxDay,
            endTimeMs: deriveEndTimeMs(createTimeMs, taskMaxDay > 0 ? taskMaxDay : SEVEN_DAY_FALLBACK_MAX_DAY),
            now: nowMs,
            version: this.version,
        };
    }

    private parseItems(rows: readonly unknown[]): ReadonlyMap<number, ISevenDayItemInfo> {
        if (this.itemsCache && this.itemRowsSource === rows) return this.itemsCache;
        const parsed = parseItemRows(rows);
        this.itemRowsSource = rows;
        this.itemsCache = parsed;
        return parsed;
    }

    reset(): void {
        this.state = EMPTY_SEVEN_DAY_STATE;
        this.version += 1;
    }

    async refreshFromServer(caller?: object): Promise<boolean> {
        let applied = false;
        const status = await GameNet.sendRequest(
            () => new RequestSevenDayInfo({}, caller, (rsp) => {
                if (!rsp || !rsp.cmdSevenDayInfo) return;
                this.applyServerInfo(rsp.cmdSevenDayInfo);
                applied = true;
            }),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'SevenDay' },
        );
        return status === NetRequestStatus.Ok && applied;
    }

    async claimTaskReward(day: number, caller?: object): Promise<ISevenDayWriteResult> {
        return this.writeRequest(
            (cb) => new RequestSevenDayTakeTaskReward({ day }, caller, cb),
            '领取任务奖励',
            caller,
        );
    }

    async buyShop(id: number, caller?: object): Promise<ISevenDayWriteResult> {
        return this.writeRequest(
            (cb) => new RequestSevenDayShopBuy({ id }, caller, cb),
            '购买商品',
            caller,
        );
    }

    async claimBox(resId: number, caller?: object): Promise<ISevenDayWriteResult> {
        return this.writeRequest(
            (cb) => new RequestSevenDayTakePointReward({ resId }, caller, cb),
            '领取积分宝箱',
            caller,
        );
    }

    private async writeRequest(
        build: (cb: (rsp: ISevenDayWriteResponse | null | undefined) => void) => unknown,
        label: string,
        caller?: object,
    ): Promise<ISevenDayWriteResult> {
        let applied = false;
        let goods: CmdGoods[] = [];
        const callback = (rsp: ISevenDayWriteResponse | null | undefined): void => {
            if (!rsp || !rsp.cmdSevenDayInfo) return;
            this.applyServerInfo(rsp.cmdSevenDayInfo);
            goods = rsp.tlCmdGoods ?? [];
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => build(callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: `SevenDay:${label}` },
        );
        if (status === NetRequestStatus.Ok && applied) {
            return { status: NetRequestStatus.Ok, goods, aligned: true };
        }
        const aligned = await this.refreshFromServer(caller);
        const resultStatus = status === NetRequestStatus.Ok ? NetRequestStatus.Failed : status;
        return { status: resultStatus, goods: [], aligned };
    }

    applyServerInfo(info: unknown): void {
        if (!info) return;
        this.state = normalizeServerState(info);
        this.version += 1;
    }
}

export const sevenDayRepository: ISevenDayRepository = new RuntimeSevenDayRepository();
