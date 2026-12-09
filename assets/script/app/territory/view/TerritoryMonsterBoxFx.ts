import { easing } from 'cc';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

/** 巡逻宝箱面板数字反馈时间轴：成功率滚动、奖励数字刷光、奖励数字弹跳。 */
export const TERRITORY_MONSTER_BOX_FX = {
    rateRollSeconds: 0.36,
    ratePunchPeak: 1.12,
    ratePunchSeconds: 0.34,
    rewardPunchPeak: 1.2,
    rewardPunchSeconds: 0.3,
    shineSeconds: 0.46,
    shineFade: 0.22,
    shineBandWidthRatio: 0.34,
    shineBandHeightRatio: 1.35,
    shineAngleDeg: 18,
    shinePeakAlpha: 0.85,
    shineBleedPx: 18,
    shineMinBandWidthPx: 18,
    upgradeFxSeconds: 1.12,
} as const;

/** 奖励卡绿色增量文案颜色（纯 RGB，适配深色面板底）。 */
export const TERRITORY_MONSTER_BOX_GAIN_RGB: readonly [number, number, number] = Object.freeze([46, 204, 82] as const);

function outCubic(t: number): number {
    return easing.cubicOut(clamp01(t));
}

export function monsterBoxRateRollAt(from: number, to: number, elapsed: number): number {
    const start = Math.round(Number(from) || 0);
    const end = Math.round(Number(to) || 0);
    const { rateRollSeconds } = TERRITORY_MONSTER_BOX_FX;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return start;
    if (elapsed >= rateRollSeconds) return end;
    return Math.round(start + (end - start) * outCubic(elapsed / rateRollSeconds));
}

export function monsterBoxRatePunchAt(elapsed: number): number {
    const { ratePunchPeak, ratePunchSeconds } = TERRITORY_MONSTER_BOX_FX;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= ratePunchSeconds) return 1;
    return 1 + (ratePunchPeak - 1) * easing.sineOut(2 * elapsed / ratePunchSeconds);
}

export function monsterBoxRewardPunchAt(elapsed: number): number {
    const { rewardPunchPeak, rewardPunchSeconds } = TERRITORY_MONSTER_BOX_FX;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= rewardPunchSeconds) return 1;
    return 1 + (rewardPunchPeak - 1) * easing.sineOut(2 * elapsed / rewardPunchSeconds);
}

/** 刷光进度（0..1）；未开始或已结束返回 -1。 */
export function monsterBoxShineProgressAt(elapsed: number): number {
    const { shineSeconds } = TERRITORY_MONSTER_BOX_FX;
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= shineSeconds) return -1;
    return elapsed / shineSeconds;
}

export function monsterBoxShineSweepAt(progress: number): number {
    if (progress < 0) return 0;
    return easing.sineIn(clamp01(progress));
}

export function monsterBoxShineAlphaAt(progress: number): number {
    if (progress < 0) return 0;
    const p = clamp01(progress);
    const fade = TERRITORY_MONSTER_BOX_FX.shineFade;
    return Math.min(clamp01(p / fade), clamp01((1 - p) / fade));
}

export function monsterBoxShineXAt(progress: number, labelWidth: number, bandWidth: number): number {
    const width = Math.max(0, Number(labelWidth) || 0);
    const band = Math.max(0, Number(bandWidth) || 0);
    const travel = width + band + TERRITORY_MONSTER_BOX_FX.shineBleedPx * 2;
    return -travel / 2 + travel * monsterBoxShineSweepAt(progress);
}

export function monsterBoxShineBandOf(labelWidth: number, labelHeight: number): { width: number; height: number } {
    const { shineBandWidthRatio, shineBandHeightRatio, shineMinBandWidthPx } = TERRITORY_MONSTER_BOX_FX;
    const width = Number(labelWidth) > 0 ? Math.max(shineMinBandWidthPx, labelWidth * shineBandWidthRatio) : shineMinBandWidthPx;
    const height = Number(labelHeight) > 0 ? Math.max(12, labelHeight * shineBandHeightRatio) : 24;
    return { width: Math.round(width), height: Math.round(height) };
}
