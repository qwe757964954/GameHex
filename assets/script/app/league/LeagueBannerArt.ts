import type { SpriteFrame } from 'cc';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { LEAGUE_MAIN_ART, leagueBannerArt } from './LeagueArt';

const LEAGUE_BANNER_NAMES: readonly string[] = Array.from(
    { length: LEAGUE_MAIN_ART.bannerColorCount },
    (_, index) => leagueBannerArt(index),
);

let inFlightBannerFrames: Promise<(SpriteFrame | null)[]> | null = null;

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
