/**
 * 孢爆箭与孢子凝珠技能表现导出入口。
 * 路径、行为键与减速状态前缀统一由目录和调参表维护，本文件保留原导出名与纯函数。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';

/** 无减速的那条（孢爆箭）。*/
const ZC_SPLASH_SHOT_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.splashShot;

/** 带减速的那条（孢子凝珠）。*/
const ZC_SPORE_BURST_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.sporeBurst;

const SPLASH_SHOT_BEHAVIOR_KEYS: ReadonlySet<string> = new Set([
    ZC_SPLASH_SHOT_BEHAVIOR_KEY, ZC_SPORE_BURST_BEHAVIOR_KEY,
]);

/** 这个行为键走不走「射一发会爆的弹」这条车道。*/
export function zcIsSplashShotBehavior(behaviorKey: string | null | undefined): boolean {
    return behaviorKey != null && SPLASH_SHOT_BEHAVIOR_KEYS.has(behaviorKey);
}

/** 根据行为键返回溅射技能所需两条特效路径，不匹配时返回空数组。 */
export function zcSplashShotEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return zcIsSplashShotBehavior(behaviorKey) ? zcEffectPathsForBehavior(behaviorKey) : [];
}

/** 减速状态的 id：`__shotslow:<百分点>:<秒>__`。*/
export function splashShotSlowStatusId(slowPct: number, seconds: number): string {
    return `${ZC_EFFECT_STATUS_PREFIX.splashSlow}:${slowPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
