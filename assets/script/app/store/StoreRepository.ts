import type { INetRequestStatus } from '../../core/types/NetResult';

import { asRow } from '../../core/table/RowParse';
import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { countItem } from '../card/ItemBag';
import { GEM_QUALITY_TABLE, gemQualityIconPath, parseGemQualityRows } from '../common/GemReward';
import { readRefRows } from '../common/TableRead';
import { RequestRoleGuanKaGiftBuy, RequestRoleWatchAdvert } from '../generated/requestMsg/RequestRoleMsg';
import { rolePropertyAmount } from '../league/LeagueTable';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount } from '../net/RequestGuard';
import { RequestShopBuy } from '../net/RequestShopMsg';
import { storeAdLimit } from './StoreAd';
import {
    nextBuyTimeSeconds,
    parseGemBoxRewardRows,
    type IGemBoxCostRow,
    type IGemBoxRewardRow,
    type IShopCostRow,
} from './StoreCostTable';
import type { IStoreProbabilityGemMeta, IStoreProbabilityItemMeta } from './StoreProbability';

export { RequestShopBuy };

export const STORE_SHOP_TYPE = {
    gemBox: 1,
    resource: 2,
    gold: 4,
} as const;

export type StoreRequestResult = INetRequestStatus;

import { ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';

import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
const TABLE_GEM_BOX = 'gemBox';
const TABLE_GOLD_SHOP = 'goldShop';
const TABLE_RESOURCE_SHOP = 'resourceShop';
const TABLE_GUANKA_GIFT = 'guankaGift';
const TABLE_ROLE_PROPERTY = ROLE_PROPERTY_TABLE;
const TABLE_ITEM = ITEM_TABLE;
const TABLE_AD = 'ad';

export interface IStoreGemBoxRow extends IGemBoxCostRow {
    readonly rewards: readonly IGemBoxRewardRow[];
    readonly rareRewards: readonly IGemBoxRewardRow[];
}

export interface IStoreGuanKaGiftRow {
    readonly id: number;
    readonly level: number;
    readonly cost: number;
    readonly priceType: number;
    readonly limit: number;
}

export interface IStoreShopGoodsState {
    readonly buyTimes: number;
    readonly nextBuyTime: number;
}

export interface IStoreRepository {
    readGemBox(id: number): Promise<IStoreGemBoxRow | null>;
    readGoldShop(id: number): Promise<IShopCostRow | null>;
    readResourceShop(id: number): Promise<IShopCostRow | null>;
    readGuanKaGift(id: number): Promise<IStoreGuanKaGiftRow | null>;

    held(resId: number): Promise<number>;

    shopGoods(cmdShopType: number, id: number): IStoreShopGoodsState;

    guanKaGiftBuyTimes(resId: number): number;

    itemMeta(resId: number): Promise<IStoreProbabilityItemMeta>;

    gemQualityMeta(quality: number): Promise<IStoreProbabilityGemMeta>;

    unenoughTip(resId: number): Promise<string>;

    adRemaining(type: number): Promise<number>;

    draw(cardId: number, tenTimes: boolean, caller?: object): Promise<StoreRequestResult>;
    buyShopGoods(id: number, cmdShopType: number, caller?: object): Promise<StoreRequestResult>;
    watchAd(type: number, caller?: object): Promise<StoreRequestResult>;
    buyGuanKaGift(resId: number, caller?: object): Promise<StoreRequestResult>;
    pay(payChannelId: number): void;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

async function findRowById(table: string, id: number): Promise<Record<string, unknown> | null> {
    for (const raw of await readRows(table)) {
        const row = asRow(raw);
        if (row && Number(row.id) === id) return row;
    }
    return null;
}

function readSelfRoleRow(): unknown {
    const rows = CacheMgr.instance.getTlCmdRole() ?? [];
    let first: unknown = null;
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        if (!first) first = row;
        const id = String((row as { id?: unknown }).id ?? '');
        if (id.length > 0 && id !== '0') return row;
    }
    return first;
}

function adUsed(type: number): number {
    const rows = CacheMgr.instance.getTlCmdRole() ?? [];
    for (const row of rows) {
        if (!row) continue;
        const list = row.tlCmdAdvert;
        if (!list) return 0;
        for (const entry of list) {
            if (entry.type === type) return Number(entry.num) || 0;
        }
        return 0;
    }
    return 0;
}

class RuntimeStoreRepository implements IStoreRepository {
    async readGemBox(id: number): Promise<IStoreGemBoxRow | null> {
        const row = await findRowById(TABLE_GEM_BOX, id);
        if (!row) return null;
        return {
            id: Number(row.id) || 0,
            priceType: Number(row.priceType) || 0,
            cost: Number(row.cost) || 0,
            priceType3: Number(row.priceType3) || 0,
            cost3: Number(row.cost3) || 0,
            cost2: Number(row.cost2) || 0,
            quality: Number(row.quality) || 0,
            quality2: Number(row.quality2) || 0,
            rewards: parseGemBoxRewardRows(row.rewards),
            rareRewards: parseGemBoxRewardRows(row.rareRewards),
        };
    }

    async readGoldShop(id: number): Promise<IShopCostRow | null> {
        return this.readShopRow(TABLE_GOLD_SHOP, id);
    }

    async readResourceShop(id: number): Promise<IShopCostRow | null> {
        return this.readShopRow(TABLE_RESOURCE_SHOP, id);
    }

    async readGuanKaGift(id: number): Promise<IStoreGuanKaGiftRow | null> {
        const row = await findRowById(TABLE_GUANKA_GIFT, id);
        if (!row) return null;
        return {
            id: Number(row.id) || 0,
            level: Number(row.level) || 0,
            cost: Number(row.cost) || 0,
            priceType: Number(row.priceType) || 0,
            limit: Number(row.limit) || 0,
        };
    }

    private async readShopRow(table: string, id: number): Promise<IShopCostRow | null> {
        const row = await findRowById(table, id);
        if (!row) return null;
        return {
            id: Number(row.id) || 0,
            cost: Number(row.cost) || 0,
            priceType: Number(row.priceType) || 0,
            freeTimes: Number(row.freeTimes) || 0,
            adTimes: Number(row.adTimes) || 0,
            limit: Number(row.limit) || 0,
        };
    }

    async held(resId: number): Promise<number> {
        for (const raw of await readRows(TABLE_ROLE_PROPERTY)) {
            const row = asRow(raw);
            if (!row || Number(row.resId) !== resId) continue;
            const key = String(row.key ?? '');
            if (key.length === 0) break;
            return rolePropertyAmount(readSelfRoleRow(), key).value;
        }
        return countItem(resId);
    }

    shopGoods(cmdShopType: number, id: number): IStoreShopGoodsState {
        const shop = CacheMgr.instance.getCmdShop(cmdShopType as CmdShopType);
        for (const goods of shop?.tlCmdShopGoods ?? []) {
            if (goods.id !== id) continue;
            return {
                buyTimes: Math.max(0, goods.buyTimes),
                nextBuyTime: nextBuyTimeSeconds(goods.nextBuyTime),
            };
        }
        return { buyTimes: 0, nextBuyTime: 0 };
    }

    guanKaGiftBuyTimes(resId: number): number {
        const gift = CacheMgr.instance.getCmdGuanKaGift(resId);
        return Math.max(0, Math.floor(toCount(gift?.buyCount, 0)));
    }

    async itemMeta(resId: number): Promise<IStoreProbabilityItemMeta> {
        for (const raw of await readRows(TABLE_ITEM)) {
            const row = asRow(raw);
            if (!row || Number(row.resId) !== resId) continue;
            const name = String(row.name ?? '');
            return {
                name: name.length > 0 ? name : `物品${resId}`,
                iconPath: String(row.icon ?? ''),
                quality: Number(row.quality) || 0,
            };
        }
        return { name: `物品${resId}`, iconPath: '', quality: 0 };
    }

    async gemQualityMeta(quality: number): Promise<IStoreProbabilityGemMeta> {
        const rows = parseGemQualityRows(await readRows(GEM_QUALITY_TABLE));
        const row = rows.get(quality) ?? rows.get(1);
        return {
            name: row ? row.name : '',
            iconPath: gemQualityIconPath(row ? row.icon : ''),
        };
    }

    async unenoughTip(resId: number): Promise<string> {
        for (const raw of await readRows(TABLE_ROLE_PROPERTY)) {
            const row = asRow(raw);
            if (!row || Number(row.resId) !== resId) continue;
            return String(row.unenoughTips ?? '');
        }
        return '';
    }

    async adRemaining(type: number): Promise<number> {
        const limit = storeAdLimit(await readRows(TABLE_AD), type);
        return Math.max(0, limit - adUsed(type));
    }

    draw(cardId: number, tenTimes: boolean, caller?: object): Promise<StoreRequestResult> {
        return this.shopBuy(cardId, STORE_SHOP_TYPE.gemBox, tenTimes ? 10 : 1, caller);
    }

    buyShopGoods(id: number, cmdShopType: number, caller?: object): Promise<StoreRequestResult> {
        return this.shopBuy(id, cmdShopType, 1, caller);
    }

    async watchAd(type: number, caller?: object): Promise<StoreRequestResult> {
        const request = new RequestRoleWatchAdvert({ type }, caller, (rsp: CmdRoleWatchAdvertRspMsg) => {
            if (rsp?.tlCmdGoods?.length) FW.ShowReward(rsp.tlCmdGoods);
        });
        request.allowRetry = false;
        return GameNet.sendRequest(() => request, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Store' });
    }

    async buyGuanKaGift(resId: number, caller?: object): Promise<StoreRequestResult> {
        const request = new RequestRoleGuanKaGiftBuy({ resId }, caller, (rsp: CmdRoleGuanKaGiftBuyRspMsg) => {
            if (rsp?.tlCmdGoods?.length) FW.ShowReward(rsp.tlCmdGoods);
        });
        request.allowRetry = false;
        return GameNet.sendRequest(() => request, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Store' });
    }

    pay(payChannelId: number): void {
        FW.pay(payChannelId, 'common', 0);
    }

    private async shopBuy(
        id: number,
        cmdShopType: number,
        buyTimes: number,
        caller?: object,
    ): Promise<StoreRequestResult> {
        return GameNet.sendRequest(
            () => {
                const request = new RequestShopBuy(
                    { id, cmdShopType, buyTimes } as CmdShopBuyReqMsg,
                    caller,
                    (rsp: CmdShopBuyRspMsg) => {
                        if (rsp?.tlCmdGoods?.length) {
                            FW.ShowReward(rsp.tlCmdGoods, { isGold: cmdShopType === STORE_SHOP_TYPE.gold });
                        }
                    },
                );
                request.allowRetry = false;
                return request;
            },
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Store' },
        );
    }
}

export const storeRepository: IStoreRepository = new RuntimeStoreRepository();
