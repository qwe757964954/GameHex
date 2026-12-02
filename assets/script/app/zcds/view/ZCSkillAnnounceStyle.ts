import { easing } from 'cc';
import { ZC_SKILL_ANNOUNCE_SECONDS } from '../model/ZCBattlePresentationQueue';

/** 帧尺寸最小结构契约（零 `cc` 依赖，兼容 `SpriteFrame`）。 */
export interface IZCSpriteFrameSizeLike {
    readonly originalSize?: { readonly width: number; readonly height: number } | null;
    readonly rect?: { readonly width: number; readonly height: number } | null;
}

/** 骨架数据最小结构契约（零 `cc` 依赖，兼容 `sp.SkeletonData`）。 */
export interface IZCSkillAnnounceSkeletonLike {
    getRuntimeData?(ignore?: boolean): unknown;
}

/**
 * 大招通报的样式与曲线（零 `cc` 依赖）。
 *
 * 将数值口径、比例与曲线从渲染组装层拆出；施法与取名纯规则位于 `ZCSkillAnnounceRules`。
 */

/**
 * 卡面形象的目标高度（逻辑 px）。
 *
 * 取自参考图比例：323×691 的手机截图上形象约 90×73（原图 px），按 720 宽设计稿归一
 * ⇒ 高约 165、占屏高约 13%。别再放大：通报挂在全屏演出层（`overlayLayer`），
 * 不跟棋盘缩放走，改大就会压住左侧玩家列表。
 */
export const ZC_SKILL_ANNOUNCE_ART_HEIGHT = 165;

/** 技能名字号（逻辑 px，参考图约 30）。 */
export const ZC_SKILL_ANNOUNCE_NAME_SIZE = 30;

/** 名字顶边离形象底边的间距（逻辑 px）。 */
export const ZC_SKILL_ANNOUNCE_NAME_GAP = 6;

/** 名字描边宽度（用户口径「黑色描边 2px」）。 */
export const ZC_SKILL_ANNOUNCE_OUTLINE_WIDTH = 2;

/** 入场缩放的起始比例（0.72 → 1，弹出感，不遮挡过多棋盘）。 */
export const ZC_SKILL_ANNOUNCE_POP_FROM = 0.72;

/** 入场段在整条时间轴上的占比（2.3s × 0.14 ≈ 0.32s）。 */
const ZC_SKILL_ANNOUNCE_POP_RATIO = 0.14;

/** 淡出段占比（尾部 28% ≈ 0.64s，与队列生命周期同步收尾）。 */
export const ZC_SKILL_ANNOUNCE_FADE_RATIO = 0.28;

/** 底光目标高度相对形象高度的倍率：比形象略大一圈，露出光晕边。 */
export const ZC_SKILL_ANNOUNCE_SPINE_SCALE = 1.35;

/** 时长缺省值（秒），复用 `ZCBattlePresentationQueue.ZC_SKILL_ANNOUNCE_SECONDS`。 */
export const ZC_SKILL_ANNOUNCE_FALLBACK_SECONDS = ZC_SKILL_ANNOUNCE_SECONDS;

/**
 * 一条通报的整块高度（形象 + 间距 + 名字含描边）。
 *
 * 纵向排队按这个高度算步进，所以它必须是**唯一**口径 —— 视图里 `createZCSkillAnnounceNode`
 * 的 `UITransform` 高度与排队步进都取这里，改字号/形象高不会让两条叠在一起。
 */
export const ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT = ZC_SKILL_ANNOUNCE_ART_HEIGHT
    + ZC_SKILL_ANNOUNCE_NAME_GAP
    + ZC_SKILL_ANNOUNCE_NAME_SIZE + ZC_SKILL_ANNOUNCE_OUTLINE_WIDTH * 2;

/**
 * 纵向排队的项间距（逻辑 px）—— 用户口径 2026-11-25：「往下依次排队不重叠，间隔 3px」。
 *
 * 量的是**上一块的底边到下一块的顶边**，不是中心距（中心距 = 块高 + 本值）。
 */
export const ZC_SKILL_ANNOUNCE_STACK_GAP = 3;

/**
 * 同时最多展示几条（用户口径 2026-11-25：「超过 3 个时，后面的不展示了」）。
 *
 * 超出直接**不播**（不是排队等空位）：通报是「这一下放了什么技能」的即时反馈，
 * 晚两秒再弹出来反而让人对不上是谁放的。
 */
export const ZC_SKILL_ANNOUNCE_STACK_MAX = 3;

/**
 * 拿不到玩家列表节点时的兜底锚点（全屏演出层局部坐标）。
 *
 * 720×1280 设计稿里玩家列表占左上角约 280 高 ⇒ 顶边 y ≈ 360。
 * 只有 HUD 还没建好（或单测桩）时才会走到这里，正常局一律按列表真实底边算。
 */
export const ZC_SKILL_ANNOUNCE_STACK_FALLBACK_TOP_Y = 360;
/** 兜底锚点的横向中心：与玩家列表（设计稿 308 宽、左贴 24）大致对齐。 */
export const ZC_SKILL_ANNOUNCE_STACK_FALLBACK_X = 178;

/** 第 `slot` 条（0 起）的中心 y。 */
export function zcSkillAnnounceSlotCenterY(anchorTopY: number, slot: number): number {
    const step = ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT + ZC_SKILL_ANNOUNCE_STACK_GAP;
    return anchorTopY - (ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT / 2) - Math.max(0, slot) * step;
}

