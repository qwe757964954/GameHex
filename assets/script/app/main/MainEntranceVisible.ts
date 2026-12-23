import { ZCEntranceConditionType } from '../generated/refGen/ZCConfigEnums';

export interface EntranceCondition {
    readonly type?: string;
    /** `chapter` + `cellId`：`unlockCell` / `passCell` 的章节 id 与格子 id（纯数字）；`stepId`：`guideStep` 的引导步骤号（如 `5-3`）。 */
    readonly param?: {
        readonly resId?: number;
        readonly value?: number;
        readonly chapter?: number;
        readonly cellId?: number;
        readonly stepId?: string;
    };
    readonly tip?: string;
}

export interface EntranceVisibleRow {
    readonly refId?: number;
    readonly preResId?: number;
    readonly visibleCondition?: readonly EntranceCondition[];
}

export interface EntrancePlayerState {
    readonly hasRole: boolean;
    readonly roleLevel: number;
    readonly createdDays: number;
    readonly rechargeCount: number;
    readonly firstRechargeId: number;
    readonly firstRechargeNextExists: boolean;
    readonly audit: boolean;
    readonly guardExists: boolean;
    readonly lotteryOpenIds: readonly number[];
    readonly miningShow: boolean;
    readonly dailyShareShow: boolean;
    readonly osRankShow: boolean;
    readonly isLevelPassed: (level: number) => boolean;
    readonly isTerritoryLevelPassed: (levelId: number) => boolean;
    readonly isTerritoryLevelActivated: (levelId: number) => boolean;
    readonly isChapterCellUnlocked: (chapter: number, cellId: number) => boolean;
    readonly isChapterCellPassed: (chapter: number, cellId: number) => boolean;
    /** 新手引导主链步骤是否已完成（`guideStep` 条件，如 `5-3` 完成卡牌升级引导）。 */
    readonly isGuideStepCompleted: (stepId: string) => boolean;
}

export const EMPTY_ENTRANCE_PLAYER_STATE: EntrancePlayerState = Object.freeze({
    hasRole: false,
    roleLevel: 0,
    createdDays: 0,
    rechargeCount: 0,
    firstRechargeId: 0,
    firstRechargeNextExists: false,
    audit: false,
    guardExists: false,
    lotteryOpenIds: [],
    miningShow: false,
    dailyShareShow: false,
    osRankShow: false,
    isLevelPassed: () => false,
    isTerritoryLevelPassed: () => false,
    isTerritoryLevelActivated: () => false,
    isChapterCellUnlocked: () => false,
    isChapterCellPassed: () => false,
    isGuideStepCompleted: () => false,
});

export enum EntranceConditionVerdict {
    Pass = 'pass',
    Fail = 'fail',
    Skip = 'skip',
}

