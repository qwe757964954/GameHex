import { easing } from 'cc';

import { zcEffectNodeScaleOf, zcEffectSpinOf, zcEffectWobbleOf } from '../model/ZCEffectCatalog';
import { zcBulletWobbleScaleXY, type IZCBulletWobble } from '../model/ZCBulletWobble';
import { zcBulletSpinDegrees, type IZCBulletSpin } from '../model/ZCBulletSpin';

export const ZC_HIT_FX_FALLBACK_SCALE = 1;

export function zcHitFxScale(targetScale: number | null | undefined): number {
    if (typeof targetScale !== 'number' || !Number.isFinite(targetScale) || targetScale <= 0) {
        return ZC_HIT_FX_FALLBACK_SCALE;
    }
    return targetScale;
}

export function zcHitFxNodeScale(
    bakedScale: number,
    targetScale: number | null | undefined,
): number {
    const base = Number.isFinite(bakedScale) && bakedScale > 0 ? bakedScale : 1;
    return base * zcHitFxScale(targetScale);
}

export function zcCombatEffectNodeScaleOf(
    effectPrefabPath: string | null | undefined,
): number {
    return zcEffectNodeScaleOf(effectPrefabPath);
}

export function zcCombatEffectWobbleOf(
    effectPrefabPath: string | null | undefined,
): IZCBulletWobble | null {
    return zcEffectWobbleOf(effectPrefabPath);
}

export function zcCombatEffectWobbleScaleOf(
    wobble: IZCBulletWobble | null | undefined,
    elapsedSeconds: number,
): readonly [number, number] {
    return zcBulletWobbleScaleXY(wobble, elapsedSeconds);
}

export function zcCombatEffectSpinOf(
    effectPrefabPath: string | null | undefined,
): IZCBulletSpin | null {
    return zcEffectSpinOf(effectPrefabPath);
}

export function zcCombatEffectSpinDegreesOf(
    spin: IZCBulletSpin | null | undefined,
    elapsedSeconds: number,
): number {
    return zcBulletSpinDegrees(spin, elapsedSeconds);
}

export function zcCombatEffectGrowFactor(
    growSeconds: number | null | undefined,
    ageSeconds: number,
    growFrom?: number | null,
): number {
    if (typeof growSeconds !== 'number' || !Number.isFinite(growSeconds) || growSeconds <= 0) return 1;
    if (!Number.isFinite(ageSeconds)) return 1;
    const from = typeof growFrom === 'number' && Number.isFinite(growFrom)
        ? Math.max(0, Math.min(1, growFrom))
        : 0;
    const t = Math.max(0, Math.min(1, ageSeconds / growSeconds));
    return from + (1 - from) * easing.quadOut(t);
}
