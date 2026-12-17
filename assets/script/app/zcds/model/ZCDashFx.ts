import { ZCCombatAudioCue, type ZCSnapshot, type ZCUnitState } from './ZCGameTypes';
import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';
import { ZCCombatEventType } from './ZCCombatCatalog';
import { zcWarriorQiTotalSeconds } from './ZCWarriorQiFx';

export const ZC_CHARGE_SHIELD_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.chargeShield;

export const ZC_LEGACY_DASH_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.legacyDash;

export const ZC_DASH_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.warriorQi;

export const ZC_DASH_EFFECT_SECONDS = ZC_EFFECT_TUNING.dashSeconds;

export const ZC_DASH_EFFECT_TOTAL_SECONDS = zcWarriorQiTotalSeconds(ZC_DASH_EFFECT_SECONDS);

export const ZC_DASH_EFFECT_LIFT_PX = 40;

export const ZC_DASH_GUARD_PREFAB_PATH = ZC_EFFECT_PATHS.dashGuard;

export const ZC_DASH_GUARD_SECONDS = ZC_EFFECT_TUNING.dashGuardSeconds;

export function pushDashGuardVisualEvent(
    state: ZCSnapshot, unit: ZCUnitState, x: number, y: number, now: number,
    skillId = 0, skillName = '',
): void {
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Melee,
        owner: unit.owner,
        sourceUnitId: unit.id,
        targetUnitId: null,
        skillId,
        skillName,
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_DASH_GUARD_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        radius: 0,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: ZC_DASH_GUARD_SECONDS,

        followSourceUnit: true,
    });
}

export function zcIsChargeBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey === ZC_CHARGE_SHIELD_BEHAVIOR_KEY
        || behaviorKey === ZC_LEGACY_DASH_BEHAVIOR_KEY;
}

export function zcChargeEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsChargeBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function dashGuardStatusId(reducePct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.dashGuard}:${reducePct.toFixed(4)}:${seconds.toFixed(2)}__`;
}

export function dashVulnerableStatusId(pct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.dashVulnerable}:${pct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
