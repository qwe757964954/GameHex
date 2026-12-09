import { easing } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';
/** 「领地宝箱开启」奖励页的纯口径：行数、缩放兜底、图标适配 */
// ── 卡片栅格（只算行数，尺寸/间距交给 prefab Layout） ──

/** 卡片行数（0 条奖励或列数非法为 0）。 */
export function chestOpenRowsOf(total: number, columns: number): number {
    if (total <= 0 || !(columns > 0)) return 0;
    return Math.ceil(total / columns);
}

/** 缩放兜底：内容高 vs 可用高，结果夹在 `[minScale, 1]`。 */
export function chestOpenGridScaleOf(contentHeight: number, availableHeight: number, minScale: number): number {
    if (!(contentHeight > 0)) return 1;
    if (!(availableHeight > 0)) return minScale;
    return Math.max(minScale, Math.min(1, availableHeight / contentHeight));
}

/** 行距下限。压到这里还不够就只能缩卡了 —— 再挤下去相邻两行的卡框会糊成一片。 */
export const CHEST_OPEN_MIN_ROW_SPACING = 6;

/** 一次排卡的结果：写回 Layout 的行距 + 卡片区缩放。 */
export interface IChestOpenGridPlan {
    /** 实际要用的行距（写回 `cc.Layout.spacingY`）。 */
    readonly spacing: number;
    /** 卡片区缩放；1 = 图标保持 prefab 原尺寸。 */
    readonly scale: number;
    /** 排完之后的真实内容高（行数 × 卡高 + 行距 × 间隔数），不再回读 Layout 容器。 */
    readonly contentHeight: number;
}

/** 排卡方案：先压行距、压不动才缩卡。 */
export function chestOpenGridPlanOf(
    rows: number,
    cardHeight: number,
    availableHeight: number,
    maxSpacing: number,
    minSpacing: number,
    minScale: number,
): IChestOpenGridPlan {
    const spacingCeil = maxSpacing > 0 ? maxSpacing : 0;
    const spacingFloor = Math.min(spacingCeil, minSpacing > 0 ? minSpacing : 0);
    if (rows <= 0 || !(cardHeight > 0)) {
        return { spacing: spacingCeil, scale: 1, contentHeight: 0 };
    }
    const gaps = rows - 1;
    const cardsHeight = rows * cardHeight;
    const natural = cardsHeight + gaps * spacingCeil;
    const scaleFloor = minScale > 0 ? minScale : 1;
    if (!(availableHeight > 0)) {
        return { spacing: spacingCeil, scale: scaleFloor, contentHeight: natural };
    }
    if (natural <= availableHeight) {
        return { spacing: spacingCeil, scale: 1, contentHeight: natural };
    }
    // 只有一行：行距不参与，只剩缩卡一条路。
    if (gaps <= 0) {
        return {
            spacing: spacingCeil,
            scale: chestOpenGridScaleOf(natural, availableHeight, scaleFloor),
            contentHeight: natural,
        };
    }
    const fitSpacing = (availableHeight - cardsHeight) / gaps;
    if (fitSpacing >= spacingFloor) {
        // 反算出来的行距取整数像素：亚像素行距会让每行的卡框落在半像素上，缩放动画时抖。
        const spacing = Math.min(spacingCeil, Math.max(spacingFloor, Math.floor(fitSpacing)));
        return { spacing, scale: 1, contentHeight: cardsHeight + gaps * spacing };
    }
    const contentHeight = cardsHeight + gaps * spacingFloor;
    return {
        spacing: spacingFloor,
        scale: chestOpenGridScaleOf(contentHeight, availableHeight, scaleFloor),
        contentHeight,
    };
}

