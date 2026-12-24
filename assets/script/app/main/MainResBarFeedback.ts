import { easing } from 'cc';
import { clamp01Finite } from '../../core/math/Scalar';

export const RES_BAR_HIT_SECONDS = 0.46;

export const RES_BAR_HIT_ICON_POP = 0.34;

export const RES_BAR_HIT_LABEL_POP = 0.18;

const RES_BAR_HIT_POP_SPAN = 0.62;

export interface IResBarHitFx {
    readonly iconScale: number;
    readonly labelScale: number;
    readonly countRatio: number;
}

export function resBarHitFx(elapsed: number): IResBarHitFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_HIT_SECONDS) return null;
    const progress = elapsed / RES_BAR_HIT_SECONDS;
    const pop = Math.sin(Math.PI * clamp01Finite(progress / RES_BAR_HIT_POP_SPAN));
    return {
        iconScale: 1 + RES_BAR_HIT_ICON_POP * pop,
        labelScale: 1 + RES_BAR_HIT_LABEL_POP * pop,
        countRatio: easing.cubicOut(clamp01Finite(progress)),
    };
}

export const RES_BAR_SPEND_SECONDS = 0.9;

export const RES_BAR_SPEND_HOLD_SECONDS = 0.34;

export const RES_BAR_SPEND_FLASH_SECONDS = RES_BAR_SPEND_HOLD_SECONDS;

export const RES_BAR_SPEND_FLASH_RISE_SECONDS = 0.05;

export const RES_BAR_SPEND_FLASH_FADE_SECONDS = 0.08;

export const RES_BAR_SPEND_BLINKS = 2;

export const RES_BAR_SPEND_BLINK_MIN_ALPHA = 0.25;

export const RES_BAR_SPEND_ICON_POP = 0.12;

export const RES_BAR_SPEND_LABEL_POP = 0.2;

const RES_BAR_SPEND_LABEL_HOP = 6;

export const RES_BAR_SPEND_FLASH: readonly [number, number, number] = Object.freeze([0xff, 0xff, 0xff] as const);

export interface IResBarSpendFx {
    readonly iconScale: number;
    readonly labelScale: number;
    readonly labelHop: number;
    readonly countRatio: number;
    readonly whiteStrength: number;
    readonly labelAlpha: number;
}

export function resBarSpendFx(elapsed: number): IResBarSpendFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_SPEND_SECONDS) return null;
    const hold = RES_BAR_SPEND_HOLD_SECONDS;
    const pop = elapsed < hold ? Math.sin(Math.PI * clamp01Finite(elapsed / hold)) : 0;
    const countProgress = elapsed <= hold ? 0 : clamp01Finite((elapsed - hold) / (RES_BAR_SPEND_SECONDS - hold));
    return {
        iconScale: 1 + RES_BAR_SPEND_ICON_POP * pop,
        labelScale: 1 + RES_BAR_SPEND_LABEL_POP * pop,
        labelHop: RES_BAR_SPEND_LABEL_HOP * pop,
        countRatio: easing.cubicOut(countProgress),
        whiteStrength: resBarSpendWhiteStrength(elapsed),
        labelAlpha: resBarSpendBlinkAlpha(elapsed),
    };
}

function resBarSpendWhiteStrength(elapsed: number): number {
    if (!(elapsed >= 0) || elapsed >= RES_BAR_SPEND_FLASH_SECONDS) return 0;
    if (elapsed < RES_BAR_SPEND_FLASH_RISE_SECONDS) {
        return clamp01Finite(elapsed / RES_BAR_SPEND_FLASH_RISE_SECONDS);
    }
    const fadeStart = RES_BAR_SPEND_FLASH_SECONDS - RES_BAR_SPEND_FLASH_FADE_SECONDS;
    if (elapsed <= fadeStart) return 1;
    return clamp01Finite((RES_BAR_SPEND_FLASH_SECONDS - elapsed) / RES_BAR_SPEND_FLASH_FADE_SECONDS);
}

function resBarSpendBlinkAlpha(elapsed: number): number {
    if (!(elapsed >= 0) || elapsed >= RES_BAR_SPEND_FLASH_SECONDS) return 1;
    const p = clamp01Finite(elapsed / RES_BAR_SPEND_FLASH_SECONDS);
    const wave = Math.abs(Math.sin(RES_BAR_SPEND_BLINKS * Math.PI * p));
    return 1 - (1 - RES_BAR_SPEND_BLINK_MIN_ALPHA) * wave;
}

export function resBarSpendFlashColor(
    base: readonly [number, number, number],
    strength: number,
): [number, number, number] {
    const t = clamp01Finite(strength);
    const from = [toChannel(base?.[0]), toChannel(base?.[1]), toChannel(base?.[2])];
    return [
        Math.round(from[0] + (RES_BAR_SPEND_FLASH[0] - from[0]) * t),
        Math.round(from[1] + (RES_BAR_SPEND_FLASH[1] - from[1]) * t),
        Math.round(from[2] + (RES_BAR_SPEND_FLASH[2] - from[2]) * t),
    ];
}

