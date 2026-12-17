import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export interface IZCZoneExpireFxSpec {

    readonly prefabPath: string;

    readonly fxSeconds: number;

    readonly effectScale: number;
}

const BURST_IMPACT_SCREEN_HEIGHT = 126 * 2;

const DEER_GUARD_SCREEN_HEIGHT = 100;

const ZC_ZONE_EXPIRE_FX_BY_UNIT: Readonly<Record<string, IZCZoneExpireFxSpec>> = Object.freeze({
    '68034': {

        prefabPath: ZC_EFFECT_PATHS.burstImpact,

        fxSeconds: ZC_EFFECT_TUNING.impactEffectSeconds,

        effectScale: DEER_GUARD_SCREEN_HEIGHT / BURST_IMPACT_SCREEN_HEIGHT,
    },
});

export function zcZoneExpireFxOf(unitId: string): IZCZoneExpireFxSpec | null {
    return ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId] ?? null;
}

export function zcZoneExpirePathsForUnit(unitId: string): readonly string[] {
    const spec = ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId];
    return spec ? [spec.prefabPath] : [];
}
