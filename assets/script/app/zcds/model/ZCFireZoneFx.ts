import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_FIRE_ZONE_TINT,
    zcEffectPathsForBehavior,
} from './ZCEffectCatalog';

const ZC_FIRE_ZONE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.fireZone;

export { ZC_FIRE_ZONE_TINT };

export function zcFireZoneEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_FIRE_ZONE_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}
