import { Color } from 'cc';

export const GUIDE_PINCH_COLORS = Object.freeze({
    backdrop: Object.freeze(new Color(0, 0, 0, 128)),
    ring: Object.freeze(new Color(255, 255, 255, 240)),
    finger: Object.freeze(new Color(255, 255, 255, 240)),
} as const);
