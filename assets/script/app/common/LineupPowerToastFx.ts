export const LINEUP_POWER_TOAST_SECONDS = 3;

const EDGE_EPS = 1e-9;

export const LINEUP_POWER_POP_SECONDS = 0.2;

export const LINEUP_POWER_POP_FROM = 0.42;

export const LINEUP_POWER_POP_FADE_SECONDS = 0.06;

const POP_BACK = 2;

export const LINEUP_POWER_POWER_FADE_SECONDS = 0.08;

export const LINEUP_POWER_BURST_SECONDS = 0.42;

export const LINEUP_POWER_BURST_FROM = 0.55;
export const LINEUP_POWER_BURST_TO = 1.15;

export const LINEUP_POWER_BURST_PEAK_ALPHA = 0.95;

export const LINEUP_POWER_LAND_BURST_SECONDS = 0.32;

const LINEUP_POWER_LAND_BURST_PEAK_ALPHA = 0.7;

export const LINEUP_POWER_COUNT_START = 0.1;

export const LINEUP_POWER_COUNT_STEPS = 5;

export const LINEUP_POWER_COUNT_STEP_SECONDS = 0.085;

export const LINEUP_POWER_COUNT_END = LINEUP_POWER_COUNT_START
    + LINEUP_POWER_COUNT_STEPS * LINEUP_POWER_COUNT_STEP_SECONDS;

export const LINEUP_POWER_COUNT_POP = 0.24;

export const LINEUP_POWER_LAND_POP = 0.36;

export const LINEUP_POWER_LAND_PULSE_SECONDS = 0.24;

export const LINEUP_POWER_STREAK_TAIL_SECONDS = 0.18;

export const LINEUP_POWER_DELTA_DELAY = 0.07;

export const LINEUP_POWER_DELTA_POP_SECONDS = 0.24;

export const LINEUP_POWER_DELTA_POP_FROM = 0.35;

const LINEUP_POWER_DELTA_FADE_SECONDS = 0.08;

const DELTA_BACK = 2.4;

export const LINEUP_POWER_EMBER_COUNT = 8;

export const LINEUP_POWER_DELTA_ANCHOR_X = 150;
export const LINEUP_POWER_DELTA_ANCHOR_Y = 56;

export const LINEUP_POWER_STREAK_GAP = 6;

const LINEUP_POWER_ART_SAFE_RATIO = 0.28;

const LINEUP_POWER_ART_SAFE_PAD = 10;
export const LINEUP_POWER_FX_SCALE = 2;

export const LINEUP_POWER_ART_CENTER_Y = -13.65;

export const LINEUP_POWER_TOAST_UI_SCALE = 0.7;

export const LINEUP_POWER_TEXT_START_X = -5;

export function lineupPowerTextCenter(blockWidth: number, ribbonWidth: number, preferredCenter = 0): number {
    const width = Number.isFinite(ribbonWidth) && ribbonWidth > 0 ? ribbonWidth : 540;
    const block = Number.isFinite(blockWidth) && blockWidth > 0 ? blockWidth : 0;
    const offset = Number.isFinite(preferredCenter) ? preferredCenter : 0;
    const artLeft = -width / 2 + width * LINEUP_POWER_ART_SAFE_RATIO;
    const safeLeft = artLeft + LINEUP_POWER_ART_SAFE_PAD;
    const start = Math.max(LINEUP_POWER_TEXT_START_X + offset, safeLeft);
    return start + block / 2;
}

const LINEUP_POWER_GAIN_RGB: readonly [number, number, number] = Object.freeze([126, 226, 90] as const);

const LINEUP_POWER_LOSS_RGB: readonly [number, number, number] = Object.freeze([255, 96, 84] as const);

export interface ILineupPowerPopFx {
    readonly scale: number;
    readonly alpha: number;
}

export function lineupPowerPopFx(elapsed: number): ILineupPowerPopFx | null {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { scale: LINEUP_POWER_POP_FROM, alpha: 0 };
    if (elapsed >= LINEUP_POWER_POP_SECONDS - EDGE_EPS) return null;
    const t = elapsed / LINEUP_POWER_POP_SECONDS;
    const back = t - 1;
    const eased = 1 + (POP_BACK + 1) * back * back * back + POP_BACK * back * back;
    const fade = Math.min(1, Math.max(0, elapsed / LINEUP_POWER_POP_FADE_SECONDS));
    return {
        scale: LINEUP_POWER_POP_FROM + (1 - LINEUP_POWER_POP_FROM) * eased,
        alpha: fade * fade * (3 - 2 * fade),
    };
}

