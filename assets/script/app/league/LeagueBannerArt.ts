import type { SpriteFrame } from 'cc';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { LEAGUE_CREATE_ART, LEAGUE_MAIN_ART, leagueBannerArt, leagueCreateFlagArt } from './LeagueArt';

const LEAGUE_BANNER_NAMES: readonly string[] = Array.from(
    { length: LEAGUE_MAIN_ART.bannerColorCount },
    (_, index) => leagueBannerArt(index),
);

const LEAGUE_CREATE_FLAG_NAMES: readonly string[] = Array.from(
    { length: LEAGUE_CREATE_ART.flagCount },
    (_, index) => leagueCreateFlagArt(index),
);

let inFlightBannerFrames: Promise<(SpriteFrame | null)[]> | null = null;

let inFlightCreateFlagFrames: Promise<(SpriteFrame | null)[]> | null = null;

export function loadLeagueBannerFrames(): Promise<(SpriteFrame | null)[]> {
    if (!inFlightBannerFrames) {
        const pending = Promise.all(LEAGUE_BANNER_NAMES.map((name) => loadArt(name, LEAGUE_ART_ROOT)));
        inFlightBannerFrames = pending;
        const clear = (): void => {
            if (inFlightBannerFrames === pending) inFlightBannerFrames = null;
        };
        void pending.then(clear, clear);
    }
    return inFlightBannerFrames;
}

/** 创建联盟的 8 面旗帜（星耀蓝 / 冰晶青 / 紫莲幽 / 烈焰红 / 翡翠叶 / 圣盾金 / 雷霆紫 / 玄铁黑）。 */
export function loadLeagueCreateFlagFrames(): Promise<(SpriteFrame | null)[]> {
    if (!inFlightCreateFlagFrames) {
        const pending = Promise.all(LEAGUE_CREATE_FLAG_NAMES.map((name) => loadArt(name, LEAGUE_ART_ROOT)));
        inFlightCreateFlagFrames = pending;
        const clear = (): void => {
            if (inFlightCreateFlagFrames === pending) inFlightCreateFlagFrames = null;
        };
        void pending.then(clear, clear);
    }
    return inFlightCreateFlagFrames;
}