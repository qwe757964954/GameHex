/**
 * 「这片区域**自己散场**时炸一下」的逐单位登记（2026-11-27 第 60 批）。
 *
 * 需求原文：「小鹿…自己散场消失播放 普攻爆炸特效（特效大小匹配小鹿模型）」。
 *
 * 为什么单开一张表、而不是加进 `skillParamJson`：
 *  · `skillParamJson` 是**数值袋**（`zoneMoveSpeed` / `zoneDuration` 那一类），塞路径会串到
 *    同一张卡的其他技能行上；
 *  · 区域的散场表现本来就有一条现成通道（`ZCGroundZoneState.expirePrefabPath` +
 *     `expireFxSeconds` + `expireEffectScale`，见 `ZCGroundZoneSystem.pushExpireVisual`），
 *    精密陷阱 103504 就是这么用的 —— 缺的只是「谁该炸、炸多大」这张名单；
 *  · 但那条通道是给**陷阱**用的（触碰结算），鹿神守护走的是通用 `mode: area` 车道，
 *    结算那一刻手上只有 `unit.unitId`，拿不到计划行的链号 ⇒ 按 unitId 登记。
 *
 * 🔴 三条一起进：`prefabPath` 少了不炸（静默）、`fxSeconds` 少了爆开那一帧就被回收、
 *    `effectScale` 少了会用「普攻爆炸」的原始尺寸（屏上 282×252，比小鹿大一倍多）。
 * 🔴 这份路径**必须进** `ZCVisualResourcePlan`（`zcZoneExpirePathsForUnit`）：
 *    漏收 = 小鹿散场时只有一声结算、地上一片空白，而且一条错都不报。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export interface IZCZoneExpireFxSpec {
    /** 散场那一拍播的 prefab（`resources` 下的父预制体路径）。*/
    readonly prefabPath: string;
    /** 表现事件活多久（秒）。太短会在炸开的那一帧被回收，看着像没播。*/
    readonly fxSeconds: number;
    /**
     * 事件级尺寸倍率（走 `event.effectScale`，**不**复用常驻表现的 `zone.effectScale`）。
     * 口径：`目标屏上尺寸 ÷ 该 prefab 在 scale 1 时的屏上尺寸`。
     */
    readonly effectScale: number;
}

/**
 * `普攻爆炸` 在 `effectScale = 1` 时的屏上高度。
 *
 * prefab 根 `_lscale = 2`、`UITransform 141×126` ⇒ 282×252 屏上 px。
 * 宽度那一半见 `ZC_EFFECT_SCALE.burstPrefabScreenWidth`（282，同一张图同一个数），
 * 这里的高度没有既有常量，就地算一次并写清来源，别把它抄成一个没有出处的 252。
 */
const BURST_IMPACT_SCREEN_HEIGHT = 126 * 2;

/** 小鹿（鹿神守护）屏上高度：画布 685 × 目录里登记的 `nodeScale = 100 / 685`。*/
const DEER_GUARD_SCREEN_HEIGHT = 100;

/**
 * 逐单位登记表。当前只有 68034 魔术师的【鹿神守护】103405 一条 ——
 * 全表也只有它一条「配了 `zoneApproachSpeed` 的两段式追踪区域」，别的区域（暴风 / 飓风 /
 * 灼热地带）散场时不需要爆点。
 */
export const ZC_ZONE_EXPIRE_FX_BY_UNIT: Readonly<Record<string, IZCZoneExpireFxSpec>> = {
    '68034': {
        //  用户口径就是「普攻爆炸」那一张（火法师普攻的爆点，也是菌毯爆发 / 大吼大叫的爆点）。
        prefabPath: ZC_EFFECT_PATHS.burstImpact,
        //  0.5s 是项目里命中爆点的标准寿命（`ZC_EFFECT_TUNING.impactEffectSeconds`）。
        //  素材本体是 31 帧循环，播 0.5s 正好是「炸开、扩散」那一段，不会播到回落。
        fxSeconds: ZC_EFFECT_TUNING.impactEffectSeconds,
        //  「大小匹配小鹿模型」= 让爆点的高度对上小鹿的 100 屏上 px（252 → 100）。
        //  等比缩 ⇒ 宽 282 × 0.397 ≈ 112，比小鹿的 96 略宽一圈，看着像「整只鹿炸开」。
        effectScale: DEER_GUARD_SCREEN_HEIGHT / BURST_IMPACT_SCREEN_HEIGHT,
    },
};

/** 这个单位的区域散场时该炸什么；没登记 ⇒ `null`（散场时安安静静消失，与改前一致）。*/
export function zcZoneExpireFxOf(unitId: string): IZCZoneExpireFxSpec | null {
    return ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId] ?? null;
}

/** 这个单位的散场爆点路径（资源计划用）；没登记 ⇒ 空数组。*/
export function zcZoneExpirePathsForUnit(unitId: string): readonly string[] {
    const spec = ZC_ZONE_EXPIRE_FX_BY_UNIT[unitId];
    return spec ? [spec.prefabPath] : [];
}
