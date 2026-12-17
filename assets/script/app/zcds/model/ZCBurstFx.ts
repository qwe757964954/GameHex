import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_EFFECT_PATHS,
    zcEffectPathsForBehavior,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE, ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';

const ZC_BURST_IMPACT_PREFAB_PATH = ZC_EFFECT_PATHS.burstImpact;

const ZC_BURST_AURA_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.burstAura;

const ZC_BURST_KNOCKBACK_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.burstKnockback;

const BURST_BEHAVIOR_KEYS: ReadonlySet<string> = new Set([
    ZC_BURST_AURA_BEHAVIOR_KEY, ZC_BURST_KNOCKBACK_BEHAVIOR_KEY,
]);

export function zcIsBurstBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && BURST_BEHAVIOR_KEYS.has(behaviorKey);
}

export function zcBurstEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsBurstBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function burstGuardStatusId(reducePct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.burstGuard}:${reducePct.toFixed(4)}:${seconds.toFixed(2)}__`;
}

const ZC_BURST_IMPACT_PREFAB_SCREEN_WIDTH = ZC_EFFECT_SCALE.burstPrefabScreenWidth;

const ZC_BURST_SCREEN_PER_LOGIC = ZC_EFFECT_SCALE.screenPxPerLogic;

export function zcBurstEffectScale(logicRadius: number): number {
    if (!Number.isFinite(logicRadius) || logicRadius <= 0) return 1;
    const screenDiameter = logicRadius * 2 * ZC_BURST_SCREEN_PER_LOGIC;
    const scale = screenDiameter / ZC_BURST_IMPACT_PREFAB_SCREEN_WIDTH;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}
