
import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IRechargeDailyRoundView } from './RechargeDailyTable';
import {
    buildRoundView,
    parseRechargeDailyRows,
    readRoundProgresses,
} from './RechargeDailyTable';
import { parseRechargeItemMap } from './RechargeItemMap';
import {
    RequestRechargeDailyGetAccReward,
    RequestRechargeDailyGetReward,
} from './RequestRechargeDailyMsg';

import { ITEM_TABLE } from '../../core/config/TableNames';
import type { INetRequestStatus } from '../../core/types/NetResult';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
export interface IRechargeDailySnapshot {
    readonly rounds: readonly IRechargeDailyRoundView[];
    readonly items: ReadonlyMap<number, { readonly quality: number; readonly icon: string }>;
}

export type RechargeDailyRequestResult = INetRequestStatus;

export interface IRechargeDailyRepository {
    load(): Promise<IRechargeDailySnapshot>;
    claimDay(round: number, day: number, caller?: object): Promise<RechargeDailyRequestResult>;
    claimAcc(round: number, day: number, caller?: object): Promise<RechargeDailyRequestResult>;
}


const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readCmd(): unknown {
    try {
        const rows = CacheMgr.instance.getTlCmdRechargeDaily() ?? [];
        for (const row of rows) {
            if (row) return row;
        }
    } catch (error) {
        console.warn('[RechargeDaily] 读 CmdRechargeDaily 缓存失败', error);
    }
    return null;
}

export class RuntimeRechargeDailyRepository implements IRechargeDailyRepository {
    async load(): Promise<IRechargeDailySnapshot> {
        const [rowArr, itemRows] = await Promise.all([
            readRows('rechargeDaily'),
            readRows(ITEM_TABLE),
        ]);

        const rows = parseRechargeDailyRows(rowArr);
        const progresses = readRoundProgresses(readCmd());

        const rounds = Array.from(new Set(rows.map((row) => row.round)))
            .sort((a, b) => a - b)
            .map((round) => buildRoundView(round, rows, progresses.get(round)));

        return {
            rounds,
            items: parseRechargeItemMap(itemRows),
        };
    }

    async claimDay(round: number, day: number, caller?: object): Promise<RechargeDailyRequestResult> {
        const msg = new RequestRechargeDailyGetReward({ id: round, day }, caller, (rsp) => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
        });
        return this.sendClaim(msg);
    }

    async claimAcc(round: number, day: number, caller?: object): Promise<RechargeDailyRequestResult> {
        const msg = new RequestRechargeDailyGetAccReward({ id: round, day }, caller, (rsp) => {
            FW.ShowReward(rsp?.tlCmdGoods ?? []);
        });
        return this.sendClaim(msg);
    }

    private async sendClaim(
        msg: RequestRechargeDailyGetReward | RequestRechargeDailyGetAccReward,
    ): Promise<RechargeDailyRequestResult> {
        return GameNet.sendRequest(() => msg, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'RechargeDaily' });
    }
}

export const rechargeDailyRepository: IRechargeDailyRepository = new RuntimeRechargeDailyRepository();