/** 图标等比适配 prefab 的图标位：`scale = min(slotW/w, slotH/h, maxUpscale)`。 */
export function chestOpenIconFitOf(
    width: number,
    height: number,
    slotWidth: number,
    slotHeight: number,
    maxUpscale: number,
): { readonly width: number; readonly height: number } {
    if (!(width > 0) || !(height > 0) || !(slotWidth > 0) || !(slotHeight > 0)) {
        return { width: slotWidth, height: slotHeight };
    }
    const cap = maxUpscale > 0 ? maxUpscale : 1;
    const scale = Math.min(slotWidth / width, slotHeight / height, cap);
    return {
        width: Math.round(width * scale * 100) / 100,
        height: Math.round(height * scale * 100) / 100,
    };
}

/** 数量文案。 */
export function chestOpenCountTextOf(number: number, isCurrency: boolean): string {
    const value = Math.max(0, Math.floor(number));
    return isCurrency ? `+${value}` : `X${value}`;
}

/**
 * 卡后柔光相对卡牌的扩散倍数（2026-12-08 第 159 批）。
 *
 * 口径取自「获得奖励」弹窗：那张柔光是 200×200、垫在 100×100 的奖励格后面 ⇒ **2 倍**。
 * 领地宝箱的卡是 139×185、奖励弹窗的格是 100×100，所以光斑不能照抄 200，
 * 只能按同一个比例跟着卡走（用户：「光效大小要适配卡牌大小同步放大」）。
 */
export const CHEST_OPEN_GLOW_SCALE = 2;

/**
 * 卡后柔光的边长（正方形径向图）：卡牌**短边** × {@link CHEST_OPEN_GLOW_SCALE}。
 *
 * 取短边而非长边：径向光斑是圆的，按短边算才能在左右两侧溢出同样的量；
 * 按长边算（185×2 = 370）会让两侧溢出一整张卡的宽度，看起来像糊了一大片。
 * 尺寸非法时返回 0 —— 调用方保持 prefab 原尺寸，别把光斑写成 0。
 */
export function chestOpenGlowSizeOf(cardWidth: number, cardHeight: number): number {
    if (!(cardWidth > 0) || !(cardHeight > 0)) return 0;
    return Math.round(Math.min(cardWidth, cardHeight) * CHEST_OPEN_GLOW_SCALE);
}

// ── 入场时间轴 ──

export const CHEST_OPEN_REVEAL = {
    /** 全屏底图淡入。 */
    bg: 0.16,
    /** 宝箱 scale 弹入（backOut）。 */
    chest: 0.46,
    /** 单张卡片从 0.72 弹到 1。 */
    card: 0.26,
    /** 相邻两张的启动间隔。 */
    cardStagger: 0.075,
    /** 第一张卡延迟（等宝箱先落位）。 */
    cardDelay: 0.1,
    /** 「跳过」淡入时长（设计稿静止态带跳过 ⇒ 淡入后常驻，不再消失）。 */
    skipFade: 0.16,
} as const;

/** 全部卡片入场完成的时间点。 */
export function chestOpenRevealSecondsOf(total: number): number {
    if (total <= 0) return CHEST_OPEN_REVEAL.cardDelay;
    return CHEST_OPEN_REVEAL.cardDelay + (total - 1) * CHEST_OPEN_REVEAL.cardStagger + CHEST_OPEN_REVEAL.card;
}

/** 整段入场结束的时间点（= 收起动画落到静止态、放开空白点击关闭）。 */
export function chestOpenRevealDoneSecondsOf(total: number): number {
    return chestOpenRevealSecondsOf(total);
}

/** 0..1 线性收敛（脏值按 0）。 */
export function chestOpenClamp01(value: number): number {
    return clamp01Finite(value);
}

/** 标准 backOut（末段回弹，t=0 恰为 0）。 */
export function chestOpenEaseOutBack(t: number): number {
    return easing.backOut(t);
}

export function chestOpenBgProgressOf(elapsed: number): number {
    return chestOpenClamp01(elapsed / CHEST_OPEN_REVEAL.bg);
}

export function chestOpenChestProgressOf(elapsed: number): number {
    return chestOpenClamp01(elapsed / CHEST_OPEN_REVEAL.chest);
}

