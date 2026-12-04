/**
 * 弹体飞行途中的缩放抖动纯函数计算（无 Cocos 依赖）。
 * 毒箭菇「蘑菇爆炸」按 Y 轴抖，大嘴花「破阵术」按 X 轴抖。
 * 用纯函数按时间轴算，避免池化节点残留上一颗的动画相位，也便于单测。
 * 规则：按 1 → 1+幅度 → 1-幅度 → 1 四个关键帧等分周期，段内线性插值。
 */

/** 抖动作用在哪个轴上（只影响一个轴，另一个轴保持 1）。*/
export enum ZCBulletWobbleAxis {
    X = 'x',
    Y = 'y',
}

/** 一条弹体的抖动配置；不登记 = 不抖（绝大多数弹体）。*/
export interface IZCBulletWobble {
    readonly axis: ZCBulletWobbleAxis;
    /** 抖动幅度：在 1 上下浮动该比例（例如 0.05 对应 1.05 与 0.95）。*/
    readonly amount: number;
    /** 一个完整循环的秒数；越小抖得越急。*/
    readonly periodSeconds: number;
}

/**
 * 单个周期内的四个关键帧相对倍率，按顺序等分周期（共 3 段）插值：
 * 1、1 加幅度、1 减幅度、1。
 */
const ZC_BULLET_WOBBLE_FRAME_COUNT = 4;

/**
 * 计算第 elapsedSeconds 秒时的缩放倍率（恒为正且有限）。
 *
 * 当幅度或周期非正、非有限数时返回 1（不抖动）；elapsedSeconds 非有限数时按周期起点 0 处理。
 */
export function zcBulletWobbleScale(
    wobble: IZCBulletWobble | null | undefined,
    elapsedSeconds: number,
): number {
    if (!wobble) return 1;
    const amount = wobble.amount;
    const period = wobble.periodSeconds;
    if (!Number.isFinite(amount) || amount <= 0) return 1;
    if (!Number.isFinite(period) || period <= 0) return 1;
    const elapsed = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
    // 先归一化到正周期再取模，避免时间回退时出现负余数。
    const phase = ((elapsed % period) + period) % period / period;
    const segments = ZC_BULLET_WOBBLE_FRAME_COUNT - 1;
    const scaled = phase * segments;
    const index = Math.min(segments - 1, Math.floor(scaled));
    const fraction = scaled - index;
    const from = wobbleFrameValue(amount, index);
    const to = wobbleFrameValue(amount, index + 1);
    return from + (to - from) * fraction;
}

/** 第 `index` 个关键帧的倍率（`index` 超出 0~3 按端点取，调用方已钳位，这里只做兜底）。*/
function wobbleFrameValue(amount: number, index: number): number {
    switch (index) {
        case 1: return 1 + amount;
        case 2: return 1 - amount;
        default: return 1;
    }
}

/**
 * 返回弹体抖动的逐轴缩放倍率；不抖动时返回 [1, 1]。
 *
 * 视图直接将其乘在 body 节点的基准缩放上，无需额外判断轴向。
 */
export function zcBulletWobbleScaleXY(
    wobble: IZCBulletWobble | null | undefined,
    elapsedSeconds: number,
): readonly [number, number] {
    const scale = zcBulletWobbleScale(wobble, elapsedSeconds);
    if (scale === 1) return [1, 1];
    return wobble?.axis === ZCBulletWobbleAxis.X ? [scale, 1] : [1, scale];
}
