/** 章节宝箱开箱的时间轴（纯函数采样），三档共用一套骨架。 */

import { easing } from 'cc';
import { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
import { hashNoise01 as chestNoise } from '../../../core/math/DeterministicNoise';
import { clamp01Finite as clamp01 } from '../../../core/math/Scalar';

/** 开盖补帧数，对应美术目录中的 `chest_seq_0…N-1`。 */
export const TERRITORY_CHEST_OPEN_FRAMES = 6;

/** 补帧美术的几何参数，对应 chest_seq_0 到 chest_seq_5。 */
export interface ITerritoryChestArtMetrics {
    readonly canvasWidth: number;
    readonly canvasHeight: number;
    /** 闭合态可见区左边界（画布像素，含）。 */
    readonly closedLeft: number;
    /** 闭合态可见区下边界距画布**底部**的像素数（含）。六帧都从同一条底边起 ⇒ 箱体不会上下跳。 */
    readonly closedBottom: number;
    readonly closedWidth: number;
    readonly closedHeight: number;
}

/**
 * 见 {@link ITerritoryChestArtMetrics}（实测值）。
 *
 * 🔴 换图必须重测：2026-12-11 17:27 美术把六帧从 142×156（箱体几乎铺满画布）
 * 换成 212×212（四周留出箱盖翻开的余量），箱体本身从 138×110 变成 130×115。
 * 这张表没跟着改 ⇒ 落位补偿按旧画布算，开箱表演的箱子整体偏到格子右上（约 20px）。
 * 守住它的用例：`tests/territory-chest-placement.test.ts` 第 1 条（解 PNG 逐项比对）。
 */
export const TERRITORY_CHEST_ART_METRICS: ITerritoryChestArtMetrics = Object.freeze({
    canvasWidth: 212,
    canvasHeight: 212,
    closedLeft: 42,
    closedBottom: 32,
    closedWidth: 130,
    closedHeight: 115,
});

/** 宝箱「画布 → 世界」的落位（视图照抄，不在视图里算几何）。 */
export interface ITerritoryChestPlacement {
    /** `ChestArt` 的基准缩放：让**闭合态可见宽**等于目标宽。 */
    readonly scale: number;
    /** 可见区中心相对画布中心的偏移（屏幕像素）—— 写位置时**加上**它，可见区就落在原点上。 */
    readonly offsetX: number;
    readonly offsetY: number;
}

/** 把「闭合态可见宽 = `targetWidth`」翻译成缩放 + 落位补偿。 */
export function territoryChestPlacement(
    metrics: ITerritoryChestArtMetrics,
    targetWidth: number,
    canvasWidth: number,
    canvasHeight: number,
): ITerritoryChestPlacement {
    const closedWidth = metrics.closedWidth > 0 ? metrics.closedWidth : Math.max(1, canvasWidth);
    const scale = Number.isFinite(targetWidth) && targetWidth > 0 ? targetWidth / closedWidth : 1;
    const centeredX = canvasWidth / 2 - (metrics.closedLeft + closedWidth / 2);
    const centeredY = canvasHeight / 2 - (metrics.closedBottom + metrics.closedHeight / 2);
    return {
        scale,
        offsetX: Number.isFinite(centeredX) ? centeredX * scale : 0,
        offsetY: Number.isFinite(centeredY) ? centeredY * scale : 0,
    };
}

/** 三档的全部可调参数（一个档一份，视图不写任何时间常量）。 */
export interface ITerritoryChestSpec {
    readonly tier: TERRITORY_CHEST_TIER;
    /** 整段表现的总时长（秒）；到点强制收尾。 */
    readonly totalSeconds: number;

    // ── 宝箱本体 ──────────────────────────────────────────
    /** 宝箱弹出（`0 → 1.15 → 1`）的相对起点与时长。 */
    readonly popStart: number;
    readonly popSeconds: number;
    /** 蓄力（下压 / 上下浮动）的相对起点与时长。 */
    readonly chargeStart: number;
    readonly chargeSeconds: number;
    /** 蓄力期的上下浮动幅度（像素）；弱档是「下压」不走这条。 */
    readonly chargeFloatPx: number;
    /** 蓄力期的下压量（`scaleY`，弱档 0.96）。 */
    readonly chargeSquashY: number;
    /** 箱盖弹开的起点 / 时长 / **补帧张数**。 */
    readonly lidStart: number;
    readonly lidSeconds: number;
    /** 「开盖」这段用几张图（≥2）。 */
    readonly openFrames: number;

    // ── 开箱光效 ──────────────────────────────────────────
    /** 金色放射光条的起点 / 时长 / 条数。 */
    readonly rayStart: number;
    readonly raySeconds: number;
    readonly rayCount: number;

    // ── 全屏元素（弱档全 0 / 1） ──────────────────────────
    /** 光柱：`beamSeconds = 0` ⇒ 本档没有光柱。 */
    readonly beamStart: number;
    readonly beamDownSeconds: number;
    readonly beamHoldSeconds: number;
    readonly beamFadeSeconds: number;
    /** 彩虹光束的起点 / 终点（`rainbowEnd <= rainbowStart` ⇒ 没有）。 */
    readonly rainbowStart: number;
    readonly rainbowEnd: number;
    /** 彩虹整体转速（度/秒）。 */
    readonly rainbowSpinDegPerSecond: number;
    /** 镜头推近倍率的上限 / 兜底；`1` ⇒ 不推镜。 */
    readonly cameraZoom: number;
    /** 推近的起点 / 时长（秒）。 */
    readonly cameraInStart: number;
    readonly cameraInSeconds: number;
    /** 拉回的起点 / 时长（秒）。 */
    readonly cameraOutStart: number;
    readonly cameraOutSeconds: number;
    /** 暗角峰值不透明度；`0` ⇒ 不压暗。 */
    readonly vignetteAlpha: number;
    readonly vignetteSeconds: number;

    // ── 粒子 ─────────────────────────────────────────────
    /** 喷泉（有重力的资源图标）：起点 / 窗口 / 数量。`fountainCount = 0` ⇒ 没有。 */
    readonly fountainStart: number;
    readonly fountainSeconds: number;
    readonly fountainCount: number;
    /** 星光（无重力、纯装饰）：起点 / 窗口 / 数量。 */
    readonly starStart: number;
    readonly starSeconds: number;
    readonly starCount: number;

    // ── 奖励飞向栏位 ──────────────────────────────────────
    /** 飞向顶部栏的起点 / 单枚时长 / 最多几枚。 */
    readonly flyStart: number;
    readonly flySeconds: number;
    readonly flyCount: number;

    // ── 收尾 ──────────────────────────────────────────────
    /** 收尾淡出**的时长（秒），从 {@link territoryChestFadeStart} 开始 */
    readonly fadeOutSeconds: number;

    /** 最后一枚奖励落袋之后，再停留多久开始收尾**（秒）。 */
    readonly settleSeconds: number;
}

/** 三档参数表。 */
export const TERRITORY_CHEST_SPECS: Readonly<Record<TERRITORY_CHEST_TIER, ITerritoryChestSpec>> = Object.freeze({
    /** 弱档：地块原位完成，≈2.3s，镜头 2.3× 推近（**无全屏遮罩 / 无粒子雨**）。 */
    [TERRITORY_CHEST_TIER.Weak]: {
        tier: TERRITORY_CHEST_TIER.Weak,
        // 末枚落袋 1.78 + 0.16 + 0.32（老值 3.0：末枚落袋后还静置 0.67s 才动手）
        totalSeconds: 2.26,
        popStart: 0,
        popSeconds: 0.25,
        chargeStart: 0.25,
        chargeSeconds: 0.10,
        chargeFloatPx: 0,
        chargeSquashY: 0.96,
        // 15s → 0.42s。6 张补帧平摊 70ms/张才读得出「闭合 → 半开 → 全开」
        lidStart: 0.35,
        lidSeconds: 0.42,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.35,
        raySeconds: 0.55,
        rayCount: 10,
        beamStart: 0,
        beamDownSeconds: 0,
        beamHoldSeconds: 0,
        beamFadeSeconds: 0,
        rainbowStart: 0,
        rainbowEnd: 0,
        rainbowSpinDegPerSecond: 0,
        // 上限 2.3；运行时倍率按奖励总量给 1.08 / 1.35 / 2.3（`territoryChestCameraZoomOf`）。
        cameraZoom: 2.3,
        cameraInStart: 0.35,
        cameraInSeconds: 0.42,
        cameraOutStart: 1.94,
        cameraOutSeconds: 0.32,
        vignetteAlpha: 0,
        vignetteSeconds: 0,
        // 弱档不许有粒子（禁止项）：「奖励生成动画」由飞出的 4 枚图标承担，紧跟开盖。
        fountainStart: 0,
        fountainSeconds: 0,
        fountainCount: 0,
        starStart: 0,
        starSeconds: 0,
        starCount: 0,
        flyStart: 0.80,
        flySeconds: 0.80,
        flyCount: 4,
        fadeOutSeconds: 0.32,
        settleSeconds: 0.16,
    },
    /** 中档：光柱贯穿屏幕 + 金币喷泉 + 彩色星光，≈2.4s，镜头 2.3×。 */
    [TERRITORY_CHEST_TIER.Medium]: {
        tier: TERRITORY_CHEST_TIER.Medium,
        // 末枚落袋 1.90 + 0.18 + 0.30（老值 2.6：静置 0.30s）
        totalSeconds: 2.38,
        popStart: 0,
        popSeconds: 0.25,
        chargeStart: 0.25,
        chargeSeconds: 0.20,
        chargeFloatPx: 8,
        chargeSquashY: 1,
        lidStart: 0.45,
        lidSeconds: 0.42,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.45,
        raySeconds: 0.45,
        rayCount: 12,
        beamStart: 0.45,
        beamDownSeconds: 0.20,
        beamHoldSeconds: 0.50,
        beamFadeSeconds: 0.15,
        rainbowStart: 0,
        rainbowEnd: 0,
        rainbowSpinDegPerSecond: 0,
        // 与弱档同口径：表中的 2.3 是上限，实际倍数看拿到的量（1.08 / 1.35 / 2.3）。
        cameraZoom: 2.3,
        cameraInStart: 0.45,
        cameraInSeconds: 0.42,
        cameraOutStart: 2.08,
        cameraOutSeconds: 0.30,
        vignetteAlpha: 0,
        vignetteSeconds: 0,
        // 粒子与开盖同一时刻起（§1「同时播放奖励生成动画」）
        fountainStart: 0.45,
        fountainSeconds: 1.30,
        fountainCount: 30,
        starStart: 0.45,
        starSeconds: 1.40,
        starCount: 40,
        // 末枚必须落在收尾之前：`flyStart + 0.06×(count-1) + flySeconds ≤ fadeStart`
        flyStart: 1.05,
        flySeconds: 0.55,
        flyCount: 6,
        fadeOutSeconds: 0.30,
        settleSeconds: 0.18,
    },
    /** 强档：镜头拉近 2.3x + 暗角 + 彩虹旋转光束 + 高密度奖励，≈3.2s。 */
    [TERRITORY_CHEST_TIER.Strong]: {
        tier: TERRITORY_CHEST_TIER.Strong,
        // 末枚落袋 2.67 + 0.22 + 0.34（老值 4.0：静置 0.83s，镜头还一直怼着空箱子）
        totalSeconds: 3.23,
        popStart: 0.30,
        popSeconds: 0.20,
        chargeStart: 0.50,
        chargeSeconds: 0.20,
        chargeFloatPx: 6,
        chargeSquashY: 1,
        lidStart: 0.70,
        lidSeconds: 0.48,
        openFrames: TERRITORY_CHEST_OPEN_FRAMES,
        rayStart: 0.70,
        raySeconds: 0.50,
        rayCount: 16,
        beamStart: 0,
        beamDownSeconds: 0,
        beamHoldSeconds: 0,
        beamFadeSeconds: 0,
        rainbowStart: 1.18,
        // 彩虹收到收尾起点（2.89）为止 —— 与镜头回拉、淡出同一条线，不留空转
        rainbowEnd: 2.89,
        rainbowSpinDegPerSecond: 30,
        cameraZoom: 2.3,
        cameraInStart: 0,
        cameraInSeconds: 0.30,
        // 回拉与淡出同起同落：镜头拉回 1.0 的那一刻，宝箱已经淡完
        cameraOutStart: 2.89,
        cameraOutSeconds: 0.34,
        vignetteAlpha: 0.55,
        vignetteSeconds: 0.25,
        // 与中档同口径：开盖那一瞬就开始喷（原来 1.20，卡在箱盖开完之后）。
        fountainStart: 0.70,
        fountainSeconds: 1.50,
        fountainCount: 34,
        starStart: 0.70,
        starSeconds: 1.50,
        starCount: 48,
        flyStart: 1.35,
        flySeconds: 0.90,
        flyCount: 8,
        fadeOutSeconds: 0.34,
        settleSeconds: 0.22,
    },
});

// ── 收尾时序（末尾这段**全部由「最后一枚奖励落袋」推出来**，不再手填） ──

/** 奖励飞行的错峰间隔（秒）：第 `i` 枚比第 0 枚晚 `i × 这个值` 起飞。 */
export const TERRITORY_CHEST_FLY_STAGGER = 0.06;

/** 起飞窗口上限**（秒）：不管飞多少枚，最后一枚都要在 `flyStart` 之后这么久之内起飞。 */
export const TERRITORY_CHEST_FLY_SPREAD = 0.42;

/** 本次实际用的起飞错峰（秒）。 */
export function territoryChestFlyStagger(flyCount: number): number {
    if (!(flyCount > 1)) return 0;
    return Math.min(TERRITORY_CHEST_FLY_STAGGER, TERRITORY_CHEST_FLY_SPREAD / (flyCount - 1));
}

/** 奖励总量 → 飞向资源栏的粒子数**（三档口径）。 */
export function territoryChestFlyCount(totalAmount: number): number {
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) return 0;
    if (totalAmount <= 50) return 5;
    if (totalAmount <= 500) return 15;
    return 30;
}

