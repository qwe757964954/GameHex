/** 跨功能共用 UI 静态配色真源（预冻结 cc.Color 实例）。 */

import { Color } from 'cc';

export const COMMON_THEME_COLORS = Object.freeze({
    white: Object.freeze(new Color(255, 255, 255, 255)),
    tabDisabledTint: Object.freeze(new Color(140, 140, 140, 255)),
    tabLabelOn: Object.freeze(new Color(48, 38, 24, 255)),
    tabLabelOff: Object.freeze(new Color(255, 255, 255, 255)),
    lockedTint: Object.freeze(new Color(190, 190, 190, 255)),
    darkLockedTint: Object.freeze(new Color(90, 90, 90, 255)),
    hintIdle: Object.freeze(new Color(176, 168, 150, 255)),
    hintError: Object.freeze(new Color(226, 88, 74, 255)),
    chapterInkGold: Object.freeze(new Color(92, 56, 28, 255)),
    chapterInkGreen: Object.freeze(new Color(255, 248, 228, 255)),
    heroBadgeBg: Object.freeze(new Color(62, 64, 72, 255)),
    heroBadgeFill: Object.freeze(new Color(60, 200, 40, 255)),
} as const);
