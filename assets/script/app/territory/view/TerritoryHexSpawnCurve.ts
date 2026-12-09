/** 新地块生成的时间轴（纯函数采样）。 */

import { easing } from 'cc';
import { territoryHexStaggerDelays, type IHexStaggerCell } from '../model/TerritoryHexStagger';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

/** 一套进场节奏。普通生成与「胜利通过」只用参数区分，曲线完全共用。 */
export interface ITerritoryHexSpawnTiming {
    /** 单格时长（秒）。 */
    readonly seconds: number;
    /** 起手缩放。 */
    readonly fromScale: number;
    /** 透明度在第几成铺满（0~1）。 */
    readonly opacityPortion: number;
    /** 相邻两格的间隔（秒）。 */
    readonly stagger: number;
    /** 错峰总上限（秒）。 */
    readonly staggerMax: number;
    /** 过冲峰值（`1` = 不过冲）。 */
    readonly peakScale: number;
    /** 过冲峰值出现在第几成（`1` = 用不上）。 */
    readonly peakPortion: number;
}

/** 普通档：新地块生成（云散开 / 解锁一片）。单一配置真源。 */
export const TERRITORY_HEX_SPAWN_TIMING: ITerritoryHexSpawnTiming = Object.freeze({
    seconds: 0.4,
    fromScale: 0.55,
    opacityPortion: 0.7,
    stagger: 0.055,
    staggerMax: 0.3,
    peakScale: 1,
    peakPortion: 1,
});

/** 单格生成时长（秒）。 */
export const TERRITORY_HEX_SPAWN_SECONDS = TERRITORY_HEX_SPAWN_TIMING.seconds;

/** 相邻两格出场间隔（秒）。 */
export const TERRITORY_HEX_SPAWN_STAGGER_SECONDS = TERRITORY_HEX_SPAWN_TIMING.stagger;

/** 错峰总上限（秒），超出部分同时出现。 */
export const TERRITORY_HEX_SPAWN_STAGGER_MAX_SECONDS = TERRITORY_HEX_SPAWN_TIMING.staggerMax;

/** 起手缩放，避免缩到 0 时看不出六边形轮廓。 */
export const TERRITORY_HEX_SPAWN_FROM_SCALE = TERRITORY_HEX_SPAWN_TIMING.fromScale;

/** 透明度在该进度前铺满，剩余时间留给继续放大。 */
export const TERRITORY_HEX_SPAWN_OPACITY_PORTION = TERRITORY_HEX_SPAWN_TIMING.opacityPortion;

// 「胜利通过」那一批：同一套曲线，参数更重

/** > 「胜利通过的地块动画节奏感需要比普通的地块生成动画更强，更明显」 */
export const TERRITORY_HEX_SPAWN_VICTORY_TIMING: ITerritoryHexSpawnTiming = Object.freeze({
    seconds: 0.62,
    fromScale: 0.28,
    opacityPortion: 0.5,
    stagger: 0.14,
    staggerMax: 0.62,
    peakScale: 1.14,
    peakPortion: 0.72,
});

/** 见 {@link TERRITORY_HEX_SPAWN_VICTORY_TIMING}：普通 0.4 ⇒ 胜利 0.62。 */
export const TERRITORY_HEX_SPAWN_VICTORY_SECONDS = TERRITORY_HEX_SPAWN_VICTORY_TIMING.seconds;

/** 见同上：普通 0.3 ⇒ 胜利 0.62。 */
export const TERRITORY_HEX_SPAWN_VICTORY_STAGGER_MAX_SECONDS = TERRITORY_HEX_SPAWN_VICTORY_TIMING.staggerMax;

/** 某一时刻的姿态。视图直接照着写节点，不再做二次换算。 */
export interface ITerritoryHexSpawnFrame {
    /** 格节点缩放（`TERRITORY_HEX_SPAWN_FROM_SCALE → 1`）。 */
    readonly scale: number;
    /** 格节点不透明度（`0 → 1`，视图乘 255 取整）。 */
    readonly opacity: number;
}

/** 参与错峰排序的一格：直接复用公共错峰单元定义，保持命名兼容。 */
export type ITerritoryHexSpawnCell = IHexStaggerCell;

/** 已用时（秒）→ 这一帧的缩放与不透明度。 */
export function territoryHexSpawnFrame(
    seconds: number,
    timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
): ITerritoryHexSpawnFrame {
    // `!(seconds > 0)` 一次挡掉 NaN / 0 / 负数 / -Infinity（NaN 的比较恒 false，正是想要的）。
    if (!(seconds > 0)) {
        return { scale: timing.fromScale, opacity: 0 };
    }
    if (seconds >= timing.seconds) return { scale: 1, opacity: 1 };
    const t = seconds / timing.seconds;
    const fade = easing.cubicOut(clamp01(t / timing.opacityPortion));
    const peakPortion = timing.peakScale > 1 ? clamp01(timing.peakPortion) : 1;
    // 没有过冲（普通档）：一条缓出长到底，`peakPortion = 1` 直接走最后那支。
    if (peakPortion >= 1) {
        return {
            scale: timing.fromScale + (1 - timing.fromScale) * easing.cubicOut(t),
            opacity: fade,
        };
    }
    // 过冲（胜利档）：前段长到 `peakScale`，后段收回到 1 —— 两头都是精确值，中间不会跳。
    if (t < peakPortion) {
        return {
            scale: timing.fromScale + (timing.peakScale - timing.fromScale) * easing.cubicOut(t / peakPortion),
            opacity: fade,
        };
    }
    const settle = easing.cubicOut((t - peakPortion) / (1 - peakPortion));
    return {
        scale: timing.peakScale + (1 - timing.peakScale) * settle,
        opacity: fade,
    };
}

/** 一批新格 → 每格的延迟（秒）。 */
export function territoryHexSpawnDelays(
    cells: readonly ITerritoryHexSpawnCell[],
    stagger: number = TERRITORY_HEX_SPAWN_STAGGER_SECONDS,
    staggerMax: number = TERRITORY_HEX_SPAWN_STAGGER_MAX_SECONDS,
): ReadonlyMap<number, number> {
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    const cap = Number.isFinite(staggerMax) && staggerMax > 0 ? staggerMax : 0;
    return territoryHexStaggerDelays(cells, gap, cap);
}

/** 一批格子全部播完需要多久（秒）—— 页面/用例用它判断"整批是否结束"。 */
export function territoryHexSpawnBatchSeconds(
    cellCount: number,
    timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
): number {
    if (!(cellCount > 0)) return 0;
    const gap = Number.isFinite(timing.stagger) && timing.stagger > 0 ? timing.stagger : 0;
    const cap = Number.isFinite(timing.staggerMax) && timing.staggerMax > 0 ? timing.staggerMax : 0;
    const delay = Math.min(cap, (cellCount - 1) * gap);
    return delay + timing.seconds;
}