/** 镜头推近倍率的三档取值（最终口径）。 */
export const TERRITORY_CHEST_CAMERA_ZOOM_WEAK = 1.08;
export const TERRITORY_CHEST_CAMERA_ZOOM_MEDIUM = 1.35;
export const TERRITORY_CHEST_CAMERA_ZOOM_STRONG = 2.3;

/** 奖励总量对应的镜头推近倍率。 */
export function territoryChestCameraZoomOf(totalAmount: number): number {
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) return TERRITORY_CHEST_CAMERA_ZOOM_WEAK;
    if (totalAmount <= 50) return TERRITORY_CHEST_CAMERA_ZOOM_WEAK;
    if (totalAmount <= 500) return TERRITORY_CHEST_CAMERA_ZOOM_MEDIUM;
    return TERRITORY_CHEST_CAMERA_ZOOM_STRONG;
}

/** 最后一枚奖励落袋的时刻**（秒）。 */
export function territoryChestLastRewardAt(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(flyCount > 0) || !(spec.flySeconds > 0)) {
        return Math.max(0, spec.totalSeconds - spec.fadeOutSeconds - spec.settleSeconds);
    }
    // 第 `count-1` 枚的起飞时刻 + 它飞完所用的时间（错峰走 `territoryChestFlyStagger`，被封过顶）
    return spec.flyStart + territoryChestFlyStagger(flyCount) * (flyCount - 1) + spec.flySeconds;
}

