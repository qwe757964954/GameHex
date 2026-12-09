/** 地块 / 站点点击反馈的时间轴（纯函数采样）。 */

import { easing } from 'cc';

/** 按压回弹总时长（秒，规格 0.18）。 */
export const TERRITORY_TAP_PRESS_SECONDS = 0.18;
/** 按压回弹的三个关键倍率：先压到 94%，再弹到 102%，最后落回 100%。 */
export const TERRITORY_TAP_PRESS_DOWN = 0.94;
export const TERRITORY_TAP_PRESS_UP = 1.02;

/** 光圈 / 圆环的时长（秒，规格 0.3）。 */
export const TERRITORY_TAP_RING_SECONDS = 0.3;

/** 绿色光圈的最大半径（像素）与起始半径。 */
export const TERRITORY_TAP_GLOW_FROM = 10;
export const TERRITORY_TAP_GLOW_TO = 62;

/** 蓝色小圆环的起始 / 结束倍率（规格 `0.4 → 1.4`）。 */
export const TERRITORY_TAP_RING_FROM = 0.4;
export const TERRITORY_TAP_RING_TO = 1.4;
/** 蓝色圆环的基准半径（像素）。 */
export const TERRITORY_TAP_RING_RADIUS = 26;

/** 光圈烘焙层数：62px 半径上约 6.2px 一环，叠完基本看不出台阶。 */
const GLOW_BAND_COUNT = 10;
/** 光圈中心的峰值覆盖率；各环按 `(1 - f)^GLOW_FALLOFF` 递减。 */
const GLOW_PEAK_ALPHA = 0.85;
/** 径向衰减指数：越大越集中在中心，越小越平。 */
const GLOW_FALLOFF = 1.35;

/** 按压缩放倍率；`elapsed` 超出时长返回 `null`（调用方复位成 1）。 */
export function territoryTapPressScale(elapsed: number): number | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_PRESS_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_PRESS_SECONDS;
    if (p < 0.35) return 1 + (TERRITORY_TAP_PRESS_DOWN - 1) * easing.cubicOut(p / 0.35);
    if (p < 0.7) {
        return TERRITORY_TAP_PRESS_DOWN
            + (TERRITORY_TAP_PRESS_UP - TERRITORY_TAP_PRESS_DOWN) * easing.cubicOut((p - 0.35) / 0.35);
    }
    return TERRITORY_TAP_PRESS_UP + (1 - TERRITORY_TAP_PRESS_UP) * easing.cubicOut((p - 0.7) / 0.3);
}

/** 绿色光圈的半径与不透明度；`null` = 这一帧不画。 */
export interface ITerritoryTapGlowFx {
    radius: number;
    alpha: number;
}

/** 一圈实心圆的静态半径与相对 alpha（视图按当前 alpha 重画时直接用）。 */
export interface ITerritoryTapGlowBand {
    readonly radius: number;
    readonly alpha: number;
}

/** 绿色径向光圈的静态梯度（外圈 → 内圈）。 */
export function territoryTapGlowBands(): readonly ITerritoryTapGlowBand[] {
    const bands: ITerritoryTapGlowBand[] = [];
    let innerCoverage = 0;
    for (let index = 0; index < GLOW_BAND_COUNT; index += 1) {
        const radius = TERRITORY_TAP_GLOW_TO * (GLOW_BAND_COUNT - index) / GLOW_BAND_COUNT;
        // 目标取环带中点：最外圈不会直接取到 0，白占一层。
        const middle = (GLOW_BAND_COUNT - index - 0.5) / GLOW_BAND_COUNT;
        const target = GLOW_PEAK_ALPHA * Math.pow(1 - middle, GLOW_FALLOFF);
        const alpha = index === 0 ? target : (target - innerCoverage) / (1 - innerCoverage);
        bands.push({
            radius,
            alpha: Math.max(0, Math.min(1, alpha)),
        });
        innerCoverage = target;
    }
    return Object.freeze(bands);
}

/** 绿色径向光圈：半径 10 → 62 缓出，不透明度 1 → 0。 */
export function territoryTapGlowFx(
    elapsed: number,
    out: ITerritoryTapGlowFx = { radius: 0, alpha: 0 },
): ITerritoryTapGlowFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_RING_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_RING_SECONDS;
    out.radius = TERRITORY_TAP_GLOW_FROM + (TERRITORY_TAP_GLOW_TO - TERRITORY_TAP_GLOW_FROM) * easing.cubicOut(p);
    out.alpha = 1 - p * p;
    return out;
}

/** 蓝色小圆环的倍率与不透明度；`null` = 这一帧不画。 */
export interface ITerritoryTapRingFx {
    scale: number;
    alpha: number;
}

/** 蓝色小圆环：`scale 0.4 → 1.4`、`alpha 1 → 0`，0.3s。 */
export function territoryTapRingFx(
    elapsed: number,
    out: ITerritoryTapRingFx = { scale: 0, alpha: 0 },
): ITerritoryTapRingFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_TAP_RING_SECONDS) return null;
    const p = elapsed / TERRITORY_TAP_RING_SECONDS;
    out.scale = TERRITORY_TAP_RING_FROM + (TERRITORY_TAP_RING_TO - TERRITORY_TAP_RING_FROM) * easing.cubicOut(p);
    out.alpha = 1 - p;
    return out;
}