export function evaluateEntranceCondition(
    condition: EntranceCondition | null | undefined,
    state: EntrancePlayerState,
): EntranceConditionVerdict {
    if (!condition) return EntranceConditionVerdict.Skip;
    const type = typeof condition.type === 'string' ? condition.type.trim() : '';
    if (!type) return EntranceConditionVerdict.Skip;

    const resId = toCountOrNull(condition.param?.resId);
    const value = toCountOrNull(condition.param?.value);

    switch (type) {
        case ZCEntranceConditionType.Open:
            return EntranceConditionVerdict.Pass;
        case ZCEntranceConditionType.Close:
            return EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.NotTiShen:
            return state.audit ? EntranceConditionVerdict.Fail : EntranceConditionVerdict.Pass;
        case ZCEntranceConditionType.RoleLevel:
            if (value == null) return missingParam(type, 'value');
            return state.hasRole && state.roleLevel >= value ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.BattleLevel:
            if (resId == null) return missingParam(type, 'resId');
            return state.isLevelPassed(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.TerritoryLevel:
            if (resId == null) return missingParam(type, 'resId');
            return state.isTerritoryLevelPassed(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.TerritoryLevelActivated:
            if (resId == null) return missingParam(type, 'resId');
            return state.isTerritoryLevelActivated(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.UnlockCell: {
            const chapter = toCountOrNull(condition.param?.chapter);
            const cellId = toCountOrNull(condition.param?.cellId);
            if (chapter == null || cellId == null) return missingParam(type, 'chapter/cellId');
            return state.isChapterCellUnlocked(chapter, cellId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.PassCell: {
            const chapter = toCountOrNull(condition.param?.chapter);
            const cellId = toCountOrNull(condition.param?.cellId);
            if (chapter == null || cellId == null) return missingParam(type, 'chapter/cellId');
            return state.isChapterCellPassed(chapter, cellId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.GuideStep: {
            const stepId = typeof condition.param?.stepId === 'string' ? condition.param.stepId.trim() : '';
            if (!stepId) return missingParam(type, 'stepId');
            return state.isGuideStepCompleted(stepId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.RoleCreateDays: {
            if (resId == null || value == null) return missingParam(type, 'resId/value');
            return state.createdDays >= resId && state.createdDays <= value ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.MiningShow:
            return state.miningShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.HasFirstRecharge:
            return hasFirstRecharge(state) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.DailyShareShow:
            return state.dailyShareShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.OsRankShow:
            return state.osRankShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case ZCEntranceConditionType.GuardsExist: {
            if (value == null) return missingParam(type, 'value');
            return (state.hasRole && state.roleLevel >= value) || state.guardExists ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.LotteryOpen: {
            if (resId == null) return missingParam(type, 'resId');
            return state.lotteryOpenIds.includes(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case ZCEntranceConditionType.GuanKaGiftShow:
            return EntranceConditionVerdict.Fail;
        default:
            console.warn(`[MainEntranceVisible] 未识别条件类型 "${type}"，按不满足处理`);
            return EntranceConditionVerdict.Fail;
    }
}

function hasFirstRecharge(state: EntrancePlayerState): boolean {
    if (!state.hasRole) return false;
    if (state.rechargeCount <= 0) return true;
    if (state.firstRechargeId <= 0) return true;
    return state.firstRechargeNextExists;
}

export function expandVisibleConditions(
    row: EntranceVisibleRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null | undefined,
): EntranceCondition[] {
    const out: EntranceCondition[] = [];
    collectConditions(row, byRefId ?? null, out, new Set<number>());
    return out;
}

function collectConditions(
    row: EntranceVisibleRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null,
    out: EntranceCondition[],
    visited: Set<number>,
): void {
    if (!row) return;

    const refId = toCountOrNull(row.refId);
    const preResId = toCountOrNull(row.preResId);
    if (preResId != null && byRefId) {
        if (visited.has(preResId)) {
            console.warn(`[MainEntranceVisible] preResId 成环：${refId ?? '?'} -> ${preResId}，已停止`);
        } else {
            visited.add(preResId);
            collectConditions(byRefId.get(preResId), byRefId, out, visited);
        }
    }

    for (const condition of row.visibleCondition ?? []) {
        out.push(condition);
    }
}

export function isEntranceRowVisible(
    row: EntranceVisibleRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null | undefined,
    state: EntrancePlayerState,
): boolean {
    return !findBlockingEntranceCondition(row, byRefId, state);
}

export function findBlockingEntranceCondition(
    row: EntranceVisibleRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null | undefined,
    state: EntrancePlayerState,
): EntranceCondition | undefined {
    return expandVisibleConditions(row, byRefId).find(condition => evaluateEntranceCondition(condition, state) === EntranceConditionVerdict.Fail);
}

export function indexOpenRowsByRefId(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): Map<number, EntranceVisibleRow> {
    const map = new Map<number, EntranceVisibleRow>();
    for (const row of openRows ?? []) {
        const refId = toCountOrNull(row?.refId);
        if (refId == null) continue;
        map.set(refId, row);
    }
    return map;
}

function toCountOrNull(value: unknown): number | null {
    if (value == null) return null;
    let num: number;
    if (typeof value === 'number') {
        num = value;
    } else if (typeof value === 'string') {
        num = Number(value);
    } else if (typeof value === 'object') {
        const long = value as { toNumber?: () => number; low?: number; high?: number };
        if (typeof long.low === 'number' && typeof long.high === 'number') {
            num = long.high * 4294967296 + (long.low >>> 0);
        } else if (typeof long.toNumber === 'function') {
            num = long.toNumber();
        } else {
            return null;
        }
    } else {
        return null;
    }
    if (!Number.isFinite(num) || num < 0) return null;
    return num;
}

function missingParam(type: string, which: string): EntranceConditionVerdict {
    console.warn(`[MainEntranceVisible] 条件 "${type}" 缺参数 ${which}，按不满足处理`);
    return EntranceConditionVerdict.Fail;
}