/** 收尾淡出的起点**（秒）—— `最后一枚奖励落袋 + settleSeconds`。 */
export function territoryChestFadeStart(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(spec.fadeOutSeconds > 0)) return spec.totalSeconds;
    const want = territoryChestLastRewardAt(spec, flyCount) + Math.max(0, spec.settleSeconds);
    const cap = spec.totalSeconds - spec.fadeOutSeconds;
    const start = flyCount > spec.flyCount ? want : Math.min(want, cap);
    return Number.isFinite(start) ? Math.max(0, start) : 0;
}

/** 整段表演真正的结束时刻**（秒）—— 视图按它停播（不是 `totalSeconds`）。 */
export function territoryChestEndSeconds(spec: ITerritoryChestSpec, flyCount = spec.flyCount): number {
    if (!(spec.fadeOutSeconds > 0)) return spec.totalSeconds;
    const end = territoryChestFadeStart(spec, flyCount) + spec.fadeOutSeconds;
    if (!Number.isFinite(end)) return spec.totalSeconds;
    // 粒子数被抬到档位标准值之上时（按奖励总量给 30），`totalSeconds` 不再是上限。
    return flyCount > spec.flyCount ? end : Math.min(spec.totalSeconds, end);
}

// ── 缓动 ──

/** 窗口端点的浮点容差。 */
const PHASE_EPSILON = 1e-9;

