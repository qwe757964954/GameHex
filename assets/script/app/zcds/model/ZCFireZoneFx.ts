/**
 * 文明之火区域技能表现导出入口。
 * 技能会在目标周围撒落多个持续燃烧区域，复用火焰树妖灼热地带素材并通过目录事件级染蓝调色区分阵营与技能表现。
 */

import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_FIRE_ZONE_TINT,
    zcEffectPathsForBehavior,
} from './ZCEffectCatalog';

/** 在目标点周围撒若干块持续燃烧的区域。*/
const ZC_FIRE_ZONE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.fireZone;

/**
 * 文明之火蓝色乘法叠色参数（定义在 ZCEffectCatalog 并在本文件转发，避免目录反向依赖外观层）。
 * 仅作用于事件级染色，以免影响同素材的普通紫色灼热地带。
 */
export { ZC_FIRE_ZONE_TINT };

/** 根据行为键返回火焰区域车道所需特效路径，不匹配时返回空数组。 */
export function zcFireZoneEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_FIRE_ZONE_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}