export function chestOpenCardProgressOf(elapsed: number, index: number): number {
    const start = CHEST_OPEN_REVEAL.cardDelay + index * CHEST_OPEN_REVEAL.cardStagger;
    return chestOpenClamp01((elapsed - start) / CHEST_OPEN_REVEAL.card);
}

/** 0..1：「跳过」的不透明度（入场开头淡入，之后常驻）。 */
export function chestOpenSkipAlphaOf(elapsed: number): number {
    return chestOpenClamp01(elapsed / CHEST_OPEN_REVEAL.skipFade);
}

/** 一张卡在每个时刻的**视觉量**（视图只负责写 transform，不做任何算术）。 */
export interface IChestOpenCardVisual {
    /** 卡片整体缩放（0.72 → 1，回弹到约 1.09）。 */
    readonly scale: number;
    /** 不透明度 0..255。 */
    readonly opacity: number;
    /** 相对最终位置的竖直偏移（正 = 更低，用于「从下往上落位」）。 */
    readonly rise: number;
    /** 本卡自己的入场进度 `0..1`（闪点轨迹按它算，`done` 之后恒 1）。 */
    readonly progress: number;
    /** 卡后柔光的亮度 `0..1`（落位那一瞬最亮，随后淡掉）。 */
    readonly flash: number;
    /** 柔光的扩散倍数（1 = prefab 给的原始尺寸）。 */
    readonly flashScale: number;
    /** 是否已完成（= 可停更）。 */
    readonly done: boolean;
}

/** 卡片起始缩放 / 上升距离。 */
const CHEST_OPEN_CARD_FROM_SCALE = 0.72;
const CHEST_OPEN_CARD_RISE = 16;

/** 柔光：起手 0.86 倍 → 收尾 1.32 倍；亮度在前 62% 就淡完（再拖就是「卡上一坨白」）。 */
const CHEST_OPEN_FLASH_FROM_SCALE = 0.86;
const CHEST_OPEN_FLASH_TO_SCALE = 1.32;
const CHEST_OPEN_FLASH_FADE = 0.62;

/** 卡后柔光的亮度与扩散（`progress` = 本卡进度）。 */
export function chestOpenCardFlashOf(progress: number): { readonly flash: number; readonly flashScale: number } {
    const p = chestOpenClamp01(progress);
    if (p >= 1) return { flash: 0, flashScale: CHEST_OPEN_FLASH_TO_SCALE };
    return {
        flash: 1 - chestOpenClamp01(p / CHEST_OPEN_FLASH_FADE),
        flashScale: CHEST_OPEN_FLASH_FROM_SCALE + (CHEST_OPEN_FLASH_TO_SCALE - CHEST_OPEN_FLASH_FROM_SCALE) * p,
    };
}

export function chestOpenCardVisualOf(elapsed: number, index: number): IChestOpenCardVisual {
    const progress = chestOpenCardProgressOf(elapsed, index);
    const flash = chestOpenCardFlashOf(progress);
    // 两端直接返回常量：`easeOutBack` 在 t=0/1 会差 1e-16，落到节点上是亚像素抖动
    if (progress <= 0) {
        return {
            scale: CHEST_OPEN_CARD_FROM_SCALE, opacity: 0, rise: CHEST_OPEN_CARD_RISE,
            progress: 0, flash: flash.flash, flashScale: flash.flashScale, done: false,
        };
    }
    if (progress >= 1) {
        return {
            scale: 1, opacity: 255, rise: 0,
            progress: 1, flash: 0, flashScale: CHEST_OPEN_FLASH_TO_SCALE, done: true,
        };
    }
    const eased = chestOpenEaseOutBack(progress);
    return {
        scale: CHEST_OPEN_CARD_FROM_SCALE + (1 - CHEST_OPEN_CARD_FROM_SCALE) * eased,
        // 不透明度比缩放**更快到位**（不然小卡先是最透的，看起来像没弹出来）。
        opacity: Math.round(255 * chestOpenClamp01(progress * 2.2)),
        rise: (1 - easing.quadOut(progress)) * CHEST_OPEN_CARD_RISE,
        progress,
        flash: flash.flash,
        flashScale: flash.flashScale,
        done: false,
    };
}