/** 区间进度：`t` 在 `[start, start+seconds)` 内返回 `0..1`，区间外 `null`。 */
function phase(t: number, start: number, seconds: number): number | null {
    if (!(seconds > 0)) return null;
    if (t < start) return null;
    const local = (t - start) / seconds;
    if (local >= 1 - PHASE_EPSILON) return 1;
    return local < 0 ? 0 : local;
}

/** `SpringPop` —— `0 → overshoot → 1`（规格 §0.1「scale 0→1.15→1.0，0.25s」）。 */
function springPop(p: number, overshoot: number): number {
    const x = clamp01(p);
    const rise = 0.65;
    if (x < rise) return overshoot * easing.cubicOut(x / rise);
    return overshoot + (1 - overshoot) * easing.cubicOut((x - rise) / (1 - rise));
}

// ── 宝箱本体 ──

/** 宝箱本体某一帧的姿态（全部相对「落位后的基准」）。 */
export interface ITerritoryChestBodyFx {
    /** 整体缩放（弹出 `0→1.15→1`；蓄力在此基础上叠 `chargeSquashY`）。 */
    readonly scale: number;
    /** 纵向缩放倍率（蓄力下压 / 浮动不影响它，单列出来是为了写节点时一眼看清）。 */
    readonly scaleY: number;
    /** 相对落点的纵向偏移（像素，向上为正）—— 蓄力浮动。 */
    readonly offsetY: number;
    /** 是否已经「出场」（`false` 时视图应把宝箱整个藏起来）。 */
    readonly visible: boolean;
}

