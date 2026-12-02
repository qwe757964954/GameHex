import { clamp01 } from '../math/Scalar';

// 进度统一 clamp 到 [0,1]；实现归 core，再导出供「复用 core 数学」的守卫用例检查。
export { clamp01 };

/**
 * 六边形地块的翻开 / 碎裂 / 缩没 / 脉冲动作曲线（纯函数，零 `cc`）。
 *
 * 领地翻开与对局收场分属两个 app feature，不能互相 import，曲线统一放 core 共用。
 * 领地 = 原地碎裂 → 新地皮从格心放大；对局 = 脉冲序列帧 + 原地缩没。
 *
 * ⚠️ `shaders/hex-flip.effect` 已无顶点 3D 旋转段：`tileFlip` 只做 Y 向压扁，
 * 接回整圈翻转曲线不会翻面。底部开口光在两个视图共用同一套写口，但当前所有曲线
 * `tileLift` 恒 0 ⇒ 该光全程不亮，这是「原地」口径的自洽结果，别伪造抬升量去点亮。
 */

/** 抬升归一化基准（像素）：按设计格图 130×119 取约 3/8 格。当前无曲线产出抬升，只作底光式子的分母。 */
export const HEX_FLIP_LIFT_PIXELS = 48;

/** 压扁轴心相对整图中心的上移量（像素）；当前 flip 恒 1 ⇒ 轴心补偿恒 0。 */
export const HEX_FLIP_PIVOT_LIFT = 0;

/** 翻面段里「抬起」占的比例；hexFlipFoldProgress 用它把抬升量换算成底光帧序。 */
const HEX_FLIP_RISE_RATIO = 0.45;

/** 地块收场的每帧参数。 */
export interface IZCHexFlipFx {
    /** 整格不渲染（对局「卡牌独占视线」段；领地恒 false）。 */
    hidden: boolean;
    /** 整格 Y 上移像素（0 = 布局原位）。当前所有曲线恒 0，保留为位移与底光的共用写口。 */
    tileLift: number;
    /** 绕水平轴 cos：1 = 正面，0 = 侧视。当前曲线恒 1；着色器无旋转段，只会压扁不会翻面。 */
    tileFlip: number;
    /** 碎裂进度 [0,1]（材质 `shatterParams.y`）；缺省 = 这一帧不碎裂。 */
    shatter?: number;
    /** 新地皮放大倍率（0 = 未出现，1 = 铺满）；写在子节点 `Reveal` 上，不动格根。 */
    revealScale?: number;
    /** 起手白闪强度 [0,1]（材质 `flashParams.x`）。 */
    flash?: number;
    /** 格根等比缩放（1 = 原尺寸，`HEX_SHRINK_MIN_SCALE` = 收到底）；格内图标 / 数字 / 血条 / 建筑一起缩。 */
    tileScale: number;
    /** 建筑生成缩放：0 = 无建筑，1 = 基准尺寸，生成动画在 0~1 之上弹。 */
    buildingPopScale: number;
    /** 建筑生成光圈半径；0 = 不画。 */
    glowRadius: number;
    /** 建筑生成光圈透明度 0~255。 */
    glowAlpha: number;
    /** 脉冲段进度 [0,1]；有值 = 这一帧归脉冲管，缺省 = 走开口光路径。 */
    pulsePhase?: number;
    /** 序列帧索引 `0..HEX_PULSE_FRAME_COUNT-1`；`HEX_PULSE_FRAME_HIDDEN` = 波已退场（不是第 0 帧）。 */
    pulseFrame?: number;
}

/** 静止态（原位、正面、原尺寸）。只读复用，别改字段。 */
export const HEX_FLIP_IDLE_FX: Readonly<IZCHexFlipFx> = Object.freeze({
    hidden: false, tileLift: 0, tileFlip: 1, tileScale: 1, buildingPopScale: 1, glowRadius: 0, glowAlpha: 0,
});

function makeShrinkFx(tileLift: number, tileScale: number): IZCHexFlipFx {
    // 缩没段仍显示开发前的图标 / 价格，建筑要等卡牌淡出段才换上来 ⇒ buildingPopScale 恒 0。
    return {
        hidden: false, tileLift, tileFlip: 1, tileScale, buildingPopScale: 0, glowRadius: 0, glowAlpha: 0,
    };
}

// ── 领地随机资源格翻开：原地快碎裂 ──────────────────────────────────────────

/** 整套时长（秒）：碎裂 + 新地皮放大。 */
export const HEX_SHATTER_SECONDS = 0.68;

/** 碎裂结束比例：到此旧地块碎没并同帧换脸；之后 shatter 停在 1，否则新地皮下面会露出旧地皮。 */
export const HEX_SHATTER_ERODE_END = 0.55;

