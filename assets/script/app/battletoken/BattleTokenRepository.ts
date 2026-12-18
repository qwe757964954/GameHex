import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { type IResGoodsInfo as IActivityGoodsInfo, parseItemRows, parseRolePropertyRows } from '../common/ResTypes';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { ILevelRow, IPlanRow, IRewardRow } from './BattleTokenTable';
import {
    BT_CFG_LEVEL_UP_COST,
    BT_CFG_MAX_LEVEL,
    BT_FALLBACK_MAX_LEVEL,
    BT_SUPPORTED_TYPES,
    buildLevelRows,
    configNum,
    endSecondsOf,
    parseConfigRows,
    parsePlanRows,
    parseRewardRows,
} from './BattleTokenTable';
import {
    RequestBattleTokenOpen,
    RequestBattleTokenReset,
    RequestBattleTokenTakeReward,
} from './RequestBattleTokenMsg';

import { ITEM_TABLE, PAY_CHANNEL_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';
export interface IPlanState {
    readonly open: boolean;
    readonly takenLevels: readonly number[] | null;
}

export interface ITokenState {
    readonly type: number;
    readonly level: number;
    readonly exp: number;
    readonly endSeconds: number;
    readonly planStates: ReadonlyMap<number, IPlanState>;
}

export interface IBattleTokenSnapshot {
    readonly plans: readonly IPlanRow[];
    readonly rewards: readonly IRewardRow[];
    readonly config: ReadonlyMap<string, unknown>;
    readonly items: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly resources: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly payRmb: ReadonlyMap<number, number>;
    readonly states: ReadonlyMap<number, ITokenState>;
    readonly now: number;
}

export enum BattleTokenExtraResult {
    Rejected = 'rejected',
}

export type BattleTokenRequestResult = NetRequestStatus | BattleTokenExtraResult;

export interface IBattleTokenRepository {
    load(nowMs?: number): Promise<IBattleTokenSnapshot>;
    openPlan(resId: number, payChannelId: number, caller?: object): Promise<BattleTokenRequestResult>;
    takeReward(type: number, resId: number, level: number, caller?: object): Promise<BattleTokenRequestResult>;
    reset(caller?: object): Promise<BattleTokenRequestResult>;
    peekState(type: number): ITokenState;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readState(type: number): ITokenState {
    const empty: ITokenState = {
        type,
        level: 0,
        exp: 0,
        endSeconds: 0,
        planStates: new Map<number, IPlanState>(),
    };
    const cmd = CacheMgr.instance.getCmdBattleToken(type);
    if (!cmd) return empty;

    const planStates = new Map<number, IPlanState>();
    for (const item of cmd.tlBattleTokenMessage ?? []) {
        if (item.resId <= 0) continue;
        planStates.set(item.resId, {
            open: item.open,
            takenLevels: item.tlTakeLevel ?? null,
        });
    }

    return {
        type,
        level: cmd.level,
        exp: cmd.exp,
        endSeconds: endSecondsOf(cmd.endTime),
        planStates,
    };
}

async function readPayChannels(): Promise<ReadonlyMap<number, number>> {
    const rows = await readRows(PAY_CHANNEL_TABLE);
    const map = new Map<number, number>();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const id = Number(r.id);
        if (!Number.isFinite(id) || id <= 0) continue;
        map.set(id, Number(r.rmb) || 0);
    }
    return map;
}

export class RuntimeBattleTokenRepository implements IBattleTokenRepository {
    async load(nowMs: number = Date.now()): Promise<IBattleTokenSnapshot> {
        const [planRows, rewardRows, cfgRows, itemRows, resRows, payRmb] = await Promise.all([
            readRows('battleTokenPlan'),
            readRows('battleTokenReward'),
            readRows('battleTokenConfig'),
            readRows(ITEM_TABLE),
            readRows(ROLE_PROPERTY_TABLE),
            readPayChannels(),
        ]);

        const states = new Map<number, ITokenState>();
        for (const type of BT_SUPPORTED_TYPES) states.set(type, readState(type));

        return {
            plans: parsePlanRows(planRows),
            rewards: parseRewardRows(rewardRows),
            config: parseConfigRows(cfgRows),
            items: parseItemRows(itemRows),
            resources: parseRolePropertyRows(resRows),
            payRmb,
            states,
            now: nowMs,
        };
    }

    peekState(type: number): ITokenState {
        return readState(type);
    }

    async openPlan(resId: number, payChannelId: number, caller?: object): Promise<BattleTokenRequestResult> {
        let ret: boolean | null = null;
        const callback = (rsp: CmdBattleTokenOpenRspMsg): void => {
            ret = !!(rsp && rsp.ret);
        };

        const status = await GameNet.sendRequest(
            () => new RequestBattleTokenOpen({ resId }, caller, callback),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'BattleToken' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        if (ret === null) return NetRequestStatus.Failed;
        if (ret === false) return BattleTokenExtraResult.Rejected;
        if (ret === true && payChannelId > 0) FW.pay(payChannelId, 'common', 0);
        return NetRequestStatus.Ok;
    }

    async takeReward(type: number, resId: number, level: number, caller?: object): Promise<BattleTokenRequestResult> {
        let applied = false;
        const callback = (rsp: CmdBattleTokenTakeRewardRspMsg): void => {
            FW.ShowReward(rsp?.tlReward ?? []);
            applied = true;
        };

        const status = await GameNet.sendRequest(
            () => new RequestBattleTokenTakeReward(
                { takeAll: true, resId, level, type },
                caller,
                callback,
            ),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'BattleToken' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    async reset(caller?: object): Promise<BattleTokenRequestResult> {
        let applied = false;
        const status = await GameNet.sendRequest(
            () => new RequestBattleTokenReset({}, caller, () => { applied = true; }),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'BattleToken' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const battleTokenRepository: IBattleTokenRepository = new RuntimeBattleTokenRepository();

export const BT_READ_TIMEOUT_MS = READ_TIMEOUT_MS;
export const BT_WRITE_TIMEOUT_MS = WRITE_TIMEOUT_MS;

export function stateOf(snapshot: IBattleTokenSnapshot, type: number): ITokenState {
    return snapshot.states.get(type) ?? {
        type, level: 0, exp: 0, endSeconds: 0, planStates: new Map<number, IPlanState>(),
    };
}
export function maxLevelOf(snapshot: IBattleTokenSnapshot): number {
    const n = configNum(snapshot.config, BT_CFG_MAX_LEVEL, BT_FALLBACK_MAX_LEVEL);
    return n > 0 ? n : BT_FALLBACK_MAX_LEVEL;
}

export function levelUpCostOf(snapshot: IBattleTokenSnapshot): number {
    const n = configNum(snapshot.config, BT_CFG_LEVEL_UP_COST, 0);
    return n > 0 ? n : 0;
}
export function payRmbOf(snapshot: IBattleTokenSnapshot, planId: number): number {
    return snapshot.payRmb.get(planId) ?? planId;
}

export function goodsOf(snapshot: IBattleTokenSnapshot, resId: number): IActivityGoodsInfo | null {
    return snapshot.items.get(resId) ?? snapshot.resources.get(resId) ?? null;
}

export function rowsOf(snapshot: IBattleTokenSnapshot, type: number): ILevelRow[] {
    return buildLevelRows(snapshot.plans, snapshot.rewards, type, maxLevelOf(snapshot));
}
