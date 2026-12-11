/**
 * 四棵装饰树（`69010`~`69013`）的**格内散落**（2026-12-09 第 175 批）—— 纯函数、零 `cc`。
 *
 * 需求原话（附主城地图截图）：
 * > 69010 / 69011 / 69012 / 69013 4 个装饰树的生成效果改成每个地块内 随机生成 1~3 颗，
 * > 散落摆成格子内，大小改成 0.95~1.1 内随机，层级符合统一的 坐标低的在上方
 *
 * 🔴 「随机」必须是**可复现的随机**：`syncStations` 每秒把整张图全量重画一遍
 * （领地滑动的性能是这么换来的），用 `Math.random` 会让同一格每秒换一丛树 ——
 * 现场读成「树在抖」。所以种子固定取 `cellId`，配 `core/math/DeterministicNoise` 的
 * `hashNoise01`：同一格永远同一丛树，换章 / 重进页面也不变。
 *
 * 三件事都在这一个文件里，**别在视图里再抄一份**：
 * | 量 | 出口 | 口径 |
 * | :-- | :-- | :--- |
 * | 这一格的树数 | `territoryDecorationTrees()` 的长度 | `1~3`，由 `cellId` 的噪声定，不是按帧掷骰子 |
 * | 每棵的落点 | 同上的 `x` / `y` | **地图像素**、相对格心；铺开 + 抖动，全部落在格面内 |
 * | 每棵的大小 | 同上的 `scale` | `0.95~1.1`，乘在既有 `buildSize` 之上（**不替换**它） |
 *
 * 层级不在这里：返回的数组已按「y 大的先画」排好（大的在前 = 先画、被下面的压住），
 * 视图只要按数组下标排子序即可 —— 与 §54 的角色 / 城墙同一条式子，别另立口径。
 */

import { hashNoise01 } from '../../../core/math/DeterministicNoise';

/** 这四棵装饰树（棕榈 / 松树 …）的 `buildId`：走「一格一丛」而不是「一格一棵」。 */
export const TERRITORY_SCATTER_TREE_BUILD_IDS: readonly number[] = Object.freeze([
    69010, 69011, 69012, 69013,
]);

/** 每格几棵（需求原话「随机生成 1~3 颗」）。 */
export const TERRITORY_SCATTER_TREE_COUNT_MIN = 1;
export const TERRITORY_SCATTER_TREE_COUNT_MAX = 3;

/** 大小倍率区间（需求原话「大小改成 0.95~1.1 内随机」）。 */
export const TERRITORY_SCATTER_SCALE_MIN = 0.95;
export const TERRITORY_SCATTER_SCALE_MAX = 1.1;

/**
 * 横向铺开（地图像素）：`count` 棵按槽位均分到 `[-SPREAD, +SPREAD]`，再叠抖动。
 *
 * 格面宽 `126`、树的可见宽 `84 × buildSize(0.8) ≈ 67` ⇒ 中心最多偏到 `±24`
 * （`SPREAD + JITTER`）时外缘才 `≈ 61`，仍在格面内；再大就压到邻格去了。
 */
export const TERRITORY_SCATTER_SPREAD_X = 20;
export const TERRITORY_SCATTER_JITTER_X = 4;

/**
 * 纵向铺开 / 抖动（地图像素，合计 ±12）。
 *
 * 基座本来就在格心**下** 18px（`TERRITORY_BOTTOM_ANCHOR_DROP_PX`）⇒ 基座落在 `-30 ~ -6`，
 * 仍在格面（半高 47）以内。纵向错开是**必须**的：三棵树横向挤不开（一丛 67 宽、格面 126），
 * 只靠横移会叠成一坨；错开 12px 才读得出「2~3 棵」。
 */
export const TERRITORY_SCATTER_SPREAD_Y = 10;
export const TERRITORY_SCATTER_JITTER_Y = 2;

/** 噪声盐：三个量各自一路，免得「第 2 棵一定比第 1 棵大」这种相关性。 */
const SALT_COUNT = 11;
const SALT_X = 23;
const SALT_Y = 37;
const SALT_SCALE = 53;

/** 一棵装饰树的落点与大小（`x` / `y` 是**地图像素**，相对格心、向上为正）。 */
export interface ITerritoryDecorationTree {
    readonly x: number;
    readonly y: number;
    /** 相对「一格一棵」时可见尺寸的倍率（`0.95~1.1`）。 */
    readonly scale: number;
}

/** `buildId` 是否走「格内散落」（非有限值一律 `false`）。 */
export function territoryUsesScatteredTree(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_SCATTER_TREE_BUILD_IDS.includes(buildId);
}

/** 保留 3 位小数：断言的边界（`0.95` / `1.1`）不会被浮点尾数顶出去，肉眼也看不出差别。 */
function round3(value: number): number {
    return Math.round(value * 1000) / 1000;
}

/**
 * 这一格该长几棵、每棵在哪、多大。
 *
 * 返回的数组**已按「y 大的先画」排好**：下标 0 是最远（最先画、被压住）的那棵。
 * 同 y 用 x 兜底，保证结果与输入顺序无关、也不会因为排序不稳定而在两帧间换序。
 *
 * `cellId` 非法（`NaN` / 非有限值）⇒ 当 `0`：宁可落在同一丛上，也不返回 `NaN` 坐标
 * （`setPosition(NaN)` 会让整棵树从画面消失且零报错）。
 */
export function territoryDecorationTrees(cellId: number): readonly ITerritoryDecorationTree[] {
    const seed = Number.isFinite(cellId) ? Math.floor(cellId) : 0;
    const span = TERRITORY_SCATTER_TREE_COUNT_MAX - TERRITORY_SCATTER_TREE_COUNT_MIN + 1;
    const count = TERRITORY_SCATTER_TREE_COUNT_MIN
        + Math.min(span - 1, Math.floor(hashNoise01(seed, 0, SALT_COUNT) * span));

    const trees: ITerritoryDecorationTree[] = [];
    for (let index = 0; index < count; index += 1) {
        // 槽位：单棵就居中（抖一点），多棵按 `-1..+1` 均分 —— 保证不会三棵叠在同一个点上。
        const slot = count <= 1 ? 0 : (index / (count - 1)) * 2 - 1;
        const jitterX = (hashNoise01(seed, index, SALT_X) - 0.5) * 2 * TERRITORY_SCATTER_JITTER_X;
        // 纵向没有槽位：本来就只差 ±10px，再均分就排成一条线了。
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

    // 🔴 y 大的先画（远者先画、近的压上来）—— 与 §54 的角色 / 城墙同一条式子。
    trees.sort((left, right) => (left.y !== right.y ? right.y - left.y : left.x - right.x));
    return trees;
}
