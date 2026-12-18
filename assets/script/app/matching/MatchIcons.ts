import type { AssetService } from '../../core/asset/AssetService';
import type { ResourceScope } from '../../core/asset/ResourceScope';
import type { MatchProfileLookup } from '../battle/BattleStartModel';
import { createIconLoader, type IIconLoader } from '../common/SpriteFrameCache';
import { buildMatchingArtPlan, preloadArtPlan } from './MatchingResourcePlan';

export class MatchIcons {
    readonly load: IIconLoader;

    constructor(assets: AssetService, scope: ResourceScope) {
        this.load = createIconLoader(assets, scope);
    }

    preload(lookup: MatchProfileLookup, avatarId: string): Promise<void> {
        return preloadArtPlan(this.load, buildMatchingArtPlan(lookup, avatarId));
    }
}
