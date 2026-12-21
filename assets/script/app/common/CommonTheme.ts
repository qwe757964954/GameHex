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
    chapterSceneNormal: Object.freeze(new Color(255, 255, 255, 255)),
    chapterSceneLocked: Object.freeze(new Color(150, 150, 162, 255)),
    chapterHighlight: Object.freeze(new Color(255, 222, 94, 255)),
    chapterStripLocked: Object.freeze(new Color(188, 188, 198, 255)),
    heroBadgeBg: Object.freeze(new Color(62, 64, 72, 255)),
    heroBadgeFill: Object.freeze(new Color(60, 200, 40, 255)),
} as const);

export function createCommonScratchColor(r = 255, g = 255, b = 255, a = 255): Color {
    return new Color(r, g, b, a);
}
