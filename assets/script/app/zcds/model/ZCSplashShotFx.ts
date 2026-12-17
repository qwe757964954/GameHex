import { ZC_EFFECT_BEHAVIOR_KEYS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';

const ZC_SPLASH_SHOT_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.splashShot;

const ZC_SPORE_BURST_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.sporeBurst;

const SPLASH_SHOT_BEHAVIOR_KEYS: ReadonlySet<string> = new Set([
    ZC_SPLASH_SHOT_BEHAVIOR_KEY, ZC_SPORE_BURST_BEHAVIOR_KEY,
]);

export function zcIsSplashShotBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && SPLASH_SHOT_BEHAVIOR_KEYS.has(behaviorKey);
}

export function zcSplashShotEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsSplashShotBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function splashShotSlowStatusId(slowPct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.splashSlow}:${slowPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
