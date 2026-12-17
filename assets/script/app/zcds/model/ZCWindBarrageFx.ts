import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export const ZC_WIND_BOLT_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.windBolt;

export const ZC_BARRAGE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.missileBarrage;

export const ZC_WIND_BOLT_PREFAB_PATH = ZC_EFFECT_PATHS.clownDart;

export const ZC_WIND_HURRICANE_PREFAB_PATH = ZC_EFFECT_PATHS.windHurricane;

export const ZC_BARRAGE_SCATTER_RADIUS = ZC_EFFECT_TUNING.barrageScatterRadius;

export const ZC_BARRAGE_MISSILE_PREFAB_PATH = ZC_EFFECT_PATHS.missileBody;

export const ZC_BARRAGE_IMPACT_PREFAB_PATH = ZC_EFFECT_PATHS.missileImpact;

export const ZC_BARRAGE_FLIGHT_SPEED = ZC_EFFECT_TUNING.barrageFlightSpeed;

export const ZC_BARRAGE_DEFAULT_INTERVAL = ZC_EFFECT_TUNING.barrageDefaultInterval;

const ZC_BARRAGE_MIN_FLIGHT_SECONDS = ZC_EFFECT_TUNING.barrageMinFlightSeconds;

const ZC_BARRAGE_IMPACT_REFERENCE_RADIUS = ZC_EFFECT_TUNING.barrageImpactReferenceRadius;

const ZC_BARRAGE_IMPACT_SCALE_RATIO = 0.5;

const WIND_BARRAGE_BEHAVIOR_KEYS: ReadonlySet<string> = new Set([
    ZC_WIND_BOLT_BEHAVIOR_KEY, ZC_BARRAGE_BEHAVIOR_KEY,
]);

export function zcIsWindBoltBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey === ZC_WIND_BOLT_BEHAVIOR_KEY;
}

export function zcIsMissileBarrageBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey === ZC_BARRAGE_BEHAVIOR_KEY;
}

export function zcWindBoltEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsWindBoltBehavior(behaviorKey)
        ? [ZC_WIND_BOLT_PREFAB_PATH, ZC_WIND_HURRICANE_PREFAB_PATH]
        : [];
}

export function zcMissileBarrageEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsMissileBarrageBehavior(behaviorKey)
        ? [ZC_BARRAGE_MISSILE_PREFAB_PATH, ZC_BARRAGE_IMPACT_PREFAB_PATH]
        : [];
}

export function zcBarrageImpactScale(logicRadius: number): number {
    if (!Number.isFinite(logicRadius) || logicRadius <= 0) return 1;
    const scale = (logicRadius / ZC_BARRAGE_IMPACT_REFERENCE_RADIUS) * ZC_BARRAGE_IMPACT_SCALE_RATIO;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

export function zcBarrageFlightSeconds(worldDistance: number, speedTable: number, distanceScale: number): number {
    const speedWorld = Math.max(1e-6, speedTable * Math.max(1e-6, distanceScale));
    const seconds = Math.max(0, worldDistance) / speedWorld;
    return Math.max(ZC_BARRAGE_MIN_FLIGHT_SECONDS, seconds);
}
