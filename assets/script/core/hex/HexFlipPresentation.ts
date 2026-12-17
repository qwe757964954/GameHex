import { clamp01 } from '../math/Scalar';

export { clamp01 };

export const HEX_FLIP_LIFT_PIXELS = 48;

export const HEX_FLIP_PIVOT_LIFT = 0;

const HEX_FLIP_RISE_RATIO = 0.45;

export interface IZCHexFlipFx {
    hidden: boolean;
    tileLift: number;
    tileFlip: number;
    shatter?: number;
    revealScale?: number;
    flash?: number;
    tileScale: number;
    buildingPopScale: number;
    glowRadius: number;
    glowAlpha: number;
    pulsePhase?: number;
    pulseFrame?: number;
}

export const HEX_FLIP_IDLE_FX: Readonly<IZCHexFlipFx> = Object.freeze({
    hidden: false, tileLift: 0, tileFlip: 1, tileScale: 1, buildingPopScale: 1, glowRadius: 0, glowAlpha: 0,
});

function makeShrinkFx(tileLift: number, tileScale: number): IZCHexFlipFx {
    return {
        hidden: false, tileLift, tileFlip: 1, tileScale, buildingPopScale: 0, glowRadius: 0, glowAlpha: 0,
    };
}

export const HEX_SHATTER_SECONDS = 0.68;

export const HEX_SHATTER_ERODE_END = 0.55;

export const HEX_SHATTER_REVEAL_START = 0.42;

export const HEX_SHATTER_GRID_X = 4;
export const HEX_SHATTER_GRID_Y = 4;

export const HEX_SHATTER_JITTER = 0.7;

export const HEX_SHATTER_FLASH = 0.7;
export const HEX_SHATTER_FLASH_WINDOW = 0.16;

export const HEX_REVEAL_POP = 0.06;

function revealScaleAt(u: number, cubicInOut: (progress: number) => number): number {
    const t = clamp01(u);
    return cubicInOut(t) + HEX_REVEAL_POP * 6.75 * t * t * t * (1 - t);
}

export function hexShatterFx(k: number, cubicInOut: (progress: number) => number): IZCHexFlipFx {
    const t = clamp01(k);
    const erode = HEX_SHATTER_ERODE_END;
    return {
        hidden: false,
        tileLift: 0,
        tileFlip: 1,
        tileScale: 1,
        buildingPopScale: 1,
        glowRadius: 0,
        glowAlpha: 0,
        shatter: t >= erode ? 1 : t / erode,
        revealScale: t <= HEX_SHATTER_REVEAL_START
            ? 0
            : revealScaleAt((t - HEX_SHATTER_REVEAL_START) / (1 - HEX_SHATTER_REVEAL_START), cubicInOut),
        flash: t < HEX_SHATTER_FLASH_WINDOW
            ? HEX_SHATTER_FLASH * Math.sin(Math.PI * (t / HEX_SHATTER_FLASH_WINDOW))
            : 0,
    };
}

export const HEX_SHRINK_MIN_SCALE = 0.1;

function shrinkScaleAt(k: number, cubicIn: (progress: number) => number): number {
    const t = clamp01(k);
    return 1 - (1 - HEX_SHRINK_MIN_SCALE) * cubicIn(t);
}

export function hexShrinkFx(k: number, cubicIn: (progress: number) => number): IZCHexFlipFx {
    return makeShrinkFx(0, shrinkScaleAt(k, cubicIn));
}

export function hexShrinkBackFx(k: number, cubicIn: (progress: number) => number): IZCHexFlipFx {
    return makeShrinkFx(0, shrinkScaleAt(1 - clamp01(k), cubicIn));
}

export const HEX_PULSE_FRAME_COUNT = 5;
export const HEX_PULSE_FRAME_SECONDS = 0.1;
export const HEX_PULSE_WAVE_SECONDS = HEX_PULSE_FRAME_COUNT * HEX_PULSE_FRAME_SECONDS;
export const HEX_PULSE_FRAME_HIDDEN = -1;

export function hexPulseFx(seconds: number): IZCHexFlipFx {
    const elapsed = seconds > 0 ? seconds : 0;
    const progress = Math.min(1, elapsed / HEX_PULSE_WAVE_SECONDS);
    const frame = progress >= 1
        ? HEX_PULSE_FRAME_HIDDEN
        : Math.min(HEX_PULSE_FRAME_COUNT - 1, Math.floor(progress * HEX_PULSE_FRAME_COUNT));
    return {
        hidden: false,
        tileLift: 0,
        tileFlip: 1,
        tileScale: 1,
        buildingPopScale: 0,
        glowRadius: 0,
        glowAlpha: 0,
        pulsePhase: progress,
        pulseFrame: frame,
    };
}

export function hexCollapseProgress(tileFlip: number, tileScale: number): number {
    if (tileScale < 1) return clamp01((1 - tileScale) / (1 - HEX_SHRINK_MIN_SCALE));
    return clamp01(1 - tileFlip);
}

export function hexFlipFoldProgress(tileLift: number, tileFlip: number): number {
    if (tileFlip >= 1) return HEX_FLIP_RISE_RATIO * clamp01(tileLift / HEX_FLIP_LIFT_PIXELS);
    return HEX_FLIP_RISE_RATIO + (1 - HEX_FLIP_RISE_RATIO) * (1 - clamp01(tileFlip));
}

const HEX_FLIP_GROUND_GLOW = 0.9;

const HEX_FLIP_GROUND_GLOW_FADE_COS = 0.35;

export const HEX_FLIP_GLOW_MASK_OFFSET_Y = 24;

export const HEX_FLIP_GROUND_GLOW_ALPHA = 235;

export function hexFlipGroundGlowStrength(
    tileLift: number,
    collapseFlip: number,
    smooth: (progress: number) => number,
): number {
    const fade = clamp01(collapseFlip / HEX_FLIP_GROUND_GLOW_FADE_COS);
    return HEX_FLIP_GROUND_GLOW * clamp01(tileLift / HEX_FLIP_LIFT_PIXELS) * smooth(fade);
}
