/** 联盟 UI 主题配色真源：预冻结的 cc.Color 实例，供各列表行与弹窗直接赋值。 */

import { Color } from 'cc';
import { LEAGUE_STORE_ART, LEAGUE_TINT } from './LeagueArt';

/** 联盟通用染色与静态绘制色板。 */
export const LEAGUE_THEME_COLORS = Object.freeze({
    normal: Object.freeze(new Color(...LEAGUE_TINT.NORMAL)),
    gray: Object.freeze(new Color(...LEAGUE_TINT.GRAY)),
    bargainStrike: Object.freeze(new Color(
        LEAGUE_STORE_ART.bargainStrikeColor[0],
        LEAGUE_STORE_ART.bargainStrikeColor[1],
        LEAGUE_STORE_ART.bargainStrikeColor[2],
        255,
    )),
} as const);
