import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { parseItemRows, parseRolePropertyRows } from '../common/ResTypes';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { readRefRows } from '../common/TableRead';
import { RequestGetRank } from '../generated/requestMsg/RequestRankMsg';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount, toIdString, NetRequestStatus } from '../net/RequestGuard';
import type {
    ECelebrationTargetRewardType,
    ICelebrationGoodsInfo,
    ICelebrationRankRow,
    ICelebrationRankTime,
    ICelebrationServerState,
    ICelebrationShopPricing,
    ICelebrationShopRow,
    ICelebrationSnapshot,
    ICelebrationTargetRow,
} from './CelebrationTable';
import {
    buyCountOf,
    celebrationIdOf,
    conditionTextOf,
    configOfRankType,
    countdownHmsOf,
    countdownOffsetOf,
    enabledOf,
    limitBuyTextOf,
    myRankTextOf,
    parseConfigRows,
    parsePayChannelRows,
    parseRankRows,
    parseRankTimes,
    parseServerStates,
    parseShopRows,
    parseTargetRows,
    pickActiveServer,
    pricingOf,
    propertyWantTextOf,
    rankReachedOf,
    rankTextOf,
    ranksOf,
    rdOf,
    saleTextOf,
    shopsOf,
    sortTargetsByState,
    stateBySubId,
    targetsOf,
} from './CelebrationTable';
import { CL_TEXTS } from './CelebrationTexts';
import { RequestCelebrationBuyShop, RequestCelebrationGetTargetReward } from './RequestCelebrationMsg';

