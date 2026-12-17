import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';

const ZC_BOLT_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.bolt;

const ZC_BOLT_EFFECT_SECONDS = ZC_EFFECT_TUNING.boltSeconds;

const ZC_BOLT_STRIKE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.boltStrike;

const ZC_BOLT_NUMB_STATUS_ID = ZC_EFFECT_STATUS_PREFIX.boltNumb;

export function zcBoltStrikeEffectPath(behaviorKey: string | null | undefined): string | null {
    return behaviorKey === ZC_BOLT_STRIKE_BEHAVIOR_KEY ? ZC_BOLT_EFFECT_PREFAB_PATH : null;
}