/** 弹出动画的**峰值缩放**（规格 §0.1 `SpringPop`：`0 → 1.15 → 1`）。 */
export const TERRITORY_CHEST_POP_OVERSHOOT = 1.15;

/** 宝箱本体在 `t` 秒时的姿态。 */
export function territoryChestBodyFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestBodyFx {
    if (!Number.isFinite(t) || t < spec.popStart) {
        return { scale: 0, scaleY: 1, offsetY: 0, visible: false };
    }
    const pop = phase(t, spec.popStart, spec.popSeconds);
    // 弹出：`backOut` 从 0 起、峰值约 1.15、落回 1。`visible` 由出场即真。
    const popScale = pop === null ? 0 : springPop(pop, TERRITORY_CHEST_POP_OVERSHOOT);
    let scaleY = 1;
    let offsetY = 0;
    const charge = phase(t, spec.chargeStart, spec.chargeSeconds);
    if (charge !== null && charge < 1) {
        // 蓄力：先压/浮到极值再回位（`sin(π·p)` 一个完整来回，两端都是 0）
        const swing = easing.sineOut(2 * charge);
        offsetY = spec.chargeFloatPx * swing;
        scaleY = 1 + (spec.chargeSquashY - 1) * swing;
    }
    return { scale: Math.max(0, popScale), scaleY, offsetY, visible: true };
}

/** 「开盖」这一段该显示第几张补帧图（`0` = 完全闭合，`openFrames - 1` = 完全开盖）。 */
export function territoryChestOpenFrame(spec: ITerritoryChestSpec, t: number): number {
    const total = Math.max(1, Math.floor(spec.openFrames) || 1);
    if (!Number.isFinite(t) || t < spec.lidStart) return 0;
    const p = phase(t, spec.lidStart, spec.lidSeconds);
    if (p === null) return 0;
    const index = Math.floor(p * total);
    return index < 0 ? 0 : index > total - 1 ? total - 1 : index;
}

/** 收尾淡出系数**（`1` = 不淡，`0` = 完全消失）。 */
export function territoryChestTailFade(spec: ITerritoryChestSpec, t: number): number {
    const seconds = spec.fadeOutSeconds;
    if (!(seconds > 0)) return 1;
    if (!Number.isFinite(t)) return 0;
    const start = territoryChestFadeStart(spec);
    const end = start + seconds;
    if (t <= start) return 1;
    if (t >= end) return 0;
    const p = (t - start) / seconds;
    return 1 - easing.cubicIn(p);
}

// ── 开箱光效 ──

// 原来这里有一个 `territoryChestFlashAlpha`（白光爆点的时间轴）。

/** 金色放射光条的缩放与不透明度；`null` = 这一帧不画。 */
export interface ITerritoryChestRayFx {
    readonly scale: number;
    readonly alpha: number;
}

