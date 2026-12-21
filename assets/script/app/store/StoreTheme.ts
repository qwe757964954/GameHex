import { Color } from 'cc';

export const STORE_THEME_COLORS = Object.freeze({
    tabSelectedLabel: Object.freeze(new Color(84, 41, 0, 255)),
    tabIdleLabel: Object.freeze(new Color(155, 155, 155, 255)),
    limitGreen: Object.freeze(new Color(27, 48, 15, 255)),
    limitBlue: Object.freeze(new Color(21, 48, 76, 255)),
    limitPurple: Object.freeze(new Color(58, 25, 81, 255)),
} as const);