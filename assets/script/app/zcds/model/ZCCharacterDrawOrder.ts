/**
 * 战斗角色与中立野怪的渲染前后顺序规则（不依赖引擎组件）。
 * 血条随角色节点整体受遮挡，绘制优先级按分层与屏幕纵向坐标排序：屏幕上方坐标较大者先绘，下方较小者后绘压前；同层内近处角色遮挡远处角色，与城墙渲染口径保持一致。
 */

/**
 * 角色渲染分层（数值越小越先绘制、越处于底层）：
 * 0 召唤分身：始终绘制在普通单位之下；
 * 1 地面单位：按纵向屏幕坐标远近排序；
 * 2 空中目标：飞行单位与中立野怪整体压在地面单位之上。
 */
export type ZCCharacterTier = 0 | 1 | 2;

export const ZC_CHARACTER_TIER_SUMMON: ZCCharacterTier = 0;
export const ZC_CHARACTER_TIER_GROUND: ZCCharacterTier = 1;
export const ZC_CHARACTER_TIER_AIR: ZCCharacterTier = 2;

/**
 * 这一只角色落在哪一层。三个输入都来自模型/配表，不看节点状态：
 * `summon` = 有 `summonMasterId`；`flying` = 卡表 `flying`；`monster` = 中立资源野怪。
 *
 * 分身优先于飞行：一只会飞的分身仍然垫底（用户要的是「分身整体在普通单位之下」）。
 */
export function zcCharacterTierOf(input: {
    readonly summon?: boolean;
    readonly flying?: boolean;
    readonly monster?: boolean;
}): ZCCharacterTier {
    if (input.summon === true) return ZC_CHARACTER_TIER_SUMMON;
    if (input.monster === true || input.flying === true) return ZC_CHARACTER_TIER_AIR;
    return ZC_CHARACTER_TIER_GROUND;
}

/** 排序只需这三样：层、屏幕 y、稳定用的 id。*/
export interface IZCCharacterDrawOrder {
    readonly tier: ZCCharacterTier;
    readonly y: number;
    readonly id: number;
}

/**
 * 渲染队列排序比较器：依次按分层升序、屏幕纵向坐标降序、单位唯一编号升序排列。
 * 使用实例编号作为平局兜底，防止同层同纵坐标单位出现逐帧排序抖动。
 */
export function zcCharacterDrawOrder(a: IZCCharacterDrawOrder, b: IZCCharacterDrawOrder): number {
    if (a.tier !== b.tier) return a.tier - b.tier;
    //  y 可能是 NaN（首帧插值还没跑过）：当成 0，别让比较器返回 NaN 把 sort 弄翻。
    const ay = Number.isFinite(a.y) ? a.y : 0;
    const by = Number.isFinite(b.y) ? b.y : 0;
    if (ay !== by) return by - ay;
    return a.id - b.id;
}
