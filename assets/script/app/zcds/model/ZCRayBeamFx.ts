/**
 * 射线集束（ray_beam）技能表现导出入口。
 * 路径、行为键与烘焙半长均由目录和调参表维护，本文件保留对外导出与纯函数。
 */

import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    zcEffectPathsForBehavior,
} from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from './ZCEffectTuning';

/** 向身前打出一道持续若干秒的矩形射线。*/
const ZC_RAY_BEAM_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.rayBeam;

/** 该 prefab 烘进资产的基准半长（表值逻辑 px）。*/
export const ZC_RAY_BEAM_REFERENCE_HALF_LENGTH = ZC_EFFECT_SCALE.rayBeamReferenceHalfLength;

/**
 * 事件级缩放：让屏上光束的长度等于判定长度。
 *
 * `halfLength` 传表值（`rayHalfLength`，逻辑 px）；非法值退回 1。
 */
export function zcRayBeamEffectScale(halfLength: number): number {
    if (!Number.isFinite(halfLength) || halfLength <= 0) return 1;
    const scale = halfLength / ZC_RAY_BEAM_REFERENCE_HALF_LENGTH;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/** 根据行为键返回射线集束所需特效路径，不匹配时返回空数组。 */
export function zcRayBeamEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_RAY_BEAM_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}

export function rayBeamVulnerabilityStatusId(vulnPct: number, seconds: number): string {
    return `__rayvuln:${vulnPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