function clamp01(value: number): number {
    if (!(value > 0)) return 0;
    return value >= 1 ? 1 : value;
}

/**
 * 入场缩放（0→1 进度 → 缩放倍率）。
 *
 * 取 easeOutCubic：与 `ZCGameLegendBannerView` 的立绘生成段同族，出手快、落位稳。
 * 非有限值一律按「还没开始」处理 —— `NaN` 会让 `setScale` 把整节点弄没（且不报错）。
 */
export function zcSkillAnnouncePopScale(progress: number): number {
    const k = clamp01(progress / ZC_SKILL_ANNOUNCE_POP_RATIO);
    const eased = easing.cubicOut(k);
    return ZC_SKILL_ANNOUNCE_POP_FROM + (1 - ZC_SKILL_ANNOUNCE_POP_FROM) * eased;
}

/**
 * 整条通报的透明度（0~1）。
 *
 * 入场线性淡入、中段恒 1、尾部线性淡出；三段都按占比算，改时长不用改这里。
 */
export function zcSkillAnnounceOpacity(progress: number): number {
    const fadeStart = 1 - ZC_SKILL_ANNOUNCE_FADE_RATIO;
    const fadeIn = clamp01(progress / ZC_SKILL_ANNOUNCE_POP_RATIO);
    const fadeOut = clamp01((progress - fadeStart) / ZC_SKILL_ANNOUNCE_FADE_RATIO);
    return Math.max(0, Math.min(fadeIn, 1 - fadeOut));
}

/**
 * 通报的进度（0~1）：起点之前 0、超时 1、时长非法按缺省值。
 *
 * 起点由模型给（`startedAt`），视图只负责折算 —— 与飘字 / 受击特效同一套时间口径。
 */
export function zcSkillAnnounceProgress(now: number, startedAt: number, durationSeconds: number): number {
    const duration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : ZC_SKILL_ANNOUNCE_FALLBACK_SECONDS;
    const elapsed = now - startedAt;
    if (!(elapsed > 0)) return 0;
    return elapsed >= duration ? 1 : elapsed / duration;
}

/**
 * 形象在目标高度下的宽度。
 *
 * `cardHead` 那批是 256×256 方图，但自动图集切出来的 frame 不一定等宽，所以按
 * `originalSize` 等比算；拿不到尺寸时退回正方形（= 目标高），不返回 0（0 尺寸看不到）。
 */
export function zcSkillAnnounceArtWidth(
    frame: IZCSpriteFrameSizeLike | null | undefined,
    targetHeight = ZC_SKILL_ANNOUNCE_ART_HEIGHT,
): number {
    const baseHeight = Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : ZC_SKILL_ANNOUNCE_ART_HEIGHT;
    if (!frame) return baseHeight;
    const size = frame.originalSize ?? frame.rect;
    const height = size && size.height > 0 ? size.height : 0;
    const width = size && size.width > 0 ? size.width : 0;
    if (!height || !width) return baseHeight;
    return baseHeight * (width / height);
}

/**
 * 骨架里的第一条动画名。
 *
 * `sp.SkeletonData` 本身不带动画列表（3.8.8 里 `animations` 不在公开字段上），必须走
 * `getRuntimeData(true)` —— 与 `ZCTestKapaiStage` 读骨架高度是同一条公开出口。
 * 取不到返回空串，调用方就不播（底光停在第 0 帧，仍可见），不抛错。
 */
export function zcSkillAnnounceAnimationOf(data: IZCSkillAnnounceSkeletonLike | null | undefined): string {
    if (!data || typeof data.getRuntimeData !== 'function') return '';
    try {
        const runtime = data.getRuntimeData(true) as { animations?: readonly { name?: string }[] } | null;
        const name = runtime?.animations?.[0]?.name;
        return typeof name === 'string' ? name : '';
    } catch {
        return '';
    }
}

/**
 * 底光节点的缩放：把骨架的**画布高**折算到「形象高 × {@link ZC_SKILL_ANNOUNCE_SPINE_SCALE}」。
 *
 * 不能直接 `setScale(1.35)`：`landscape_tab_anim` 的画布是 352×352，而卡面只有 165 高，
 * 照抄倍率会把底光放大到 475 高、把形象整个盖住（而且不报错，只是"看起来不对"）。
 * 画布高度走 `getRuntimeData(true).height`（`ZCUnitView.spineCanvasHeight` /
 * `CardUnitPreview` 同一条路）；拿不到就退回 1 —— 宁可按原尺寸，也不能返回 0（0 缩放在屏上就是没有）。
 */
export function zcSkillAnnounceGlowScale(
    data: IZCSkillAnnounceSkeletonLike | null | undefined,
    targetHeight = ZC_SKILL_ANNOUNCE_ART_HEIGHT,
): number {
    if (!data || typeof data.getRuntimeData !== 'function') return 1;
    const baseHeight = Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : ZC_SKILL_ANNOUNCE_ART_HEIGHT;
    let canvasHeight = 0;
    try {
        const runtime = data.getRuntimeData(true) as { height?: number } | null;
        canvasHeight = typeof runtime?.height === 'number' ? runtime.height : 0;
    } catch {
        canvasHeight = 0;
    }
    if (!(canvasHeight > 0)) return 1;
    return baseHeight * ZC_SKILL_ANNOUNCE_SPINE_SCALE / canvasHeight;
}
