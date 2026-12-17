import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

export const ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.lanceArrow;

export const ZC_LANCE_EFFECT_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({

    '68007': ZC_EFFECT_PATHS.cardBulletMouth,

    '68009': ZC_EFFECT_PATHS.cardBulletPeach,

    '68018': ZC_EFFECT_PATHS.cardBulletCurse,

    '68027': ZC_EFFECT_PATHS.cardBulletDurian,

    '68033': ZC_EFFECT_PATHS.cardBulletRugby,
});

export function zcLanceEffectPrefabPath(unitId: string | null | undefined): string {
    if (!unitId) return ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH;
    return ZC_LANCE_EFFECT_PREFAB_BY_UNIT[unitId] ?? ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH;
}

export function zcLanceEffectPrefabPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (!unitId) return [];
    const path = ZC_LANCE_EFFECT_PREFAB_BY_UNIT[unitId];
    return path ? [path] : [];
}
