/**
 * 图标「主体颜色」提取（纯函数，零引擎依赖）。
 *
 * 用途：功能解锁弹窗背景光要跟着图标主色走（用户口径：「吸取图标最多的颜色填充到光效背景上」）。
 * 直接统计全图像素会被两样东西带偏：
 *   · 透明底色与抗锯齿边（alpha 低）；
 *   · 白/黑描边、高光（白城堡主体、深色轮廓）—— 它们面积最大，但不是「主体颜色」。
 * 所以先滤掉透明、近白、近黑和低饱和灰阶，再按 8 级/通道量化取命中最多的一桶，输出桶内均值。
 */
export interface RgbColor {
    readonly r: number;
    readonly g: number;
    readonly b: number;
}

const MIN_ALPHA = 128;
const NEAR_WHITE_MIN = 230;
const NEAR_BLACK_MAX = 50;
const MIN_CHROMA = 25;
const BUCKET_SHIFT = 3;

const FALLBACK_WHITE: RgbColor = Object.freeze({ r: 255, g: 255, b: 255 });

interface Bucket {
    count: number;
    r: number;
    g: number;
    b: number;
}

export function dominantColorOfRgba(rgba: ArrayLike<number>, fallback: RgbColor = FALLBACK_WHITE): RgbColor {
    const buckets = new Map<number, Bucket>();
    let best: Bucket | null = null;
    for (let index = 0; index + 3 < rgba.length; index += 4) {
        const alpha = rgba[index + 3];
        if (alpha < MIN_ALPHA) continue;
        const r = rgba[index];
        const g = rgba[index + 1];
        const b = rgba[index + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        if (min >= NEAR_WHITE_MIN || max <= NEAR_BLACK_MAX || max - min < MIN_CHROMA) continue;
        const key = ((r >> BUCKET_SHIFT) << 8) | ((g >> BUCKET_SHIFT) << 4) | (b >> BUCKET_SHIFT);
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = { count: 0, r: 0, g: 0, b: 0 };
            buckets.set(key, bucket);
        }
        bucket.count += 1;
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
        if (!best || bucket.count > best.count) best = bucket;
    }
    if (!best) return fallback;
    return {
        r: Math.round(best.r / best.count),
        g: Math.round(best.g / best.count),
        b: Math.round(best.b / best.count),
    };
}
