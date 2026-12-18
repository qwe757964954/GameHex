import { easing } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';

export function chestOpenRowsOf(total: number, columns: number): number {
    if (total <= 0 || !(columns > 0)) return 0;
    return Math.ceil(total / columns);
}

export function chestOpenGridScaleOf(contentHeight: number, availableHeight: number, minScale: number): number {
    if (!(contentHeight > 0)) return 1;
    if (!(availableHeight > 0)) return minScale;
    return Math.max(minScale, Math.min(1, availableHeight / contentHeight));
}

export const CHEST_OPEN_MIN_ROW_SPACING = 6;

export interface IChestOpenGridPlan {
    readonly spacing: number;
    readonly scale: number;
    readonly contentHeight: number;
}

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
    if (gaps <= 0) {
        return {
            spacing: spacingCeil,
            scale: chestOpenGridScaleOf(natural, availableHeight, scaleFloor),
            contentHeight: natural,
        };
    }
    const fitSpacing = (availableHeight - cardsHeight) / gaps;
    if (fitSpacing >= spacingFloor) {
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

export function chestOpenCountTextOf(number: number, isCurrency: boolean): string {
    const value = Math.max(0, Math.floor(number));
    return isCurrency ? `+${value}` : `X${value}`;
}

export const CHEST_OPEN_GLOW_SCALE = 2;

export function chestOpenGlowSizeOf(cardWidth: number, cardHeight: number): number {
    if (!(cardWidth > 0) || !(cardHeight > 0)) return 0;
    return Math.round(Math.min(cardWidth, cardHeight) * CHEST_OPEN_GLOW_SCALE);
}


export const CHEST_OPEN_REVEAL = {
    bg: 0.16,
    chest: 0.46,
    card: 0.1,
    cardStagger: 0.08,
    cardDelay: 0.1,
    glow: 0.2,
    spark: 0.22,
    skipFade: 0.16,
} as const;

const CHEST_OPEN_CARD_TOTAL = Math.max(
    CHEST_OPEN_REVEAL.card + CHEST_OPEN_REVEAL.spark,
    CHEST_OPEN_REVEAL.glow,
);

export function chestOpenRevealSecondsOf(total: number): number {
    if (total <= 0) return CHEST_OPEN_REVEAL.cardDelay;
    const seconds = CHEST_OPEN_REVEAL.cardDelay
        + (total - 1) * CHEST_OPEN_REVEAL.cardStagger
        + CHEST_OPEN_CARD_TOTAL;
    return Math.round(seconds * 1000) / 1000;
}

export function chestOpenRevealDoneSecondsOf(total: number): number {
    return chestOpenRevealSecondsOf(total);
}

export function chestOpenClamp01(value: number): number {
    return clamp01Finite(value);
}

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

export function chestOpenSkipAlphaOf(elapsed: number): number {
    return chestOpenClamp01(elapsed / CHEST_OPEN_REVEAL.skipFade);
}

export interface IChestOpenCardVisual {
    readonly scale: number;
    readonly opacity: number;
    readonly rise: number;
    readonly progress: number;
    readonly flash: number;
    readonly flashScale: number;
    readonly spark: number;
    readonly done: boolean;
}

const CHEST_OPEN_CARD_FROM_SCALE = 0.2;
const CHEST_OPEN_CARD_RISE = 10;
const CHEST_OPEN_CARD_FADE = 0.03;

const CHEST_OPEN_FLASH_FROM_SCALE = 0.95;
const CHEST_OPEN_FLASH_TO_SCALE = 1.25;

export function chestOpenCardFlashOf(localSeconds: number): { readonly flash: number; readonly flashScale: number } {
    const t = chestOpenClamp01(localSeconds / CHEST_OPEN_REVEAL.glow);
    if (t >= 1) return { flash: 0, flashScale: CHEST_OPEN_FLASH_TO_SCALE };
    return {
        flash: 1 - t,
        flashScale: CHEST_OPEN_FLASH_FROM_SCALE + (CHEST_OPEN_FLASH_TO_SCALE - CHEST_OPEN_FLASH_FROM_SCALE) * t,
    };
}

export function chestOpenCardVisualOf(elapsed: number, index: number): IChestOpenCardVisual {
    const start = CHEST_OPEN_REVEAL.cardDelay + index * CHEST_OPEN_REVEAL.cardStagger;
    const localSeconds = elapsed - start;
    const progress = chestOpenCardProgressOf(elapsed, index);
    if (localSeconds <= 0) {
        return {
            scale: CHEST_OPEN_CARD_FROM_SCALE, opacity: 0, rise: CHEST_OPEN_CARD_RISE,
            progress: 0, flash: 1, flashScale: CHEST_OPEN_FLASH_FROM_SCALE, spark: 0, done: false,
        };
    }
    const flash = chestOpenCardFlashOf(localSeconds);
    const spark = chestOpenClamp01((localSeconds - CHEST_OPEN_REVEAL.card) / CHEST_OPEN_REVEAL.spark);
    const done = localSeconds >= CHEST_OPEN_CARD_TOTAL;
    if (progress >= 1) {
        return {
            scale: 1, opacity: 255, rise: 0,
            progress: 1, flash: flash.flash, flashScale: flash.flashScale, spark, done,
        };
    }
    const eased = chestOpenEaseOutBack(progress);
    return {
        scale: CHEST_OPEN_CARD_FROM_SCALE + (1 - CHEST_OPEN_CARD_FROM_SCALE) * eased,
        opacity: Math.round(255 * chestOpenClamp01(localSeconds / CHEST_OPEN_CARD_FADE)),
        rise: (1 - easing.quadOut(progress)) * CHEST_OPEN_CARD_RISE,
        progress,
        flash: flash.flash,
        flashScale: flash.flashScale,
        spark,
        done,
    };
}


export const CHEST_OPEN_SPARK_COUNT = 4;

const CHEST_OPEN_SPARK_TRACKS: readonly (readonly [number, number])[] = [
    [-74, 96],
    [74, 96],
    [-64, -104],
    [64, -104],
];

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
        scale: Math.max(0, appear * (1 - 0.75 * fly)),
        opacity: Math.round(255 * chestOpenClamp01(1 - fly)),
    };
}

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

const CHEST_LEGEND_CARD_RARITY = 4;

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
    return Array.from(ids).sort((a, b) => Number(a) - Number(b));
}
