import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { ITEM_TABLE, PAY_CHANNEL_TABLE } from '../../core/config/TableNames';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IFirstRechargeItemInfo } from './FirstRechargeArt';
import type {
    IFirstRechargeState,
    IFirstRechargeTier,
} from './FirstRechargeTable';
import {
    buildPriceResolver,
    buildStateMap,
    buildTiers,
} from './FirstRechargeTable';
import {
    RequestFirstRechargeBuy,
    RequestFirstRechargeOpen,
    RequestFirstRechargeReward,
} from './RequestFirstRechargeMsg';
import { NetRequestStatus } from '../net/RequestGuard';

export interface IFirstRechargeSnapshot {
    readonly tiers: readonly IFirstRechargeTier[];
    readonly states: ReadonlyMap<number, IFirstRechargeState>;
    readonly items: ReadonlyMap<number, IFirstRechargeItemInfo>;
    readonly now: number;
}

export type FirstRechargeRequestResult = NetRequestStatus;

export interface IFirstRechargeRepository {
    load(nowMs?: number): Promise<IFirstRechargeSnapshot>;
    refreshFromServer(caller?: object): Promise<boolean>;
    buy(rmb: number, caller?: object): Promise<FirstRechargeRequestResult>;
    claim(id: number, day: number, caller?: object): Promise<FirstRechargeRequestResult>;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function parseItemInfo(value: unknown): IFirstRechargeItemInfo | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const resId = Number(row.resId);
    if (!Number.isSafeInteger(resId) || resId <= 0) return null;
    const quality = Number(row.quality);
    return {
        resId,
        name: typeof row.name === 'string' ? row.name : '',
        icon: typeof row.icon === 'string' ? row.icon : '',
        quality: Number.isFinite(quality) ? quality : 1,
    };
}

export class RuntimeFirstRechargeRepository implements IFirstRechargeRepository {
    async load(nowMs: number = Date.now()): Promise<IFirstRechargeSnapshot> {
        const [tierRows, payRows, itemRows] = await Promise.all([
            readRows('firstRechargeNew'),
            readRows(PAY_CHANNEL_TABLE),
            readRows(ITEM_TABLE),
        ]);

        const tiers = buildTiers(tierRows, buildPriceResolver(payRows));

        const items = new Map<number, IFirstRechargeItemInfo>();
        for (const row of itemRows) {
            const info = parseItemInfo(row);
            if (info && !items.has(info.resId)) items.set(info.resId, info);
        }

        return { tiers, states: this.readStates(), items, now: nowMs };
    }

    private readStates(): Map<number, IFirstRechargeState> {
        const infos: unknown[] = [];
        for (const bucket of CacheMgr.instance.getTlCmdFirstRechargeNew()) {
            const list = bucket?.infos;
            if (!list) continue;
            for (const info of list) infos.push(info);
        }
        return buildStateMap(infos);
    }

    async refreshFromServer(caller?: object): Promise<boolean> {
        return await GameNet.sendRequest(() => new RequestFirstRechargeOpen({}, caller), { tag: 'FirstRecharge' }) === NetRequestStatus.Ok;
    }

    async buy(rmb: number, caller?: object): Promise<FirstRechargeRequestResult> {
        let ret = false;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestFirstRechargeBuy({ id: rmb }, caller, (rsp) => { ret = rsp?.ret === true; }),
                { tag: 'FirstRecharge' },
            );
            if (status !== NetRequestStatus.Ok) return status;
        } catch (error) {
            console.warn('[FirstRecharge] 购买请求失败', error);
            return NetRequestStatus.Failed;
        }
        if (!ret) return NetRequestStatus.Failed;
        FW.pay(rmb, 'common', 0);
        return NetRequestStatus.Ok;
    }

    async claim(id: number, day: number, caller?: object): Promise<FirstRechargeRequestResult> {
        let ret = false;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestFirstRechargeReward(
                    { id, day },
                    caller,
                    (rsp) => {
                        ret = rsp?.ret === true;
                        const goods = rsp?.tlCmdGoods;
                        if (ret && goods) FW.ShowReward(goods);
                    },
                ),
                { tag: 'FirstRecharge' },
            );
            if (status !== NetRequestStatus.Ok) return status;
        } catch (error) {
            console.warn('[FirstRecharge] 领取请求失败', error);
            return NetRequestStatus.Failed;
        }
        return ret ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const firstRechargeRepository: IFirstRechargeRepository = new RuntimeFirstRechargeRepository();
