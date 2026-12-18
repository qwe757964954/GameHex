import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IGiftItemInfo, IGiftShopRow, IPayChannelRow } from './GiftTable';
import {
    GIFT_SHOP_TYPE,
    normalizePaidChannelIds,
    normalizeShopGoods,
    parseGiftItemRows,
    parseGiftShopRows,
    parsePayChannelRows,
} from './GiftTable';
import { RequestGiftShopBuy } from './RequestGiftMsg';

import { ITEM_TABLE, PAY_CHANNEL_TABLE } from '../../core/config/TableNames';
import type { INetRequestStatus } from '../../core/types/NetResult';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';
export interface IGiftSnapshot {
    readonly shops: readonly IGiftShopRow[];
    readonly payChannels: readonly IPayChannelRow[];
    readonly buyTimes: ReadonlyMap<number, number>;
    readonly items: ReadonlyMap<number, IGiftItemInfo>;
    readonly paidChannelIds: ReadonlySet<number>;
}

export type GiftRequestResult = INetRequestStatus;

export interface IGiftRepository {
    load(): Promise<IGiftSnapshot>;
    buyGift(id: number, caller?: object): Promise<GiftRequestResult>;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readBuyTimes(): ReadonlyMap<number, number> {
    try {
        const shop = CacheMgr.instance.getCmdShop(GIFT_SHOP_TYPE as CmdShopType);
        return normalizeShopGoods(shop);
    } catch (error) {
        console.warn('[Gift] 读 CmdShop 缓存失败', error);
        return new Map<number, number>();
    }
}

function readRole(): unknown {
    try {
        const rows = CacheMgr.instance.getTlCmdRole() ?? [];
        for (const row of rows) {
            if (row) return row;
        }
    } catch (error) {
        console.warn('[Gift] 读 CmdRole 缓存失败', error);
    }
    return null;
}

export class RuntimeGiftRepository implements IGiftRepository {
    async load(): Promise<IGiftSnapshot> {
        const [shopRows, payRows, itemRows] = await Promise.all([
            readRows('giftShop'),
            readRows(PAY_CHANNEL_TABLE),
            readRows(ITEM_TABLE),
        ]);

        return {
            shops: parseGiftShopRows(shopRows),
            payChannels: parsePayChannelRows(payRows),
            buyTimes: readBuyTimes(),
            items: parseGiftItemRows(itemRows),
            paidChannelIds: normalizePaidChannelIds(readRole()),
        };
    }

    async buyGift(id: number, caller?: object): Promise<GiftRequestResult> {
        let applied = false;
        const callback = (rsp: CmdShopBuyRspMsg): void => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestGiftShopBuy(
                { id, cmdShopType: GIFT_SHOP_TYPE as CmdShopType, buyTimes: 1 },
                caller,
                callback,
            ),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Gift' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const giftRepository: IGiftRepository = new RuntimeGiftRepository();
