/**
 * 陷阱放置（trap_place）技能表现导出入口。
 * 路径、行为键与动画时长统一由目录和调参表维护。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/** 触发这条车道的行为键。*/
export const ZC_TRAP_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.trapPlace;

/** 陷阱常驻（idle 循环）：区域的 `holdVisual` 事件挂它。*/
export const ZC_TRAP_IDLE_PREFAB_PATH = ZC_EFFECT_PATHS.trapIdle;

/** 陷阱生成（start 一次性）：施法那一拍单独推一条可视事件。*/
export const ZC_TRAP_SPAWN_PREFAB_PATH = ZC_EFFECT_PATHS.trapSpawn;

/** 陷阱爆炸（一次性）：触碰 / 到点那一拍推一条事件。*/
export const ZC_TRAP_EXPIRE_PREFAB_PATH = ZC_EFFECT_PATHS.trapExpire;

/** 生成动画时长；同时是常驻视觉的延迟。*/
export const ZC_TRAP_SPAWN_SECONDS = ZC_EFFECT_TUNING.trapSpawnSeconds;

/** 爆炸动画时长；表现事件必须活够这么久。*/
export const ZC_TRAP_EXPIRE_SECONDS = ZC_EFFECT_TUNING.trapExpireSeconds;

/** 根据行为键查询常驻陷阱特效路径，不匹配时返回 null。 */
export function zcTrapEffectPath(behaviorKey: string | null | undefined): string | null {
    return behaviorKey === ZC_TRAP_BEHAVIOR_KEY ? ZC_TRAP_IDLE_PREFAB_PATH : null;
}

/**
 * 陷阱触发或超时引爆特效的按单位覆盖表（缺省使用通用陷阱爆炸路径）。
 * 因结算阶段仅持有 unitId 而非技能计划行号，因此按单位编号登记专有爆炸表现。
 */
export const ZC_TRAP_EXPIRE_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
    '68017': ZC_EFFECT_PATHS.burstImpact,
});

/** 这个单位的陷阱炸开时播的 prefab；没登记就沿用默认的「陷阱爆炸」。*/
export function zcTrapExpirePath(unitId: string): string {
    return ZC_TRAP_EXPIRE_PREFAB_BY_UNIT[unitId] ?? ZC_TRAP_EXPIRE_PREFAB_PATH;
}

/**
 * 投掷型陷阱在空中飞行阶段的美术路径覆盖表（按单位编号索引，未覆盖时使用默认陷阱出现动画）。
 * 飞行拖尾、抖动与落地重置角度由目录和地面区域系统协同完成，不改变陷阱落地判定机制。
 */
const ZC_TRAP_FLIGHT_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
    '68017': ZC_EFFECT_PATHS.cardBulletDujuan,
});

/** 这个单位的陷阱在投掷段播什么；没登记就沿用「陷阱出现」。*/
export function zcTrapFlightPath(unitId: string): string {
    return ZC_TRAP_FLIGHT_PREFAB_BY_UNIT[unitId] ?? ZC_TRAP_SPAWN_PREFAB_PATH;
}

/**
 * 查询指定单位是否需要额外收集飞行段专有特效资源；使用缺省路径的单位返回空数组以避免重复加载。
 */
export function zcTrapFlightPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (!unitId) return [];
    const path = ZC_TRAP_FLIGHT_PREFAB_BY_UNIT[unitId];
    return path ? [path] : [];
}
