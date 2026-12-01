/**
 * 资源栏「加 / 扣 / 闪光」的反馈曲线（按进度采样 Cocos 缓动）。
 * 三段都是「时间 → 数值」映射，视图只取 fx 写节点：不用 tween、不逐帧累加，暂停掉帧不漂移。
 */

import { cubicOut } from '../../core/math/Easing';
import { clamp01Finite } from '../../core/math/Scalar';

/** 单格跳动（图标弹一下 + 数字滚动）的总时长（秒）。 */
export const RES_BAR_HIT_SECONDS = 0.46;

/** 资源格闪光总时长（秒），作用域为命中的那一格。 */
export const RES_BAR_FLASH_SECONDS = 0.58;

/** 图标峰值放大比例（`0.34` = 最大到 1.34 倍）。 */
export const RES_BAR_HIT_ICON_POP = 0.34;

/** 数字峰值放大比例（比图标克制：文字放大易糊）。 */
export const RES_BAR_HIT_LABEL_POP = 0.18;

/** 弹跳收窄系数：0.62 ⇒ 0~62% 内完成「起 → 峰 → 落」。 */
const RES_BAR_HIT_POP_SPAN = 0.62;

/** 闪光最亮时的填充透明度（`0~1`，视图再乘 255）。 */
export const RES_BAR_FLASH_PEAK_ALPHA = 0.42;

/** 一帧的跳动状态。 */
export interface IResBarHitFx {
    /** 图标缩放（`1` = 原大）。 */
    readonly iconScale: number;
    /** 数字缩放（`1` = 原大）。 */
    readonly labelScale: number;
    /** 数字滚动进度 `0..1`（调用方按 `from + (to - from) × countRatio` 写文本）。 */
    readonly countRatio: number;
}

/**
 * 单格跳动在 elapsed 秒时的状态；null = 没在播。图标 / 数字单峰弹跳（起止为 1），数字滚动占满全程。
 */
export function resBarHitFx(elapsed: number): IResBarHitFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_HIT_SECONDS) return null;
    const progress = elapsed / RES_BAR_HIT_SECONDS;
    const pop = Math.sin(Math.PI * clamp01Finite(progress / RES_BAR_HIT_POP_SPAN));
    return {
        iconScale: 1 + RES_BAR_HIT_ICON_POP * pop,
        labelScale: 1 + RES_BAR_HIT_LABEL_POP * pop,
        countRatio: cubicOut(clamp01Finite(progress)),
    };
}

/**
 * 资源格闪光的归一强度 0..1（视图再乘峰值 alpha）；null = 没在闪。对称单峰，收尾回 0。
 */
export function resBarFlashFx(elapsed: number): number | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_FLASH_SECONDS) return null;
    return Math.sin(Math.PI * (elapsed / RES_BAR_FLASH_SECONDS));
}

// 扣除反馈：白闪 + 跳一下，然后才扣，上方飘 -N；数字本是白色，闪烁靠透明度。

/** 扣除反馈总时长（秒）。 */
export const RES_BAR_SPEND_SECONDS = 0.9;

/** 定格段（秒）：数字不动，只闪 + 跳。 */
export const RES_BAR_SPEND_HOLD_SECONDS = 0.34;

/** 闪烁窗口（秒），与定格段同长。 */
export const RES_BAR_SPEND_FLASH_SECONDS = RES_BAR_SPEND_HOLD_SECONDS;

/** 白度升到 1 的时长（秒）。 */
export const RES_BAR_SPEND_FLASH_RISE_SECONDS = 0.05;

/** 窗口末尾白度淡回常态的时长（秒）。 */
export const RES_BAR_SPEND_FLASH_FADE_SECONDS = 0.08;

/** 闪几下（2 下 ≈ 5.9Hz）。 */
export const RES_BAR_SPEND_BLINKS = 2;

/** 最暗时的不透明度；别取 0，否则读成「扣没了」。 */
export const RES_BAR_SPEND_BLINK_MIN_ALPHA = 0.25;

/** 扣除时图标峰值放大（比奖励克制）。 */
export const RES_BAR_SPEND_ICON_POP = 0.12;

/** 扣除时数字峰值放大。 */
export const RES_BAR_SPEND_LABEL_POP = 0.2;

/** 数字上跳像素。 */
const RES_BAR_SPEND_LABEL_HOP = 6;

/** 闪烁目标色（纯白）。 */
export const RES_BAR_SPEND_FLASH: readonly [number, number, number] = Object.freeze([0xff, 0xff, 0xff] as const);

/** 一帧的扣除状态。 */
export interface IResBarSpendFx {
    /** 图标缩放（`1` = 原大）。 */
    readonly iconScale: number;
    /** 数字缩放（`1` = 原大）。 */
    readonly labelScale: number;
    /** 数字相对原位的**向上**位移（像素，0 = 原位）。 */
    readonly labelHop: number;
    /** 数字滚动进度 `0..1`（前 {@link RES_BAR_SPEND_HOLD_SECONDS} 秒恒 0）。 */
    readonly countRatio: number;
    /** 字色白度 `0..1`（视图按它把字色从常态色混向 {@link RES_BAR_SPEND_FLASH}）。 */
    readonly whiteStrength: number;
    /** 数字不透明度 `0..1`（闪烁时在 `1 ↔ RES_BAR_SPEND_BLINK_MIN_ALPHA` 之间摆）。 */
    readonly labelAlpha: number;
}

