/**
 * 「卡牌详情」六条属性条的一次性刷光（零 `cc`，可直接单测）。
 *
 * 2026-11-30 用户：「卡牌升级界面的属性条要有和进度刷光一致的刷光效果」。
 *
 * 「一致」在两件事上，本文件只负责这两件事：
 *   ① **样式同一套** —— 分层直接由 `SLOT_BEAM_LAYERS`（升级成功页属性框那三层中性白）等比摊到
 *      属性条尺寸上，色相 / 相对亮度 / 叠法都不另起一套；
 *   ② **节奏同一个函数** —— 位移过 `shineSweepAt`（缓进快出）、亮度过 `shineOpacityAt`（两端各淡 18%），
 *      与进度条那条刷光是同一份曲线，不是「看着像」的近似。
 *
 * 唯一新增的是**错峰**：属性条有 6 条、竖着排，六条同时扫会读成「整块面板亮了一下」；
 * 逐条往下错开 {@link STAT_SHINE_STAGGER} 才看得出「一条条被打亮」。
 */
import { shineOpacityAt, shineSweepAt, SLOT_BEAM_LAYERS } from './CardUpgradedTimeline';
import type { IShineLayerSpec } from './CardUpgradedTimeline';

/** 单条扫过的时长（与升级成功页的 `SHINE_DURATION` 同量级：0.55~0.65s 是「扫过」而不是「闪一下」）。 */
export const STAT_SHINE_SECONDS = 0.62;

/** 相邻两条的起手间隔（6 条一共错开 0.275s，整段 0.9s 内收完）。 */
export const STAT_SHINE_STAGGER = 0.055;

/** `SLOT_BEAM_LAYERS` 的基准尺寸（属性框 271×65）—— 只有尺寸按比例摊，比例本身不重定义。 */
const BASE_WIDTH = 271;
const BASE_HEIGHT = 65;

/**
 * 按属性条尺寸摊出三层规格。
 *
 * 横向上按宽度比、纵向上按高度比**分别**摊：等比缩放会把 327×42 的条压成一条细线
 * （取 `min(1.21, 0.65)` 的话主带只剩 78 宽，扫过去像一根针）；
 * 分轴摊才能既保住「光带占条宽四成」的观感，又不让外晕戳出相邻两行。
 */
export function statShineLayersOf(width: number, height: number): readonly IShineLayerSpec[] {
    const ratioX = width > 0 ? width / BASE_WIDTH : 1;
    const ratioY = height > 0 ? height / BASE_HEIGHT : 1;
    return SLOT_BEAM_LAYERS.map((layer) => ({
        frame: layer.frame,
        width: Math.round(layer.width * ratioX),
        // `'area'` 是「贴着目标区同高」，分轴摊之后仍然是这个含义，不能乘比例。
        height: layer.height === 'area' ? 'area' as const : Math.round(layer.height * ratioY),
        rgb: layer.rgb,
        alpha: layer.alpha,
    }));
}

/** 第 `index` 条在 `elapsed` 时刻的线性扫过进度；`-1` = 此刻它还没起手 / 已经扫完。 */
export function statShineProgressOf(elapsed: number, index: number): number {
    const start = Math.max(0, index) * STAT_SHINE_STAGGER;
    if (!(elapsed >= start)) return -1;
    const progress = (elapsed - start) / STAT_SHINE_SECONDS;
    return progress >= 1 ? -1 : progress;
}

/** 整段演出结束的时间点（最后一条扫完）。 */
export function statShineSecondsOf(count: number): number {
    if (!(count > 0)) return 0;
    return (count - 1) * STAT_SHINE_STAGGER + STAT_SHINE_SECONDS;
}

/** 一条光带在这一帧要写的两个量（视图只做 `x` 与 `opacity` 的写入，不再算曲线）。 */
export interface IStatShineVisual {
    /** 已经过「缓进快出」的位移进度 `0..1`。 */
    readonly sweep: number;
    /** 亮度包络 `0..1`（两端淡入淡出，中段满亮）。 */
    readonly opacity: number;
    /** 这一条是否已经演完（`-1` 进度也算完）。 */
    readonly done: boolean;
}

export function statShineVisualOf(elapsed: number, index: number): IStatShineVisual {
    const progress = statShineProgressOf(elapsed, index);
    if (progress < 0) return { sweep: 1, opacity: 0, done: true };
    return { sweep: shineSweepAt(progress), opacity: shineOpacityAt(progress), done: false };
}
