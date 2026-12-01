/**
 * 自身光环（self_aura）表现导出入口。
 * 路径与单位覆盖表统一由 ZCEffectCatalog 维护，本文件提供兼容查询出口。
 */

import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_EFFECT_PATHS,
    zcSelfAuraEffectPath,
    zcSelfAuraLandingPath as catalogSelfAuraLandingPath,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

/**
 * 行为键 `self_aura` 的常量出口（第 51 批起测试与模型都从这里取）。
 *
 * 🔴 2026-11-30 16:12 那次外部重写把它连同下面那条默认路径一起删了 ——
 * `tsx` 不做类型检查，于是 `ZC_SELF_AURA_BEHAVIOR_KEY` 变成 `undefined`，
 * `zcSelfAuraLandingPath(undefined, …)` 恒返回 `null`（`zcds-ice-mage-bullet-batch51` ②、
 * `zcds-dawtianlu-flame-aura`、`zcds-maladi-guo` 一起红），**一条错都不报**。
 * 真源在目录里，这里只转发同一个常量，不另写字面量。
 */
export const ZC_SELF_AURA_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.selfAura;

/** 自身光环的**通用**造型（没按单位覆盖时用它）；与 `zcSelfAuraEffectPath` 的兜底同一份。 */
export const ZC_SELF_AURA_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.sustainedAura;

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
