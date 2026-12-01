/**
 * 区域自然消散时原地播放爆炸表现的按单位配置表（不依赖引擎运行时）。
 * 因通用区域技能结算时仅持有 unitId 而非计划链号，且 skillParamJson 仅存数值，因此由本模块集中登记消散爆点路径、时长及按目标体型匹配的事件缩放倍率，并纳入资源收集计划。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export interface IZCZoneExpireFxSpec {
    /** 散场那一拍播的 prefab（`resources` 下的父预制体路径）。*/
    readonly prefabPath: string;
    /** 表现事件活多久（秒）。太短会在炸开的那一帧被回收，看着像没播。*/
    readonly fxSeconds: number;
    /**
     * 散场爆点事件级缩放倍率，由目标期望屏幕像素高度除以预制体基础高度算出，独立于常驻光环自身缩放。
     */
    readonly effectScale: number;
}

/**
 * 通用爆炸特效在 1 倍缩放下的屏幕像素高度（预制体缩放乘以内容高度），用于按目标高度等比换算事件倍率。
 */
const BURST_IMPACT_SCREEN_HEIGHT = 126 * 2;

/** 鹿神守护召唤小鹿的屏幕基准高度，用于对齐散场爆点大小。 */
const DEER_GUARD_SCREEN_HEIGHT = 100;

/**
 * 逐单位登记表。当前只有 68034 魔术师的【鹿神守护】103405 一条 ——
 * 全表也只有它一条「配了 `zoneApproachSpeed` 的两段式追踪区域」，别的区域（暴风 / 飓风 /
 * 灼热地带）散场时不需要爆点。
 */
const ZC_ZONE_EXPIRE_FX_BY_UNIT: Readonly<Record<string, IZCZoneExpireFxSpec>> = Object.freeze({
    '68034': {
        // 复用通用爆炸特效素材作为小鹿消散爆点。
        prefabPath: ZC_EFFECT_PATHS.burstImpact,
        //  0.5s 是项目里命中爆点的标准寿命（`ZC_EFFECT_TUNING.impactEffectSeconds`）。
        //  素材本体是 31 帧循环，播 0.5s 正好是「炸开、扩散」那一段，不会播到回落。
        fxSeconds: ZC_EFFECT_TUNING.impactEffectSeconds,
        // 按小鹿屏幕基准高度等比换算散场爆炸特效的缩放倍率。
        effectScale: DEER_GUARD_SCREEN_HEIGHT / BURST_IMPACT_SCREEN_HEIGHT,
    },
});

/** 查询指定单位区域自然消散时是否需要播放爆点表现，未登记返回 null。 */
export function zcZoneExpireFxOf(unitId: string): IZCZoneExpireFxSpec | null {
    return ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId] ?? null;
}

/** 返回指定单位区域散场爆点的预制体路径（供资源预加载收集），未登记返回空数组。 */
export function zcZoneExpirePathsForUnit(unitId: string): readonly string[] {
    const spec = ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId];
    return spec ? [spec.prefabPath] : [];
}
