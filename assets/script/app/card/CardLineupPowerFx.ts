/**
 * 队力（全队攻击力）变化的反馈曲线：保存阵容后「数字从旧值滚到新值 + 右侧浮出 +N」。
 *
 * 用户 2026-12-04 原话：
 * > 「升级卡牌，更换阵容（点击保存后），全队攻击力变化的提示没做……做 当前攻击力 + 变化攻击力
 * >   合并、数字跳动，展示加成后的攻击力，和关闭提示」
 *
 * 与资源栏（`MainResBarFeedback`）同构但**不共用常量**：那边是 20 号字的小格子，弹跳 18%、
 * 0.46s；这里是 24 号金色大字压在飘带上，弹跳再大一点会糊，时长也要够看清四位数在滚。
 * 曲线仍是「时间 → 数值」，视图只取 fx 写节点：不用 tween，掉帧不漂移。
 */
import { easing } from 'cc';
import { clamp01Finite } from '../../core/math/Scalar';

/** 数字滚动 + 弹跳的总时长（秒）。 */
export const LINEUP_POWER_TICK_SECONDS = 0.55;

/** 数字峰值放大比例（`0.15` = 最大到 1.15 倍）。 */
export const LINEUP_POWER_TICK_POP = 0.15;

/** 弹跳收窄系数：`0.62` ⇒ 0~62% 内完成「起 → 峰 → 落」，后 38% 只在滚数字。 */
const LINEUP_POWER_POP_SPAN = 0.62;

/** 变化量提示从出现到收起的时长（秒）。 */
export const LINEUP_POWER_DELTA_SECONDS = 1.5;

/** 提示淡入段（秒）：太慢会读成「和数字一起从零长出来」。 */
export const LINEUP_POWER_DELTA_IN_SECONDS = 0.12;

/** 提示从几成开始淡出（`0.66` = 前 2/3 看得清，后 1/3 让位给新数字）。 */
export const LINEUP_POWER_DELTA_FADE_FROM = 0.66;

/** 整个窗口里向上浮多少像素（只为「提示过」留个动势，别飘走）。 */
export const LINEUP_POWER_DELTA_RISE = 12;

/** 一帧的数字跳动状态。 */
export interface ILineupPowerTickFx {
    /** 数字缩放（`1` = 原大，起止都恒 1）。 */
    readonly labelScale: number;
    /** 数字滚动进度 `0..1`（调用方按 `from + (to - from) × countRatio` 写文本）。 */
    readonly countRatio: number;
}

/**
 * 数字跳动在 elapsed 秒时的状态；null = 没在播。
 * 缩放是单峰（`sin`），滚动占满全程且缓出 —— 数字先冲到新值，弹跳才落定。
 */
export function lineupPowerTickFx(elapsed: number): ILineupPowerTickFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= LINEUP_POWER_TICK_SECONDS) return null;
    const progress = elapsed / LINEUP_POWER_TICK_SECONDS;
    const pop = Math.sin(Math.PI * clamp01Finite(progress / LINEUP_POWER_POP_SPAN));
    return {
        labelScale: 1 + LINEUP_POWER_TICK_POP * pop,
        countRatio: easing.cubicOut(clamp01Finite(progress)),
    };
}

/** 一帧的变化量提示状态。 */
export interface ILineupPowerDeltaFx {
    /** 相对起点的**向上**位移（像素，0 = 停在基准位）。 */
    readonly rise: number;
    /** 不透明度 `0..1`。 */
    readonly alpha: number;
}

/** 变化量提示在 elapsed 秒时的状态；null = 没在播（视图该把它收起来）。 */
export function lineupPowerDeltaFx(elapsed: number): ILineupPowerDeltaFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= LINEUP_POWER_DELTA_SECONDS) return null;
    const progress = clamp01Finite(elapsed / LINEUP_POWER_DELTA_SECONDS);
    const rise = easing.cubicOut(progress) * LINEUP_POWER_DELTA_RISE;
    if (elapsed < LINEUP_POWER_DELTA_IN_SECONDS) {
        return { rise, alpha: clamp01Finite(elapsed / LINEUP_POWER_DELTA_IN_SECONDS) };
    }
    const fadeStart = LINEUP_POWER_DELTA_FADE_FROM;
    if (progress <= fadeStart) return { rise, alpha: 1 };
    return { rise, alpha: clamp01Finite((1 - progress) / (1 - fadeStart)) };
}

/**
 * 变化量文本：涨 `+12`、跌 `-8`、没变化返回空串（空串 = 这条提示不该出现）。
 *
 * 用绝对差值，别指望调用方先取绝对值 —— 漏一次就会出现 `+-8`。
 */
export function formatLineupPowerDelta(delta: number): string {
    if (!Number.isFinite(delta)) return '';
    const rounded = Math.round(Math.abs(delta));
    if (rounded === 0) return '';
    return `${delta > 0 ? '+' : '-'}${rounded}`;
}
