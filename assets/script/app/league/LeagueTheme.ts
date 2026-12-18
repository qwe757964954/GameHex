import { Color } from 'cc';
import { LEAGUE_STORE_ART, LEAGUE_TINT } from './LeagueArt';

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