// ── 闪点（2026-11-30：对齐「获得奖励」弹窗的逐个展示动画） ──

/** 飞散闪点的数量（柔光是另一层，由 {@link IChestOpenCardVisual.flash} 驱动）。 */
export const CHEST_OPEN_SPARK_COUNT = 4;

/** 飞散终点（相对卡框中心的四角外侧）。 */
const CHEST_OPEN_SPARK_TRACKS: readonly (readonly [number, number])[] = [
    [-74, 96],
    [74, 96],
    [-64, -104],
    [64, -104],
];

/** 第 `index` 颗飞散闪点在 `progress` 时刻的样子（`x/y` 是卡节点本地坐标，`scale` 相对 prefab 尺寸）。 */
export function chestOpenSparkOf(
    progress: number,
    index: number,
): { readonly x: number; readonly y: number; readonly scale: number; readonly opacity: number } {
    const track = CHEST_OPEN_SPARK_TRACKS[index] ?? CHEST_OPEN_SPARK_TRACKS[0];
    const p = chestOpenClamp01(progress);
    const fly = chestOpenClamp01((p - 0.04) / 0.72);
    const appear = chestOpenClamp01(p / 0.22);
    const movement = easing.quadOut(fly);
    return {
        x: track[0] * movement,
        y: track[1] * movement,
        // 先撑大再缩没：`appear` 负责出现，`(1 - 0.75·fly)` 负责飞散途中收细。
        scale: Math.max(0, appear * (1 - 0.75 * fly)),
        opacity: Math.round(255 * chestOpenClamp01(1 - fly)),
    };
}

/** 宝箱在每个时刻的视觉量。 */
export interface IChestOpenChestVisual {
    readonly scale: number;
    readonly opacity: number;
}

const CHEST_OPEN_CHEST_FROM_SCALE = 0.82;

export function chestOpenChestVisualOf(elapsed: number): IChestOpenChestVisual {
    const progress = chestOpenChestProgressOf(elapsed);
    if (progress <= 0) return { scale: CHEST_OPEN_CHEST_FROM_SCALE, opacity: 0 };
    if (progress >= 1) return { scale: 1, opacity: 255 };
    return {
        scale: CHEST_OPEN_CHEST_FROM_SCALE + (1 - CHEST_OPEN_CHEST_FROM_SCALE) * chestOpenEaseOutBack(progress),
        opacity: Math.round(255 * chestOpenClamp01(progress * 3)),
    };
}

/** 橙卡（金/传说）在 `pvpCard.rarity` 里的数值；1..4 依次 绿/蓝/紫/金。 */
const CHEST_LEGEND_CARD_RARITY = 4;

/** 提取奖励中的橙卡英雄 ID（按卡牌 ID 升序去重）。 */
export function chestLegendHeroesOf(
    entries: readonly { readonly resId: number; readonly number: number }[],
    rows: readonly { readonly id: string; readonly costCardID: string }[],
    rarityOfCard: (cardId: string) => number,
): readonly string[] {
    const rowByCostId = new Map<number, { readonly id: string; readonly costCardID: string }>();
    for (let i = 0; i < rows.length; i++) {
        const costId = Number(rows[i].costCardID);
        if (!rowByCostId.has(costId)) {
            rowByCostId.set(costId, rows[i]);
        }
    }
    const ids = new Set<string>();
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!(entry.number > 0)) continue;
        const row = rowByCostId.get(entry.resId);
        if (!row) continue;
        if (rarityOfCard(row.id) !== CHEST_LEGEND_CARD_RARITY) continue;
        ids.add(row.id);
    }
    // 顺序是需求的一部分：多个橙卡按**卡牌 id 升序**逐个展示，不跟奖励数组顺序。
    return Array.from(ids).sort((a, b) => Number(a) - Number(b));
}
