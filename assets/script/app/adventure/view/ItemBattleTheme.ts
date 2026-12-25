import { Color } from 'cc';

/** 材料副本弹窗运行时配色令牌（冻结实例，禁止渲染热路径 `new Color(...)`）。 */
export const ITEM_BATTLE_THEME = Object.freeze({
    tipNormal: Object.freeze(new Color(47, 112, 50, 255)),
    tipError: Object.freeze(new Color(184, 50, 39, 255)),
    tipLoading: Object.freeze(new Color(106, 75, 51, 255)),
});
