import type { ITerritoryMonsterBox } from './TerritoryMonsterBox';

const BITS_PER_WORD = 64;
const BITS_PER_HALF = 32;
const HALF_RANGE = 2 ** BITS_PER_HALF;

export const MAX_BITSET_WORDS = 1 << 16;
export const MAX_EXACT_CELL_IN_NUMBER = 53;

export interface IBitSetDecodeResult {
    readonly cells: number[] | null;
    readonly reason?: string;
}

function isWordHalf(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= -(HALF_RANGE / 2) && value < HALF_RANGE;
}

function pushCells(block: number, base: number, limit: number, out: number[]): void {
    while (block !== 0) {
        const bit = BITS_PER_HALF - 1 - Math.clz32(block & -block);
        const cell = base + bit;
        if (cell >= limit) return;
        out.push(cell);
        block &= block - 1;
    }
}

export function decodeCellBitSet(words: unknown, maxCell?: number): IBitSetDecodeResult {
    if (words == null) return { cells: [] };
    if (!Array.isArray(words)) return { cells: null, reason: 'bitSet 不是数组' };
    if (words.length > MAX_BITSET_WORDS) {
        return { cells: null, reason: `bitSet 块数 ${words.length} 超过上限 ${MAX_BITSET_WORDS}` };
    }
    const limit = typeof maxCell === 'number' && Number.isFinite(maxCell) && maxCell > 0 ? maxCell : Infinity;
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

export function encodeCellBitSet(cells: readonly number[]): Array<{ low: number; high: number; unsigned: boolean }> {
    const words: Array<{ low: number; high: number; unsigned: boolean }> = [];
    if (!Array.isArray(cells)) return words;
    for (const cell of cells) {
        if (!Number.isInteger(cell) || cell < 0 || cell >= MAX_BITSET_WORDS * BITS_PER_WORD) continue;
        const index = Math.floor(cell / BITS_PER_WORD);
        const bit = cell % BITS_PER_WORD;
        const word = words[index] ?? (words[index] = { low: 0, high: 0, unsigned: true });
        if (bit < BITS_PER_HALF) word.low = (word.low | (1 << bit)) >>> 0;
        else word.high = (word.high | (1 << (bit - BITS_PER_HALF))) >>> 0;
    }
    for (let index = 0; index < words.length; index += 1) {
        if (!words[index]) words[index] = { low: 0, high: 0, unsigned: true };
    }
    return words;
}

export interface ITerritoryCellState {
    readonly levelChapter: number;
    readonly rewardState: number;
    readonly unlockCells: readonly number[];
    readonly passCells: readonly number[];
    readonly monsterBoxes: readonly ITerritoryMonsterBox[];
}

export function emptyCellState(levelChapter: number): ITerritoryCellState {
    return { levelChapter, rewardState: 0, unlockCells: [], passCells: [], monsterBoxes: [] };
}

export function isRewardClaimed(state: ITerritoryCellState): boolean {
    return state.rewardState === 1;
}
