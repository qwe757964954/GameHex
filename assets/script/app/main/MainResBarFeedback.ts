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
