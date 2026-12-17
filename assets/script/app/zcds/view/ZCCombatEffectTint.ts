import { type ZCEffectTint, zcEffectTintOf } from '../model/ZCEffectCatalog';

export type ZCCombatEffectTint = ZCEffectTint;

export function zcCombatEffectTintOf(
    effectPrefabPath: string | null | undefined,
): ZCCombatEffectTint | null {
    return zcEffectTintOf(effectPrefabPath);
}

export function zcBlendCombatEffectTint(
    base: readonly [number, number, number],
    tint: ZCCombatEffectTint,
): [number, number, number] {
    const mix = (value: number, factor: number): number => {
        const scaled = Math.round((value * factor) / 255);
        return scaled < 0 ? 0 : (scaled > 255 ? 255 : scaled);
    };
    return [mix(base[0], tint[0]), mix(base[1], tint[1]), mix(base[2], tint[2])];
}
