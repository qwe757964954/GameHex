export const FGUI_FPS = 60;

export function framesToSeconds(frames: number): number {
    return frames / FGUI_FPS;
}

export const SR_PANEL_ENTER_START_SCALE = 0.3;
export const SR_TITLE_ENTER_START_SCALE = 0.46;
export const SR_ITEM_APPEAR_START_SCALE = 0.2;
export const SR_ENTER_DURATION = framesToSeconds(5);
export const SR_TITLE_ENTER_DELAY = framesToSeconds(3);
export const SR_HINT_REVEAL_DELAY = framesToSeconds(4);

export const SR_STAGGER_MS = 100;

export function staggerSecondsOf(index: number): number {
    return (SR_STAGGER_MS * (Math.max(0, Math.floor(index)) + 1)) / 1000;
}

export interface IStarTrack {
    readonly from: readonly [number, number];
    readonly mid: readonly [number, number];
    readonly to: readonly [number, number];
}

export const SR_STAR_TRACKS: readonly IStarTrack[] = Object.freeze([
    { from: [27.5, 23.5], mid: [11.5, 8.5], to: [58.5, 41.5] },
    { from: [-30, -23], mid: [-25, -28], to: [-49, -40] },
    { from: [-13, 12], mid: [-13, 12], to: [-68, 25] },
    { from: [23, -26], mid: [6.5, -12.5], to: [35.5, -34.5] },
    { from: [-26.5, 32.5], mid: [-8, 15], to: [-27, 56] },
]);

export const SR_STAR_COUNT = SR_STAR_TRACKS.length;

export function showRewardEnterScale(elapsed: number, durationSeconds: number, from: number): number {
    if (!(durationSeconds > 0)) return 1;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return from;
    if (elapsed >= durationSeconds) return 1;
    const k = elapsed / durationSeconds;
    const eased = 1 - (1 - k) * (1 - k);
    return from + (1 - from) * eased;
}

export const SR_ITEM_APPEAR_TOTAL_SECONDS = framesToSeconds(18);

const GLOW_FADE_START = framesToSeconds(5);
const GLOW_FADE_DURATION = framesToSeconds(7);
const STAR_GROW_START = framesToSeconds(5);
const STAR_SHRINK_START = framesToSeconds(10);
const STAR_APPEAR_END = framesToSeconds(18);

export function showRewardItemScale(elapsed: number): number {
    return showRewardEnterScale(elapsed, SR_ENTER_DURATION, SR_ITEM_APPEAR_START_SCALE);
}

export function showRewardGlowAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= GLOW_FADE_START) return 1;
    if (elapsed >= GLOW_FADE_START + GLOW_FADE_DURATION) return 0;
    return 1 - (elapsed - GLOW_FADE_START) / GLOW_FADE_DURATION;
}

export function showRewardStarScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= STAR_GROW_START) return 0;
    if (elapsed < STAR_SHRINK_START) return (elapsed - STAR_GROW_START) / (STAR_SHRINK_START - STAR_GROW_START);
    if (elapsed >= STAR_APPEAR_END) return 0;
    return 1 - (elapsed - STAR_SHRINK_START) / (STAR_APPEAR_END - STAR_SHRINK_START);
}

export function showRewardStarTravelRatio(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= STAR_GROW_START) return 0;
    if (elapsed >= STAR_APPEAR_END) return 1;
    return (elapsed - STAR_GROW_START) / (STAR_APPEAR_END - STAR_GROW_START);
}

export function showRewardStarActive(elapsed: number): boolean {
    return !Number.isFinite(elapsed) || elapsed < STAR_APPEAR_END;
}
