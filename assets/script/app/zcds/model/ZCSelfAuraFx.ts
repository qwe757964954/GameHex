/**
 * 自身光环（self_aura）表现导出入口。
 * 路径与单位覆盖表统一由 ZCEffectCatalog 维护，本文件提供兼容查询出口。
 */

import {
    zcSelfAuraEffectPath,
    zcSelfAuraLandingPath as catalogSelfAuraLandingPath,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

/**
 * 根据行为键和可选单位编号查询自身光环特效路径，未命中返回 null；转发至目录层单一真源（包含火焰光环、雷电冲击与喷射火焰的单位覆盖）。
 */
export { zcSelfAuraEffectPath };

export const ZC_SELF_AURA_LANDING_ANGLE_DEGREES = ZC_EFFECT_SCALE.selfAuraLandingAngleDegrees;
export const ZC_SELF_AURA_LANDING_SECONDS = ZC_EFFECT_SCALE.selfAuraLandingSeconds;

export function zcSelfAuraLandingPath(
    behaviorKey: string | null | undefined,
    unitId?: string | null,
): string | null {
    return catalogSelfAuraLandingPath(behaviorKey, unitId);
}