export interface ILineupPowerBurstFx {
    readonly scale: number;
    readonly alpha: number;
    readonly heat: number;
}

export function lineupPowerPopBurstFx(elapsed: number): ILineupPowerBurstFx | null {
    if (!Number.isFinite(elapsed) || elapsed < -EDGE_EPS) return null;
    if (elapsed >= LINEUP_POWER_BURST_SECONDS - EDGE_EPS) return null;
    const p = Math.max(0, elapsed / LINEUP_POWER_BURST_SECONDS);
    const stay = 1 - p;
    return {
        scale: LINEUP_POWER_BURST_FROM + (LINEUP_POWER_BURST_TO - LINEUP_POWER_BURST_FROM) * (1 - stay * stay * stay),
        alpha: LINEUP_POWER_BURST_PEAK_ALPHA * stay * stay,
        heat: stay * stay,
    };
}

export function lineupPowerLandBurstFx(elapsed: number): ILineupPowerBurstFx | null {
    if (!Number.isFinite(elapsed)) return null;
    const t = elapsed - LINEUP_POWER_COUNT_END;
    if (t < -EDGE_EPS || t >= LINEUP_POWER_LAND_BURST_SECONDS - EDGE_EPS) return null;
    const p = Math.max(0, t / LINEUP_POWER_LAND_BURST_SECONDS);
    const stay = 1 - p;
    return {
        scale: 0.8 + 0.28 * (1 - stay * stay),
        alpha: LINEUP_POWER_LAND_BURST_PEAK_ALPHA * stay * stay,
        heat: 0.55 * stay * stay,
    };
}

export interface ILineupPowerCountFx {
    readonly value: number;
    readonly scale: number;
    readonly counting: boolean;
    readonly stepIndex: number;
}

export function lineupPowerCountFx(elapsed: number, from: number, to: number): ILineupPowerCountFx {
    const start = Number.isFinite(from) ? Math.round(from) : 0;
    const end = Number.isFinite(to) ? Math.round(to) : start;
    if (!Number.isFinite(elapsed) || elapsed <= LINEUP_POWER_COUNT_START) {
        return { value: start, scale: 1, counting: false, stepIndex: -1 };
    }
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const step = Math.min(LINEUP_POWER_COUNT_STEPS - 1, Math.floor(raw));
        const phase = raw - step;
        const ratio = (step + 1) / LINEUP_POWER_COUNT_STEPS;
        return {
            value: Math.round(start + (end - start) * ratio),
            scale: 1 + LINEUP_POWER_COUNT_POP * Math.sin(Math.PI * phase),
            counting: true,
            stepIndex: step,
        };
    }
    const settled: ILineupPowerCountFx = { value: end, scale: 1, counting: false, stepIndex: LINEUP_POWER_COUNT_STEPS };
    const landElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (landElapsed >= LINEUP_POWER_LAND_PULSE_SECONDS - EDGE_EPS) return settled;
    const q = Math.max(0, landElapsed / LINEUP_POWER_LAND_PULSE_SECONDS);
    return {
        ...settled,
        scale: 1 + LINEUP_POWER_LAND_POP * Math.sin(Math.PI * q) * (1 - 0.35 * q),
    };
}

export interface ILineupPowerGlowFx {
    readonly alpha: number;
    readonly scale: number;
}

export function lineupPowerGlowFx(elapsed: number): ILineupPowerGlowFx {
    if (!Number.isFinite(elapsed) || elapsed < LINEUP_POWER_COUNT_START) return { alpha: 0, scale: 0.6 };
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const phase = raw - Math.floor(raw);
        const fade = 1 - phase;
        return { alpha: 0.9 * fade * fade, scale: 0.6 + 0.8 * phase };
    }
    const landElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (landElapsed >= LINEUP_POWER_LAND_PULSE_SECONDS) return { alpha: 0, scale: 0.75 };
    const q = landElapsed / LINEUP_POWER_LAND_PULSE_SECONDS;
    const fade = 1 - q;
    return { alpha: 0.95 * fade * fade, scale: 0.75 + 0.9 * q };
}

