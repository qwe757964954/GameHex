import type { INetRequestStatus } from '../../core/types/NetResult';

import { GAME_CONFIG_TABLE, ITEM_TABLE, MONSTER_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { type IResGoodsInfo as ILeagueGoodsInfo, parseItemRows, parseRolePropertyRows } from '../common/ResTypes';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import {
    LEAGUE_AD_TYPE_UNION_DONATE,
    LEAGUE_AD_TYPE_UNION_TASK,
    leagueAdLimit,
    leagueAdPlaybackAvailable,
    leagueAdRest,
    leagueAdUsed,
} from './LeagueAd';
import {
    buildLeagueCostView,
    buildLeagueDiscountRows,
    buildLeagueDiscountView,
    buildLeagueNorthRankRowView,
    buildLeagueNorthRankRowViews,
    buildLeagueNorthRewardRowViews,
    buildLeagueStoreRowViews,
    buildLeagueTaskBoxViews,
    buildLeagueTaskRowViews,
    canLeagueBargain,
    canLeagueBuyBargain,
    findLeagueProperty,
    findMyUnion,
    findSelfMember,
    hasLeagueDiscountRedDot,
    hasLeagueDonateRedDot,
    hasLeagueNorthChallengeRedDot,
    hasLeagueNorthRedDot,
    isLeagueNorthOpen,
    hasLeagueNorthRewardRedDot,
    hasLeagueStoreRedDot,
    hasLeagueTaskRedDot,
    ILeagueActivityView,
    ILeagueApplyRow,
    ILeagueCostView,
    ILeagueDiscountRowView,
    ILeagueDiscountView,
    ILeagueLogRow,
    ILeagueMemberRow,
    ILeagueMonsterView,
    ILeagueNorthConfig,
    ILeagueNorthRankRowView,
    ILeagueNorthRewardRowView,
    ILeagueOfficialRow,
    ILeagueP4Config,
    ILeagueReward,
    ILeagueStoreRowView,
    ILeagueTaskBoxView,
    ILeagueTaskCmd,
    ILeagueTaskProgressRow,
    ILeagueTaskRowView,
    ILeagueTaskUnionRow,
    ILeagueUnionDiscountRow,
    ILeagueUnionRow,
    isLeagueNameUsable,
    LEAGUE_COIN_RES_ID,
    LEAGUE_CREATE_COST_RES_ID,
    LEAGUE_GUANKA_REWARD_TABLE,
    LEAGUE_NORTH_RANK_SHOW_NUM,
    LEAGUE_NORTH_RANK_TYPE,
    LEAGUE_TASK_PROGRESS_TABLE,
    LEAGUE_TASK_UNION_TABLE,
    LEAGUE_UNION_COIN_RES_ID,
    LEAGUE_UNION_CONTRI_RES_ID,
    LEAGUE_UNION_DISCOUNT_TABLE,
    LEAGUE_UNION_GOLD_RES_ID,
    LEAGUE_UNION_LEVEL_TABLE,
    LEAGUE_UNION_OFFICIAL_TABLE,
    LEAGUE_UNION_RANK_AWARD_TABLE,
    LEAGUE_UNION_SHOP_TABLE,
    leagueActSelfStats,
    leagueCreateBannerIndexOf,
    leagueCreateCost,
    leagueMaxExp,
    leagueNorthBossOf,
    leagueNorthBuffText,
    LeagueNorthRankTab,
    leagueNorthTimesText,
    LeaguePosition,
    leagueShopBuyTimesOf,
    leagueTaskProgress,
    LeagueUnionTaskType,
    normalizeLeagueApplies,
    normalizeLeagueLogs,
    normalizeLeagueMembers,
    normalizeLeagueUnion,
    normalizeLeagueUnions,
    northRewardRowsOf,
    officialPowersMap,
    parseLeagueActivity,
    parseLeagueGuanKaRows,
    parseLeagueMonsterRows,
    parseLeagueNorthConfig,
    parseLeagueOfficialRows,
    parseLeagueP4Config,
    parseLeaguePropertyRows,
    parseLeagueRankRows,
    parseNorthTaskUnionRows,
    parseTaskUnionProgressRows,
    parseTaskUnionRows,
    parseUnionDiscountRows,
    parseUnionLevelRows,
    parseUnionRankAwardRows,
    parseUnionShopRows,
    rolePropertyAmount, LeagueNorthRewardTab
} from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import {
    LEAGUE_SHOP_TYPE_UNION,
    LeagueACT_TYPE,
    LeagueEditType,
    RequestGetRank,
    RequestRoleWatchAdvert,
    RequestShopBuy,
    RequestTaskUnionGetProgressReward,
    RequestTaskUnionGetReward,
    RequestUnionActDrum,
    RequestUnionActList,
    RequestUnionActSweep,
    RequestUnionApplyList,
    RequestUnionAppoint,
    RequestUnionApproveJoin,
    RequestUnionApproveJoinOneKey,
    RequestUnionBargain,
    RequestUnionCreate,
    RequestUnionDetail,
    RequestUnionDonate,
    RequestUnionEdit,
    RequestUnionJoin,
    RequestUnionKick,
    RequestUnionList,
    RequestUnionLog,
    RequestUnionQuit,
    RequestUnionSearch,
    RequestUnionSetQuickJoin,
} from './RequestLeagueMsg';

import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
export { LEAGUE_SHOP_TYPE_UNION };
    export { LeagueACT_TYPE };
    export { LeagueUnionTaskType };

function countOf(value: unknown): number {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

function toSecFromMs(value: unknown): number {
    const n = toMsNumber(value);
    return Number.isFinite(n) ? Math.trunc(n / 1000) : 0;
}

function toMsNumber(value: unknown): number {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (typeof value === 'string') {
        const n = Number(value);
        return Number.isFinite(n) ? n : NaN;
    }
    const box = value as { toNumber?: () => number } | null | undefined;
    if (box && typeof box.toNumber === 'function') {
        const n = box.toNumber();
        return Number.isFinite(n) ? n : NaN;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : NaN;
}

export interface ILeagueSnapshot {
    readonly joined: boolean;
    readonly unionId: string;
    readonly myPosition: number;
    readonly selfRoleId: string;
    readonly myUnion: ILeagueUnionRow | null;
    readonly myMaxExp: number;
    readonly members: readonly ILeagueMemberRow[];
    readonly logs: readonly ILeagueLogRow[];
    readonly applys: readonly ILeagueApplyRow[];
    readonly unions: readonly ILeagueUnionRow[];
    readonly officialPowers: ReadonlyMap<number, ILeagueOfficialRow>;
    readonly now: number;
}

export type LeagueRequestResult = INetRequestStatus;

export interface ILeagueRewardResult {
    readonly status: LeagueRequestResult;
    readonly rewards: CmdGoods[];
}

export interface ILeagueStoreSnapshot {
    readonly rows: readonly ILeagueStoreRowView[];
    readonly hasRedDot: boolean;
    readonly silverBalance: number;
    readonly goldBalance: number;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueDonateSnapshot {
    readonly config: ILeagueP4Config;
    readonly todayDonateTimes: number;
    readonly todayDonateAdvTimes: number;
    readonly adLimit: number;
    readonly adRest: number;
    readonly remain: number;
    readonly remainText: string;
    readonly coinNameText: string;
    readonly expNameText: string;
    readonly coinResId: number;
    readonly expResId: number;
    readonly enough: boolean;
    readonly hasTimes: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueDiscountSnapshot {
    readonly row: ILeagueUnionDiscountRow | null;
    readonly view: ILeagueDiscountView | null;
    readonly rows: readonly ILeagueDiscountRowView[];
    readonly countText: string;
    readonly config: ILeagueP4Config;
    readonly canBargain: boolean;
    readonly canBuy: boolean;
    readonly enough: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueTaskSnapshot {
    readonly rows: readonly ILeagueTaskRowView[];
    readonly boxes: readonly ILeagueTaskBoxView[];
    readonly done: number;
    readonly total: number;
    readonly progressValue: number;
    readonly progressMax: number;
    readonly showAd: boolean;
    readonly adAvailable: boolean;
    readonly adRest: number;
    readonly adLimit: number;
    readonly hasRedDot: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueNorthSnapshot {
    readonly joined: boolean;
    readonly config: ILeagueNorthConfig;
    readonly act: ILeagueActivityView | null;
    readonly boss: ILeagueMonsterView | null;
    readonly timesText: string;
    readonly selfTimes: number;
    readonly todayDrumTimes: number;
    readonly buffText: string;
    readonly buffAddTimes: number;
    readonly selfValue: number;
    readonly leagueValue: number;
    readonly dailyRewards: readonly ILeagueReward[];
    readonly hasRedDot: boolean;
    readonly challengeRedDot: boolean;
    readonly rewardRedDot: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueNorthRankSnapshot {
    readonly tab: LeagueNorthRankTab;
    readonly rankType: number;
    readonly rows: readonly ILeagueNorthRankRowView[];
    readonly myRow: ILeagueNorthRankRowView | null;
    readonly ok: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueNorthRewardSnapshot {
    readonly leagueRows: readonly ILeagueNorthRewardRowView[];
    readonly roleRows: readonly ILeagueNorthRewardRowView[];
    readonly leagueRedDot: boolean;
    readonly roleRedDot: boolean;
    readonly hasRedDot: boolean;
    readonly items: ReadonlyMap<number, ILeagueGoodsInfo>;
    readonly resources: ReadonlyMap<number, ILeagueGoodsInfo>;
}

export interface ILeagueEntryRedDots {
    readonly discount: boolean;

    readonly task: boolean;

    readonly north: boolean;

    readonly northOpen: boolean;

    readonly donate: boolean;
}

export interface ILeagueRepository {
    load(nowMs?: number): Promise<ILeagueSnapshot>;
    loadLeagueEntryRedDots(): Promise<ILeagueEntryRedDots>;
    requestDetail(caller?: object): Promise<LeagueRequestResult>;
    requestLog(caller?: object): Promise<LeagueRequestResult>;
    requestList(caller?: object): Promise<LeagueRequestResult>;
    requestApplyList(caller?: object): Promise<LeagueRequestResult>;
    search(unionId: string, caller?: object): Promise<LeagueRequestResult>;

    cachedSearch(key: string): ILeagueUnionRow | null;
    clearSearchCache(): void;

    kick(memberId: string, caller?: object): Promise<LeagueRequestResult>;
    appointLeader(memberId: string, caller?: object): Promise<LeagueRequestResult>;
    appointAdmin(memberId: string, caller?: object): Promise<LeagueRequestResult>;
    dismissAdmin(memberId: string, caller?: object): Promise<LeagueRequestResult>;
    quit(caller?: object): Promise<LeagueRequestResult>;

    join(unionIds: readonly string[], caller?: object): Promise<LeagueRequestResult>;

    requestCreat(icon: number, name: string, quick: boolean, caller?: object): Promise<LeagueRequestResult>;

    createCost(): Promise<ILeagueCostView>;

    approveApply(applyId: string, agree: boolean, caller?: object): Promise<LeagueRequestResult>;
    approveApplyOneKey(agree: boolean, caller?: object): Promise<LeagueRequestResult>;

    setQuickJoin(quick: boolean, caller?: object): Promise<LeagueRequestResult>;
    edit(type: number, content: string, caller?: object): Promise<LeagueRequestResult>;

    loadStore(): Promise<ILeagueStoreSnapshot>;

    buyStoreGoods(id: number, caller?: object): Promise<ILeagueRewardResult>;

    loadDonate(): Promise<ILeagueDonateSnapshot>;

    requestDonate(adv: boolean, caller?: object): Promise<ILeagueRewardResult>;

    loadDiscount(): Promise<ILeagueDiscountSnapshot>;

    requestBargain(buy: boolean, caller?: object): Promise<ILeagueRewardResult>;

    requestActList(type: number, caller?: object): Promise<LeagueRequestResult>;

    loadTask(): Promise<ILeagueTaskSnapshot>;

    requestTaskReward(resId: number, caller?: object): Promise<ILeagueRewardResult>;

    requestTaskAdvert(resId: number, caller?: object): Promise<LeagueRequestResult>;

    requestTaskProgressReward(subType: number, caller?: object): Promise<ILeagueRewardResult>;

    loadNorthExpedition(): Promise<ILeagueNorthSnapshot>;

    loadNorthReward(): Promise<ILeagueNorthRewardSnapshot>;

    loadNorthRank(tab: LeagueNorthRankTab, caller?: object): Promise<ILeagueNorthRankSnapshot>;

    requestDrum(caller?: object): Promise<LeagueRequestResult>;

    requestSweep(caller?: object): Promise<ILeagueRewardResult>;
}

function readCacheRows(
    table: 'CmdUnion' | 'CmdUnionMember' | 'CmdUnionApplys' | 'CmdUnionLogs' | 'CmdRoleUnion',
): unknown[] {
    switch (table) {
        case 'CmdUnion': return CacheMgr.instance.getTlCmdUnion();
        case 'CmdUnionMember': return CacheMgr.instance.getTlCmdUnionMember();
        case 'CmdUnionApplys': return CacheMgr.instance.getTlCmdUnionApplys();
        case 'CmdUnionLogs': return CacheMgr.instance.getTlCmdUnionLogs();
        default: return CacheMgr.instance.getTlCmdRoleUnion();
    }
}

function readSelfRoleId(): string {
    const row = readSelfRoleRow();
    return toIdString((row as { id?: unknown } | null)?.id);
}

function readSelfRoleRow(): CmdRole | null {
    let first: CmdRole | null = null;
    for (const row of CacheMgr.instance.getTlCmdRole()) {
        if (!first) first = row;
        const id = toIdString(row.id);
        if (id && id !== '0') return row;
    }
    return first;
}

export class RuntimeLeagueRepository implements ILeagueRepository {
    private readonly searchCache = new Map<string, ILeagueUnionRow>();

    private donateGain: { readonly coin: number; readonly exp: number } | null = null;

    async load(nowMs: number = Date.now()): Promise<ILeagueSnapshot> {
        const officialRows = parseLeagueOfficialRows(await readRows(LEAGUE_UNION_OFFICIAL_TABLE));
        const officialPowers = officialRows.length > 0 ? officialPowersMap(officialRows) : new Map<number, ILeagueOfficialRow>();

        const selfRoleId = readSelfRoleId();

        const roleUnionRows = readCacheRows('CmdRoleUnion');
        let unionId = '0';
        for (const row of roleUnionRows) {
            const roleId = toIdString((row as { roleId?: unknown } | null)?.roleId);
            if (selfRoleId && roleId !== selfRoleId) continue;
            const id = toIdString((row as { unionId?: unknown } | null)?.unionId);
            if (id) {
                unionId = id;
                break;
            }
        }
        const joined = !!unionId && unionId !== '0';

        const unions = normalizeLeagueUnions(readCacheRows('CmdUnion'));
        const members = normalizeLeagueMembers(readCacheRows('CmdUnionMember'));
        const logs = normalizeLeagueLogs(readCacheRows('CmdUnionLogs'));
        const applys = normalizeLeagueApplies(readCacheRows('CmdUnionApplys'));

        const myMember = findSelfMember(members, selfRoleId);
        const myUnion = findMyUnion(unions, unionId);
        const myMaxExp = myUnion ? leagueMaxExp(parseUnionLevelRows(await readRows(LEAGUE_UNION_LEVEL_TABLE)), myUnion.level) : 0;

        return {
            joined,
            unionId,
            myPosition: myMember ? myMember.position : 0,
            selfRoleId,
            myUnion,
            myMaxExp,
            members,
            logs,
            applys,
            unions,
            officialPowers,
            now: nowMs,
        };
    }

    async requestDetail(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionDetail({}, caller));
    }

    async requestLog(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionLog({}, caller));
    }

    async requestList(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionList({}, caller));
    }

    async requestApplyList(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionApplyList({}, caller));
    }

    async search(unionId: string, caller?: object): Promise<LeagueRequestResult> {
        const id = toIdString(unionId);
        if (!id || id === '0') return NetRequestStatus.Failed;
        return this.send(() => new RequestUnionSearch({ id }, caller, (rsp) => {
            const row = normalizeLeagueUnion(rsp?.union);
            if (row) this.searchCache.set(id, row);
        }));
    }

    cachedSearch(key: string): ILeagueUnionRow | null {
        return this.searchCache.get(key) ?? null;
    }

    clearSearchCache(): void {
        this.searchCache.clear();
    }

    async kick(memberId: string, caller?: object): Promise<LeagueRequestResult> {
        return this.memberRequest((id) => new RequestUnionKick({ memberId: id }, caller), memberId);
    }

    async appointLeader(memberId: string, caller?: object): Promise<LeagueRequestResult> {
        return this.appoint(memberId, LeaguePosition.LEADER, true, caller);
    }

    async appointAdmin(memberId: string, caller?: object): Promise<LeagueRequestResult> {
        return this.appoint(memberId, LeaguePosition.ADMIN, true, caller);
    }

    async dismissAdmin(memberId: string, caller?: object): Promise<LeagueRequestResult> {
        return this.appoint(memberId, LeaguePosition.ADMIN, false, caller);
    }

    async quit(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionQuit({}, caller));
    }

    async join(unionIds: readonly string[], caller?: object): Promise<LeagueRequestResult> {
        const ids: string[] = [];
        for (const raw of unionIds ?? []) {
            const id = toIdString(raw);
            if (id && id !== '0') ids.push(id);
        }
        if (!ids.length) return NetRequestStatus.Failed;
        return this.send(() => new RequestUnionJoin({ unionIds: ids }, caller));
    }

    async requestCreat(icon: number, name: string, quick: boolean, caller?: object): Promise<LeagueRequestResult> {
        const leagueName = typeof name === 'string' ? name : '';
        if (!isLeagueNameUsable(leagueName)) return NetRequestStatus.Failed;
        return this.send(() => new RequestUnionCreate({
            icon: leagueCreateBannerIndexOf(icon),
            name: leagueName,
            quick: quick === true,
        }, caller));
    }

    async createCost(): Promise<ILeagueCostView> {
        const properties = parseLeaguePropertyRows(await readRows(ROLE_PROPERTY_TABLE));
        const property = findLeagueProperty(properties, LEAGUE_CREATE_COST_RES_ID);
        const need = leagueCreateCost(await readRows(GAME_CONFIG_TABLE));
        const has = rolePropertyAmount(readSelfRoleRow(), property?.key ?? '');
        return buildLeagueCostView(property, has, need);
    }

    async approveApply(applyId: string, agree: boolean, caller?: object): Promise<LeagueRequestResult> {
        return this.memberRequest(
            (id) => new RequestUnionApproveJoin({ reqId: id, agree }, caller),
            applyId,
        );
    }

    async approveApplyOneKey(agree: boolean, caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionApproveJoinOneKey({ agree }, caller));
    }

    async setQuickJoin(quick: boolean, caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionSetQuickJoin({ quick }, caller));
    }

    async edit(type: number, content: string, caller?: object): Promise<LeagueRequestResult> {
        if (!Number.isFinite(type)) return NetRequestStatus.Failed;
        return this.send(() => new RequestUnionEdit({ type, content }, caller));
    }

    async loadStore(): Promise<ILeagueStoreSnapshot> {
        const rows = parseUnionShopRows(await readRows(LEAGUE_UNION_SHOP_TABLE));
        const goods = this.readShopGoodsRows();
        const properties = parseLeaguePropertyRows(await readRows(ROLE_PROPERTY_TABLE));
        const self = readSelfRoleRow();
        const propertyOf = new Map<number, { key: string }>();
        for (const property of properties) propertyOf.set(property.resId, property);

        const ownedOf = (resId: number): number => {
            const property = propertyOf.get(resId);
            if (!property) return 0;
            return rolePropertyAmount(self, property.key).value;
        };
        const views = buildLeagueStoreRowViews(rows, {
            buyTimesOf: (id) => leagueShopBuyTimesOf(goods, id),
            ownedOf,
        });
        const { items, resources } = await this.loadIconTables();
        return {
            rows: views,
            hasRedDot: hasLeagueStoreRedDot(views),
            silverBalance: ownedOf(LEAGUE_UNION_COIN_RES_ID),
            goldBalance: ownedOf(LEAGUE_UNION_GOLD_RES_ID),
            items,
            resources,
        };
    }

    async buyStoreGoods(id: number, caller?: object): Promise<ILeagueRewardResult> {
        const goodsId = Number.isFinite(id) ? Math.trunc(id) : 0;
        if (goodsId <= 0) return { status: NetRequestStatus.Failed, rewards: [] };
        return this.sendWithRewards<CmdShopBuyRspMsg>(
            (onRsp) => new RequestShopBuy({
                id: goodsId,
                cmdShopType: LEAGUE_SHOP_TYPE_UNION,
                buyTimes: 1,
            }, caller, onRsp),
            (rsp) => rsp.tlCmdGoods ?? [],
        );
    }

    async loadDonate(): Promise<ILeagueDonateSnapshot> {
        const config = parseLeagueP4Config(await readRows(GAME_CONFIG_TABLE));
        const adRows = await readRows('ad');
        const roleUnion = this.readMyRoleUnionRow();
        const todayDonateTimes = countOf(roleUnion?.todayDonateTimes);
        const adLimit = leagueAdLimit(adRows, LEAGUE_AD_TYPE_UNION_DONATE);
        const todayDonateAdvTimes = leagueAdUsed(LEAGUE_AD_TYPE_UNION_DONATE);
        const adRest = Math.max(0, adLimit - todayDonateAdvTimes);

        const owned = await this.ownedResourceOf(LEAGUE_COIN_RES_ID);

        const maxCount = config.donateMaxCount;
        const remain = Math.max(0, maxCount - todayDonateTimes);
        const { items, resources } = await this.loadIconTables();
        this.donateGain = { coin: config.donateGainCoin, exp: config.donateGainExp };
        return {
            config,
            todayDonateTimes,
            todayDonateAdvTimes,
            adLimit,
            adRest,
            remain,
            remainText: `${LEAGUE_TEXTS.donate.countPrefix}${remain}/${maxCount}`,
            coinNameText: `${LEAGUE_TEXTS.donate.coinPrefix}${LEAGUE_TEXTS.goodsCountSep}${config.donateGainCoin}`,
            expNameText: `${LEAGUE_TEXTS.donate.expPrefix}${LEAGUE_TEXTS.goodsCountSep}${config.donateGainExp}`,
            coinResId: LEAGUE_UNION_COIN_RES_ID,
            expResId: LEAGUE_UNION_CONTRI_RES_ID,
            enough: owned >= config.donateCost,
            hasTimes: remain > 0,
            items,
            resources,
        };
    }

    async requestDonate(adv: boolean, caller?: object): Promise<ILeagueRewardResult> {
        if (adv) {
            return this.sendWithRewards<CmdRoleWatchAdvertRspMsg>(
                (onRsp) => new RequestRoleWatchAdvert({ type: LEAGUE_AD_TYPE_UNION_DONATE }, caller, onRsp),
                (rsp) => rsp.tlCmdGoods ?? [],
            );
        }
        return this.sendWithRewards<CmdUnionDonateRspMsg>(
            (onRsp) => new RequestUnionDonate({ adv: false }, caller, onRsp),
            (rsp) => {
                if (!rsp.ret) return null;
                const gain = this.donateGain;
                if (!gain) {
                    console.warn('[League] 捐献奖励数未就绪，跳过奖励明细');
                    return [];
                }
                return [
                    { resId: LEAGUE_UNION_COIN_RES_ID, number: String(gain.coin) },
                    { resId: LEAGUE_UNION_CONTRI_RES_ID, number: String(gain.exp) },
                ] as unknown as CmdGoods[];
            },
        );
    }

    async loadDiscount(): Promise<ILeagueDiscountSnapshot> {
        const rows = parseUnionDiscountRows(await readRows(LEAGUE_UNION_DISCOUNT_TABLE));
        const row = rows[0] ?? null;
        const config = parseLeagueP4Config(await readRows(GAME_CONFIG_TABLE));
        const roleUnion = this.readMyRoleUnionRow();
        const canBargain = canLeagueBargain(countOf(roleUnion?.todayBargainTimes), config.bargainBuyCount);
        const canBuy = canLeagueBuyBargain(countOf(roleUnion?.todayBuyBargainTimes), config.bargainBuyCount);

        const act = this.readUnionActivity(LeagueACT_TYPE.DISCOUNT);
        const actInfo = act?.tlCmdUnionActInfo ?? [];
        const nameOf = this.memberNameLookup();
        const listRows = buildLeagueDiscountRows(actInfo, nameOf);
        const view = buildLeagueDiscountView(row, actInfo, act ? toSecFromMs(act.resetTime) : 0, canBargain, canBuy);
        const { items, resources } = await this.loadIconTables();
        const owned = await this.ownedResourceOf(LEAGUE_COIN_RES_ID);
        const enough = view ? owned >= view.priceNow : false;

        return {
            row,
            view,
            rows: listRows,
            countText: fillLeagueText(LEAGUE_TEXTS.discount.countTemplate, listRows.length),
            config,
            canBargain,
            canBuy,
            enough,
            items,
            resources,
        };
    }

    async loadLeagueEntryRedDots(): Promise<ILeagueEntryRedDots> {
        const config = parseLeagueP4Config(await readRows(GAME_CONFIG_TABLE));
        const unionId = this.myUnionId();
        const joined = !!unionId && unionId !== '0';
        const roleUnion = this.readMyRoleUnionRow();

        const taskRows = parseTaskUnionRows(await readRows(LEAGUE_TASK_UNION_TABLE));
        const progressRows = parseTaskUnionProgressRows(await readRows(LEAGUE_TASK_PROGRESS_TABLE));
        const cmds = this.readTaskCmds();

        const northRows = parseNorthTaskUnionRows(await readRows(LEAGUE_TASK_UNION_TABLE));
        const northConfig = parseLeagueNorthConfig(await readRows(GAME_CONFIG_TABLE));
        const northAct = parseLeagueActivity(this.readUnionActivity(LeagueACT_TYPE.NORTHERN_EXPEDITION));
        const adRows = await readRows('ad');

        return {
            discount: joined
                && hasLeagueDiscountRedDot(countOf(roleUnion?.todayBargainTimes), config.bargainBuyCount),
            task: joined
                && hasLeagueTaskRedDot(
                    taskRows,
                    cmds,
                    progressRows,
                    countOf(roleUnion?.todayTaskGetProgressCount),
                ),
            north: joined
                && hasLeagueNorthRedDot(
                    northAct,
                    readSelfRoleId(),
                    northConfig.enterMaxCount,
                    northRows,
                    cmds,
                ),
            northOpen: joined && isLeagueNorthOpen(new Date().getHours(), northConfig),
            donate: joined
                && hasLeagueDonateRedDot(
                    leagueAdUsed(LEAGUE_AD_TYPE_UNION_DONATE),
                    leagueAdLimit(adRows, LEAGUE_AD_TYPE_UNION_DONATE),
                ),
        };
    }

    async requestBargain(buy: boolean, caller?: object): Promise<ILeagueRewardResult> {
        return this.sendWithRewards<CmdUnionBargainRspMsg>(
            (onRsp) => new RequestUnionBargain({ buy: buy === true }, caller, onRsp),
            (rsp) => rsp.ret ? rsp.tlCmdGoods ?? [] : null,
        );
    }

    async requestActList(type: number, caller?: object): Promise<LeagueRequestResult> {
        const value = Number.isFinite(type) ? Math.trunc(type) : 0;
        return this.send(() => new RequestUnionActList({ type: value }, caller));
    }

    async loadTask(): Promise<ILeagueTaskSnapshot> {
        const taskRows: ILeagueTaskUnionRow[] = parseTaskUnionRows(await readRows(LEAGUE_TASK_UNION_TABLE));
        const progressRows: ILeagueTaskProgressRow[] = parseTaskUnionProgressRows(await readRows(LEAGUE_TASK_PROGRESS_TABLE));
        const adRows = await readRows('ad');
        const cmds = this.readTaskCmds();

        const rows = buildLeagueTaskRowViews(taskRows, cmds);
        const { done, total } = leagueTaskProgress(taskRows, cmds);

        const roleUnion = this.readMyRoleUnionRow();
        const progressGot = countOf(roleUnion?.todayTaskGetProgressCount);
        const boxes: ILeagueTaskBoxView[] = buildLeagueTaskBoxViews(progressRows, done, progressGot);

        const { items, resources } = await this.loadIconTables();
        return {
            rows,
            boxes,
            done,
            total,
            progressValue: Math.min(done, total),
            progressMax: total,
            showAd: countOf(roleUnion?.todayTaskAdvTimes) <= 0,
            adAvailable: leagueAdPlaybackAvailable,
            adRest: leagueAdRest(adRows, LEAGUE_AD_TYPE_UNION_TASK),
            adLimit: leagueAdLimit(adRows, LEAGUE_AD_TYPE_UNION_TASK),
            hasRedDot: hasLeagueTaskRedDot(taskRows, cmds, progressRows, progressGot),
            items,
            resources,
        };
    }

    async requestTaskReward(resId: number, caller?: object): Promise<ILeagueRewardResult> {
        const id = Number.isFinite(resId) ? Math.trunc(resId) : 0;
        if (id <= 0) return { status: NetRequestStatus.Failed, rewards: [] };
        return this.sendWithRewards<CmdTaskUnionGetRewardRspMsg>(
            (onRsp) => new RequestTaskUnionGetReward({ resId: id }, caller, onRsp),
            (rsp) => rsp.ret ? rsp.tlCmdGoods ?? [] : null,
        );
    }

    async requestTaskAdvert(resId: number, caller?: object): Promise<LeagueRequestResult> {
        const id = Number.isFinite(resId) ? Math.trunc(resId) : 0;
        if (id <= 0) return NetRequestStatus.Failed;
        return this.send(() => new RequestRoleWatchAdvert(
            { type: LEAGUE_AD_TYPE_UNION_TASK, id },
            caller,
        ));
    }

    async requestTaskProgressReward(subType: number, caller?: object): Promise<ILeagueRewardResult> {
        const value = Number.isFinite(subType) ? Math.trunc(subType) : 0;
        if (value <= 0) return { status: NetRequestStatus.Failed, rewards: [] };
        return this.sendWithRewards<CmdTaskUnionGetProgressRewardRspMsg>(
            (onRsp) => new RequestTaskUnionGetProgressReward({ subType: value }, caller, onRsp),
            (rsp) => rsp.ret ? rsp.tlCmdGoods ?? [] : null,
        );
    }

    async loadNorthExpedition(): Promise<ILeagueNorthSnapshot> {
        const config = parseLeagueNorthConfig(await readRows(GAME_CONFIG_TABLE));
        const actRaw = this.readUnionActivity(LeagueACT_TYPE.NORTHERN_EXPEDITION);
        const act: ILeagueActivityView | null = parseLeagueActivity(actRaw);

        const selfRoleId = readSelfRoleId();
        const guanKaRows = parseLeagueGuanKaRows(await readRows(LEAGUE_GUANKA_REWARD_TABLE));
        const monsters = parseLeagueMonsterRows(await readRows(MONSTER_TABLE));
        const boss: ILeagueMonsterView | null = leagueNorthBossOf(guanKaRows, monsters, act ? act.id : 0);

        const unionId = this.myUnionId();
        const joined = !!unionId && unionId !== '0';

        const taskRows = parseNorthTaskUnionRows(await readRows(LEAGUE_TASK_UNION_TABLE));
        const cmds = this.readTaskCmds();

        const stats = leagueActSelfStats(act, selfRoleId);
        const rewardRedDot = hasLeagueNorthRewardRedDot(taskRows, cmds, LeagueNorthRewardTab.League)
            || hasLeagueNorthRewardRedDot(taskRows, cmds, LeagueNorthRewardTab.Role);

        const { items, resources } = await this.loadIconTables();
        return {
            joined,
            config,
            act,
            boss,
            timesText: leagueNorthTimesText(config, stats.times),
            selfTimes: stats.times,
            todayDrumTimes: countOf(this.readMyRoleUnionRow()?.todayDrumTimes),
            buffText: leagueNorthBuffText(config, act ? act.addBuffTimes : 0),
            buffAddTimes: act ? act.addBuffTimes : 0,
            selfValue: stats.value,
            leagueValue: act ? act.allValue : 0,
            dailyRewards: config.dailyRewards,
            hasRedDot: joined && hasLeagueNorthRedDot(
                act,
                selfRoleId,
                config.enterMaxCount,
                taskRows,
                cmds,
            ),
            challengeRedDot: hasLeagueNorthChallengeRedDot(act, selfRoleId, config.enterMaxCount),
            rewardRedDot,
            items,
            resources,
        };
    }

    async loadNorthReward(): Promise<ILeagueNorthRewardSnapshot> {
        const rows = parseNorthTaskUnionRows(await readRows(LEAGUE_TASK_UNION_TABLE));
        const cmds = this.readTaskCmds();
        const leagueRedDot = hasLeagueNorthRewardRedDot(rows, cmds, LeagueNorthRewardTab.League);
        const roleRedDot = hasLeagueNorthRewardRedDot(rows, cmds, LeagueNorthRewardTab.Role);
        const { items, resources } = await this.loadIconTables();
        return {
            leagueRows: buildLeagueNorthRewardRowViews(northRewardRowsOf(rows, LeagueNorthRewardTab.League), cmds),
            roleRows: buildLeagueNorthRewardRowViews(northRewardRowsOf(rows, LeagueNorthRewardTab.Role), cmds),
            leagueRedDot,
            roleRedDot,
            hasRedDot: leagueRedDot || roleRedDot,
            items,
            resources,
        };
    }

    async loadNorthRank(tab: LeagueNorthRankTab, caller?: object): Promise<ILeagueNorthRankSnapshot> {
        const rankType = tab === LeagueNorthRankTab.Progress ? LEAGUE_NORTH_RANK_TYPE.progress : LEAGUE_NORTH_RANK_TYPE.league;
        const awards = parseUnionRankAwardRows(await readRows(LEAGUE_UNION_RANK_AWARD_TABLE));

        const rsp = await this.requestRsp<CmdGetRankRspMsg>((done, fail) => new RequestGetRank({
            rankType,
            showNum: LEAGUE_NORTH_RANK_SHOW_NUM,
            unionId: readSelfRoleId(),
        }, caller, done, fail));

        const rankInfo = rsp?.rankInfo ?? null;
        const { items, resources } = await this.loadIconTables();
        if (!rankInfo) {
            return { tab, rankType, rows: [], myRow: null, ok: false, items, resources };
        }
        const rows = buildLeagueNorthRankRowViews(parseLeagueRankRows(rankInfo.rankList), awards);
        const myRankRows = parseLeagueRankRows(rankInfo.myRank ? [rankInfo.myRank] : []);
        return {
            tab,
            rankType,
            rows,
            myRow: myRankRows.length > 0 ? buildLeagueNorthRankRowView(myRankRows[0], awards) : null,
            ok: true,
            items,
            resources,
        };
    }

    async requestDrum(caller?: object): Promise<LeagueRequestResult> {
        return this.send(() => new RequestUnionActDrum({ type: LeagueACT_TYPE.NORTHERN_EXPEDITION }, caller));
    }

    async requestSweep(caller?: object): Promise<ILeagueRewardResult> {
        return this.sendWithRewards<CmdUnionActSweepRspMsg>(
            (onRsp) => new RequestUnionActSweep(
                { type: LeagueACT_TYPE.NORTHERN_EXPEDITION }, caller, onRsp,
            ),
            (rsp) => rsp.ret ? rsp.tlCmdGoods ?? [] : null,
        );
    }

    private async requestRsp<T>(
        make: (done: (rsp: T) => void, fail: () => void) => any,
    ): Promise<T | null> {
        let response: T | null = null;
        const status = await GameNet.sendRequest(() => make(
            rsp => { response = rsp; }, () => { response = null; },
        ), { timeoutMs: WRITE_TIMEOUT_MS, tag: 'League' });
        return status === NetRequestStatus.Ok ? response : null;
    }

    private readTaskCmds(): ILeagueTaskCmd[] {
        const out: ILeagueTaskCmd[] = [];
        for (const row of CacheMgr.instance.getTlCmdTask()) {
            out.push({
                resId: row.resId,
                count: countOf(row.count),
                rewardState: row.rewardState,
            });
        }
        return out;
    }

    private async ownedResourceOf(resId: number): Promise<number> {
        const properties = parseLeaguePropertyRows(await readRows(ROLE_PROPERTY_TABLE));
        const key = findLeagueProperty(properties, resId)?.key ?? '';
        return rolePropertyAmount(readSelfRoleRow(), key).value;
    }

    private async loadIconTables(): Promise<{
        items: Map<number, ILeagueGoodsInfo>;
        resources: Map<number, ILeagueGoodsInfo>;
    }> {
        return {
            items: parseItemRows(await readRows(ITEM_TABLE)),
            resources: parseRolePropertyRows(await readRows(ROLE_PROPERTY_TABLE)),
        };
    }

    private readShopGoodsRows(): unknown[] {
        const shop = CacheMgr.instance.getCmdShop(LEAGUE_SHOP_TYPE_UNION);
        return shop?.tlCmdShopGoods ?? [];
    }

    private readMyRoleUnionRow(): CmdRoleUnion | null {
        const rows = readCacheRows('CmdRoleUnion');
        const selfId = readSelfRoleId();
        let first: CmdRoleUnion | null = null;
        for (const raw of rows) {
            if (!raw || typeof raw !== 'object') continue;
            const row = raw as CmdRoleUnion;
            if (!first) first = row;
            if (selfId && toIdString((row as { roleId?: unknown }).roleId) === selfId) return row;
        }
        return first;
    }

    private readUnionActivity(type: number): CmdUnionActivity | null {
        const unionId = this.myUnionId();
        if (unionId && unionId !== '0') {
            const hit = CacheMgr.instance.getCmdUnionActivity(unionId);
            if (hit && hit.type === type) return hit;
        }
        for (const row of CacheMgr.instance.getTlCmdUnionActivity()) {
            if (row.type === type) return row;
        }
        return null;
    }

    private myUnionId(): string {
        const row = this.readMyRoleUnionRow();
        return toIdString((row as { unionId?: unknown } | null)?.unionId);
    }

    private memberNameLookup(): (roleId: string) => string | null | undefined {
        const members = normalizeLeagueMembers(readCacheRows('CmdUnionMember'));
        const byRole = new Map<string, string>();
        for (const member of members) byRole.set(member.roleId, member.name);
        return (roleId: string) => byRole.get(roleId);
    }

    private async appoint(
        memberId: string,
        officialId: number,
        type: boolean,
        caller?: object,
    ): Promise<LeagueRequestResult> {
        return this.memberRequest(
            (id) => new RequestUnionAppoint({ memberId: id, officialId, type }, caller),
            memberId,
        );
    }

    private memberRequest(make: (id: string) => any, memberId: string): Promise<LeagueRequestResult> {
        const id = toIdString(memberId);
        if (!id || id === '0') return Promise.resolve(NetRequestStatus.Failed);
        return this.send(() => make(id));
    }

    private async send(make: () => any): Promise<LeagueRequestResult> {
        return GameNet.sendRequest(make, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'League' });
    }

    private async sendWithRewards<Rsp>(
        make: (onRsp: (rsp: Rsp) => void) => unknown,
        rewardsOf: (rsp: Rsp) => CmdGoods[] | null,
    ): Promise<ILeagueRewardResult> {
        let rewards: CmdGoods[] | null = null;
        const status = await this.sendWithResponse(make, rsp => { rewards = rewardsOf(rsp); });
        if (status !== NetRequestStatus.Ok) return { status, rewards: [] };
        return rewards === null ? { status: NetRequestStatus.Failed, rewards: [] } : { status: NetRequestStatus.Ok, rewards };
    }

    private async sendWithResponse<Rsp>(
        make: (onRsp: (rsp: Rsp) => void) => unknown,
        onResponse: (rsp: Rsp) => void,
    ): Promise<LeagueRequestResult> {
        let applied = false;
        const status = await GameNet.sendRequest(() => make((rsp: Rsp) => {
            applied = true;
            onResponse(rsp);
        }), { timeoutMs: WRITE_TIMEOUT_MS, tag: 'League' });
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const leagueRepository: ILeagueRepository = new RuntimeLeagueRepository();

export const LEAGUE_READ_TIMEOUT_MS = READ_TIMEOUT_MS;
export const LEAGUE_WRITE_TIMEOUT_MS = WRITE_TIMEOUT_MS;

export { LeagueEditType };

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);
