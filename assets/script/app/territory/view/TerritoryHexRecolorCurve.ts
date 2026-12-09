/** 关卡通过后地皮换色的时间轴（纯函数采样）。 */

import { easing } from 'cc';
import { territoryHexStaggerDelays } from '../model/TerritoryHexStagger';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

/** 单格换色总时长（秒）。 */
export const TERRITORY_HEX_RECOLOR_SECONDS = 0.36;

/** 相邻两格的换色间隔（秒）。 */
export const TERRITORY_HEX_RECOLOR_STAGGER_SECONDS = 0.07;

/** 错峰总上限（秒），避免大面积通关时排到一秒以上。 */
export const TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS = 0.3;

/** 旧地皮缩到该比例后消失，与生成动画的起手缩放一致。 */
export const TERRITORY_HEX_RECOLOR_OUT_SCALE = 0.55;

/** 新地皮的起手缩放，略大于旧地皮终态以保留交叉。 */
export const TERRITORY_HEX_RECOLOR_IN_FROM_SCALE = 0.6;

/** 旧地皮在整段动画的该比例处完全消失。 */
export const TERRITORY_HEX_RECOLOR_OUT_END = 0.55;

/** 新地皮开始出现的比例，与旧地皮退场交叉约 0.09s。 */
export const TERRITORY_HEX_RECOLOR_IN_START = 0.3;

/** 新地皮透明度在自己的窗口内走完该比例即铺满。 */
export const TERRITORY_HEX_RECOLOR_IN_OPACITY_PORTION = 0.7;

/** 某一时刻的姿态，视图直接写入节点。 */
export interface ITerritoryHexRecolorFrame {
    /** 旧地皮缩放。 */
    readonly outScale: number;
    /** 旧地皮不透明度。 */
    readonly outOpacity: number;
    /** 新地皮缩放。 */
    readonly inScale: number;
    /** 新地皮不透明度。 */
    readonly inOpacity: number;
}

/** 参与错峰排序的一格：只要 id 与格心坐标（排序用），不关心它是什么格。 */
export interface ITerritoryHexRecolorCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

/** 起手慢、收尾快 —— 「化掉」的手感。 */
/** 已用时（秒）→ 这一帧「旧的退场 / 新的进场」两组参数。 */
export function territoryHexRecolorFrame(seconds: number): ITerritoryHexRecolorFrame {
    // `!(seconds > 0)` 一次挡掉 NaN / 0 / 负数 / -Infinity（NaN 的比较恒 false，正是想要的）。
    if (!(seconds > 0)) {
        return { outScale: 1, outOpacity: 1, inScale: TERRITORY_HEX_RECOLOR_IN_FROM_SCALE, inOpacity: 0 };
    }
    if (seconds >= TERRITORY_HEX_RECOLOR_SECONDS) {
        return { outScale: TERRITORY_HEX_RECOLOR_OUT_SCALE, outOpacity: 0, inScale: 1, inOpacity: 1 };
    }
    const t = seconds / TERRITORY_HEX_RECOLOR_SECONDS;
    const outT = clamp01(t / TERRITORY_HEX_RECOLOR_OUT_END);
    const inT = clamp01((t - TERRITORY_HEX_RECOLOR_IN_START) / (1 - TERRITORY_HEX_RECOLOR_IN_START));
    return {
        // 旧：缩放用 `cubicOut`（一上来就看得出在缩），透明度用 `quadIn`（后段加速化掉）
        outScale: 1 - (1 - TERRITORY_HEX_RECOLOR_OUT_SCALE) * easing.cubicOut(outT),
        outOpacity: 1 - easing.quadIn(outT),
        // 新：与生成动画同一条曲线（`cubicOut` 长开 + 前 70% 铺满不透明度）。
        inScale: TERRITORY_HEX_RECOLOR_IN_FROM_SCALE
            + (1 - TERRITORY_HEX_RECOLOR_IN_FROM_SCALE) * easing.cubicOut(inT),
        inOpacity: easing.cubicOut(clamp01(inT / TERRITORY_HEX_RECOLOR_IN_OPACITY_PORTION)),
    };
}

/** 一批换色的格子 → 每格的延迟（秒）。 */
export function territoryHexRecolorDelays(
    cells: readonly ITerritoryHexRecolorCell[],
    stagger: number = TERRITORY_HEX_RECOLOR_STAGGER_SECONDS,
): ReadonlyMap<number, number> {
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    return territoryHexStaggerDelays(cells, gap, TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS);
}

/** 一批格子全部播完需要多久（秒）—— 页面/用例用它判断"整批是否结束"。 */
export function territoryHexRecolorBatchSeconds(
    cellCount: number,
    stagger: number = TERRITORY_HEX_RECOLOR_STAGGER_SECONDS,
): number {
    if (!(cellCount > 0)) return 0;
    const gap = Number.isFinite(stagger) && stagger > 0 ? stagger : 0;
    const delay = Math.min(TERRITORY_HEX_RECOLOR_STAGGER_MAX_SECONDS, (cellCount - 1) * gap);
    return delay + TERRITORY_HEX_RECOLOR_SECONDS;
}
