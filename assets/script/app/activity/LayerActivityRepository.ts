import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import type {
    IActivityGoodsInfo,
    IActivityProgressRow,
    IActivityServerState,
    IActivityTabRow,
    IActivityTaskRow,
} from './LayerActivityTable';
import {
    activityCoinOf,
    EMPTY_ACTIVITY_STATE,
    findDayChallengeTab,
    normalizeActivityState,
    parseItemRows,
    parseProgressRows,
    parseRolePropertyRows,
    parseTabRows,
    parseTaskRows,
    sortTasksForDisplay,
} from './LayerActivityTable';
import {
    RequestTakeDayActProgressReward,
    RequestTakeDayChallengeActReward,
} from './RequestActivityMsg';

import { ACTIVITY_TABLE, ACTIVITY_TAB_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';

export interface IActivitySnapshot {
    readonly tasks: readonly IActivityTaskRow[];
    readonly boxes: readonly IActivityProgressRow[];
    readonly items: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly resources: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly tabs: readonly IActivityTabRow[];
    readonly tab: IActivityTabRow | null;
    readonly state: IActivityServerState;
}

export enum ActivityRequestExtra {
    NoInstance = 'noInstance',
}

export type ActivityRequestResult = INetRequestStatus | ActivityRequestExtra;

export interface IActivityRepository {
    load(): Promise<IActivitySnapshot>;
    claimTask(taskResId: number, caller?: object): Promise<ActivityRequestResult>;
    claimBox(id: number, caller?: object): Promise<ActivityRequestResult>;
    subscribe(caller: object, listener: () => void): () => void;
    peekState(): IActivityServerState;
}

const ACTIVITY_CACHES = ['CmdActivity', 'CmdRole'] as const;

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

function readActivityCmds(): readonly unknown[] {
    try {
        return CacheMgr.instance.getTlCmdActivity() ?? [];
    } catch (error) {
        console.warn('[Activity] 读 CmdActivity 缓存失败', error);
        return [];
    }
}

function readRoleRows(): readonly unknown[] {
    try {
        return CacheMgr.instance.getTlCmdRole() ?? [];
    } catch (error) {
        console.warn('[Activity] 读 CmdRole 缓存失败', error);
        return [];
    }
}

export class RuntimeActivityRepository implements IActivityRepository {
    private activityRows: readonly unknown[] | null = null;

    async load(): Promise<IActivitySnapshot> {
        const [taskRows, progressRows, tabRows, activityRows, itemRows, resourceRows] = await Promise.all([
            readRows('dayChallengeActTask'),
            readRows('dayChallengeActTaskProgress'),
            readRows(ACTIVITY_TAB_TABLE),
            readRows(ACTIVITY_TABLE),
            readRows(ITEM_TABLE),
            readRows(ROLE_PROPERTY_TABLE),
        ]);
        const tables = parseTaskRows(taskRows);
        const boxes = parseProgressRows(progressRows);
        const tabs = parseTabRows(tabRows);
        this.activityRows = activityRows;
        const base = normalizeActivityState(readActivityCmds(), activityRows);
        const state: IActivityServerState = { ...base, coin: activityCoinOf(readRoleRows()) };
        return {
            tasks: sortTasksForDisplay(tables, state),
            boxes,
            items: parseItemRows(itemRows),
            resources: parseRolePropertyRows(resourceRows),
            tabs,
            tab: findDayChallengeTab(tabs),
            state,
        };
    }

    peekState(): IActivityServerState {
        const activityRows = this.activityRows;
        if (!activityRows) return EMPTY_ACTIVITY_STATE;
        const base = normalizeActivityState(readActivityCmds(), activityRows);
        return { ...base, coin: activityCoinOf(readRoleRows()) };
    }

    subscribe(caller: object, listener: () => void): () => void {
        const mgr = CacheMgr.instance;
        const bound: string[] = [];
        for (const cacheName of ACTIVITY_CACHES) {
            try {
                mgr.setEventChange(cacheName, caller, listener);
                bound.push(cacheName);
            } catch (error) {
                console.warn('[Activity] 订阅活动缓存失败，界面将只在主动操作后刷新', error);
            }
        }
        if (bound.length === 0) return () => {};
        let done = false;
        return () => {
            if (done) return;
            done = true;
            for (const cacheName of bound) {
                try {
                    mgr.removeEventChange(cacheName, caller, listener);
                } catch (error) {
                    console.warn('[Activity] 取消活动缓存订阅失败', error);
                }
            }
        };
    }

    async claimTask(taskResId: number, caller?: object): Promise<ActivityRequestResult> {
        const instanceId = this.instanceIdOrZero();
        if (instanceId <= 0) return ActivityRequestExtra.NoInstance;
        return this.writeRequest(
            (cb) => new RequestTakeDayChallengeActReward(
                { resId: instanceId, taskResId },
                caller,
                cb,
            ),
            '领取任务奖励',
            'tlReward',
        );
    }

    async claimBox(id: number, caller?: object): Promise<ActivityRequestResult> {
        const instanceId = this.instanceIdOrZero();
        if (instanceId <= 0) return ActivityRequestExtra.NoInstance;
        return this.writeRequest(
            (cb) => new RequestTakeDayActProgressReward({ resId: instanceId, id }, caller, cb),
            '领取周活跃宝箱',
            'tlCmdGoods',
        );
    }

    private instanceIdOrZero(): number {
        const activityRows = this.activityRows;
        if (!activityRows) return 0;
        return normalizeActivityState(readActivityCmds(), activityRows).instanceId;
    }

    private async writeRequest(
        build: (cb: (rsp: any) => void) => unknown,
        label: string,
        rewardField: 'tlReward' | 'tlCmdGoods',
    ): Promise<ActivityRequestResult> {
        let responded = false;
        const status = await GameNet.sendRequest(() => build((rsp) => {
            FW.ShowReward(rsp?.[rewardField] ?? []);
            responded = true;
        }), { timeoutMs: WRITE_TIMEOUT_MS, tag: `Activity:${label}` });
        if (status !== NetRequestStatus.Ok) return status;
        return responded ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }
}

export const activityRepository: IActivityRepository = new RuntimeActivityRepository();
