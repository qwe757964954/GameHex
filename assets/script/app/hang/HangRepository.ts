import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { type IResGoodsInfo as IActivityGoodsInfo, parseItemRows, parseRolePropertyRows } from '../common/ResTypes';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { readRefRows } from '../common/TableRead';
import { RequestRoleWatchAdvert } from '../generated/requestMsg/RequestRoleMsg';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IHjGuankaRow, IHjInteractRow, IHjReward, IHjSnapshotView } from './HangTable';
import {
    HJ_INTERACT_STATE_DONE,
    HJ_PASSED_STAR,
    HJ_SWEEP_TYPE_CHAPTER,
    adCountBranchOf,
    adLeftOf,
    collectInteractTaxRewards,
    deriveMaxChallengeLevel,
    deriveSweetLevel,
    guankaRowOf,
    incomeLevelOf,
    mergeRewards,
    parseGameConfigRows,
    parseGuankaRows,
    parseInteractRows,
    sweepFreeTimesOf,
    sweepLevelOf, HJAdCountBranch,
} from './HangTable';
import { HJ_TEXTS, hjFormat } from './HangTexts';
import { RequestBattleSweep, RequestHangGetReward } from './RequestHangMsg';

export {
    cappedElapsedMsOf,
    claimableOf,
    costTextOf,
    elapsedMsOf,
    freePageOf,
    monthCardBarVisibleOf,
    progressOf,
    reachedMaxOf,
    sweepTimesOf,
    sweepUsedOf
} from './HangTable';

