import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import type { IMainTaskRow, IMainTaskState } from './MainTaskTable';
import {
    CMD_COMMON_STATE,
    canClaimOf,
    entryVisibleOf,
    normalizeTaskState,
    parseMainTaskRows,
    pickFirstTaskRow,
    pickHeroTaskRow,
    progressTextOf,
    redDotVisibleOf,
    taskDetailTitleOf,
    taskEntryLabelOf,
    taskTitleOf,
} from './MainTaskTable';
import { GET_HERO_TEXTS, MAIN_TASK_TEXTS } from './MainTaskTexts';
import { RequestTakeMainTaskReward } from './RequestMainTaskMsg';

import { ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';
export interface IHeroTaskSnapshot {
    readonly configured: boolean;
    readonly resId: number;
    readonly name: string;
    readonly max: number;
    readonly value: number;
    readonly rewardResId: number;
    readonly rewardNumber: number;
    readonly rewardName: string;
    readonly rewardIcon: string;
    readonly rewardQuality: number;
    readonly rewardState: number;
    readonly progressText: string;
    readonly canClaim: boolean;
    readonly visible: boolean;
    readonly showRedDot: boolean;
}

export interface IMainTaskRewardEntry {
    readonly resId: number;
    readonly number: number;
    readonly name: string;
    readonly icon: string;
    readonly iconIsPath: boolean;
    readonly quality: number;
}

export interface IMainTaskSnapshot {
    readonly configured: boolean;
    readonly resId: number;
    readonly title: string;
    readonly value: number;
    readonly max: number;
    readonly detailTitle: string;
    readonly entryLabel: string;
    readonly rewards: readonly IMainTaskRewardEntry[];
    readonly rewardState: number;
    readonly progressText: string;
    readonly canClaim: boolean;
    readonly visible: boolean;
    readonly showRedDot: boolean;
    readonly targetType: number;
    readonly goto: number;
}

export type MainTaskRequestResult = INetRequestStatus;

export interface IMainTaskRepository {
    load(): Promise<IHeroTaskSnapshot>;
    loadFirst(): Promise<IMainTaskSnapshot>;
    claim(resId: number, caller?: object): Promise<MainTaskRequestResult>;
}

function emptySnapshot(): IHeroTaskSnapshot {
    return {
        configured: false,
        resId: 0,
        name: '',
        max: 0,
        value: 0,
        rewardResId: 0,
        rewardNumber: 0,
        rewardName: '',
        rewardIcon: '',
        rewardQuality: 1,
        rewardState: 0,
        progressText: progressTextOf(0, 0),
        canClaim: false,
        visible: false,
        showRedDot: false,
    };
}

function readCache(fn: () => unknown[]): readonly unknown[] {
    try {
        return fn() ?? [];
    } catch {
        return [];
    }
}

function findTaskRow(rows: readonly unknown[], resId: number): unknown | null {
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const id = Number((row as Record<string, unknown>).resId);
        if (Number.isFinite(id) && id === resId) return row;
    }
    return null;
}

function taskStateMap(rows: readonly unknown[]): Map<number, IMainTaskState> {
    const out = new Map<number, IMainTaskState>();
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const id = Number((row as Record<string, unknown>).resId);
        if (!Number.isFinite(id) || id <= 0) continue;
        out.set(id, normalizeTaskState(row));
    }
    return out;
}

async function resolveRewardItem(resId: number, count: number): Promise<IMainTaskRewardEntry> {
    const fallback: IMainTaskRewardEntry = { resId, number: count, name: '', icon: '', iconIsPath: true, quality: 1 };
    if (!(resId > 0)) return fallback;
    try {
        const item = await RefUtil.instance.getRefAsync(ITEM_TABLE, 'resId', resId);
        if (item && typeof item === 'object') {
            const r = item as Record<string, unknown>;
            const q = Number(r.quality);
            return {
                resId,
                number: count,
                name: typeof r.name === 'string' ? r.name : '',
                icon: typeof r.icon === 'string' ? r.icon : '',
                iconIsPath: true,
                quality: Number.isFinite(q) && q > 0 ? q : 1,
            };
        }
        const prop = await RefUtil.instance.getRefAsync(ROLE_PROPERTY_TABLE, 'resId', resId);
        if (prop && typeof prop === 'object') {
            const r = prop as Record<string, unknown>;
            const q = Number(r.quality);
            return {
                resId,
                number: count,
                name: typeof r.name === 'string' ? r.name : '',
                icon: typeof r.icon === 'string' ? r.icon : '',
                iconIsPath: false,
                quality: Number.isFinite(q) && q > 0 ? q : 1,
            };
        }
        return fallback;
    } catch (error) {
        console.warn('[MainTask] 读 item / roleProperty 失败', error);
        return fallback;
    }
}

