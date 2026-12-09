import type { INetRequestStatus } from '../../core/types/NetResult';
/**
 * 主线任务数据端口：读 `taskMain` 表与 `CmdTask` 缓存、发领奖请求。
 * 判定全在 `MainTaskTable`（纯函数、可单测）。缓存未就绪（未登录 / `GameNet.doPrepare()`
 * 之前）时返回空快照，让 HUD 显示 0 进度，而不是白屏 + 一片报错。
 */

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../net/CacheMgr';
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
/** 「10级领取」HUD 一次刷新要的全部数据。 */
export interface IHeroTaskSnapshot {
    /** 表里有没有 `targetType = 99` 那行。 */
    readonly configured: boolean;
    /** 任务 id（= 领奖请求的 `resId`）；没配为 0。 */
    readonly resId: number;
    /** 任务名。 */
    readonly name: string;
    /** 进度上限。 */
    readonly max: number;
    /** 当前进度。 */
    readonly value: number;
    /** 奖励物 resId；没配为 0。 */
    readonly rewardResId: number;
    /** 奖励数量。 */
    readonly rewardNumber: number;
    /** 奖励物品名（`item` 表；取不到为空串）。 */
    readonly rewardName: string;
    /** 奖励图标路径（相对 `assets/resources/`；取不到为空串）。 */
    readonly rewardIcon: string;
    /** 奖励品质（取不到为 1）。 */
    readonly rewardQuality: number;
    /** `CmdCommonState`。 */
    readonly rewardState: number;
    /** 进度文案 `(7/10)`。 */
    readonly progressText: string;
    /** 能不能领（FINISH）。 */
    readonly canClaim: boolean;
    /** HUD 显不显示。 */
    readonly visible: boolean;
    /** 红点亮不亮。 */
    readonly showRedDot: boolean;
}

/** 详情弹窗一个奖励格：`item` / `roleProperty` 表解析后的形状。 */
export interface IMainTaskRewardEntry {
    /** 物品 resId。 */
    readonly resId: number;
    /** 数量。 */
    readonly number: number;
    /** 物品名（取不到为空串）。 */
    readonly name: string;
    /** 图标：`item` 是相对 `assets/resources/` 的路径，`roleProperty` 是 FGUI 裸组件名。 */
    readonly icon: string;
    /** `icon` 是否为资源路径（`roleProperty` 的裸名落 `icons/resource/`）。 */
    readonly iconIsPath: boolean;
    /** 品质（取不到为 1）。 */
    readonly quality: number;
}

/** 当前主线任务（主界面入口 + 详情弹窗）一次刷新要的全部数据；与「10级领取」的区别是多奖励、要弹详情。 */
export interface IMainTaskSnapshot {
    /** 有没有可展示的主线任务；没有 ⇒ 入口隐藏、详情不弹。 */
    readonly configured: boolean;
    /** 任务 id（= 领奖请求的 `resId`）；没选出来为 0。 */
    readonly resId: number;
    /** 任务名（`{count}` 已替换）。 */
    readonly title: string;
    /** 当前进度。 */
    readonly value: number;
    /** 进度上限。 */
    readonly max: number;
    /** 详情标题 `名 (x/y)`。 */
    readonly detailTitle: string;
    /** 入口两行文案 `名\n(x/y)`。 */
    readonly entryLabel: string;
    /** 奖励列表。 */
    readonly rewards: readonly IMainTaskRewardEntry[];
    /** `CmdCommonState`。 */
    readonly rewardState: number;
    /** 进度文案 `(4/5)`。 */
    readonly progressText: string;
    /** 能不能领；可领时入口点击直接领奖，不弹详情。 */
    readonly canClaim: boolean;
    /** 入口 / 弹窗显不显示（选出来的必是 UNDONE / FINISH，等价于 configured）。 */
    readonly visible: boolean;
    /** 红点亮不亮。 */
    readonly showRedDot: boolean;
    /** 任务类型；领地任务按当前任务目标优先导航。 */
    readonly targetType: number;
    /** 配表跳转 id。 */
    readonly goto: number;
}

/** 请求结果：三态，页面据此决定提示文案。 */
export type MainTaskRequestResult = INetRequestStatus;

export interface IMainTaskRepository {
    /** 读表 + 读缓存，组装「10级领取」快照；不发请求。 */
    load(): Promise<IHeroTaskSnapshot>;
    /** 读表 + 读缓存，选出当前主线任务（入口与详情共用）；不发请求。 */
    loadFirst(): Promise<IMainTaskSnapshot>;
    /** 领奖（「10级领取」与常规主线任务同一个协议）。 */
    claim(resId: number, caller?: object): Promise<MainTaskRequestResult>;
}

/** 表没配时的空快照。 */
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

/** 读缓存表；`CacheMgrGen` 缺表时抛异常（不是返回空），此处兜成空数组。 */
function readCache(fn: () => unknown[]): readonly unknown[] {
    try {
        return fn() ?? [];
    } catch {
        return [];
    }
}

/** 在 `CmdTask` 缓存里按 resId 找任务行。 */
function findTaskRow(rows: readonly unknown[], resId: number): unknown | null {
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const id = Number((row as Record<string, unknown>).resId);
        if (Number.isFinite(id) && id === resId) return row;
    }
    return null;
}

/** `CmdTask` 缓存全量 → `resId → 收敛后的状态`。 */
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

/**
 * 奖励物 → `item` / `roleProperty` 表解析出的形状。
 * 先查 `item`（键是 resId，不是 id），查不到再查 `roleProperty`（货币类，icon 是 FGUI 裸名）；
 * 两支都查不到时返回只带 id + 数量的条目，调用方按「画品质框不画图标」降级。
 */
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

/** 没有可展示的主线任务时的空快照。 */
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

/** 主线任务所在缓存表名。 */
const MAIN_TASK_CACHE = 'CmdTask';

/**
 * 订阅 `CmdTask` 变化：服务端结算后推任务进度 / 奖励状态，入口常驻不重建，
 * 不订阅会一直停在打开页面那一刻的快照。返回退订函数；订阅失败只打日志，
 * 不影响 `onLoad` 的首次读取。
 */
export function subscribeMainTaskChange(caller: object, listener: () => void): () => void {
    const mgr = CacheMgr.instance;
    try {
        // 一次缓存批次只触发一次（add / update / delete 都覆盖），入口重读即可。
        mgr.setEventChange(MAIN_TASK_CACHE, caller, listener);
    } catch (error) {
        // 未登录时 protoCache 描述表还没加载，构造缓存会抛；订阅失败不影响 onLoad 的首次读取。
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

        // 名字 / 图标 / 品质与详情弹窗走同一个 resolveRewardItem。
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

    /** 选当前主线任务（入口 + 详情共用）：一组奖励，详情 / 入口两套文案。 */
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

/** 全局单例（页面默认用它；测试可注入替身）。 */
export const mainTaskRepository: IMainTaskRepository = new MainTaskRepositoryImpl();
