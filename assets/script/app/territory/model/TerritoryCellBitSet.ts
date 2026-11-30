import type { ITerritoryMonsterBox } from './TerritoryMonsterBox';

const BITS_PER_WORD = 64;
const BITS_PER_HALF = 32;
const HALF_RANGE = 2 ** BITS_PER_HALF;

// Keep the defensive cap independent of the configured map size so newer server maps can be clipped.
export const MAX_BITSET_WORDS = 1 << 16;
export const MAX_EXACT_CELL_IN_NUMBER = 53;

export interface IBitSetDecodeResult {
    readonly cells: number[] | null;
    readonly reason?: string;
}

function isWordHalf(value: unknown): value is number {
    // Protobuf Long exposes signed halves. The encoder below emits equivalent unsigned halves.
    return typeof value === 'number' && Number.isInteger(value) && value >= -(HALF_RANGE / 2) && value < HALF_RANGE;
}

function pushCells(block: number, base: number, limit: number, out: number[]): void {
    while (block !== 0) {
        // Isolate the lowest set bit first to emit cells in ascending order.
        const bit = BITS_PER_HALF - 1 - Math.clz32(block & -block);
        const cell = base + bit;
        if (cell >= limit) return;
        out.push(cell);
        block &= block - 1;
    }
}

/** Decodes repeated uint64. Invalid words invalidate the full snapshot, including words past the map. */
export function decodeCellBitSet(words: unknown, maxCell?: number): IBitSetDecodeResult {
    if (words == null) return { cells: [] };
    if (!Array.isArray(words)) return { cells: null, reason: 'bitSet 不是数组' };
    if (words.length > MAX_BITSET_WORDS) {
        return { cells: null, reason: `bitSet 块数 ${words.length} 超过上限 ${MAX_BITSET_WORDS}` };
    }
    const limit = Number.isFinite(maxCell) && maxCell > 0 ? maxCell : Infinity;
    const cells: number[] = [];
    for (let index = 0; index < words.length; index += 1) {
        const word: unknown = words[index];
        let low: unknown;
        let high: unknown;
        if (typeof word === 'number') {
            if (!Number.isSafeInteger(word) || word < 0) {
                return { cells: null, reason: `bitSet[${index}] 不是非负安全整数（number 无损上限）` };
            }
            low = word % HALF_RANGE;
            high = Math.floor(word / HALF_RANGE);
        } else if (word && typeof word === 'object' && 'low' in word && 'high' in word) {
            ({ low, high } = word);
        }
        if (!isWordHalf(low) || !isWordHalf(high)) {
            return { cells: null, reason: `bitSet[${index}].low/high 必须为 32 位整数` };
        }
        const base = index * BITS_PER_WORD;
        if (base >= limit) continue;
        pushCells(low, base, limit, cells);
        pushCells(high, base + BITS_PER_HALF, limit, cells);
    }
    return { cells };
}

/** Encodes zero-based cells as the halves expected by protobuf's uint64 writer. */
export function encodeCellBitSet(cells: readonly number[]): Array<{ low: number; high: number; unsigned: boolean }> {
    const words: Array<{ low: number; high: number; unsigned: boolean }> = [];
    if (!Array.isArray(cells)) return words;
    for (const cell of cells) {
        if (!Number.isInteger(cell) || cell < 0 || cell >= MAX_BITSET_WORDS * BITS_PER_WORD) continue;
        const index = Math.floor(cell / BITS_PER_WORD);
        const bit = cell % BITS_PER_WORD;
        const word = words[index] ?? (words[index] = { low: 0, high: 0, unsigned: true });
        // Each half is exactly 32 bits, and the unsigned cast preserves bit 31.
        if (bit < BITS_PER_HALF) word.low = (word.low | (1 << bit)) >>> 0;
        else word.high = (word.high | (1 << (bit - BITS_PER_HALF))) >>> 0;
    }
    for (let index = 0; index < words.length; index += 1) {
        if (!words[index]) words[index] = { low: 0, high: 0, unsigned: true };
    }
    return words;
}

/**
 * 服务端快照：一章的格子状态。
 *
 * 与本地 `TerritoryProgressData` 的差别：这是**只读回包**，落地要走
 * `TerritoryProgress` 的规则（起点必占领、探索中的格不可重复占领），
 * 所以这里只保留服务端给的几项，不预判任何本地约束。
 */
export interface ITerritoryCellState {
    readonly levelChapter: number;
    /** 0 = 奖励未领取，1 = 已领取。 */
    readonly rewardState: number;
    /** 已解锁（可探索）的格子。 */
    readonly unlockCells: readonly number[];
    /** 已通关（已占领）的格子。 */
    readonly passCells: readonly number[];
    /**
     * 本章的怪物宝箱（`repeated ChapterMonsterBoxInfo`）。
     *
     * 归一化后一律是数组（没有就是空数组），不保留 `undefined`：
     * 视图判"这一格有没有箱子"只需查表，不必再区分"字段缺失"与"空集合"。
     * 解析口径见 `model/TerritoryMonsterBox`。
     */
    readonly monsterBoxes: readonly ITerritoryMonsterBox[];
}

/** 空快照：请求失败 / 服务端还没数据时用它，避免各处判 null。 */
export function emptyCellState(levelChapter: number): ITerritoryCellState {
    return { levelChapter, rewardState: 0, unlockCells: [], passCells: [], monsterBoxes: [] };
}

/** 奖励是否已领。协议说 0 未领 / 1 已领，其它值一律按未领（宁可让玩家再领一次也别卡住）。 */
export function isRewardClaimed(state: ITerritoryCellState): boolean {
    return state.rewardState === 1;
}