// ---------------------------------------------------------------------------
// 资源不足（银币不足）：数字闪红 + 上下跳动
// ---------------------------------------------------------------------------

export const RES_BAR_SHORTAGE_SECONDS = 0.36;

export const RES_BAR_SHORTAGE_FLASH_STEPS = 6;

export const RES_BAR_SHORTAGE_FLASH_STEP_SECONDS = RES_BAR_SHORTAGE_SECONDS / RES_BAR_SHORTAGE_FLASH_STEPS;

export const RES_BAR_SHORTAGE_POP_SCALE = 1.3;

export const RES_BAR_SHORTAGE_LIFT = 4;

export const RES_BAR_SHORTAGE_FLASH: readonly [number, number, number] = Object.freeze([255, 80, 84] as const);

export interface IResBarShortageFx {
    readonly labelScale: number;
    readonly labelHop: number;
    readonly redStrength: number;
}

const RES_BAR_SHORTAGE_BEAT_SECONDS = RES_BAR_SHORTAGE_SECONDS / 4;

export function resBarShortageFx(elapsed: number): IResBarShortageFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_SHORTAGE_SECONDS) return null;
    const index = Math.min(3, Math.floor(elapsed / RES_BAR_SHORTAGE_BEAT_SECONDS));
    const local = clamp01Finite(
        (elapsed - index * RES_BAR_SHORTAGE_BEAT_SECONDS) / RES_BAR_SHORTAGE_BEAT_SECONDS,
    );
    const eased = index % 2 === 0 ? easing.quadOut(local) : easing.quadIn(local);
    const pop = RES_BAR_SHORTAGE_POP_SCALE;
    const second = 1 + (pop - 1) * 0.6;
    const lift = RES_BAR_SHORTAGE_LIFT;
    if (index === 0) {
        return { labelScale: 1 + (pop - 1) * eased, labelHop: lift * eased, redStrength: resBarShortageRedStrength(elapsed) };
    }
    if (index === 1) {
        return { labelScale: pop + (1 - pop) * eased, labelHop: lift * (1 - eased), redStrength: resBarShortageRedStrength(elapsed) };
    }
    if (index === 2) {
        return {
            labelScale: 1 + (second - 1) * eased,
            labelHop: lift * 0.5 * eased,
            redStrength: resBarShortageRedStrength(elapsed),
        };
    }
    return {
        labelScale: second + (1 - second) * eased,
        labelHop: lift * 0.5 * (1 - eased),
        redStrength: resBarShortageRedStrength(elapsed),
    };
}

/** 方波闪红：偶数码红、奇数码白，共闪 3 次（6 码）。 */
function resBarShortageRedStrength(elapsed: number): number {
    if (!(elapsed >= 0) || elapsed >= RES_BAR_SHORTAGE_SECONDS) return 0;
    const step = Math.floor(elapsed / RES_BAR_SHORTAGE_FLASH_STEP_SECONDS);
    return step % 2 === 0 ? 1 : 0;
}

export function resBarShortageColor(
    base: readonly [number, number, number],
    strength: number,
): [number, number, number] {
    const t = clamp01Finite(strength);
    const from = [toChannel(base?.[0]), toChannel(base?.[1]), toChannel(base?.[2])];
    return [
        Math.round(from[0] + (RES_BAR_SHORTAGE_FLASH[0] - from[0]) * t),
        Math.round(from[1] + (RES_BAR_SHORTAGE_FLASH[1] - from[1]) * t),
        Math.round(from[2] + (RES_BAR_SHORTAGE_FLASH[2] - from[2]) * t),
    ];
}

export const RES_BAR_SPEND_FLOAT_SECONDS = RES_BAR_SPEND_SECONDS;

export const RES_BAR_SPEND_FLOAT_GAP = 2;

export const RES_BAR_SPEND_FLOAT_RISE = 46;

export const RES_BAR_SPEND_FLOAT_FADE_FROM = 0.45;

export interface IResBarSpendFloatFx {
    readonly rise: number;
    readonly alpha: number;
}

export function resBarSpendFloatFx(elapsed: number): IResBarSpendFloatFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_SPEND_FLOAT_SECONDS) return null;
    const p = clamp01Finite(elapsed / RES_BAR_SPEND_FLOAT_SECONDS);
    return {
        rise: easing.cubicOut(p) * RES_BAR_SPEND_FLOAT_RISE,
        alpha: p <= RES_BAR_SPEND_FLOAT_FADE_FROM
            ? 1
            : clamp01Finite((1 - p) / (1 - RES_BAR_SPEND_FLOAT_FADE_FROM)),
    };
}

export function formatResBarSpendFloat(amount: number): string {
    const value = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
    return `-${value}`;
}

function toChannel(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

export function resBarCountValue(from: number, to: number, ratio: number): number {
    const start = Number.isFinite(from) ? from : 0;
    const end = Number.isFinite(to) ? to : 0;
    return Math.round(start + (end - start) * clamp01Finite(ratio));
}
