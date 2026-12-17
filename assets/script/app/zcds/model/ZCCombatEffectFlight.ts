import { type ZCUnitId, ZCCombatEventType } from './ZCCombatCatalog';
import type { IZCEffectFlight, IZCEffectMissileSpec } from './ZCEffectCatalog';
import {
    zcEffectFacingOffsetOf,
    zcEffectFadeSecondsOf,
    zcEffectFlightOf,
    zcEffectMissileOf,
    zcEffectMissilePaths,
} from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export type IZCCombatEffectFlight = IZCEffectFlight;

export type IZCMissileFxSpec = IZCEffectMissileSpec;

export function zcCombatEffectFlightOf(
    effectPrefabPath: string | null | undefined,
): IZCCombatEffectFlight | null {
    return zcEffectFlightOf(effectPrefabPath);
}

export function zcCombatEffectFacingOffsetOf(
    effectPrefabPath: string | null | undefined,
): number | null {
    return zcEffectFacingOffsetOf(effectPrefabPath);
}

export function zcCombatEffectHeadingDegrees(
    viewDeltaX: number,
    viewDeltaY: number,
    effectPrefabPath: string | null | undefined,
): number | null {
    const offset = zcCombatEffectFacingOffsetOf(effectPrefabPath);
    if (offset === null) return null;
    if (!Number.isFinite(viewDeltaX) || !Number.isFinite(viewDeltaY)) return null;
    if (Math.abs(viewDeltaX) < 1e-6 && Math.abs(viewDeltaY) < 1e-6) return null;
    return Math.atan2(viewDeltaY, viewDeltaX) * 180 / Math.PI + offset;
}

export function zcCombatEffectFacingDegrees(
    flightAngleDegrees: number,
    flight: IZCCombatEffectFlight | null | undefined,
): number {
    const base = Number.isFinite(flightAngleDegrees) ? flightAngleDegrees : 0;
    return base + (flight?.facingOffsetDegrees ?? 0);
}

export function zcCombatEffectTravelSeconds(
    mode: ZCCombatEventType,
    distance: number,
    projectileSpeed: number | undefined,
    effectPrefabPath: string | null | undefined,
): number {
    const flight = zcCombatEffectFlightOf(effectPrefabPath);
    if (mode === ZCCombatEventType.Melee && flight) {
        const raw = (Number.isFinite(distance) && distance > 0 ? distance : 0) / flight.speed;
        if (!Number.isFinite(raw)) return flight.minSeconds;
        return Math.min(flight.maxSeconds, Math.max(flight.minSeconds, raw));
    }

    return mode === ZCCombatEventType.Projectile
        ? Math.max(1e-6, (Number.isFinite(distance) ? distance : 0)
            / (projectileSpeed || ZC_EFFECT_TUNING.defaultProjectileSpeed))
        : ZC_EFFECT_TUNING.defaultAttackTravelSeconds;
}

export function zcCombatEffectFadeSecondsOf(effectPrefabPath: string | null | undefined): number {
    return zcEffectFadeSecondsOf(effectPrefabPath);
}

export function zcMissileFxOf(unitId: ZCUnitId): IZCMissileFxSpec | null {
    return zcEffectMissileOf(unitId);
}

export function zcMissileFxPaths(): readonly string[] {
    return zcEffectMissilePaths();
}