export function territoryChestRayFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestRayFx | null {
    const local = phase(t, spec.rayStart, spec.raySeconds);
    if (local === null) return null;
    const eased = easing.cubicOut(local);
    return { scale: 0.5 + 0.9 * eased, alpha: 0.9 * (1 - eased) };
}

/** 光柱的强度（`0` = 不画）；只有中档有（`beamSeconds = 0` ⇒ 恒 `null`）。 */
export function territoryChestBeamAlpha(spec: ITerritoryChestSpec, t: number): number | null {
    if (!(spec.beamDownSeconds > 0)) return null;
    if (t < spec.beamStart) return 0;
    const down = phase(t, spec.beamStart, spec.beamDownSeconds);
    const holdStart = spec.beamStart + spec.beamDownSeconds;
    if (down !== null && down < 1) return 0.9 * easing.quadIn(down);
    const holdEnd = holdStart + spec.beamHoldSeconds;
    if (t < holdEnd) {
        // 呼吸：强度 ±15%，周期 0.25s（规格「光束做明暗呼吸」）。
        const breathe = easing.sineOut(4 * (t - holdStart) / 0.25);
        // 夹到 1：呼吸峰值 0.9×1.15 = 1.035，超过 1 的 alpha 没有意义（视图还得再夹一次）。
        return Math.min(1, 0.9 * (1 + 0.15 * breathe));
    }
    const fade = phase(t, holdEnd, spec.beamFadeSeconds);
    // 淡出段走完 ⇒ **归零**（不是留一个底噪）：光柱必须干净消失，否则收尾那一帧还挂着一道白。
    if (fade === null) return 0;
    return 0.9 * (1 - easing.cubicOut(fade));
}

/** 彩虹光束的强度与转角（度）；**只有强档有**，弱/中档恒 `null`。 */
export interface ITerritoryChestRainbowFx {
    readonly alpha: number;
    readonly spinDeg: number;
}

export function territoryChestRainbowFx(spec: ITerritoryChestSpec, t: number): ITerritoryChestRainbowFx | null {
    if (!(spec.rainbowEnd > spec.rainbowStart)) return null;
    if (t < spec.rainbowStart || t > spec.rainbowEnd + 0.3) return null;
    const fadeIn = phase(t, spec.rainbowStart, 0.15) ?? 0;
    const fadeOut = phase(t, spec.rainbowEnd, 0.30);
    const alpha = fadeIn < 1 ? fadeIn : fadeOut === null ? 1 : 1 - fadeOut;
    return {
        alpha: Math.max(0, Math.min(1, alpha)),
        spinDeg: (t - spec.rainbowStart) * spec.rainbowSpinDegPerSecond,
    };
}

// ── 镜头 / 暗角 ──

/** 镜头与暗角的当前值。 */
export interface ITerritoryChestCameraFx {
    /** 缩放倍率（`1` = 不推镜）。视图把它乘到「开箱舞台」上。 */
    readonly scale: number;
    /** 全屏暗角不透明度（`0` = 不压暗）。 */
    readonly vignette: number;
    /** 对焦进度**（`0` = 宝箱在原格上，`1` = 宝箱已移到屏幕中央）。 */
    readonly focus: number;
}

/** 镜头推拉与暗角。 */
export function territoryChestCameraFx(
    spec: ITerritoryChestSpec,
    t: number,
    cameraZoom = spec.cameraZoom,
): ITerritoryChestCameraFx {
    // 倍率由调用方给（`territoryChestCameraZoomOf(奖励总量)`）；脏值退回参数表的上限。
    const zoom = Number.isFinite(cameraZoom) && cameraZoom > 0 ? cameraZoom : spec.cameraZoom;
    const idle: ITerritoryChestCameraFx = { scale: 1, vignette: 0, focus: 0 };
    if (zoom === 1 && spec.vignetteAlpha === 0) return idle;
    if (!Number.isFinite(t) || t < 0) return idle;

    let scale = 1;
    if (zoom !== 1 && spec.cameraInSeconds > 0) {
        const zoomIn = phase(t, spec.cameraInStart, spec.cameraInSeconds);
        if (zoomIn !== null && t < spec.cameraOutStart) {
            scale = 1 + (zoom - 1) * easing.cubicOut(zoomIn);
        } else {
            const zoomOut = phase(t, spec.cameraOutStart, spec.cameraOutSeconds);
            scale = zoomOut === null
                ? 1
                : zoom + (1 - zoom) * easing.quadIn(zoomOut);
        }
    }

    // 对焦进度 = 推镜进度的归一化（分母 = 本次倍率，见函数注释）。
    const span = zoom - 1;
    const focus = span > 1e-6 ? clamp01((scale - 1) / span) : 0;

    let vignette = 0;
    if (spec.vignetteAlpha > 0) {
        const fadeIn = phase(t, spec.cameraInStart, spec.vignetteSeconds) ?? 0;
        const fadeOut = phase(t, spec.cameraOutStart, spec.vignetteSeconds);
        vignette = fadeOut === null
            ? spec.vignetteAlpha * (fadeIn < 1 ? fadeIn : 1)
            : spec.vignetteAlpha * (1 - fadeOut);
    }
    return { scale, vignette: Math.max(0, Math.min(1, vignette)), focus };
}

