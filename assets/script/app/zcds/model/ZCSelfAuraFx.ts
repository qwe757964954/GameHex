import {
    zcSelfAuraEffectPath,
    zcSelfAuraLandingPath as catalogSelfAuraLandingPath,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

export { zcSelfAuraEffectPath };

export const ZC_SELF_AURA_LANDING_ANGLE_DEGREES = ZC_EFFECT_SCALE.selfAuraLandingAngleDegrees;
export const ZC_SELF_AURA_LANDING_SECONDS = ZC_EFFECT_SCALE.selfAuraLandingSeconds;

export function zcSelfAuraLandingPath(
    behaviorKey: string | null | undefined,
    unitId?: string | null,
): string | null {
    return catalogSelfAuraLandingPath(behaviorKey, unitId);
}
