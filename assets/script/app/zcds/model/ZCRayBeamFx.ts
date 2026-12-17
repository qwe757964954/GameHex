import {
    ZC_EFFECT_BEHAVIOR_KEYS,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

const ZC_RAY_BEAM_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.rayBeam;

export const ZC_RAY_BEAM_REFERENCE_HALF_LENGTH = ZC_EFFECT_SCALE.rayBeamReferenceHalfLength;

export function zcRayBeamEffectScale(halfLength: number): number {
    if (!Number.isFinite(halfLength) || halfLength <= 0) return 1;
    const scale = halfLength / ZC_RAY_BEAM_REFERENCE_HALF_LENGTH;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}
export function rayBeamVulnerabilityStatusId(vulnPct: number, seconds: number): string {
    return `__rayvuln:${vulnPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