/** 新地皮开始放大的比例（早于碎裂结束）；0.42~0.55 重叠，比「碎光再长」连贯。 */
export const HEX_SHATTER_REVEAL_START = 0.42;

/** 碎裂网格（列 × 行）：4×4 = 16 片；更少像裂成几块，更多在 126×117 下会糊。 */
export const HEX_SHATTER_GRID_X = 4;
export const HEX_SHATTER_GRID_Y = 4;

/** 碎片中心抖动（单位 = 一格）：0.7 ⇒ 碎块大小 / 朝向不规则，否则像瓷砖。 */
export const HEX_SHATTER_JITTER = 0.7;

/** 起手白闪的峰值强度与窗口（进度比例，冲上去再退掉）。 */
export const HEX_SHATTER_FLASH = 0.7;
export const HEX_SHATTER_FLASH_WINDOW = 0.16;

/** 新地皮落位回弹余量：0.06 ⇒ 长到约 1.04 再收回 1。 */
export const HEX_REVEAL_POP = 0.06;

/** 新地皮放大倍率：easeInOutCubic + 过冲项（在 t = 0.75 归一化到 1，峰值落在落位前）。 */
function revealScaleAt(u: number, cubicInOut: (progress: number) => number): number {
    const t = clamp01(u);
    return cubicInOut(t) + HEX_REVEAL_POP * 6.75 * t * t * t * (1 - t);
}

/**
 * 领地随机资源格翻开：原地快碎裂 → 新地皮从格心放大填充。
 * `k ∈ [0,1]`；`tileLift` 恒 0、`tileScale` 恒 1、`tileFlip` 恒 1（原地，格根不动，碎裂全由材质做）。
 */
export function hexShatterFx(k: number, cubicInOut: (progress: number) => number): IZCHexFlipFx {
    const t = clamp01(k);
    const erode = HEX_SHATTER_ERODE_END;
    return {
        hidden: false,
        tileLift: 0,
        tileFlip: 1,
        tileScale: 1,
        buildingPopScale: 1,
        glowRadius: 0,
        glowAlpha: 0,
        shatter: t >= erode ? 1 : t / erode,
        revealScale: t <= HEX_SHATTER_REVEAL_START
            ? 0
            : revealScaleAt((t - HEX_SHATTER_REVEAL_START) / (1 - HEX_SHATTER_REVEAL_START), cubicInOut),
        flash: t < HEX_SHATTER_FLASH_WINDOW
            ? HEX_SHATTER_FLASH * Math.sin(Math.PI * (t / HEX_SHATTER_FLASH_WINDOW))
            : 0,
    };
}

// ── 收场第二条路：原地缩到最小 ──────────────────────────────────────────────

/** 缩没终值缩放：0.1 ⇒ 视觉上读作「收掉了」。 */
export const HEX_SHRINK_MIN_SCALE = 0.1;

/** easeInCubic：前半几乎不动、末段迅速收没，把视线交给紧接弹出的卡牌。 */
function shrinkScaleAt(k: number, cubicIn: (progress: number) => number): number {
    const t = clamp01(k);
    return 1 - (1 - HEX_SHRINK_MIN_SCALE) * cubicIn(t);
}

/**
 * 缩没段：`k ∈ [0,1]`，原尺寸 → `HEX_SHRINK_MIN_SCALE`。
 * 全程零位移：格心不动，缩放绕它走才是「原地收掉」，图标 / 价格数字的中心也不会偏。
 * ⚠️ `tileLift` 恒 0 ⇒ 依赖它的底部开口光不再点亮（见 hexFlipGroundGlowStrength）。
 */
export function hexShrinkFx(k: number, cubicIn: (progress: number) => number): IZCHexFlipFx {
    return makeShrinkFx(0, shrinkScaleAt(k, cubicIn));
}

/** 缩回段：缩没段的反向播，同样零位移。 */
export function hexShrinkBackFx(k: number, cubicIn: (progress: number) => number): IZCHexFlipFx {
    return makeShrinkFx(0, shrinkScaleAt(1 - clamp01(k), cubicIn));
}

// ── 收场第三条路：原地脉冲（美术 5 帧烘焙序列） ──────────────────────────────
// 放大与淡出都烘焙进图（`effects/hex_pulse_seq`），视图只按 10fps 换 SpriteFrame。
// 一道波 0.5s 走完后直接消失，再由缩没段把格子收干净。

