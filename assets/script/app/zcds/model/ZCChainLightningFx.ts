/**
 * 闪电链技能表现与分段几何计算。
 * 电弧段在贴图锚点侧留有透明边缘，计算段长与偏移时需扣除透明留白并加入微弱重叠，
 * 使各段实体像素首尾衔接且无明显接缝。更换材质时需同步核对屏上段长与透明留白常数。
 */

import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/** 闪电链的行为键。*/
export const ZC_CHAIN_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.chainDamage;

/** 每段电弧使用的预制体路径，两端均为实心笔触以支持多段拼接。 */
export const ZC_CHAIN_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.chainArc;

/** 单跳表现存活时长（秒）。*/
export const ZC_CHAIN_EFFECT_SECONDS = ZC_EFFECT_TUNING.chainSeconds;

/** 逐跳的表现间隔（秒）。*/
export const ZC_CHAIN_STEP_SECONDS = ZC_EFFECT_TUNING.chainStepSeconds;

/** 首跳之后的每一跳透明度递减量。*/
export const ZC_CHAIN_FADE_STEP = ZC_EFFECT_TUNING.chainFadeStep;

/** 透明度下限。*/
export const ZC_CHAIN_FADE_FLOOR = ZC_EFFECT_TUNING.chainFadeFloor;

/** 屏上像素与世界像素的固定换算比；常量以美术屏上尺寸声明，布局时换算为世界坐标。 */
export const ZC_CHAIN_SCREEN_PER_WORLD = 2.5625;

/** 单段电弧矩形在屏幕空间的等效长度（像素），等于贴图画布高度乘以预制体纵向缩放；需与预制体同步维护。 */
export const ZC_CHAIN_SEGMENT_SCREEN_LENGTH = 186.666;

/** 电弧贴图锚点端全透明留白在屏幕空间的像素长度，用于在拼接前回调节点起点偏移。 */
export const ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH = 1;

/** 真正有像素的长度（屏上 px）。*/
export const ZC_CHAIN_SEGMENT_VISIBLE_SCREEN_LENGTH
    = ZC_CHAIN_SEGMENT_SCREEN_LENGTH - ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH;

/**
 * 相邻两段故意叠掉的长度（屏上 px）。
 *
 * 贴图两端的笔触边缘是弱像素（半透明），首尾刚好相切时接缝处会透出一条比周围亮的线；
 * 重叠 2px 让两侧的弱像素互相盖住。
 */
export const ZC_CHAIN_SEGMENT_OVERLAP_SCREEN_LENGTH = 2;

/** 一段的长度（世界 px），段数按它算。*/
export const ZC_CHAIN_SEGMENT_WORLD_LENGTH
    = ZC_CHAIN_SEGMENT_SCREEN_LENGTH / ZC_CHAIN_SCREEN_PER_WORLD;

/** 锚点侧透明留白（世界 px）：节点要沿长轴后退这么多。*/
export const ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH
    = ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH / ZC_CHAIN_SCREEN_PER_WORLD;

/** 单段电弧在世界坐标中实际覆盖的有效长度（可见长度减去段间重叠），作为拉伸倍率的基准分母。 */
export const ZC_CHAIN_SEGMENT_COVER_WORLD_LENGTH
    = (ZC_CHAIN_SEGMENT_VISIBLE_SCREEN_LENGTH - ZC_CHAIN_SEGMENT_OVERLAP_SCREEN_LENGTH)
        / ZC_CHAIN_SCREEN_PER_WORLD;

/** 贴图长轴在美术资源中朝向本地纵向正半轴，而角度协议以横向正半轴为零度，故节点旋转需扣减 90 度。 */
export const ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES = -90;

/** 一条链的几何：段数、每段位移、锚点后退量、长轴倍率、节点角度。*/
export interface ZCChainArcPieceLayout {
    /** 段数（至少 1；跟随车道会把它冻结下来，之后只拉伸不重算）。*/
    readonly count: number;
    /** 一段的位移向量（世界 px）。*/
    readonly stepX: number;
    readonly stepY: number;
    /** 节点锚点沿电弧方向后退的距离，用于抵消贴图起端的透明留白。 */
    readonly offsetX: number;
    readonly offsetY: number;
    /** 沿长轴（本地 +y）的倍率；只压长轴，不许把闪电拉粗。*/
    readonly stretch: number;
    /** 电弧节点旋转角度（度，已补偿纵向贴图朝向偏移）。 */
    readonly angleDegrees: number;
}

/**
 * 计算闪电链从起点到终点的分段参数。
 * 跟随目标模式下传入建链时锁定的 pieceCount，目标拉远时只拉伸既有电弧而不增减段数。
 *
 * @param fallbackRadians 两端坐标重合时使用的保底弧度，通常传入上一帧朝向
 */
export function zcChainArcPieceLayout(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    fallbackRadians = 0,
    pieceCount?: number,
): ZCChainArcPieceLayout {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const span = Math.hypot(dx, dy);
    //  两点重合：没有方向可言，退回调用方给的兜底角，长度按 0 处理（stretch 兜 1）。
    const dirX = span > 1e-6 ? dx / span : Math.cos(fallbackRadians);
    const dirY = span > 1e-6 ? dy / span : Math.sin(fallbackRadians);
    const count = Math.max(
        1,
        Math.round(pieceCount ?? Math.ceil(span / ZC_CHAIN_SEGMENT_WORLD_LENGTH - 1e-6)),
    );
    const step = span / count;
    return {
        count,
        stepX: dirX * step,
        stepY: dirY * step,
        offsetX: -dirX * ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH,
        offsetY: -dirY * ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH,
        stretch: step > 1e-6 ? step / ZC_CHAIN_SEGMENT_COVER_WORLD_LENGTH : 1,
        angleDegrees: Math.atan2(dirY, dirX) * 180 / Math.PI + ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES,
    };
}

/** 第 `index` 跳（0 起）的透明度。*/
export function zcChainEffectAlpha(index: number): number {
    if (!(index > 0)) return 1;
    return Math.max(ZC_CHAIN_FADE_FLOOR, 1 - ZC_CHAIN_FADE_STEP * index);
}

/** 根据行为键返回闪电链所需特效路径，不匹配时返回空数组。 */
export function zcChainLightningEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_CHAIN_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}
