/** 商城静态 UI 配色真源（预冻结 cc.Color 实例）。 */

import { Color } from 'cc';

export const STORE_THEME_COLORS = Object.freeze({
    tabSelectedLabel: Object.freeze(new Color(58, 31, 13, 255)),
    tabIdleLabel: Object.freeze(new Color(236, 239, 246, 255)),
} as const);
