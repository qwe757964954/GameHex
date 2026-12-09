/**
 * 主界面入口可见性判定 —— 纯函数，零引擎依赖。
 * 口径对齐老端：visibleCondition 全用 && 组合，任一不满足即不进列表；preResId 前置条件递归拼在前面。
 */


export interface EntranceCondition {
    /** 缺失/空串 = 整条跳过（不构成约束）。 */
    readonly type?: string;
    readonly param?: { readonly resId?: number; readonly value?: number };
    /**
     * 该条件不满足时的提示文案（`open` 表的 `condition#tip` 列）。
     * 只有「解锁条件」用得上：显示条件不满足时入口整颗不出现，没有可点的东西。
     */
    readonly tip?: string;
}

export interface EntranceVisibleRow {
    readonly refId?: number;
    /** 前置系统 id，可见条件继承它。 */
    readonly preResId?: number;
    readonly visibleCondition?: readonly EntranceCondition[];
}

/** 判定可见性所需状态，均为已算好的最终值（时间/查表留在取数层）。 */
export interface EntrancePlayerState {
    readonly hasRole: boolean;
    readonly roleLevel: number;
    /** 创角第几天，1-based。 */
    readonly createdDays: number;
    readonly rechargeCount: number;
    readonly firstRechargeId: number;
    /** 首充 id+1 档存在（还没买完）。 */
    readonly firstRechargeNextExists: boolean;
    readonly audit: boolean;
    readonly guardExists: boolean;
    readonly lotteryOpenIds: readonly number[];
    readonly miningShow: boolean;
    readonly dailyShareShow: boolean;
    readonly osRankShow: boolean;
    readonly isLevelPassed: (level: number) => boolean;
    /**
     * 领地据点那一片格子通了没有。与 isLevelPassed 不是同一张表：
     * pvp 据点服务端不写 CmdBattleLevel，状态在领地格子 passCells 里。
     */
    readonly isTerritoryLevelPassed: (levelId: number) => boolean;
    /**
     * 领地据点激活了没有：isCellUnlocked || isOwned || isAreaPassed。
     * 与 Passed 是两个口径：「激活第 4 关地块就开功能」必须用后者，否则会晚一整场战斗。
     */
    readonly isTerritoryLevelActivated: (levelId: number) => boolean;
}

/** 什么都没拿到时的兜底：带条件入口一律不显示。 */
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
});


export enum EntranceConditionVerdict {
    Pass = 'pass',
    Fail = 'fail',
    Skip = 'skip',
}

/**
 * 判一条条件；参数缺失 / 未识别类型返回 fail（宁可少显示），并 warn。
 */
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
        case 'open':
            return EntranceConditionVerdict.Pass;
        case 'close':
            return EntranceConditionVerdict.Fail;
        case 'notTiShen':
            return state.audit ? EntranceConditionVerdict.Fail : EntranceConditionVerdict.Pass;
        case 'roleLevel':
            if (value == null) return missingParam(type, 'value');
            return state.hasRole && state.roleLevel >= value ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'battleLevel':
            if (resId == null) return missingParam(type, 'resId');
            return state.isLevelPassed(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'territoryLevel':
            // 领地据点（含 pvp 异步据点）。与 `battleLevel` 分开：前者查 `CmdBattleLevel`，
            // 后者查领地格子 —— 两张表服务端各写各的，合成一个类型会让判定在两个数据源之间摇摆。
            if (resId == null) return missingParam(type, 'resId');
            return state.isTerritoryLevelPassed(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'territoryLevelActivated':
            // 「据点地块**激活**」而非「通关」：花银币解锁那一步就算（快速寻敌用）。
            // 与 `territoryLevel` 并存，是为了让表能分别表达「打完了」和「已激活」两种门槛。
            if (resId == null) return missingParam(type, 'resId');
            return state.isTerritoryLevelActivated(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'roleCreateDays': {
            if (resId == null || value == null) return missingParam(type, 'resId/value');
            return state.createdDays >= resId && state.createdDays <= value ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case 'miningShow':
            return state.miningShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'hasFirstRecharge':
            return hasFirstRecharge(state) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'dailyShareShow':
            return state.dailyShareShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'osRankShow':
            return state.osRankShow ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        case 'guardsExist': {
            if (value == null) return missingParam(type, 'value');
            return (state.hasRole && state.roleLevel >= value) || state.guardExists ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case 'lotteryOpen': {
            if (resId == null) return missingParam(type, 'resId');
            return state.lotteryOpenIds.includes(resId) ? EntranceConditionVerdict.Pass : EntranceConditionVerdict.Fail;
        }
        case 'guanKaGiftShow':
            // 老端该 Var 函数体被注释、无 return，入口永不显示，照搬。
            return EntranceConditionVerdict.Fail;
        default:
            console.warn(`[MainEntranceVisible] 未识别条件类型 "${type}"，按不满足处理`);
            return EntranceConditionVerdict.Fail;
    }
}

/** 老端 VarHasFirstRecharge 照搬。 */
function hasFirstRecharge(state: EntrancePlayerState): boolean {
    if (!state.hasRole) return false;
    if (state.rechargeCount <= 0) return true;
    if (state.firstRechargeId <= 0) return true;
    return state.firstRechargeNextExists;
}


/** 展开完整条件 = [前置链（递归，远的在前）, 自己的]。visited 断环。 */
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

/** 一行入口现在该不该显示（本模块对外唯一判定）。只判 visibleCondition，不判 condition。 */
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

/** open 全表 → refId → 行。 */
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

// ============================================================
// 工具
// ============================================================

/** number/string/Long → 非负数；认不出/负数返回 null（参数"缺"与"配成0"要分开）。 */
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
