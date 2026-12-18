
import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IRechargeActivityInfo, IRechargeTotalPageView } from './RechargeActivityTable';
import {
    RECHARGE_TAB,
    buildRechargeTotalPageView,
    parseRechargeActPlanRows,
    parseRechargeActivityRows,
    parseRechargeTabRows,
    readRechargeActivities,
    rechargeTotalRedDot,
} from './RechargeActivityTable';
import { parseRechargeItemMap } from './RechargeItemMap';
import { RequestTakeRechargeGiftActReward } from './RequestRechargeActivityMsg';

import { ACTIVITY_TABLE, ACTIVITY_TAB_TABLE, ITEM_TABLE } from '../../core/config/TableNames';
import type { INetRequestStatus } from '../../core/types/NetResult';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
export interface IRechargeActivitySnapshot {
    readonly pages: ReadonlyMap<number, IRechargeTotalPageView>;
    readonly activities: readonly IRechargeActivityInfo[];
    readonly items: ReadonlyMap<number, { readonly quality: number; readonly icon: string }>;
    readonly advancedTabVisible: boolean;
    readonly hasRedDot: boolean;
}

export type RechargeActivityRequestResult = INetRequestStatus;

export interface IRechargeActivityRepository {
    load(): Promise<IRechargeActivitySnapshot>;
    claim(activityId: number, rechargeProcess: number, caller?: object): Promise<RechargeActivityRequestResult>;
}


const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readCmdActivities(): unknown[] {
    try {
        return CacheMgr.instance.getTlCmdActivity() ?? [];
    } catch (error) {
        console.warn('[RechargeActivity] 读 CmdActivity 缓存失败', error);
        return [];
    }
}

export class RuntimeRechargeActivityRepository implements IRechargeActivityRepository {
    async load(): Promise<IRechargeActivitySnapshot> {
        const [tabRows, activityRows, planRowArr, itemRows] = await Promise.all([
            readRows(ACTIVITY_TAB_TABLE),
            readRows(ACTIVITY_TABLE),
            readRows('rechargeGiftActPlan'),
            readRows(ITEM_TABLE),
        ]);

        const tabMap = parseRechargeTabRows(tabRows);
        const activityMap = parseRechargeActivityRows(activityRows);
        const planRows = parseRechargeActPlanRows(planRowArr);
        const activities = readRechargeActivities(readCmdActivities(), activityMap);

        const pages = new Map<number, IRechargeTotalPageView>();
        for (const tab of [RECHARGE_TAB.base, RECHARGE_TAB.advanced]) {
            pages.set(tab, buildRechargeTotalPageView(tab, activities, planRows, tabMap));
        }

        return {
            pages,
            activities,
            items: parseRechargeItemMap(itemRows),
            advancedTabVisible: pages.get(RECHARGE_TAB.advanced)?.advancedTabVisible ?? false,
            hasRedDot: rechargeTotalRedDot(activities, planRows),
        };
    }

    async claim(
        activityId: number,
        rechargeProcess: number,
        caller?: object,
    ): Promise<RechargeActivityRequestResult> {
        const msg = new RequestTakeRechargeGiftActReward(
            { resId: activityId, rechargeProcess },
            caller,
            (rsp) => FW.ShowReward(rsp?.tlReward ?? []),
        );
        return GameNet.sendRequest(() => msg, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'RechargeActivity' });
    }
}

export const rechargeActivityRepository: IRechargeActivityRepository =
    new RuntimeRechargeActivityRepository();
