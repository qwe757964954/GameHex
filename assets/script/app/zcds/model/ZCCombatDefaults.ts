import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../core/hex/HexGridLayout';
import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export const ZC_COMBAT_DEFAULTS = {

    projectileSpeed: ZC_EFFECT_TUNING.defaultProjectileSpeed,

    defaultAttackTravelSeconds: ZC_EFFECT_TUNING.defaultAttackTravelSeconds,

    lance: {
        damageRate: 0.7,
        pierceFalloff: 0.35,
        pierceCount: 3,
        speed: 700,
        effectPrefabPath: ZC_EFFECT_PATHS.lanceArrow,
    },

    skillOverrides: {
        30845: { penetrateRangeHex: 18, suppressBulletSplit: true },
    } as Readonly<Record<number, {
        readonly penetrateRangeHex?: number;

        readonly suppressBulletSplit?: boolean;
    }>>,
} as const;

export function zcSkillDefaultPenetrateRange(skillId: number): number | undefined {
    const hexes = ZC_COMBAT_DEFAULTS.skillOverrides[skillId]?.penetrateRangeHex;
    return hexes !== undefined ? hexes * HEX_GRID_LOGICAL_ROW_STEP : undefined;
}

export function zcSkillSuppressesBulletSplit(skillId: number): boolean {
    return ZC_COMBAT_DEFAULTS.skillOverrides[skillId]?.suppressBulletSplit === true;
}

export function computeSpawnSelectionWeight(fixedCount: number, selectCount: number): number {
    if (!(fixedCount > 0) || !(selectCount > 0)) return 1;
    return Math.max(1, fixedCount / selectCount);
}
