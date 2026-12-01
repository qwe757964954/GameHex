/**
 * 菌丝突刺（single_strike）技能表现导出入口。
 * 路径、行为键、播放时长与状态前缀统一由目录与调参表维护。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX, ZC_EFFECT_TUNING } from './ZCEffectTuning';

/** 菌丝突刺的行为键。*/
const ZC_SINGLE_STRIKE_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.singleStrike;

/** 命中表现：长戟兵_撕裂。*/
export const ZC_SINGLE_STRIKE_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.singleStrike;

/** 命中表现播放时长（秒），对应 8 帧每秒 12 帧的动画序列。 */
export const ZC_SINGLE_STRIKE_EFFECT_SECONDS = ZC_EFFECT_TUNING.singleStrikeSeconds;

/** 这个行为键走不走「突进单体」这条车道。*/
export function zcIsSingleStrikeBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && behaviorKey === ZC_SINGLE_STRIKE_BEHAVIOR_KEY;
}

/** 根据行为键返回突刺技能所需特效路径，不匹配时返回空数组。 */
export function zcSingleStrikeEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsSingleStrikeBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

/** 眩晕状态的 id：`__stunstrike:<秒>__`。*/
export function singleStrikeStunStatusId(seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.singleStrikeStun}:${seconds.toFixed(2)}__`;
}

/** III 级「命中后自身攻击速度提高」的状态 id。*/
export function singleStrikeHasteStatusId(pct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.singleStrikeHaste}:${pct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