// ── 粒子（确定性抖动：同 seed 同索引恒等，便于单测与复现） ──

/** 确定性哈希 → `[0, 1)`。 */
/** 同一 `(seed, index, salt)` 的确定性噪声由 `core/math/DeterministicNoise` 提供。 */

/** 喷泉粒子的重力（px/s²）与出射档位（规格「60°~100° 扇形、初速 600~900」）。 */
const TERRITORY_CHEST_FOUNTAIN_GRAVITY = 1400;
const TERRITORY_CHEST_FOUNTAIN_SPEED_MIN = 600;
const TERRITORY_CHEST_FOUNTAIN_SPEED_MAX = 900;

/** 星光粒子的扩散速度（px/s，规格「200~500 无重力」）。 */
const TERRITORY_CHEST_STAR_SPEED_MIN = 200;
const TERRITORY_CHEST_STAR_SPEED_MAX = 500;
/** 星光单颗生命周期（秒，规格「1.5~2.5s 后淡出」）。 */
const TERRITORY_CHEST_STAR_LIFE_MIN = 1.5;
const TERRITORY_CHEST_STAR_LIFE_MAX = 2.5;

/** 一颗喷泉粒子的当帧状态（坐标相对**箱口**）。 */
export interface ITerritoryChestParticle {
    readonly x: number;
    /** 向上为正。 */
    readonly y: number;
    readonly scale: number;
    readonly rotationDeg: number;
    readonly opacity: number;
}

