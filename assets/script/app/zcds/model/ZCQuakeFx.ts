import { ZCCombatAudioCue, type ZCSnapshot } from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import { ZCCombatEventType } from './ZCCombatCatalog';
import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export const ZC_QUAKE_STRIKE_PREFAB_PATH = ZC_EFFECT_PATHS.quakeStrike;

export const ZC_QUAKE_STRIKE_SECONDS = ZC_EFFECT_TUNING.quakeStrikeSeconds;

export type ZCEmpoweredFxOverride = string | null;

export const ZC_EMPOWERED_FX_OVERRIDES: Readonly<Record<number, ZCEmpoweredFxOverride>> = Object.freeze({

    36241: ZC_QUAKE_STRIKE_PREFAB_PATH,

    30844: null,

    30854: ZC_EFFECT_PATHS.deerGuard,
});

export function zcEmpoweredFxOverrideOf(skillId: number | null | undefined): ZCEmpoweredFxOverride | undefined {
    if (skillId == null) return undefined;
    return ZC_EMPOWERED_FX_OVERRIDES[skillId];
}

export function pushQuakeStrikeVisualEvent(
    state: ZCSnapshot,
    x: number,
    y: number,
    now: number,
    options: { readonly owner: ZCOwner; readonly sourceUnitId: number; readonly skillId?: number; readonly skillName?: string },
): void {
    state.combatEvents.push({
        id: state.nextCombatEventId++,
        type: ZCCombatEventType.Melee,
        owner: options.owner,
        sourceUnitId: options.sourceUnitId,
        targetUnitId: null,
        skillId: options.skillId ?? 0,
        skillName: options.skillName ?? '',
        effectKey: null,
        projectileKey: null,
        effectPrefabPath: ZC_QUAKE_STRIKE_PREFAB_PATH,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        radius: 0,
        damage: 0,
        empowered: false,
        audioCue: ZCCombatAudioCue.Mute,
        startedAt: now,
        durationSeconds: ZC_QUAKE_STRIKE_SECONDS,
    });
}
