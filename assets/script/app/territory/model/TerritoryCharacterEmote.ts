import {
    TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y,
    TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH,
    TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE,
    TERRITORY_PVP_CLEAR_BUBBLE_WIDTH,
} from './TerritoryLevelBubble';


export const TERRITORY_CHARACTER_EMOTE_FRAME_PATH = TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH;

export const TERRITORY_CHARACTER_EMOTE_PATHS = [
    'image/spawn-region/emote_swag/spriteFrame',
    'image/spawn-region/emote_laugh/spriteFrame',
    'image/spawn-region/emote_happy/spriteFrame',
    'image/spawn-region/emote_puke/spriteFrame',
    'image/spawn-region/emote_angry/spriteFrame',
] as const;

export const TERRITORY_CHARACTER_EMOTE_MAX_SIZE = 60;
export const TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT = TERRITORY_CHARACTER_EMOTE_MAX_SIZE;
export const TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH =
    TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT * TERRITORY_PVP_CLEAR_BUBBLE_WIDTH / TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT;
export const TERRITORY_CHARACTER_EMOTE_ICON_SIZE =
    TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT * TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE / TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT;
export const TERRITORY_CHARACTER_EMOTE_ICON_Y = TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT
    * TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y / TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT;
export const TERRITORY_CHARACTER_EMOTE_GAP_PX = 2;

export const TERRITORY_CHARACTER_EMOTE_SECONDS = 0.9;
export const TERRITORY_CHARACTER_EMOTE_POP_SECONDS = 0.42;
export const TERRITORY_CHARACTER_EMOTE_FADE_SECONDS = 0.18;
export const TERRITORY_CHARACTER_EMOTE_OVERSHOOT = 1.22;

const TERRITORY_CHARACTER_EMOTE_POP_KEYS: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.34, TERRITORY_CHARACTER_EMOTE_OVERSHOOT],
    [0.56, 0.88],
    [0.74, 1.08],
    [0.88, 0.97],
    [1, 1],
];

export function territoryCharacterEmotePick(roll: number, count: number): number {
    if (!(count > 0)) return -1;
    const safe = Number.isFinite(roll) ? Math.min(Math.max(roll, 0), 0.999999999) : 0;
    return Math.min(count - 1, Math.floor(safe * count));
}

export function territoryCharacterEmoteScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    if (elapsed >= TERRITORY_CHARACTER_EMOTE_POP_SECONDS) return 1;
    const t = elapsed / TERRITORY_CHARACTER_EMOTE_POP_SECONDS;
    const keys = TERRITORY_CHARACTER_EMOTE_POP_KEYS;
    for (let i = 1; i < keys.length; i += 1) {
        const [t1, v1] = keys[i];
        if (t > t1) continue;
        const [t0, v0] = keys[i - 1];
        const span = t1 - t0;
        if (!(span > 0)) return v1;
        const u = (t - t0) / span;
        const eased = u * u * (3 - 2 * u);
        return v0 + (v1 - v0) * eased;
    }
    return 1;
}

export function territoryCharacterEmoteAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const fadeStart = TERRITORY_CHARACTER_EMOTE_SECONDS - TERRITORY_CHARACTER_EMOTE_FADE_SECONDS;
    if (elapsed <= fadeStart) return 1;
    if (elapsed >= TERRITORY_CHARACTER_EMOTE_SECONDS) return 0;
    return 1 - (elapsed - fadeStart) / TERRITORY_CHARACTER_EMOTE_FADE_SECONDS;
}
