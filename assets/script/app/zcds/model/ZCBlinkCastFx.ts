/**
 * 移形换影技能表现导出入口。
 * 路径、行为键与播放时长统一托管在目录与调参表，本文件保留既有对外导出。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/** 瞬间移动特效的 prefab 路径（assets/bundles/battle/ 分包根下的相对路径）。*/
export const ZC_BLINK_CAST_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.blink;

/** 特效存活时长 = 动画 clip 长度（18 帧 @ sample 24）。*/
export const ZC_BLINK_CAST_EFFECT_SECONDS = ZC_EFFECT_TUNING.blinkSeconds;

/** 触发这条表现的行为键。*/
export const ZC_BLINK_CAST_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike;

/** 根据行为键查询移形换影施法特效路径，不匹配时返回 null。 */
export function zcBlinkCastEffectPath(behaviorKey: string | null | undefined): string | null {
    return behaviorKey === ZC_BLINK_CAST_BEHAVIOR_KEY ? ZC_BLINK_CAST_EFFECT_PREFAB_PATH : null;
}
