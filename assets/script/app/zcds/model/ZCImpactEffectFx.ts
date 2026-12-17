import { ZC_IMPACT_ANCHOR_RATIO } from './ZCEffectTuning';

export const ZC_IMPACT_ANCHOR_TARGET = ZC_IMPACT_ANCHOR_RATIO.target;

export const ZC_IMPACT_ANCHOR_MIDPOINT = ZC_IMPACT_ANCHOR_RATIO.midpoint;

export interface ZCImpactEffectAnchor {
    x: number;
    y: number;
}

export function zcImpactEffectAnchor(
    ratio: number | undefined,
    fromX: number, fromY: number, toX: number, toY: number,
): ZCImpactEffectAnchor {
    if (!ratio || ratio <= 0) return { x: toX, y: toY };
    if (ratio >= 1) return { x: fromX, y: fromY };
    return { x: toX + (fromX - toX) * ratio, y: toY + (fromY - toY) * ratio };
}
