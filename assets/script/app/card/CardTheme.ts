/** 卡牌界面与升级表现静态配色真源（预冻结 cc.Color 实例）。 */

import { Color } from 'cc';

export const CARD_THEME_COLORS = Object.freeze({
    normal: Object.freeze(new Color(255, 255, 255, 255)),
    bondTierReached: Object.freeze(new Color(63, 155, 90, 255)),
    bondTierNext: Object.freeze(new Color(226, 122, 31, 255)),
    bondTierLocked: Object.freeze(new Color(133, 119, 110, 255)),
    bondLockedArt: Object.freeze(new Color(205, 201, 193, 255)),
    hexSlotDimTint: Object.freeze(new Color(86, 78, 68, 255)),
    upgradedHeroGlow: Object.freeze(new Color(236, 255, 206, 255)),
    upgradedHeroHalo: Object.freeze(new Color(168, 240, 110, 255)),
    upgradedBarGlow: Object.freeze(new Color(150, 236, 96, 255)),
} as const);
