import {
    ARTIFACT_ART_ROOT, CARD_ROLE_ICON_BY_CLASS, HEAD_ART_ROOT, ICON_ART_ROOT,
    MATCH_ART_ROOT, MATCH_CARD_FRAME_ART, MATCH_SEARCH_BARS, MATCH_SLOT_BARS, MATCH_SLOT_PILLS,
} from '../ArtPaths';
import type { MatchProfileLookup } from '../battle/BattleStartModel';
import type { IIconLoader } from '../common/SpriteFrameCache';
import { LOCAL_PLAYER } from './MatchTypes';

export interface IArtDescriptor {
    readonly root: string;
    readonly name: string;
}

export const DEFAULT_MATCH_AVATAR = LOCAL_PLAYER.avatarIcon;

export function buildMatchingArtPlan(
    lookup: MatchProfileLookup,
    avatarId: string,
): readonly IArtDescriptor[] {
    const plan: IArtDescriptor[] = [];

    const avatarName = lookup?.headArt?.artName ? lookup.headArt.artName(avatarId) : '';
    if (avatarName) {
        plan.push({ root: HEAD_ART_ROOT, name: avatarName });
    }

    const matchingArt = [DEFAULT_MATCH_AVATAR, 'icon_fdj', 'search_avatar']
        .concat(MATCH_SLOT_BARS, MATCH_SEARCH_BARS, MATCH_SLOT_PILLS, Object.values(MATCH_CARD_FRAME_ART));
    for (const name of matchingArt) {
        if (name) plan.push({ root: MATCH_ART_ROOT, name });
    }

    for (const name of Object.values(CARD_ROLE_ICON_BY_CLASS)) {
        if (name) plan.push({ root: ICON_ART_ROOT, name });
    }

    if (lookup?.allArtifactIcons) {
        for (const name of lookup.allArtifactIcons()) {
            if (name) plan.push({ root: ARTIFACT_ART_ROOT, name });
        }
    }

    return plan;
}

export async function preloadArtPlan(
    loadIcon: IIconLoader,
    plan: readonly IArtDescriptor[],
): Promise<void> {
    await Promise.all(plan.map(art => loadIcon(art.name, art.root)));
}
