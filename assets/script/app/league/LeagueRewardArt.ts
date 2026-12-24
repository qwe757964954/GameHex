import type { SpriteFrame } from 'cc';
import { loadArt } from '../card/CardLineupIcons';
import { leagueRewardIconRef, type ILeagueGoodsInfo } from './LeagueArt';
import {
    qualityFrameLevel,
    qualityFrameNameOfLevel,
    QUALITY_FRAME_LEVELS,
    QUALITY_FRAME_ROOT,
} from '../common/QualityFrameArt';

export interface ILeagueRewardArt {
    iconFrameOf(resId: number): SpriteFrame | null;
    qualityFrameOf(resId: number): SpriteFrame | null;
    framesOf(resId: number): { frame: SpriteFrame | null; icon: SpriteFrame | null };
}

export async function loadLeagueRewardArt(
    resIds: Iterable<number>,
    items: ReadonlyMap<number, ILeagueGoodsInfo>,
    resources: ReadonlyMap<number, ILeagueGoodsInfo>,
): Promise<ILeagueRewardArt> {
    const qualities = new Map<number, SpriteFrame | null>();
    await Promise.all(Array.from({ length: QUALITY_FRAME_LEVELS }, async (_, index) => {
        const level = index + 1;
        const frame = await loadArt(qualityFrameNameOfLevel(level), QUALITY_FRAME_ROOT);
        qualities.set(level, frame);
    }));

    const icons = new Map<number, SpriteFrame | null>();
    const wanted = new Map<number, { root: string; name: string }>();
    for (const resId of resIds) {
        if (!Number.isFinite(resId) || resId <= 0 || wanted.has(resId)) continue;
        const ref = leagueRewardIconRef(resId, items, resources);
        if (ref) wanted.set(resId, ref);
    }
    await Promise.all(Array.from(wanted.entries()).map(async ([resId, ref]) => {
        const frame = await loadArt(ref.name, ref.root);
        icons.set(resId, frame);
    }));

    const qualityLevels = new Map<number, number>();
    for (const resId of wanted.keys()) {
        const info = items.get(resId) ?? resources.get(resId) ?? null;
        qualityLevels.set(resId, info ? info.quality : 0);
    }

    const qualityFrameOf = (resId: number): SpriteFrame | null => {
        const level = qualityLevelOf(resId, qualityLevels);
        return qualities.get(level) ?? null;
    };

    return {
        iconFrameOf: (resId) => icons.get(resId) ?? null,
        qualityFrameOf,
        framesOf: (resId) => ({ frame: qualityFrameOf(resId), icon: icons.get(resId) ?? null }),
    };
}

function qualityLevelOf(resId: number, levels: ReadonlyMap<number, number>): number {
    const quality = levels.get(resId);
    if (quality === undefined) return 1;
    return qualityFrameLevel(quality);
}