function emptyFirstSnapshot(): IMainTaskSnapshot {
    return {
        configured: false,
        resId: 0,
        title: '',
        value: 0,
        max: 0,
        detailTitle: '',
        entryLabel: '',
        rewards: [],
        rewardState: CMD_COMMON_STATE.UNDONE,
        progressText: progressTextOf(0, 0),
        canClaim: false,
        visible: false,
        showRedDot: false,
        targetType: 0,
        goto: 0,
    };
}

const MAIN_TASK_CACHE = 'CmdTask';

export function subscribeMainTaskChange(caller: object, listener: () => void): () => void {
    const mgr = CacheMgr.instance;
    try {
        mgr.setEventChange(MAIN_TASK_CACHE, caller, listener);
    } catch (error) {
        console.warn('[MainTask] 订阅 CmdTask 缓存失败', error);
        return () => {};
    }
    let done = false;
    return () => {
        if (done) return;
        done = true;
        try {
            mgr.removeEventChange(MAIN_TASK_CACHE, caller, listener);
        } catch (error) {
            console.warn('[MainTask] 取消 CmdTask 缓存订阅失败', error);
        }
    };
}

class MainTaskRepositoryImpl implements IMainTaskRepository {
    async load(): Promise<IHeroTaskSnapshot> {
        let rows: readonly unknown[] = [];
        try {
            rows = (await RefUtil.instance.getRefAllAsync('taskMain')) ?? [];
        } catch (error) {
            console.warn('[MainTask] 读 taskMain 失败', error);
        }

        const row: IMainTaskRow | null = pickHeroTaskRow(parseMainTaskRows(rows));
        if (!row) {
            console.warn(GET_HERO_TEXTS.noTaskWarn);
            return emptySnapshot();
        }

        const taskRows = readCache(() => CacheMgr.instance.getTlCmdTask());
        const rawTask = findTaskRow(taskRows, row.resId);
        if (!rawTask) console.warn(GET_HERO_TEXTS.noCmdWarn);
        const state = normalizeTaskState(rawTask);

        const firstReward = row.reward[0] ?? null;
        const rewardResId = firstReward?.resId ?? 0;
        const rewardNumber = firstReward?.number ?? 0;

        const reward = await resolveRewardItem(rewardResId, rewardNumber);

        return {
            configured: true,
            resId: row.resId,
            name: row.name,
            max: row.maxCount,
            value: state.count,
            rewardResId,
            rewardNumber,
            rewardName: reward.name,
            rewardIcon: reward.icon,
            rewardQuality: reward.quality,
            rewardState: state.rewardState,
            progressText: progressTextOf(state.count, row.maxCount),
            canClaim: canClaimOf(state.rewardState),
            visible: entryVisibleOf(true, state.rewardState),
            showRedDot: redDotVisibleOf(state.rewardState),
        };
    }

    async loadFirst(): Promise<IMainTaskSnapshot> {
        let rows: readonly unknown[] = [];
        try {
            rows = (await RefUtil.instance.getRefAllAsync('taskMain')) ?? [];
        } catch (error) {
            console.warn('[MainTask] 读 taskMain 失败', error);
        }

        const table = parseMainTaskRows(rows);
        const states = taskStateMap(readCache(() => CacheMgr.instance.getTlCmdTask()));
        const pick = pickFirstTaskRow(table, states);
        if (!pick) {
            console.warn(MAIN_TASK_TEXTS.noTaskWarn);
            return emptyFirstSnapshot();
        }

        const rewards = await Promise.all(
            pick.row.reward.map((r) => resolveRewardItem(r.resId, r.number)),
        );

        return {
            configured: true,
            resId: pick.row.resId,
            title: taskTitleOf(pick.row),
            value: pick.state.count,
            max: pick.row.maxCount,
            detailTitle: taskDetailTitleOf(pick.row, pick.state),
            entryLabel: taskEntryLabelOf(pick.row, pick.state),
            rewards,
            rewardState: pick.state.rewardState,
            progressText: progressTextOf(pick.state.count, pick.row.maxCount),
            canClaim: canClaimOf(pick.state.rewardState),
            visible: true,
            showRedDot: redDotVisibleOf(pick.state.rewardState),
            targetType: pick.row.targetType,
            goto: pick.row.goto,
        };
    }

    async claim(resId: number, caller?: object): Promise<MainTaskRequestResult> {
        if (!Number.isFinite(resId) || resId <= 0) return NetRequestStatus.Failed;
        return GameNet.sendRequest(
            () => new RequestTakeMainTaskReward(
                { resId },
                caller,
                (rsp) => FW.ShowReward(rsp?.tlCmdGoods ?? []),
            ),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'MainTask' },
        );
    }
}

export const mainTaskRepository: IMainTaskRepository = new MainTaskRepositoryImpl();
