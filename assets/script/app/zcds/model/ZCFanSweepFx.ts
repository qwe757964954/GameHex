import { ZC_EFFECT_BEHAVIOR_KEYS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING, ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';

const ZC_FAN_SWEEP_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.fanSlow;

export const ZC_FAN_SWEEP_SECONDS = ZC_EFFECT_TUNING.fanSweepSeconds;

export function zcIsFanSweepBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && behaviorKey === ZC_FAN_SWEEP_BEHAVIOR_KEY;
}

export function zcFanSweepEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsFanSweepBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function fanSweepSlowStatusId(slowPct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.fanSlow}:${slowPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
