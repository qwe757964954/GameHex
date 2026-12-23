import { toCount } from '../../../core/value/Coerce';

export interface IChapterTitleRewardClaim {
    readonly index: number;
    readonly goods: readonly unknown[];
}

export function normalizeChapterTitleRewardIndexList(raw: unknown, maxIndex: number): number[] {
    if (!Array.isArray(raw)) return [];
    const indexes = new Set<number>();
    for (let i = 0; i < raw.length; i++) {
        const index = toCount(raw[i]);
        if (Number.isSafeInteger(index) && index >= 1 && index <= maxIndex) indexes.add(index);
    }
    return Array.from(indexes).sort((a, b) => a - b);
}

export function readChapterTitleRewardGetRsp(rsp: unknown, maxIndex: number): IChapterTitleRewardClaim | null {
    if (!rsp || typeof rsp !== 'object') return null;
    const record = rsp as { index?: unknown; tlCmdGoods?: unknown };
    const index = toCount(record.index);
    if (!Number.isSafeInteger(index) || index < 1 || index > maxIndex) return null;
    const goods = Array.isArray(record.tlCmdGoods) ? record.tlCmdGoods : [];
    return { index, goods };
}