/** 第 `index` 颗喷泉粒子在 `t` 秒时的状态；`null` = 还没出发 / 已消失。 */
export function territoryChestFountainFx(
    spec: ITerritoryChestSpec,
    seed: number,
    index: number,
    t: number,
): ITerritoryChestParticle | null {
    if (!(spec.fountainCount > 0) || !(spec.fountainSeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= spec.fountainCount) return null;
    if (!Number.isFinite(t) || t < 0) return null;
    // 分 3 批错峰（规格「按 0.08s 间隔分 3~4 批」）
    const launchAt = spec.fountainStart + (index % 4) * 0.08 + index * (spec.fountainSeconds * 0.35 / spec.fountainCount);
    const local = t - launchAt;
    if (local < 0) return null;

    const spread = chestNoise(seed, index, 0);
    const angle = ((60 + spread * 40) * Math.PI) / 180;
    const speed = TERRITORY_CHEST_FOUNTAIN_SPEED_MIN
        + chestNoise(seed, index, 1) * (TERRITORY_CHEST_FOUNTAIN_SPEED_MAX - TERRITORY_CHEST_FOUNTAIN_SPEED_MIN);
    const vx = Math.cos(angle) * speed * (chestNoise(seed, index, 2) < 0.5 ? -1 : 1);
    const vy = Math.sin(angle) * speed;
    const gravity = TERRITORY_CHEST_FOUNTAIN_GRAVITY;
    const surface = (2 * vy) / gravity;
    const life = Math.min(spec.fountainSeconds, surface + 0.25);
    if (local >= life) return null;

    const flight = Math.min(local, surface);
    const y = vy * flight - 0.5 * gravity * flight * flight;
    // 落地后 0.25s 淡出；飞得久的那几颗在窗口末尾淡出。
    const fadeSpan = 0.25;
    const opacity = local > life - fadeSpan ? Math.max(0, 1 - (local - (life - fadeSpan)) / fadeSpan) : 1;
    return {
        x: vx * flight,
        y: Math.max(0, y),
        scale: 0.85 + chestNoise(seed, index, 3) * 0.4,
        rotationDeg: local * (540 + chestNoise(seed, index, 4) * 360),
        opacity,
    };
}

/** 第 `index` 颗星光在 `t` 秒时的状态；`null` = 还没出现 / 已消失。 */
export function territoryChestStarFx(
    spec: ITerritoryChestSpec,
    seed: number,
    index: number,
    t: number,
): ITerritoryChestParticle | null {
    if (!(spec.starCount > 0) || !(spec.starSeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= spec.starCount) return null;
    if (!Number.isFinite(t) || t < 0) return null;
    const launchAt = spec.starStart + chestNoise(seed, index, 5) * 0.15;
    const life = TERRITORY_CHEST_STAR_LIFE_MIN
        + chestNoise(seed, index, 6) * (TERRITORY_CHEST_STAR_LIFE_MAX - TERRITORY_CHEST_STAR_LIFE_MIN);
    const local = t - launchAt;
    if (local < 0 || local >= life) return null;

    const theta = chestNoise(seed, index, 7) * Math.PI * 2;
    const speed = TERRITORY_CHEST_STAR_SPEED_MIN
        + chestNoise(seed, index, 8) * (TERRITORY_CHEST_STAR_SPEED_MAX - TERRITORY_CHEST_STAR_SPEED_MIN);
    // 星光以固定速度扩散，寿命末段淡出。
    const distance = speed * easing.linear(local);
    const fadeStart = life - 0.6;
    return {
        x: Math.cos(theta) * distance,
        y: Math.sin(theta) * distance,
        scale: 0.6 + chestNoise(seed, index, 9) * 0.8,
        rotationDeg: local * (180 + chestNoise(seed, index, 10) * 360),
        opacity: local > fadeStart ? Math.max(0, 1 - (local - fadeStart) / 0.6) : 1,
    };
}

// ── 奖励飞向栏位（二次贝塞尔，规格 §0.3 的 FlyArc） ──

/** 一枚飞行的进度与外观；`null` = 这一帧不画。 */
export interface ITerritoryChestFlyFx {
    /** `0..1` 的飞行进度（视图据此在起终点之间插值）。 */
    readonly progress: number;
    readonly scale: number;
    readonly opacity: number;
    /** 抛物线拱高占「起终点直线距离」的比例（视图乘上距离得控制点高度）。 */
    readonly arcRatio: number;
}

/** 飞行段的拱高比例（规格「控制点向上偏移屏幕高的 18%~25%」，这里按起终点距离的 0.55 取）。 */
const TERRITORY_CHEST_FLY_ARC_RATIO = 0.55;

/** 第 `index` 枚奖励图标在 `t` 秒时的飞行状态。 */
export function territoryChestFlyFx(
    spec: ITerritoryChestSpec,
    index: number,
    t: number,
    flyCount = spec.flyCount,
): ITerritoryChestFlyFx | null {
    if (!(flyCount > 0) || !(spec.flySeconds > 0)) return null;
    if (!Number.isInteger(index) || index < 0 || index >= flyCount) return null;
    const local = t - (spec.flyStart + index * territoryChestFlyStagger(flyCount));
    const progress = local / spec.flySeconds;
    // 端点用容差判（见 `PHASE_EPSILON`）：窗口末帧不该再返回一个 `opacity≈1e-15` 的残影。
    if (local < 0 || progress >= 1 - PHASE_EPSILON) return null;
    const scale = progress < 0.88 ? 1 : 1 + (0.3 - 1) * easing.cubicOut((progress - 0.88) / 0.12);
    return {
        progress: easing.cubicOut(progress),
        scale,
        opacity: progress < 0.92 ? 1 : Math.max(0, 1 - (progress - 0.92) / 0.08),
        arcRatio: TERRITORY_CHEST_FLY_ARC_RATIO,
    };
}

/** 第 `index` 枚奖励图标落进资源栏的时刻（秒）。 */
export function territoryChestFlyArriveAt(
    spec: ITerritoryChestSpec,
    index: number,
    flyCount = spec.flyCount,
): number {
    if (!Number.isInteger(index) || index < 0) return Number.POSITIVE_INFINITY;
    return spec.flyStart + index * territoryChestFlyStagger(flyCount) + spec.flySeconds;
}
