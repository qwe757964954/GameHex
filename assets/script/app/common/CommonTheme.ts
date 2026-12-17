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
    /** 章节场景图原色 / 未开放章节压暗色（效果图里锁定章节的插画整体发灰）。 */
    chapterSceneNormal: Object.freeze(new Color(255, 255, 255, 255)),
    chapterSceneLocked: Object.freeze(new Color(150, 150, 162, 255)),
    chapterHighlight: Object.freeze(new Color(255, 222, 94, 255)),
    /** 未开放章节的标题黑底条压暗色。 */
    chapterStripLocked: Object.freeze(new Color(188, 188, 198, 255)),
    heroBadgeBg: Object.freeze(new Color(62, 64, 72, 255)),
    heroBadgeFill: Object.freeze(new Color(60, 200, 40, 255)),
} as const);