import { ITEM_TABLE, PAY_CHANNEL_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
export { CL_NOT_IN_RANK, buyCountOf, numAbbrOf, purchaseStateOf } from './CelebrationTable';
export type {
    CelebrationPayBranch,
    ICelebrationConfigRow,
    ICelebrationRankRow,
    ICelebrationRankTime,
    ICelebrationReward,
    ICelebrationServerState,
    ICelebrationShopPricing,
    ICelebrationShopRow,
    ICelebrationSnapshot,
    ICelebrationTargetRow
} from './CelebrationTable';

export const CL_TAB_COUNT = 3;

export type CelebrationRequestResult = INetRequestStatus;

export enum CelebrationPayOutcome {
    Pay = 'pay',
}

export type CelebrationBuyResult = CelebrationRequestResult | CelebrationPayOutcome;

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readServers(): ICelebrationServerState[] {
    return parseServerStates(CacheMgr.instance.getTlCmdCelebrationInfo());
}

function readRankTimes(): Map<number, ICelebrationRankTime> {
    return parseRankTimes(CacheMgr.instance.getTlCmdRankItem());
}

export function celebrationSelfRoleId(): string {
    const row = CacheMgr.instance.getTlCmdRole()[0];
    return row ? toIdString(row.id) : '';
}

export interface ICelebrationRankEntry {
    readonly rank: number;
    readonly roleName: string;
    readonly power: number;
    readonly usedSkinResId: number;
}

export interface ICelebrationRankDetail {
    readonly myRank: ICelebrationRankEntry;
    readonly list: readonly ICelebrationRankEntry[];
    readonly region: string;
}

export interface ICelebrationRankResult {
    readonly status: NetRequestStatus;
    readonly detail: ICelebrationRankDetail | null;
}

export interface ICelebrationRepository {
    load(nowMs?: number): Promise<ICelebrationSnapshot>;
    claimTargetReward(id: number, subId: number, caller?: object): Promise<CelebrationRequestResult>;
    buyShopGoods(id: number, subId: number, caller?: object): Promise<CelebrationBuyResult>;
    requestRank(rankType: number, showNum: number, unionId: string, caller?: object): Promise<ICelebrationRankResult>;
}

export class RuntimeCelebrationRepository implements ICelebrationRepository {
    private _itemRaw: readonly unknown[] | null = null;

    private _resourcesRaw: readonly unknown[] | null = null;

    private _items: ReadonlyMap<number, ICelebrationGoodsInfo> = new Map();

    private _resources: ReadonlyMap<number, ICelebrationGoodsInfo> = new Map();

    private _itemsOf(raw: readonly unknown[]): ReadonlyMap<number, ICelebrationGoodsInfo> {
        if (raw !== this._itemRaw) {
            this._itemRaw = raw;
            this._items = parseItemRows(raw);
        }
        return this._items;
    }

    private _resourcesOf(raw: readonly unknown[]): ReadonlyMap<number, ICelebrationGoodsInfo> {
        if (raw !== this._resourcesRaw) {
            this._resourcesRaw = raw;
            this._resources = parseRolePropertyRows(raw);
        }
        return this._resources;
    }

    async load(nowMs: number = Date.now()): Promise<ICelebrationSnapshot> {
        const [configRaw, targetRaw, rankRaw, shopRaw, payRaw, itemRaw, resRaw] = await Promise.all([
            readRows('celebrationConfig'),
            readRows('celebrationTarget'),
            readRows('celebrationRank'),
            readRows('celebrationShop'),
            readRows(PAY_CHANNEL_TABLE),
            readRows(ITEM_TABLE),
            readRows(ROLE_PROPERTY_TABLE),
        ]);

        const configs = parseConfigRows(configRaw);
        const targets = parseTargetRows(targetRaw);
        const ranks = parseRankRows(rankRaw);
        const shops = parseShopRows(shopRaw);

        const rankTimes = readRankTimes();
        const server = pickActiveServer(readServers(), rankTimes, nowMs);

        const fallbackRankType = configs.length > 0 ? configs[0].rankType : 0;
        const rankType = server ? server.id : fallbackRankType;
        const config = configOfRankType(configs, rankType);
        const celebrationId = celebrationIdOf(configs, rankType);
        const curValue = server ? server.curValue : 0;
        const targetInfos = server ? server.targetInfos : [];

        const targetArr = sortTargetsByState(
            targetsOf(targets, celebrationId),
            (subId) => stateBySubId(targets, celebrationId, subId, curValue, targetInfos),
        );

        const rankTime = rankTimes.get(rankType) ?? null;
        const endTimeMs = rankTime ? rankTime.endTimeMs : 0;

        return {
            now: nowMs,
            configs,
            targets,
            ranks,
            shops,
            payRows: parsePayChannelRows(payRaw),
            items: this._itemsOf(itemRaw),
            resources: this._resourcesOf(resRaw),
            rankTimes,
            server,
            config,
            rankType,
            celebrationId,
            curValue,
            targetArr,
            rankArr: ranksOf(ranks, celebrationId),
            shopArr: shopsOf(shops, celebrationId),
            rd: rdOf(ranks, targets, celebrationId, curValue, targetInfos),
            enabled: enabledOf(rankTime, server, nowMs),
            rankTime,
            endTimeMs,
            countdownOffsetMs: countdownOffsetOf(endTimeMs, nowMs),
        };
    }

    async claimTargetReward(id: number, subId: number, caller?: object): Promise<CelebrationRequestResult> {
        let applied = false;
        const callback = (rsp: CmdCelebrationGetTargetRewardRspMsg): void => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestCelebrationGetTargetReward({ id, subId }, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Celebration' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    async buyShopGoods(id: number, subId: number, caller?: object): Promise<CelebrationBuyResult> {
        let applied = false;
        let needPay = false;
        const callback = (rsp: CmdCelebrationBuyShopGoodsRspMsg): void => {
            if (rsp?.canRmb) {
                needPay = true;
                return;
            }
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestCelebrationBuyShop({ id, subId }, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Celebration' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        if (needPay) return CelebrationPayOutcome.Pay;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    async requestRank(
        rankType: number,
        showNum: number,
        unionId: string,
        caller?: object,
    ): Promise<ICelebrationRankResult> {
        let detail: ICelebrationRankDetail | null = null;
        const callback = (rsp: CmdGetRankRspMsg): void => {
            const info = rsp?.rankInfo;
            if (!info) return;
            detail = {
                myRank: toRankEntry(info.myRank),
                list: Array.isArray(info.rankList) ? info.rankList.map(toRankEntry) : [],
                region: typeof info.region === 'string' ? info.region : '',
            };
        };

        const status = await GameNet.sendRequest(
            () => new RequestGetRank({ rankType: rankType as CmdRankType, showNum, unionId }, caller, callback),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'Celebration' },
        );
        return { status, detail: status === NetRequestStatus.Ok ? detail : null };
    }
}

function toRankEntry(role: CmdRankRole | null | undefined): ICelebrationRankEntry {
    if (!role) return { rank: 0, roleName: '', power: 0, usedSkinResId: 0 };
    return {
        rank: role.rank,
        roleName: typeof role.roleName === 'string' ? role.roleName : '',
        power: toCount(role.value),
        usedSkinResId: toCount(role.usedSkinResId),
    };
}

export const celebrationRepository: ICelebrationRepository = new RuntimeCelebrationRepository();

export function targetDescTextOf(snapshot: ICelebrationSnapshot, row: ICelebrationTargetRow): string {
    const name = snapshot.config ? snapshot.config.name : '';
    return conditionTextOf(name, row.count, CL_TEXTS.conditionText0);
}

export function rankConditionTextOf(snapshot: ICelebrationSnapshot, row: ICelebrationRankRow): string {
    const name = snapshot.config ? snapshot.config.name : '';
    return conditionTextOf(name, row.count, CL_TEXTS.conditionText1);
}

export function targetHeaderTextOf(snapshot: ICelebrationSnapshot): string {
    if (!snapshot.config) return CL_TEXTS.colConditionFallback;
    return propertyWantTextOf(snapshot.config.name, CL_TEXTS.conditionTitle);
}

export function rankRowTextOf(row: ICelebrationRankRow): string {
    return rankTextOf(row.start, row.end);
}

export function myRankValueTextOf(rank: number): string {
    return myRankTextOf(rank, CL_TEXTS.notInRank, CL_TEXTS.positionTemplate);
}

export function shopLimitTextOf(snapshot: ICelebrationSnapshot, row: ICelebrationShopRow): string {
    return limitBuyTextOf(buyCountOf(snapshot.server, row.subId), row.limit, CL_TEXTS.limitSaleTemplate);
}

export function shopSaleTextOf(row: ICelebrationShopRow): string {
    return saleTextOf(row.discount, CL_TEXTS.discountSuffix);
}

export function shopPricingOf(snapshot: ICelebrationSnapshot, row: ICelebrationShopRow): ICelebrationShopPricing {
    return pricingOf(row, snapshot.payRows);
}

export function countdownTextOf(snapshot: ICelebrationSnapshot, nowMs?: number): string {
    const now = nowMs ?? Date.now();
    const offset = countdownOffsetOf(snapshot.endTimeMs, now);
    return `${countdownHmsOf(offset)}${CL_TEXTS.countdownSuffix}`;
}

export function goodsOf(snapshot: ICelebrationSnapshot, resId: number): ICelebrationGoodsInfo | null {
    return snapshot.items.get(resId) ?? snapshot.resources.get(resId) ?? null;
}

export function rewardIconRefOf(
    snapshot: ICelebrationSnapshot,
    resId: number,
): { root: string; name: string } | null {
    return resolveRewardIconRef(goodsOf(snapshot, resId));
}

export function rewardQualityOf(snapshot: ICelebrationSnapshot, resId: number): number {
    return goodsOf(snapshot, resId)?.quality || 1;
}

export function targetStateOf(
    snapshot: ICelebrationSnapshot,
    row: ICelebrationTargetRow,
): ECelebrationTargetRewardType {
    const infos = snapshot.server ? snapshot.server.targetInfos : [];
    return stateBySubId(snapshot.targets, snapshot.celebrationId, row.subId, snapshot.curValue, infos);
}

export function isRankReached(snapshot: ICelebrationSnapshot, row: ICelebrationRankRow): boolean {
    return rankReachedOf(snapshot.curValue, row.count);
}
