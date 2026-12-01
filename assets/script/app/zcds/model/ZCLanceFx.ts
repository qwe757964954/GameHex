/**
 * 破阵术（投枪）弹体美术路径解析导出。
 * 由于投枪并非独立技能配置行且参数表只支持数值，因此由本模块集中登记专属单位弹体覆盖表，供攻击结算与资源收集计划共同读取。
 */

import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

/** 没有专属投枪美术时的占位弹体（三张卡都换过之后，剩下的卡仍用它）。*/
export const ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.lanceArrow;

/**
 * 破阵术专属单位弹体覆盖表（默认回退通用箭矢）。
 * 用于为大嘴花、仙桃行者与诅咒菇等单位指定各自的主题子弹预制体。
 */
export const ZC_LANCE_EFFECT_PREFAB_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
    //  吞噬大嘴花 68007 破阵术 100701：蛇形藤（X 轴抖动登记在 spec 的 `wobble`）
    '68007': ZC_EFFECT_PATHS.cardBulletMouth,
    //  仙桃行者 68009 破阵术 100901：红金箭
    '68009': ZC_EFFECT_PATHS.cardBulletPeach,
    //  诅咒菇 68018 破阵术 101802：弯刀（全套里唯一一条紫色拖尾）
    '68018': ZC_EFFECT_PATHS.cardBulletCurse,
    //  爆锤莲王 68027 破阵术：榴莲（2026-11-30 第 65 批，**不自转**）
    //  🔴 这两条 2026-11-30 15:03 被外部进程整份回退过一次（`zcds-bullet-spin-batch65` ①
    //  当场变红），别再删。
    '68027': ZC_EFFECT_PATHS.cardBulletDurian,
    //  运动霸 68033 破阵术：橄榄球（自转 1 秒 2 圈，登记在 spec 的 `spin`）
    '68033': ZC_EFFECT_PATHS.cardBulletRugby,
});

/** 这张卡的破阵术弹体路径；没登记就沿用通用箭矢。*/
export function zcLanceEffectPrefabPath(unitId: string | null | undefined): string {
    if (!unitId) return ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH;
    return ZC_LANCE_EFFECT_PREFAB_BY_UNIT[unitId] ?? ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH;
}

/**
 * 返回指定单位是否需要额外收集专属投枪弹体资源（未覆盖单位走公共清单里的通用箭矢，返回空数组以避免重复统计）。
 */
export function zcLanceEffectPrefabPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (!unitId) return [];
    const path = ZC_LANCE_EFFECT_PREFAB_BY_UNIT[unitId];
    return path ? [path] : [];
}
