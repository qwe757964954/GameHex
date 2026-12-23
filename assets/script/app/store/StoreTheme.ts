import { Color } from 'cc';

export const STORE_THEME_COLORS = Object.freeze({
    tabSelectedLabel: Object.freeze(new Color(84, 41, 0, 255)),
    tabIdleLabel: Object.freeze(new Color(155, 155, 155, 255)),
    limitGreen: Object.freeze(new Color(27, 48, 15, 255)),
    limitBlue: Object.freeze(new Color(21, 48, 76, 255)),
    limitPurple: Object.freeze(new Color(58, 25, 81, 255)),
    probabilityTagLegendaryBorder: Object.freeze(new Color(124, 76, 20, 255)),
    probabilityTagLegendaryFill: Object.freeze(new Color(224, 158, 66, 255)),
    probabilityTagMythicBorder: Object.freeze(new Color(120, 28, 40, 255)),
    probabilityTagMythicFill: Object.freeze(new Color(214, 78, 84, 255)),
} as const);