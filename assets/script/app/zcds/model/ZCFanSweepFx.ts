/**
 * 菌丝绞杀与武器绞杀技能表现导出入口。
 * 爆点路径、行为键、缩放基准与减速状态前缀统一由目录和调参表维护，本文件保留原导出名与纯函数。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING, ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';

/** 菌丝绞杀的行为键。*/
const ZC_FAN_SWEEP_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.fanSlow;

/** 挥击演出时长（秒）= 19 帧 @ 24fps；短于它 clip 会被事件寿命截断。*/
export const ZC_FAN_SWEEP_SECONDS = ZC_EFFECT_TUNING.fanSweepSeconds;

/** 这个行为键走不走「扇形甩击」这条车道。*/
export function zcIsFanSweepBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && behaviorKey === ZC_FAN_SWEEP_BEHAVIOR_KEY;
}

/** 根据行为键返回扇形挥击车道所需特效路径，不匹配时返回空数组。 */
export function zcFanSweepEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsFanSweepBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

/** 减速状态的 id：`__fanslow:<百分点>:<秒>__`。*/
export function fanSweepSlowStatusId(slowPct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.fanSlow}:${slowPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