/** 序列帧帧数（美术图张数，改图必须同步改这里）。 */
export const HEX_PULSE_FRAME_COUNT = 5;
/** 每帧时长（秒），美术按 10fps 出图。 */
export const HEX_PULSE_FRAME_SECONDS = 0.1;
/** 一道波的总时长（0.5s）。段长是 ZC_HEX_PULSE_SECONDS（0.7s），波只占前段，别拉长帧时长去填满。 */
export const HEX_PULSE_WAVE_SECONDS = HEX_PULSE_FRAME_COUNT * HEX_PULSE_FRAME_SECONDS;
/** `pulseFrame` 的「没有波」哨兵；不是帧号，别拿去索引数组。 */
export const HEX_PULSE_FRAME_HIDDEN = -1;

/**
 * 脉冲段：`seconds` = 段内已过秒数（不 clamp 到段长）。
 * 5 帧按 0.1s 等宽推进，0.5s 起 `pulseFrame` 落 `HEX_PULSE_FRAME_HIDDEN`（最大帧后直接消失，不留残波）。
 * 不写 `tileScale`（整格收小归缩没段），也不产出 `glowRadius` / `glowAlpha`（建筑生成段仍消费这两个字段）。
 */
export function hexPulseFx(seconds: number): IZCHexFlipFx {
    const elapsed = seconds > 0 ? seconds : 0;
    const progress = Math.min(1, elapsed / HEX_PULSE_WAVE_SECONDS);
    // 逐帧等宽：floor(progress × 帧数)；用 round 会让第 0 帧只占半拍。
    const frame = progress >= 1
        ? HEX_PULSE_FRAME_HIDDEN
        : Math.min(HEX_PULSE_FRAME_COUNT - 1, Math.floor(progress * HEX_PULSE_FRAME_COUNT));
    return {
        hidden: false,
        tileLift: 0,
        tileFlip: 1,
        tileScale: 1,
        buildingPopScale: 0,
        glowRadius: 0,
        glowAlpha: 0,
        pulsePhase: progress,
        pulseFrame: frame,
    };
}

/**
 * 塌陷轴：0 = 完好，1 = 收到底。压扁看 flip，缩没看 scale。
 * 底部光的亮灭与帧序只吃这一根轴，两种收场共用同一套逻辑。
 */
export function hexCollapseProgress(tileFlip: number, tileScale: number): number {
    if (tileScale < 1) return clamp01((1 - tileScale) / (1 - HEX_SHRINK_MIN_SCALE));
    return clamp01(1 - tileFlip);
}

/**
 * 由 `tileLift` / `tileFlip` 反推收场进度（底光序列帧没有自己的时钟）。
 * 抬升段按 `tileLift` 归一化；有 flip 变化时从 `HEX_FLIP_RISE_RATIO` 起接着走。
 * ⚠️ 缩没段没有 flip 变化，调用方必须传 `hexCollapseProgress` 换出的等价 flip。
 */
export function hexFlipFoldProgress(tileLift: number, tileFlip: number): number {
    if (tileFlip >= 1) return HEX_FLIP_RISE_RATIO * clamp01(tileLift / HEX_FLIP_LIFT_PIXELS);
    return HEX_FLIP_RISE_RATIO + (1 - HEX_FLIP_RISE_RATIO) * (1 - clamp01(tileFlip));
}

// ── 开口补光 / 地面光斑（对局与领地共用的观感参数） ───────────────────────────

/** 开口光峰值强度；序列帧版本只用它判断是否点亮（> 0）。 */
const HEX_FLIP_GROUND_GLOW = 0.9;

/** 收到底前，collapseFlip 低于这段值时让光带平滑退场。 */
const HEX_FLIP_GROUND_GLOW_FADE_COS = 0.35;

/** GroundGlow 的基准 y（格心局部坐标）；点亮时在此基础上减去抬升量。 */
export const HEX_FLIP_GLOW_MASK_OFFSET_Y = 24;

/** GroundGlow 序列帧的统一透明度 0~255。 */
export const HEX_FLIP_GROUND_GLOW_ALPHA = 235;

/**
 * 地面光斑强度：随抬升量亮起，collapseFlip 低于 `HEX_FLIP_GROUND_GLOW_FADE_COS` 后 smoothstep 归零，
 * 免得收到底时留一块悬空亮片。压扁收场直接传 `tileFlip`，缩没收场传 `hexCollapseProgress` 的等价 flip。
 * ⚠️ 当前两边 `tileLift` 都恒 0 ⇒ 全程不亮，是「原地」口径的自洽结果；两个视图必须都走这里。
 */
export function hexFlipGroundGlowStrength(
    tileLift: number,
    collapseFlip: number,
    smooth: (progress: number) => number,
): number {
    const fade = clamp01(collapseFlip / HEX_FLIP_GROUND_GLOW_FADE_COS);
    return HEX_FLIP_GROUND_GLOW * clamp01(tileLift / HEX_FLIP_LIFT_PIXELS) * smooth(fade);
}
