
import { hashNoise01 } from '../../../core/math/DeterministicNoise';

export const TERRITORY_SCATTER_TREE_BUILD_IDS: readonly number[] = Object.freeze([
    69010, 69011, 69012, 69013,
]);

export const TERRITORY_SCATTER_TREE_COUNT_MIN = 1;
export const TERRITORY_SCATTER_TREE_COUNT_MAX = 3;

export const TERRITORY_SCATTER_SCALE_MIN = 0.95;
export const TERRITORY_SCATTER_SCALE_MAX = 1.1;

export const TERRITORY_SCATTER_SPREAD_X = 20;
export const TERRITORY_SCATTER_JITTER_X = 4;

export const TERRITORY_SCATTER_SPREAD_Y = 10;
const TERRITORY_SCATTER_JITTER_Y = 2;

const SALT_COUNT = 11;
const SALT_X = 23;
const SALT_Y = 37;
const SALT_SCALE = 53;

export interface ITerritoryDecorationTree {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
}

export function territoryUsesScatteredTree(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_SCATTER_TREE_BUILD_IDS.includes(buildId);
}

function round3(value: number): number {
    return Math.round(value * 1000) / 1000;
}

export function territoryDecorationTrees(cellId: number): readonly ITerritoryDecorationTree[] {
    const seed = Number.isFinite(cellId) ? Math.floor(cellId) : 0;
    const span = TERRITORY_SCATTER_TREE_COUNT_MAX - TERRITORY_SCATTER_TREE_COUNT_MIN + 1;
    const count = TERRITORY_SCATTER_TREE_COUNT_MIN
        + Math.min(span - 1, Math.floor(hashNoise01(seed, 0, SALT_COUNT) * span));

    const trees: ITerritoryDecorationTree[] = [];
    for (let index = 0; index < count; index += 1) {
        const slot = count <= 1 ? 0 : (index / (count - 1)) * 2 - 1;
        const jitterX = (hashNoise01(seed, index, SALT_X) - 0.5) * 2 * TERRITORY_SCATTER_JITTER_X;
        const y = (hashNoise01(seed, index, SALT_Y) - 0.5) * 2 * TERRITORY_SCATTER_SPREAD_Y
            + (hashNoise01(seed, index, SALT_Y + 1) - 0.5) * 2 * TERRITORY_SCATTER_JITTER_Y;
        const scale = TERRITORY_SCATTER_SCALE_MIN
            + hashNoise01(seed, index, SALT_SCALE) * (TERRITORY_SCATTER_SCALE_MAX - TERRITORY_SCATTER_SCALE_MIN);
        trees.push({
            x: round3(slot * TERRITORY_SCATTER_SPREAD_X + jitterX),
            y: round3(y),
            scale: round3(scale),
        });
    }

    trees.sort((left, right) => (left.y !== right.y ? right.y - left.y : left.x - right.x));
    return trees;
}