import { GUANKA_REWARD_TABLE, ITEM_TABLE, PAY_CHANNEL_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { toMillis } from '../../core/time/TimeMs';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';

const HJ_PRIVILEGE_NO_COUNT_SWEEP = 4;

export const HJ_AD_TYPE_SWEEP = 11;

export const HJ_JUMP_TYPE_HANG = 9;

export interface IHangRoleState {
    readonly lastIdleRewardTimeMs: number;

    readonly sweepTimes: number;
}

export interface IHangMonthCardRef {
    readonly plan: number;

    readonly type: number;

    readonly desc: string;

    readonly rmb: number;

    readonly owned: boolean;
}

export interface IHangSnapshot extends IHjSnapshotView {
    readonly guankaRows: readonly IHjGuankaRow[];
    readonly interactRows: readonly IHjInteractRow[];

    readonly config: ReadonlyMap<string, unknown>;

    readonly items: ReadonlyMap<number, IActivityGoodsInfo>;

    readonly resources: ReadonlyMap<number, IActivityGoodsInfo>;

    readonly role: IHangRoleState | null;

    readonly interactedIds: ReadonlySet<number>;

    readonly monthCard: IHangMonthCardRef | null;

    readonly hasUnlimited: boolean;

    readonly maxChallengeLevel: number;

    readonly sweetLevel: number | null;

    readonly incomeLevel: number;

    readonly sweepLevel: number;

    readonly sweepEnd: number;

    readonly baseRewards: readonly IHjReward[];

    readonly interactRewards: readonly IHjReward[];

    readonly mergedRewards: readonly IHjReward[];

    readonly sweepFreeTimes: number;

    readonly adRest: number;

    readonly adLimit: number;
    readonly now: number;
}

export type HangRequestResult = INetRequestStatus;

export interface IHangRepository {
    load(nowMs?: number): Promise<IHangSnapshot>;

    claimReward(caller?: object): Promise<HangRequestResult>;

    sweep(level: number, type?: number, caller?: object): Promise<HangRequestResult>;

    watchAd(type?: number, caller?: object): Promise<HangRequestResult>;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

export function readRoleState(): IHangRoleState | null {
    const row = CacheMgr.instance.getTlCmdRole()[0];
    if (!row) return null;
    return {
        lastIdleRewardTimeMs: toMillis(row.lastIdleRewardTime),

        sweepTimes: row.sweepTimes,
    };
}

export function subscribeRoleChange(caller: object, callback: () => void): () => void {
    try {
        CacheMgr.instance.setEventUpdate('CmdRole', caller, callback);
    } catch (error) {
        console.warn('[Hang] 订阅 CmdRole 缓存失败', error);
        return () => {};
    }
    return () => CacheMgr.instance.removeEventCaller('CmdRole', caller);
}

function readInteractedIds(): Set<number> {
    const ids = new Set<number>();
    for (const row of CacheMgr.instance.getTlCmdRoleInteractInfo()) {
        if (!row) continue;

        if (row.resId <= 0) continue;
        if (row.state === HJ_INTERACT_STATE_DONE) ids.add(row.resId);
    }
    return ids;
}

function makePassedLookup(): (level: number) => boolean {
    return (level: number): boolean => {
        const cmd = readBattleLevel(level);
        return Number(cmd?.star ?? 0) >= HJ_PASSED_STAR;
    };
}

function makeStarLookup(): (level: number) => number {
    return (level: number): number => Number(readBattleLevel(level)?.star ?? 0);
}

function makeChapterLookup(): (chapter: number) => boolean {
    return (chapter: number): boolean => {
        try {
            return CacheMgr.instance.getCmdBattleChapter(chapter) != null;
        } catch (error) {
            console.warn('[Hang] 读 CmdBattleChapter 缓存失败', error);
            return false;
        }
    };
}

function readBattleLevel(level: number): CmdBattleLevel | null {
    try {
        return CacheMgr.instance.getCmdBattleLevel(level) ?? null;
    } catch (error) {
        console.warn('[Hang] 读 CmdBattleLevel 缓存失败', error);
        return null;
    }
}

function readMonthCard(planRows: readonly unknown[], payRows: readonly unknown[], nowMs: number): IHangMonthCardRef | null {
    let hit: { plan: number; type: number; desc: string; rmbId: number } | null = null;
    for (const raw of planRows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const privilege = Array.isArray(r.privilege) ? r.privilege : [];
        const has = privilege.some((p) => {
            const item = p as Record<string, unknown> | null;
            return !!item && Number(item.type) === HJ_PRIVILEGE_NO_COUNT_SWEEP;
        });
        if (!has) continue;
        hit = {
            plan: Number(r.plan) || 0,
            type: Number(r.type) || 0,
            desc: typeof r.desc === 'string' ? r.desc : '',
            rmbId: Number(r.rmb) || 0,
        };
        break;
    }
    if (!hit) return null;

    let rmb = hit.rmbId;
    for (const raw of payRows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        if (Number(r.id) === hit.rmbId) {
            const n = Number(r.rmb);
            if (Number.isFinite(n) && n > 0) rmb = n;
            break;
        }
    }
    let owned = false;
    try {
        owned = CacheMgr.instance.getTlCmdCardCache().some((row) => {
            return Number(row.resId) === hit!.plan && toMillis(row.endTime) > nowMs;
        });
    } catch (error) {
        console.warn('[Hang] 读 CmdCardCache 缓存失败', error);
    }
    return { plan: hit.plan, type: hit.type, desc: hit.desc, rmb, owned };
}

function readAdLimit(adRows: readonly unknown[]): number {
    for (const raw of adRows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        if (Number(r.type) !== HJ_AD_TYPE_SWEEP) continue;
        const limit = Number(r.limit);
        return Number.isFinite(limit) && limit > 0 ? limit : 1;
    }
    return 1;
}

function readAdUsed(): number {
    const row = CacheMgr.instance.getTlCmdRole()[0];
    if (!row) return 0;

    for (const entry of row.tlCmdAdvert ?? []) {
        if (entry.type === HJ_AD_TYPE_SWEEP) return entry.num;
    }
    return 0;
}

export class RuntimeHangRepository implements IHangRepository {
    async load(nowMs: number = Date.now()): Promise<IHangSnapshot> {
        const [guankaRaw, interactRaw, configRaw, itemRaw, resRaw, planRaw, payRaw, adRaw] = await Promise.all([
            readRows(GUANKA_REWARD_TABLE),
            readRows('interactReward'),
            readRows('gameConfig'),
            readRows(ITEM_TABLE),
            readRows(ROLE_PROPERTY_TABLE),
            readRows('monthCardActPlan'),
            readRows(PAY_CHANNEL_TABLE),
            readRows('ad'),
        ]);

        const guankaRows = parseGuankaRows(guankaRaw);
        const interactRows = parseInteractRows(interactRaw);
        const config = parseGameConfigRows(configRaw);
        const role = readRoleState();
        const interactedIds = readInteractedIds();
        const monthCard = readMonthCard(planRaw, payRaw, nowMs);

        const adLimit = readAdLimit(adRaw);
        const adRest = Math.max(0, adLimit - readAdUsed());

        const maxChallengeLevel = deriveMaxChallengeLevel(guankaRows, makePassedLookup());
        const sweetLevel = deriveSweetLevel(guankaRows, makeStarLookup(), makeChapterLookup());
        const incomeLevel = incomeLevelOf(maxChallengeLevel);
        const sweepLevel = sweepLevelOf(sweetLevel);

        const incomeRow = guankaRowOf(guankaRows, incomeLevel);
        const baseRewards = incomeRow ? incomeRow.idleRewards : [];
        const interactRewards = collectInteractTaxRewards(interactRows, interactedIds);
        const mergedRewards = mergeRewards(baseRewards, interactRewards);

        const sweepRow = guankaRowOf(guankaRows, sweepLevel);
        const sweepEnd = sweepRow ? sweepRow.end : 0;

        return {
            guankaRows,
            interactRows,
            config,
            items: parseItemRows(itemRaw),
            resources: parseRolePropertyRows(resRaw),
            role,
            interactedIds,
            monthCard,

            hasUnlimited: monthCard?.owned === true,
            maxChallengeLevel,
            sweetLevel,
            incomeLevel,
            sweepLevel,
            sweepEnd,
            baseRewards,
            interactRewards,
            mergedRewards,
            sweepFreeTimes: sweepFreeTimesOf(config),
            adRest,
            adLimit,
            now: nowMs,
        };
    }

    async claimReward(caller?: object): Promise<HangRequestResult> {
        let applied = false;
        const callback = (rsp: CmdHangGetRewardRspMsg): void => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestHangGetReward({}, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Hang' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    async sweep(level: number, type: number = HJ_SWEEP_TYPE_CHAPTER, caller?: object): Promise<HangRequestResult> {
        let applied = false;
        const callback = (rsp: CmdBattleSweepRspMsg): void => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestBattleSweep({ level, type }, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Hang' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    async watchAd(type: number = HJ_AD_TYPE_SWEEP, caller?: object): Promise<HangRequestResult> {
        let applied = false;
        const callback = (rsp: CmdRoleWatchAdvertRspMsg): void => {
            if (rsp?.tlCmdGoods?.length) FW.ShowReward(rsp.tlCmdGoods);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestRoleWatchAdvert({ type }, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'Hang' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const hangRepository: IHangRepository = new RuntimeHangRepository();

export const HJ_READ_TIMEOUT_MS = READ_TIMEOUT_MS;

export function adCountTextOf(snapshot: IHangSnapshot, adRest: number = 0, adLimit: number = 0): string {
    switch (adCountBranchOf(snapshot)) {
        case HJAdCountBranch.Unlimited:
            return HJ_TEXTS.unlimitedTime;
        case HJAdCountBranch.Watch:
            return hjFormat(HJ_TEXTS.dayWatchTime, adRest, adLimit);
        default:
            return hjFormat(HJ_TEXTS.dayLeftTime, adLeftOf(snapshot), snapshot.sweepFreeTimes);
    }
}

export function goodsOf(snapshot: IHangSnapshot, resId: number): IActivityGoodsInfo | null {
    return snapshot.items.get(resId) ?? snapshot.resources.get(resId) ?? null;
}

export function rewardIconRefOf(snapshot: IHangSnapshot, resId: number): { root: string; name: string } | null {
    return resolveRewardIconRef(goodsOf(snapshot, resId));
}

export function monthCardPriceTextOf(snapshot: IHangSnapshot): string {
    if (!snapshot.monthCard) return HJ_TEXTS.monthCardPriceFallback;
    return hjFormat(HJ_TEXTS.priceTemplate, snapshot.monthCard.rmb);
}
