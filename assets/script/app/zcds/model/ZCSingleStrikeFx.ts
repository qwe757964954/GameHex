import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';

const ZC_SINGLE_STRIKE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.singleStrike;

export const ZC_SINGLE_STRIKE_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.singleStrike;

export const ZC_SINGLE_STRIKE_EFFECT_SECONDS = ZC_EFFECT_TUNING.singleStrikeSeconds;

export function zcIsSingleStrikeBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && behaviorKey === ZC_SINGLE_STRIKE_BEHAVIOR_KEY;
}

export function zcSingleStrikeEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsSingleStrikeBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function singleStrikeStunStatusId(seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.singleStrikeStun}:${seconds.toFixed(2)}__`;
}

export function singleStrikeHasteStatusId(pct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.singleStrikeHaste}:${pct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
