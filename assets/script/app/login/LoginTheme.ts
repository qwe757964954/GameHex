/** 登录与选服界面静态配色真源（预冻结 cc.Color 实例）。 */

import { Color } from 'cc';

export const LOGIN_THEME_COLORS = Object.freeze({
    statusText: Object.freeze(new Color(242, 228, 204, 255)),
    serverNormal: Object.freeze(new Color(132, 220, 67, 255)),
    serverMaintenance: Object.freeze(new Color(145, 145, 145, 255)),
    serverFull: Object.freeze(new Color(242, 90, 80, 255)),
    serverNew: Object.freeze(new Color(248, 205, 78, 255)),
} as const);
