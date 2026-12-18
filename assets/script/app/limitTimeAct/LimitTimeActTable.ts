import { toCount } from '../net/RequestGuard';
import { parseRewardAmounts } from '../../core/table/RewardRows';
import { TaskPhase, taskPhaseRank } from '../common/TaskOrder';
import { LimitTimeTaskState } from './LimitTimeActTypes';
import type {
    ILimitTimeActConfig,
    ILimitTimeActData,
    ILimitTimeActMeta,
    ILimitTimeGoodsRow,
    ILimitTimeGoodsState,
    ILimitTimeReward,
    ILimitTimeTaskRow,
    ILimitTimeTaskState,
} from './LimitTimeActTypes';

const LIMIT_TIME_ACT_TYPE = 101;

export { TaskPhase as LimitTimeTaskPhase };

export enum LimitTimeGoodsPhase {
    Buyable = 'buyable',
    Soldout = 'soldout',
}

export function parseRewards(raw: unknown): ILimitTimeReward[] {
    return parseRewardAmounts(raw);
}

export function parseTaskRows(rows: readonly unknown[]): ILimitTimeTaskRow[] {
    const out: ILimitTimeTaskRow[] = [];
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        const name = typeof row.name === 'string' ? row.name : '';
        if (resId <= 0 || name.length === 0) continue;
        const param = row.param && typeof row.param === 'object'
            ? (row.param as Record<string, unknown>)
            : null;
        out.push({
            resId,
            name,
            sort: toCount(row.sort),
            desc: typeof row.desc === 'string' ? row.desc : '',
            targetType: toCount(row.targetType),
            count: param ? toCount(param.count) : 0,
            rewards: parseRewards(row.reward),
        });
    }
    out.sort((a, b) => a.sort - b.sort || a.resId - b.resId);
    return out;
}

export function parseGoodsRows(rows: readonly unknown[]): ILimitTimeGoodsRow[] {
    const out: ILimitTimeGoodsRow[] = [];
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.push({
            resId,
            title: typeof row.title === 'string' ? row.title : '',
            desc: typeof row.desc === 'string' ? row.desc : '',
            rewards: parseRewards(row.reward),
            priceType: toCount(row.priceType),
            cost: toCount(row.cost),
            count: toCount(row.count),
            discount: toCount(row.discount),
        });
    }
    out.sort((a, b) => a.resId - b.resId);
    return out;
}

function parseJsonObject(content: unknown): Record<string, unknown> {
    if (typeof content === 'string' && content.length > 0) {
        try {
            const parsed = JSON.parse(content);
            if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
        } catch (error) {
            console.warn('[LimitTimeAct] 活动配置 JSON 解析失败', error);
        }
        return {};
    }
    if (content && typeof content === 'object') return content as Record<string, unknown>;
    return {};
}

function parseActConfigRaw(raw: Record<string, unknown>): ILimitTimeActConfig {
    return {
        tasks: parseTaskRows(asArray(raw.limitTimeTask)),
        dayGifts: parseGoodsRows(asArray(raw.limitTimeDay)),
        limitBuys: parseGoodsRows(asArray(raw.limitTimeActivity)),
    };
}

export function parseActConfig(content: unknown): ILimitTimeActConfig {
    return parseActConfigRaw(parseJsonObject(content));
}

export function parseActTitleAndIcon(configRows: readonly unknown[]): { title: string; icon: string } {
    let title = '';
    let icon = '';
    for (const raw of configRows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const key = typeof row.key === 'string' ? row.key : '';
        if (key === 'icon') icon = typeof row.value === 'string' ? row.value : '';
        else if (typeof row.title === 'string' && row.title.length > 0 && !title) title = row.title;
    }
    return { title, icon };
}

export function parseActBundle(content: unknown): {
    config: ILimitTimeActConfig;
    title: string;
    icon: string;
} {
    const raw = parseJsonObject(content);
    const titleAndIcon = parseActTitleAndIcon(asArray(raw.limitTimeConfig));
    return {
        config: parseActConfigRaw(raw),
        title: titleAndIcon.title,
        icon: titleAndIcon.icon,
    };
}

export function findLimitTimeMeta(activitySimples: readonly unknown[]): ILimitTimeActMeta | null {
    for (const raw of activitySimples ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const cmd = raw as Record<string, unknown>;
        if (toCount(cmd.type) !== LIMIT_TIME_ACT_TYPE) continue;
        if (cmd.exist === false) continue;
        const time = cmd.cmdActivityTime && typeof cmd.cmdActivityTime === 'object'
            ? (cmd.cmdActivityTime as Record<string, unknown>)
            : null;
        const jsonNames: string[] = [];
        if (Array.isArray(cmd.jsonNames)) {
            for (const name of cmd.jsonNames) {
                if (typeof name === 'string') jsonNames.push(name);
            }
        }
        return {
            id: typeof cmd.id === 'string' ? cmd.id : String(cmd.id ?? ''),
            type: LIMIT_TIME_ACT_TYPE,
            jsonNames,
            endTime: toCount(time?.endTime),
            title: '',
            icon: '',
        };
    }
    return null;
}

