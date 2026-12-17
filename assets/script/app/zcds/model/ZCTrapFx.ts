import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export const ZC_TRAP_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.trapPlace;

export const ZC_TRAP_IDLE_PREFAB_PATH = ZC_EFFECT_PATHS.trapIdle;

export const ZC_TRAP_SPAWN_PREFAB_PATH = ZC_EFFECT_PATHS.trapSpawn;

export const ZC_TRAP_EXPIRE_PREFAB_PATH = ZC_EFFECT_PATHS.trapExpire;

export const ZC_TRAP_SPAWN_SECONDS = ZC_EFFECT_TUNING.trapSpawnSeconds;

export const ZC_TRAP_EXPIRE_SECONDS = ZC_EFFECT_TUNING.trapExpireSeconds;

export function zcTrapEffectPath(behaviorKey: string | null | undefined): string | null {
    return behaviorKey === ZC_TRAP_BEHAVIOR_KEY ? ZC_TRAP_IDLE_PREFAB_PATH : null;
}

export const ZC_TRAP_EXPIRE_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
    '68017': ZC_EFFECT_PATHS.burstImpact,
});

export function zcTrapExpirePath(unitId: string): string {
    return ZC_TRAP_EXPIRE_PREFAB_BY_UNIT[unitId] ?? ZC_TRAP_EXPIRE_PREFAB_PATH;
}

const ZC_TRAP_FLIGHT_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
    '68017': ZC_EFFECT_PATHS.cardBulletDujuan,
});

export function zcTrapFlightPath(unitId: string): string {
    return ZC_TRAP_FLIGHT_PREFAB_BY_UNIT[unitId] ?? ZC_TRAP_SPAWN_PREFAB_PATH;
}

export function zcTrapFlightPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (!unitId) return [];
    const path = ZC_TRAP_FLIGHT_PREFAB_BY_UNIT[unitId];
    return path ? [path] : [];
}
