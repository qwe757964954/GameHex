/**
 * 主界面两侧活动入口 —— 纯数据层，零引擎依赖。
 * 数据来自 open.json，按 belond 过滤、order 升序。
 */

import { WALL_ENTRANCE_URL } from './MainEntranceRoute';
import type { EntranceCondition } from './MainEntranceVisible';

/** open.belond 本页面用到的两个值。 */
export enum EntranceBelond {
    Left = 2,
    Right = 3,
}

/** 条目边长。 */
export const ENTRANCE_ITEM_SIZE = 66;

export interface MainEntranceItem {
    readonly refId: number;
    readonly url: string;
    /** icon.json 的 key（图标名）。 */
    readonly iconKey: string;
    readonly order: number;
}

export interface OpenRowLike {
    readonly refId?: number;
    readonly belond?: number;
    readonly order?: number;
    readonly icon?: string;
    readonly url?: string;
    readonly preResId?: number;
    readonly visibleCondition?: readonly EntranceCondition[];
    /** 红点表达式；空 = 无红点，语义见 `app/rd/RdExprResolver.ts`。 */
    readonly RDExpr?: string;
    /** 一并计入红点的其它入口 `refId`。 */
    readonly tlRDResId?: readonly number[];
}

/** 挑出某一侧入口：belond 匹配、有 icon、isRowVisible 通过，按 order 再 refId 升序；不截断。 */
export function collectEntranceItems(
    openRows: readonly OpenRowLike[] | null | undefined,
    belond: EntranceBelond,
    isRowVisible?: (row: OpenRowLike) => boolean,
): MainEntranceItem[] {
    const out: MainEntranceItem[] = [];
    for (const row of openRows ?? []) {
        if (!row) continue;
        // TabWalls 的历史表项属于角色功能，主城上线后由左侧入口承载。
        const side = row.url === WALL_ENTRANCE_URL && row.belond === 0 ? EntranceBelond.Left : row.belond;
        if (side !== belond) continue;
        const refId = toCount(row.refId);
        if (refId <= 0) continue;
        const iconKey = typeof row.icon === 'string' ? row.icon.trim() : '';
        if (!iconKey) continue;
        if (isRowVisible && !isRowVisible(row)) continue;
        out.push({
            refId,
            url: typeof row.url === 'string' ? row.url : '',
            iconKey,
            order: toCount(row.order),
        });
    }
    out.sort((a, b) => a.order - b.order || a.refId - b.refId);
    return out;
}

export interface EntranceSideLayout {
    /** 初始停在列表末尾（右侧）还是开头（左侧）。 */
    readonly startAtTail: boolean;
}

export const ENTRANCE_SIDE_LAYOUT: Readonly<Record<EntranceBelond, EntranceSideLayout>> = Object.freeze({
    [EntranceBelond.Left]: { startAtTail: false },
    [EntranceBelond.Right]: { startAtTail: true },
});

/** 未知 belond 按左侧处理。 */
export function normalizeBelond(value: number): EntranceBelond {
    return value === EntranceBelond.Right ? EntranceBelond.Right : EntranceBelond.Left;
}

function toCount(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
}