function parseDataList<T>(
    raw: Record<string, unknown>,
    key: string,
    previous: readonly T[] | null,
    parse: (rows: readonly unknown[]) => T[],
): T[] {
    const value = raw[key];
    if (Object.prototype.hasOwnProperty.call(raw, key) && Array.isArray(value)) {
        return parse(value);
    }
    return previous ? previous.slice() : [];
}

export function parseActData(rsp: unknown, previous?: ILimitTimeActData | null): ILimitTimeActData {
    if (!rsp || typeof rsp !== 'object') {
        return previous ?? { tasks: [], dayGifts: [], limitBuys: [] };
    }
    const raw = rsp as Record<string, unknown>;
    return {
        tasks: parseDataList(raw, 'tlCmdTask', previous ? previous.tasks : null, parseTaskStates),
        dayGifts: parseDataList(raw, 'tlLimitTimeDay', previous ? previous.dayGifts : null, parseGoodsStates),
        limitBuys: parseDataList(raw, 'tlLimitTimeActivity', previous ? previous.limitBuys : null, parseGoodsStates),
    };
}

export function parseTaskStates(rows: readonly unknown[]): ILimitTimeTaskState[] {
    const out: ILimitTimeTaskState[] = [];
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.push({
            resId,
            count: toCount(row.count),
            state: toCount(row.rewardState),
        });
    }
    return out;
}

export function parseGoodsStates(rows: readonly unknown[]): ILimitTimeGoodsState[] {
    const out: ILimitTimeGoodsState[] = [];
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.push({ resId, times: toCount(row.times) });
    }
    return out;
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

export function taskStateOf(resId: number, states: readonly ILimitTimeTaskState[]): ILimitTimeTaskState {
    return states.find((s) => s.resId === resId) ?? {
        resId,
        count: 0,
        state: LimitTimeTaskState.Undone,
    };
}

export function goodsTimesOf(resId: number, states: readonly ILimitTimeGoodsState[]): number {
    return states.find((s) => s.resId === resId)?.times ?? 0;
}

function taskPhaseWithState(task: ILimitTimeTaskRow, state: ILimitTimeTaskState | undefined): TaskPhase {
    if (state) {
        if (state.state === LimitTimeTaskState.Rewarded) return TaskPhase.Taken;
        if (state.state === LimitTimeTaskState.Finish) return TaskPhase.Claimable;
    }
    return task.targetType > 0 ? TaskPhase.Goto : TaskPhase.Undone;
}

export function taskPhaseOf(task: ILimitTimeTaskRow, states: readonly ILimitTimeTaskState[]): TaskPhase {
    return taskPhaseWithState(task, taskStateOf(task.resId, states));
}

export function taskProgressText(task: ILimitTimeTaskRow, states: readonly ILimitTimeTaskState[]): string {
    const process = taskStateOf(task.resId, states).count;
    return `${task.name} (${process}/${task.count})`;
}

export function sortTasksForDisplay(
    tasks: readonly ILimitTimeTaskRow[],
    states: readonly ILimitTimeTaskState[],
): ILimitTimeTaskRow[] {
    const stateById = new Map<number, ILimitTimeTaskState>();
    for (const state of states ?? []) stateById.set(state.resId, state);
    const ranked = (tasks ?? []).map((task) => ({
        task,
        rank: taskPhaseRank(taskPhaseWithState(task, stateById.get(task.resId))),
    }));
    ranked.sort((a, b) => a.rank - b.rank || a.task.sort - b.task.sort || a.task.resId - b.task.resId);
    return ranked.map((entry) => entry.task);
}

export function goodsPhaseOf(row: ILimitTimeGoodsRow, states: readonly ILimitTimeGoodsState[]): LimitTimeGoodsPhase {
    return goodsRemainOf(row, states) > 0 ? LimitTimeGoodsPhase.Buyable : LimitTimeGoodsPhase.Soldout;
}

export function goodsRemainOf(row: ILimitTimeGoodsRow, states: readonly ILimitTimeGoodsState[]): number {
    return Math.max(0, row.count - goodsTimesOf(row.resId, states));
}

export function sortGoodsForDisplay(
    rows: readonly ILimitTimeGoodsRow[],
    states: readonly ILimitTimeGoodsState[],
): ILimitTimeGoodsRow[] {
    const timesById = new Map<number, number>();
    for (const state of states ?? []) timesById.set(state.resId, state.times);
    const ranked = (rows ?? []).map((row) => ({
        row,
        buyable: Math.max(0, row.count - (timesById.get(row.resId) ?? 0)) > 0 ? 1 : 0,
    }));
    ranked.sort((a, b) => b.buyable - a.buyable || a.row.resId - b.row.resId);
    return ranked.map((entry) => entry.row);
}