export interface ILineupPowerStreakFx {
    readonly alpha: number;
    readonly scaleX: number;
}

export function lineupPowerStreakFx(elapsed: number): ILineupPowerStreakFx {
    if (!Number.isFinite(elapsed) || elapsed < LINEUP_POWER_COUNT_START) return { alpha: 0, scaleX: 0.35 };
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const phase = raw - Math.floor(raw);
        const appear = Math.min(1, phase / 0.18);
        return {
            alpha: appear * (0.95 - 0.55 * phase),
            scaleX: 0.35 + 0.8 * phase,
        };
    }
    const tailElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (tailElapsed >= LINEUP_POWER_STREAK_TAIL_SECONDS - EDGE_EPS) return { alpha: 0, scaleX: 1.45 };
    const q = Math.max(0, tailElapsed / LINEUP_POWER_STREAK_TAIL_SECONDS);
    const fade = 1 - q;
    return { alpha: 0.4 * fade * fade, scaleX: 1.15 + 0.3 * q };
}

export interface ILineupPowerDeltaPopFx {
    readonly scale: number;
    readonly alpha: number;
}

export function lineupPowerDeltaPopFx(elapsed: number): ILineupPowerDeltaPopFx {
    if (!Number.isFinite(elapsed) || elapsed <= LINEUP_POWER_DELTA_DELAY) {
        return { scale: LINEUP_POWER_DELTA_POP_FROM, alpha: 0 };
    }
    const local = elapsed - LINEUP_POWER_DELTA_DELAY;
    const alpha = Math.min(1, local / LINEUP_POWER_DELTA_FADE_SECONDS);
    if (local >= LINEUP_POWER_DELTA_POP_SECONDS - EDGE_EPS) return { scale: 1, alpha: 1 };
    const t = local / LINEUP_POWER_DELTA_POP_SECONDS;
    const back = t - 1;
    const eased = 1 + (DELTA_BACK + 1) * back * back * back + DELTA_BACK * back * back;
    return { scale: LINEUP_POWER_DELTA_POP_FROM + (1 - LINEUP_POWER_DELTA_POP_FROM) * eased, alpha };
}

export interface ILineupPowerEmberFx {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly alpha: number;
}

function emberUnit(index: number, salt: number): number {
    const raw = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return raw - Math.floor(raw);
}

export function lineupPowerEmberFx(elapsed: number, index: number): ILineupPowerEmberFx {
    const slot = Number.isFinite(index) ? Math.abs(Math.floor(index)) % LINEUP_POWER_EMBER_COUNT : 0;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { x: 0, y: 0, scale: 0, alpha: 0 };
    const cycle = 1.15 + 0.5 * emberUnit(slot, 1);
    const offset = emberUnit(slot, 2) * cycle;
    const local = (elapsed + offset) % cycle;
    const u = local / cycle;
    const spawnX = (-190 + 420 * emberUnit(slot, 3)) * LINEUP_POWER_FX_SCALE;
    const drift = (emberUnit(slot, 4) * 2 - 1) * 28 * LINEUP_POWER_FX_SCALE;
    const rise = (38 + 62 * emberUnit(slot, 5)) * LINEUP_POWER_FX_SCALE;
    const spawnY = (-34 + 34 * emberUnit(slot, 6)) * LINEUP_POWER_FX_SCALE;
    const appear = Math.min(1, u / 0.12);
    const fade = Math.min(1, (1 - u) / 0.45);
    const entrance = Math.min(1, elapsed / 0.25);
    return {
        x: spawnX + drift * u + Math.sin(u * Math.PI * 2 + slot) * 4 * LINEUP_POWER_FX_SCALE,
        y: spawnY + rise * (u ** 0.85),
        scale: 0.55 + 0.65 * emberUnit(slot, 7),
        alpha: appear * fade * 0.95 * entrance,
    };
}

export function lineupPowerDeltaText(delta: number): string {
    if (!Number.isFinite(delta)) return '';
    const rounded = Math.round(Math.abs(delta));
    if (rounded === 0) return '';
    return `${delta > 0 ? '+' : '-'}${rounded}`;
}

export function lineupPowerDeltaRgb(delta: number): readonly [number, number, number] {
    return delta >= 0 ? LINEUP_POWER_GAIN_RGB : LINEUP_POWER_LOSS_RGB;
}