/**
 * 扣除反馈在 elapsed 秒时的状态；null = 没在播。
 * countRatio 在定格段恒 0、之后单调推进；缩放在定格段单峰，起止恒 1。
 */
export function resBarSpendFx(elapsed: number): IResBarSpendFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_SPEND_SECONDS) return null;
    const hold = RES_BAR_SPEND_HOLD_SECONDS;
    // ① 定格段的单峰弹跳：`sin(π · p)`，p=0 与 p=1（= HOLD 那一刻）都恰好 0。
    const pop = elapsed < hold ? Math.sin(Math.PI * clamp01Finite(elapsed / hold)) : 0;
    // ② 扣减：HOLD 之前一步都不走（这就是「跳动**再**扣除」）。
    const countProgress = elapsed <= hold ? 0 : clamp01Finite((elapsed - hold) / (RES_BAR_SPEND_SECONDS - hold));
    return {
        iconScale: 1 + RES_BAR_SPEND_ICON_POP * pop,
        labelScale: 1 + RES_BAR_SPEND_LABEL_POP * pop,
        labelHop: RES_BAR_SPEND_LABEL_HOP * pop,
        countRatio: cubicOut(countProgress),
        whiteStrength: resBarSpendWhiteStrength(elapsed),
        labelAlpha: resBarSpendBlinkAlpha(elapsed),
    };
}

/** 白度：`0 →1`（RISE）→ 保持 → 窗口末尾淡回 0；闪烁窗口之外恒 0。 */
function resBarSpendWhiteStrength(elapsed: number): number {
    if (!(elapsed >= 0) || elapsed >= RES_BAR_SPEND_FLASH_SECONDS) return 0;
    if (elapsed < RES_BAR_SPEND_FLASH_RISE_SECONDS) {
        return clamp01Finite(elapsed / RES_BAR_SPEND_FLASH_RISE_SECONDS);
    }
    const fadeStart = RES_BAR_SPEND_FLASH_SECONDS - RES_BAR_SPEND_FLASH_FADE_SECONDS;
    if (elapsed <= fadeStart) return 1;
    return clamp01Finite((RES_BAR_SPEND_FLASH_SECONDS - elapsed) / RES_BAR_SPEND_FLASH_FADE_SECONDS);
}

/**
 * 闪烁：|sin| 波形，波峰最暗；两端贴 0。不用方波——硬切会让 TTF 抗锯齿边缘跳一下。
 */
function resBarSpendBlinkAlpha(elapsed: number): number {
    if (!(elapsed >= 0) || elapsed >= RES_BAR_SPEND_FLASH_SECONDS) return 1;
    const p = clamp01Finite(elapsed / RES_BAR_SPEND_FLASH_SECONDS);
    const wave = Math.abs(Math.sin(RES_BAR_SPEND_BLINKS * Math.PI * p));
    return 1 - (1 - RES_BAR_SPEND_BLINK_MIN_ALPHA) * wave;
}

/** 字色混合：strength 0 = 格子原色，1 = 纯白；从 prefab 常态色出发混，不写死。 */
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

// 上方飘字：从资源栏上沿 +2px 起，上移并淡出；与数字闪烁共用 elapsed，曲线各自算。

/** 飘字的总时长（秒）：与扣除反馈同窗口，扣完它正好飘没。 */
export const RES_BAR_SPEND_FLOAT_SECONDS = RES_BAR_SPEND_SECONDS;

/** 飘字起点 = 格子（资源栏）上沿再往上 2px。 */
export const RES_BAR_SPEND_FLOAT_GAP = 2;

/** 整个窗口里向上飘多少像素。 */
export const RES_BAR_SPEND_FLOAT_RISE = 46;

/** 飘到几成时开始淡出（`0.45` = 前段看得清、后段让位给扣减）。 */
export const RES_BAR_SPEND_FLOAT_FADE_FROM = 0.45;

/** 一帧的飘字状态。 */
export interface IResBarSpendFloatFx {
    /** 相对起点的**向上**位移（像素，0 = 还压在"上沿 + 2px"处）。 */
    readonly rise: number;
    /** 不透明度 `0..1`。 */
    readonly alpha: number;
}

/**
 * 飘字在 elapsed 秒时的状态；null = 没在飘。
 * rise 走缓出三次方，alpha 前段保持 1、后段线性收到 0。
 */
export function resBarSpendFloatFx(elapsed: number): IResBarSpendFloatFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= RES_BAR_SPEND_FLOAT_SECONDS) return null;
    const p = clamp01Finite(elapsed / RES_BAR_SPEND_FLOAT_SECONDS);
    return {
        rise: cubicOut(p) * RES_BAR_SPEND_FLOAT_RISE,
        alpha: p <= RES_BAR_SPEND_FLOAT_FADE_FROM
            ? 1
            : clamp01Finite((1 - p) / (1 - RES_BAR_SPEND_FLOAT_FADE_FROM)),
    };
}

/** 飘字文本：-N，不带千分位也不缩写，便于核对单笔扣除。 */
export function formatResBarSpendFloat(amount: number): string {
    const value = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
    return `-${value}`;
}

/** 取 0~255 的整数通道（脏值归 0，别把 `undefined` 混进颜色里变成 NaN）。 */
function toChannel(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/** 按 ratio 在 from → to 间线性插值取整；不夹方向，只夹 ratio。 */
export function resBarCountValue(from: number, to: number, ratio: number): number {
    const start = Number.isFinite(from) ? from : 0;
    const end = Number.isFinite(to) ? to : 0;
    return Math.round(start + (end - start) * clamp01Finite(ratio));
}
