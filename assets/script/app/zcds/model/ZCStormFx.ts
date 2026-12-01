/**
 * 飓风区域技能表现导出入口。
 * 路径与行为键统一由目录表维护，本文件保留原导出名与纯函数。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, zcEffectPathsForBehavior } from './ZCEffectCatalog';

/** 在场上生成一团会走动的飓风。*/
const ZC_STORM_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.stormZone;

/** 根据行为键返回飓风区域所需特效路径，不匹配时返回空数组。 */
export function zcStormEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_STORM_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}
