import { WALL_ENTRANCE_URL } from './MainEntranceRoute';
import type { EntranceCondition } from './MainEntranceVisible';

export enum EntranceBelond {
    Left = 2,
    Right = 3,
}

export const ENTRANCE_ITEM_SIZE = 66;

export interface MainEntranceItem {
    readonly refId: number;
    readonly url: string;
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
    readonly RDExpr?: string;
    readonly tlRDResId?: readonly number[];
}

export function collectEntranceItems(
    openRows: readonly OpenRowLike[] | null | undefined,
    belond: EntranceBelond,
    isRowVisible?: (row: OpenRowLike) => boolean,
): MainEntranceItem[] {
    const out: MainEntranceItem[] = [];
    for (const row of openRows ?? []) {
        if (!row) continue;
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
    readonly startAtTail: boolean;
}

export const ENTRANCE_SIDE_LAYOUT: Readonly<Record<EntranceBelond, EntranceSideLayout>> = Object.freeze({
    [EntranceBelond.Left]: { startAtTail: false },
    [EntranceBelond.Right]: { startAtTail: true },
});

export function normalizeBelond(value: number): EntranceBelond {
    return value === EntranceBelond.Right ? EntranceBelond.Right : EntranceBelond.Left;
}

function toCount(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
}
