/**
 * 主线任务入口的「可领取」特效：边缘呼吸光 2px + 循环间歇的白色刷光 + 图标冒出的绿色上升粒子
 * + 沿边框顺时针巡护的绿色流光。
 *
 * 需求 2026-12-08（第 148 批，附主城截图）：
 * > 任务已完成，可领取奖励时整个 UI 边缘呼吸光 2px 加循环间歇的白色刷光。
 *
 * 需求 2026-12-09（第 170 批，附主城截图，红框圈住入口那颗图标）：
 * > 任务完成，任务icon冒出绿色粒子，上升消失动画，粒子消失最高点比红光上边缘高7px
 *
 * 需求 2026-12-10（第 174 批，附领地任务框截图）：
 * > 领地中的任务框 任务完成时，再加一个 播放流光 围绕着UI边顺时针 巡护移动的效果
 * > （和 快速寻敌按钮实现过的效果一致，不是现在这个美术资源特效）只是颜色改成绿色
 *
 * 只有四件事，别再加：
 * | 元素 | 长什么样 | 这里怎么落 |
 * | :-- | :-- | :-- |
 * | 边缘呼吸光 | 一整圈 2px 的描边，亮度像呼吸一样一涨一落，不闪 | `roundRect` + `stroke` 画一次，逐帧只改 `UIOpacity` |
 * | 白色刷光 | 一道白光从一边斜着扫过去，扫完停一会儿再来 | 三层竖条画一次，逐帧只挪节点 `x`，歇段 `active=false` |
 * | 绿色上升粒子 | 从入口那颗图标往上冒绿点，越升越淡，到顶消失 | 一个 `Graphics` 每帧重画 ≤7 颗小圆（见 {@link MAIN_TASK_SPARK}） |
 * | 绿色绕边流光 | 一条 150px 的绿色彗尾沿边框**顺时针**巡护，不停 | 一个 `Graphics` 每帧重画 25 段线 + 圆角封口（见 {@link MAIN_TASK_EDGE_PATROL}） |
 *
 * ## 「粒子消失最高点」怎么量（第 170 批）
 *
 * 需求给的是**相对量**：「比红光上边缘高 7px」。这里的「红光」就是上面那层边缘呼吸光的**可见外缘**：
 * 描边路径是以 `edgeInset` 往里收的圆角矩形，柔晕 `edgeGlowWidth` 居中压在路径上 ⇒ 可见外缘
 * ＝ `height/2 - edgeInset + edgeGlowWidth/2`（66 高时 = 33 - 1 + 3 = **35**，比入口顶边还高 2px）。
 * 粒子消失的最高点 = 这个外缘再 +7 ⇒ **42**（入口顶边往上 9）。见 {@link taskSparkPeakY}。
 *
 * ## 照 `ChestEntryFx` / `QuickFindIdleFx` 的同一套约束（改之前先读它们）
 *
 * 1. **不用 `cc.tween`**：入口会被引导、弹窗遮罩、切页反复 `active=false`，tween 在收起之后
 *    仍会写属性。这里由 `MainTaskEntry.update(dt)` 每帧调 {@link step}。
 * 2. **不新增美术、不改 prefab**：描边与光带全用 `Graphics` 现画，两个节点在构造时
 *    `insertChild` 进去，`MainTaskEntry.prefab` 一个字节没动。
 * 3. **亮度不靠重画**：`Graphics` 的 `strokeColor` / `fillColor` 一改就要重建顶点，
 *    而这里每帧只是整体变亮变淡 ⇒ 颜色与 alpha 在构造时画死，呼吸走 `UIOpacity.opacity`。
 *
 * ## 三条静默失效（改之前必看）
 *
 * 1. **刷光必须被底图像素裁剪**（2026-12-09 第 160 批，用户：「刷光范围超出了 UI 的大小，
 *    空白像素的地方不能刷光」）。带子是 `Graphics` 画的矩形，几何上再怎么收都只是**近似**矩形：
 *    入口四角是圆角、`mt_entry_tab` 四周还有半透明边，斜带扫到两端时必然压到「没有像素」的地方。
 *    ⇒ 光带套一层 `Mask`（`SPRITE_STENCIL`，模板就是入口底图 `Bg` 的帧）：只在 alpha > 0 的像素处出光。
 *    构造顺序照 `ChestEntryFx.applySweepStencil`（先 `active = false` 再挂 `Mask`，否则 `onLoad`
 *    会拿默认的 `GRAPHICS_RECT` 建 `Graphics`，遮罩退化成矩形且模板图被当普通图渲染）。
 * 2. **刷光必须在文字与图标之下**：白光扫过白字会把字洗掉。遮罩容器插在 `Bg` 之后、
 *    `Icon` / `Label` 之前 ⇒ 光带从内容后面穿过去。
 * 3. **`UIOpacity` 是整层统一 alpha**：主描边与外晕的强弱差要烘在两笔 stroke 的 alpha 里
 *    （255 / 78），不能指望逐帧分别设 —— 那样只能二选一。
 *
 * ## 与入口其它状态的分工
 *
 * | 通道 | 谁在写 |
 * | :-- | :-- |
 * | 根节点 `active` | `MainTaskEntry.applySnapshot`（引导未解锁 / 没配任务时整颗隐藏） |
 * | `Label.string` / `RedDot` | `MainTaskEntry.applySnapshot` |
 * | **子节点** `active` / `position` / `UIOpacity` | 本类 |
 *
 * 所以这里绝不碰根节点的 `position` / `scale` / `angle` / `active`。
 */
import { Color, Graphics, Mask, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';
import {
    roundedRectCapPath,
    roundedRectOf,
    roundedRectPerimeter,
    roundedRectPointAt,
    type IRoundedRect,
} from '../../core/math/RoundedRectPath';

/** 秒表绕回阈值（秒）：常驻动效可能跑很久，超过一小时折回，浮点精度不退化。 */
const ELAPSED_WRAP_SECONDS = 3600;

/** 特效的时间轴与幅度（视图参数，与 `CHEST_ENTRY_FX` / `QUICK_FIND_IDLE` 同一分工）。 */
export const MAIN_TASK_CLAIM_FX = {
    /** 边缘呼吸：亮度（0..255 的 alpha）区间与周期。下限 72（约 28%）—— 再高就看不出起伏。 */
    edgePeriod: 1.8,
    edgeAlphaMin: 72,
    edgeAlphaMax: 255,
    /** 需求写明「2px」：主描边线宽就是 2，不随呼吸变粗变细。 */
    edgeLineWidth: 2,
    /** 外侧柔晕：比主描边宽、比主描边淡，只负责让 2px 不发硬。 */
    edgeGlowWidth: 6,
    edgeGlowAlpha: 78,
    /** 描边整体往里收 1px：贴在底图可见边缘的内侧，避免压在抗锯齿的半透明边上发糊。 */
    edgeInset: 1,
    /** 底图四角实测半径约 4px（`mt_entry_tab.png` 第 0 行首个不透明像素在 x=3），描边取 5 更贴。 */
    edgeRadius: 5,

    /** 刷光：一个周期里真正在扫的比例（其余时间是「扫完了，停一下」）。 */
    sweepPeriod: 3.2,
    sweepBandRatio: 0.34,
    sweepFadeRatio: 0.2,
    sweepAlphaMax: 176,
    /** 带子倾角（度）与三层宽度 / alpha 系数（宽 → 窄、弱 → 强，柔边靠叠）。 */
    sweepAngleDeg: -16,
    sweepBands: [[26, 0.26], [15, 0.55], [7, 1]] as readonly (readonly [number, number])[],
    /** 带高占框高的比例。倾斜后包围盒 = `w·sin + h·cos`，0.9×66 ⇒ 26·0.276 + 59.4·0.961 ≈ 64.3 < 66。 */
    sweepHeightRatio: 0.9,
    /** 行程两端各超出半宽多少（带半宽 26 + 余量）：从框外扫进来，扫出框外再消失。 */
    sweepOverrun: 34,
    /**
     * 遮罩的 alpha 阈值：底图里 alpha > 这数的像素才允许出光。
     *
     * 取 0.1（引擎默认）：`mt_entry_tab` 是硬边图，抗锯齿只占一两圈像素；调高会把圆角与描边
     * 边缘的软像素啃掉，读成「光带被削了一圈」。
     */
    sweepAlphaThreshold: 0.1,

    /** 描边暖金（与宝箱入口同族 —— 「可领取」在主城里统一读成金色）。 */
    rgb: [255, 214, 128] as readonly [number, number, number],
    /** 需求明确「白色刷光」，别改成金色（会和描边糊成一片）。 */
    sweepRgb: [255, 255, 255] as readonly [number, number, number],
} as const;

/**
 * 「任务完成」时从入口图标往上冒的**绿色粒子**（2026-12-09 第 170 批）。
 *
 * 需求原话：
 * > 任务完成，任务icon冒出绿色粒子，上升消失动画，粒子消失最高点比红光上边缘高7px
 *
 * 一颗粒子的三段：**冒出**（在图标下半截淡入、由小变大）→ **上升**（末段减速，顺带左右飘）→
 * **到顶消失**（透明度归零，圆心停在 `峰值 - 半径`，于是它最上那个像素正好压在峰值上）。
 *
 * 🔴 `peakAboveEdgeGlowPx` 是需求给的相对量，量的是**边缘呼吸光的可见外缘**（不是入口顶边、
 * 也不是图标框）：66 高时外缘在 35、粒子峰值在 42。改描边宽度 / inset 会让这个基准跟着动 ——
 * 别把 42 写死成常量，走 {@link taskSparkPeakY} 算。
 */
export const MAIN_TASK_SPARK = {
    /** 同屏颗数：按 `index / count` 错相位 ⇒ 一颗接一颗冒，不是一口气全冒。 */
    count: 7,
    /** 一颗从冒出到消失的时长（秒）。 */
    lifeSeconds: 1.2,
    /** 出生点横向铺开：图标半宽再乘这个比例（0.6 ⇒ ±14.4px，落在 48 宽的图标里）。 */
    birthSpreadRatio: 0.6,
    /** 出生点纵向：图标半高乘这个比例（负数 ⇒ 从图标下半截冒，不糊住图标本体）。 */
    birthOffsetRatio: -0.3,
    /** 上升末段减速（1 ⇒ 二次缓出，0 ⇒ 匀速）。「飘上去」不能是「被弹上去」。 */
    easeOut: 1,
    /** 横向飘摆幅度（px）。相位与错峰同源，屏上不会同步摆。 */
    driftPx: 3.5,
    /** 半径区间（px，**亮芯**的半径）：再小看不见，再大就从「粒子」读成「球」。 */
    radiusMin: 1.6,
    radiusMax: 3,
    /**
     * 外圈柔绿（暗一档）的半径倍数与 alpha 系数。
     *
     * 为什么一圈不够：粒子从图标头顶冒出时会**压在地图草皮上**（草皮约 `rgb(139,209,91)`），
     * 而「绿色粒子」与草皮同色系 —— 只有一颗亮绿点的话，最上面那 9px 几乎看不见。
     * 芯亮 + 外圈暗，深浅两头都有对比，绿底、深灰底（入口面板 `rgb(75,75,75)`）都读得出来。
     */
    haloRadiusScale: 1.9,
    haloAlphaScale: 0.55,
    /** 出生那一小段「由小变大」占寿命的比例。 */
    growInRatio: 0.3,
    /** 淡入 / 淡出各占寿命的比例（之和必须 < 1，中间留一段满亮）。 */
    fadeInRatio: 0.16,
    fadeOutRatio: 0.62,
    /** 单颗最大 alpha（不拉满：整条粒子流要透，别糊成一块绿）。 */
    alphaMax: 235,
    /** 🔴 消失最高点比边缘光的**可见外缘**再高 7px（需求原话）。 */
    peakAboveEdgeGlowPx: 7,
    /** 亮芯：偏白的绿（压在草皮上还能一眼看见，又不至于读成白点）。 */
    rgb: [212, 255, 176] as readonly [number, number, number],
    /** 外圈：饱和的深绿，只负责在浅底上把轮廓描出来。 */
    haloRgb: [88, 206, 84] as readonly [number, number, number],
} as const;

/**
 * 「可领取」时沿入口边缘**顺时针巡护**的绿色流光（2026-12-10 第 174 批）。
 *
 * 需求原话（附领地任务框截图）：
 * > 领地中的任务框 任务完成时，再加一个 播放流光 围绕着UI边顺时针 巡护移动的效果
 * > （和 快速寻敌按钮实现过的效果一致，不是现在这个美术资源特效）只是颜色改成绿色
 *
 * 「和快速寻敌实现过的效果一致」＝ 用 `Graphics` 现画的彗尾（`main/QuickFindIdleFx` 那套），
 * 不是那颗按钮**现在**挂的美术循环动画（`ArenaRoot` 里的 spine）。几何两处共用
 * `core/math/RoundedRectPath`：弧长参数化、顶部中点起手、顺时针匀速、转角不跳。
 *
 * 与 `MAIN_TASK_CLAIM_FX` 是**两条独立的时间轴**（呼吸 1.8s / 刷光 3.2s / 绕边 5.6s），
 * 互不牵连：绕边一直在走，呼吸与刷光照旧。
 */
export const MAIN_TASK_EDGE_PATROL = {
    /**
     * 彗尾长度（px）。221×66 的框周长约 566，150 ≈ 四分之一圈 ——
     * 与快速寻敌（195 / 755 ≈ 26%）同比例，长度看着才「一样」。
     */
    trailPx: 150,
    /** 绕一圈的时间（秒）。慢一点才像「巡护」，不是「追着跑」。 */
    cycleSeconds: 5.6,
    /** 描边中心相对入口边缘内缩多少（px）：压在底图那条深色描边上，不糊到框外。 */
    insetPx: 2,
    /**
     * 亮芯线宽 / 外晕线宽（px）。
     *
     * 快速寻敌是 15 / 18（114 高）；这里框只有 66 高，按比例收到 8 / 11
     * （= 芯 8 + 单边虚化 1.5×2），否则一条光就占掉框高的四分之一。
     */
    coreWidthPx: 8,
    haloWidthPx: 11,
    /** 外晕相对亮芯的亮度（同色，只降 alpha）。 */
    haloAlpha: 0.34,
    /** 彗尾**头部封口**的圆角半径（px）：`Graphics` 没有 `lineCap`，不封口就是一块方砖。 */
    headRadiusPx: 3,
    /** 彗尾切几段画：150 ÷ 25 = 6px 一段（≤6px 才在圆角上看不出折角）。 */
    segments: 25,
    /** 绿色（需求原话「颜色改成绿色」）：比草皮更亮一档，压在绿色图标底板上仍能读出来。 */
    rgb: [176, 255, 150] as readonly [number, number, number],
} as const;

/**
 * 绕边流光的描边矩形：入口尺寸各边内缩 `insetPx`，圆角沿用底图那档（`edgeRadius`，随内缩同比缩小）。
 *
 * 与边缘呼吸光**同一条路径**（同一 inset 口径的圆角矩形）⇒ 绿光正好压在金光上，
 * 不会出现「两层光圈套在一起」。
 */
export function taskEdgePatrolRect(width: number, height: number): IRoundedRect {
    return roundedRectOf(width, height, MAIN_TASK_EDGE_PATROL.insetPx, MAIN_TASK_CLAIM_FX.edgeRadius);
}

/** 流光头此刻在周长上的位置（弧长 px）；`elapsed` 为负 / 非法 ⇒ 0（从顶部中点起手）。 */
export function taskEdgePatrolHeadAt(elapsed: number, rect: IRoundedRect): number {
    const total = roundedRectPerimeter(rect);
    if (!(total > 0)) return 0;
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    const phase = (seconds / MAIN_TASK_EDGE_PATROL.cycleSeconds) % 1;
    return phase * total;
}

/**
 * 彗尾亮度：`t = 0` 是头（1）、`t = 1` 是尾端（0）。
 *
 * 与快速寻敌同一条 `(1−t)^1.35`：线性尾巴在 150px 上会读成「一条灰带」，
 * 指数让亮度集中在头两成，尾巴淡出更自然（同时保住整段都有光，不是一颗跑动的亮点）。
 */
export function taskEdgePatrolAlphaAt(t: number): number {
    return Math.pow(1 - clamp01(t), 1.35);
}

/** 一颗粒子的固定出生信息（构造时算一次，逐帧只读）。 */export interface ITaskSparkHome {
    /** 相对入口中心的出生横坐标。 */
    readonly x: number;
    /** 相对入口中心的出生纵坐标。 */
    readonly y: number;
    /** 该颗的**最大**半径 —— 决定它停在哪儿（圆心峰值 = 峰值线 − 半径）。 */
    readonly radius: number;
}

/**
 * 粒子消失的最高点（相对入口中心，向上为正）。
 *
 * ＝ 边缘光的可见外缘 + `peakAboveEdgeGlowPx`。外缘推导：描边路径以 `edgeInset` 往里收
 * （路径顶在 `height/2 - inset`），柔晕 `edgeGlowWidth` 居中压在路径上 ⇒ 再往外半个柔晕宽。
 */
export function taskSparkPeakY(height: number): number {
    const spec = MAIN_TASK_CLAIM_FX;
    const half = Math.max(0, Number.isFinite(height) ? height : 0) / 2;
    const glowEdge = half - spec.edgeInset + spec.edgeGlowWidth / 2;
    return glowEdge + MAIN_TASK_SPARK.peakAboveEdgeGlowPx;
}

/**
 * 出生点：横向在图标范围内均分（不是随机 —— 随机点每帧会跳），半径按黄金比错开。
 *
 * `iconX` / `iconY` / `iconWidth` / `iconHeight` 就是入口 `Icon` 子节点的位置与尺寸
 * （线上 48×44 @ (-77, 0)）；拿不到时调用方传 0，粒子就从入口中心冒。
 */
export function taskSparkHomes(
    iconX: number, iconY: number, iconWidth: number, iconHeight: number,
    count: number = MAIN_TASK_SPARK.count,
): readonly ITaskSparkHome[] {
    const spec = MAIN_TASK_SPARK;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const centerX = Number.isFinite(iconX) ? iconX : 0;
    const centerY = Number.isFinite(iconY) ? iconY : 0;
    const halfWidth = Math.max(0, Number.isFinite(iconWidth) ? iconWidth : 0) / 2;
    const halfHeight = Math.max(0, Number.isFinite(iconHeight) ? iconHeight : 0) / 2;
    const spread = halfWidth * spec.birthSpreadRatio;
    const homes: ITaskSparkHome[] = [];
    for (let index = 0; index < total; index += 1) {
        // 0..n-1 均分到 -1..1（n=1 时落在正中），两端对着图标左右边，屏上是一排而不是一束。
        const slot = total === 1 ? 0 : (index / (total - 1)) * 2 - 1;
        // 黄金比取余 ⇒ 半径大小不按顺序递增，也不会两颗挨着一样大。
        const jitter = (index * 0.6180339887) % 1;
        homes.push({
            x: centerX + spread * slot,
            y: centerY + halfHeight * spec.birthOffsetRatio,
            radius: spec.radiusMin + (spec.radiusMax - spec.radiusMin) * jitter,
        });
    }
    return homes;
}

/** 某一刻某颗粒子的姿态（相对入口中心的坐标，已含上升与飘摆）。 */
export interface ITaskSparkPose {
    readonly x: number;
    readonly y: number;
    /** 亮芯半径。 */
    readonly radius: number;
    /** 外圈柔绿半径（= 芯 × `haloRadiusScale`）—— 「消失最高点」按**这一圈**量。 */
    readonly outerRadius: number;
    /** 0..1；周期端点正好是 0（那时它已经在峰值线上、看不见了）。 */
    readonly alphaRatio: number;
}

/**
 * 一颗粒子在 `elapsed` 时刻的位置 / 半径 / 透明度。
 *
 * 🔴 「消失最高点」靠**几何**保证，不靠观感：每颗的圆心终点都是 `峰值 - 外圈半径`，
 * 所以 `t → 1` 时它最外面那个像素刚好压在峰值线上，而那时 `alphaRatio → 0`。
 * 量外圈不量芯：外圈虽然淡，仍然是屏上真正「最上面」的那点绿。
 */
export function taskSparkPoseAt(
    index: number, elapsed: number, home: ITaskSparkHome, peakY: number,
    count: number = MAIN_TASK_SPARK.count,
): ITaskSparkPose {
    const spec = MAIN_TASK_SPARK;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
    const radius = Math.max(0, Number.isFinite(home.radius) ? home.radius : 0);
    const homeX = Number.isFinite(home.x) ? home.x : 0;
    const homeY = Number.isFinite(home.y) ? home.y : 0;
    const outer = radius * spec.haloRadiusScale;
    if (!Number.isFinite(elapsed) || elapsed < 0) {
        return { x: homeX, y: homeY, radius: radius * 0.55, outerRadius: outer * 0.55, alphaRatio: 0 };
    }
    const phase = (i % total) / total;
    const t = ((elapsed / spec.lifeSeconds) + phase) % 1;

    const peak = Number.isFinite(peakY) ? peakY : homeY;
    const travel = Math.max(0, peak - outer - homeY);
    const eased = spec.easeOut >= 1 ? 1 - (1 - t) * (1 - t) : t;
    const grow = 0.55 + 0.45 * clamp01(spec.growInRatio > 0 ? t / spec.growInRatio : 1);
    return {
        // 飘摆与错峰同源（都用 `phase`）⇒ 相邻两颗不会同步左右摆。
        x: homeX + spec.driftPx * Math.sin(2 * Math.PI * (t + phase)),
        y: homeY + travel * eased,
        radius: radius * grow,
        outerRadius: outer * grow,
        alphaRatio: Math.min(clamp01(t / spec.fadeInRatio), clamp01((1 - t) / spec.fadeOutRatio)),
    };
}

/** 0..1 的呼吸值（余弦，两端平缓）；`phase` 是 0..1 的错相位量。 */
export function taskClaimBreath(elapsed: number, period: number = MAIN_TASK_CLAIM_FX.edgePeriod, phase = 0): number {
    if (!Number.isFinite(elapsed) || !Number.isFinite(period) || period <= 0) return 0;
    const t = ((elapsed / period) + (Number.isFinite(phase) ? phase : 0)) % 1;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
}

/** 刷光某一刻的扫动进度与不透明度比例。 */
export interface ITaskClaimSweep {
    /** 0..1 的扫动进度（`1` = 已扫完，停在终点外）。 */
    readonly progress: number;
    /** 0..1；扫动之外的时段是 0（带子收起，不是停在框外发亮）。 */
    readonly alphaRatio: number;
}

/** 刷光：小段淡入 → 匀速扫过 → 淡出，然后歇到下一周期。 */
export function taskClaimSweepAt(elapsed: number): ITaskClaimSweep {
    const spec = MAIN_TASK_CLAIM_FX;
    if (!Number.isFinite(elapsed) || elapsed < 0) return { progress: 0, alphaRatio: 0 };
    const cycle = (elapsed % spec.sweepPeriod) / spec.sweepPeriod;
    if (cycle >= spec.sweepBandRatio) return { progress: 1, alphaRatio: 0 };
    const progress = clamp01(cycle / spec.sweepBandRatio);
    const fade = spec.sweepFadeRatio;
    const alphaRatio = Math.min(clamp01(progress / fade), clamp01((1 - progress) / fade));
    return { progress, alphaRatio };
}

/**
 * 刷光节点在 `progress` 时刻的横坐标（相对入口中心）。
 *
 * 从 `−width/2 − overrun` 走到 `+width/2 + overrun`：起手在框外，
 * 扫到框外才淡出，屏上不会出现「光带凭空贴在左边边缘」。
 */
export function taskClaimSweepXOf(width: number, progress: number): number {
    const half = Math.max(0, Number.isFinite(width) ? width : 0) / 2;
    const overrun = MAIN_TASK_CLAIM_FX.sweepOverrun;
    const t = clamp01(Number.isFinite(progress) ? progress : 0);
    return -half - overrun + (half * 2 + overrun * 2) * t;
}

/**
 * 入口「可领取」特效。挂在 `MainTaskEntry` 根节点上，由 `MainTaskEntry.update(dt)` 推进。
 *
 * 不是可领取时三层 `active = false`（不跑绘制、不写 opacity），`setClaimable` 幂等。
 */
export class MainTaskClaimFx {
    private readonly root: Node;
    /** 边缘描边层（最上：只占边缘一圈，不压内容）。 */
    private readonly edgeNode: Node;
    private readonly edgeOpacity: UIOpacity;
    /** 白色刷光的遮罩容器（`Mask` + 模板 `Sprite` 挂在它身上，插在 `Bg` 之后）。 */
    private readonly sweepMaskNode: Node;
    /** 白色刷光层（遮罩容器的子节点 ⇒ 只在底图有像素的地方出光）。 */
    private readonly sweepNode: Node;
    private readonly sweepOpacity: UIOpacity;
    /** 绿色上升粒子层（每帧重画 ≤7 个小圆，压在图标与文字之上、红点之下）。 */
    private readonly sparkNode: Node;
    private readonly sparkGraphics: Graphics;
    /** 绿色绕边流光层（每帧重画一条 150px 的彗尾，顺时针巡护）。 */
    private readonly patrolNode: Node;
    private readonly patrolGraphics: Graphics;
    /** 绕边流光的描边矩形（构造时按入口尺寸算一次）。 */
    private readonly patrolRect: IRoundedRect;
    /** 出生点 + 各自的最大半径（构造时按 `Icon` 的位置 / 尺寸算一次）。 */
    private readonly sparkHomes: readonly ITaskSparkHome[];
    private readonly width: number;
    private readonly height: number;
    /** `Graphics.strokeColor` / `fillColor` 的 setter 是**拷贝** ⇒ 实例复用，只改成员。 */
    private readonly ink = new Color();
    private elapsed = 0;
    private claiming = false;
    private disposed = false;

    constructor(entry: Node) {
        this.root = entry;
        const transform = entry.getComponent(UITransform);
        this.width = transform ? Math.max(0, transform.width) : 0;
        this.height = transform ? Math.max(0, transform.height) : 0;

        // ① 刷光：插在 `Bg`（index 0）之后 ⇒ 压在底图上、图标与文字之下。
        //    白光扫过白字会把字洗掉，所以这一层的兄弟序不能往后再排。
        //    外面再套一层「底图像素」遮罩：带子是矩形，几何收敛只是近似，圆角 / 半透明边上
        //    仍会画出没有像素的光（用户 12-08 批：「空白像素的地方不能刷光」）。
        this.sweepMaskNode = this.createNode('TaskFxSweepMask', 1, this.width, this.height);
        this.applySweepStencil(this.sweepMaskNode, this.bgFrameOf(entry));
        this.sweepNode = this.createNode('TaskFxSweep', 0, this.width, this.height, this.sweepMaskNode);
        this.sweepNode.angle = MAIN_TASK_CLAIM_FX.sweepAngleDeg;
        this.drawSweep(this.sweepNode.addComponent(Graphics));
        this.sweepOpacity = this.sweepNode.addComponent(UIOpacity);

        // ② 边缘描边：压在最上面。图标（x=-77）、红点（x=91）都在框内，描边只走边缘一圈，
        //    不会盖住它们；反过来说，插在图标之下也看不出来 —— 但放最上少一次「谁盖谁」的猜。
        this.edgeNode = this.createNode('TaskFxEdge', 2, this.width, this.height);
        this.drawEdge(this.edgeNode.addComponent(Graphics));
        this.edgeOpacity = this.edgeNode.addComponent(UIOpacity);

        // ③ 绿色上升粒子：压在图标与文字之上（它就在图标头顶那片），但**必须在 `RedDot` 之前**。
        //    第 155 批把红点钉成「最后一个子节点」—— 粒子是往上飞的，插到红点之后会盖住那颗徽标。
        this.sparkNode = this.createNode(
            'TaskFxSparks', Math.max(0, entry.children.length - 1), this.width, this.height,
        );
        this.sparkGraphics = this.sparkNode.addComponent(Graphics);
        this.sparkHomes = this.sparkHomesOf(entry);

        // ④ 绿色绕边流光：压在图标与文字之上（它走的是框边缘，不进内容区），
        //    同样排在 `RedDot` 之前 —— 红点恒为最后一个子节点这条守卫不能破。
        this.patrolRect = taskEdgePatrolRect(this.width, this.height);
        this.patrolNode = this.createNode(
            'TaskFxPatrol', Math.max(0, entry.children.length - 1), this.width, this.height,
        );
        this.patrolGraphics = this.patrolNode.addComponent(Graphics);

        this.applyVisible(false);
    }

    /** 供用例读取：当前是否在播。 */
    get isPlaying(): boolean {
        return this.claiming;
    }

    /**
     * 开关特效（幂等）。`true` = 任务已完成待领取（`IMainTaskSnapshot.canClaim`）。
     *
     * 起播从 0 号相位重新开始：刚变成可领的那一下要从「最暗的呼吸起点 + 光带在框外」起手，
     * 接着上一段会读成「亮了一下就没动静」。
     */
    setClaimable(active: boolean): void {
        if (this.disposed) return;
        const claiming = active === true;
        if (this.claiming === claiming) return;
        this.claiming = claiming;
        this.elapsed = 0;
        this.applyVisible(claiming);
        if (claiming) this.applyFrame(0);
    }

    /** 逐帧推进（由 `MainTaskEntry.update` 调用）。没在播 / 不在树上时完全不画。 */
    step(deltaTime: number): void {
        if (this.disposed || !this.claiming) return;
        // 引导、弹窗遮罩、切页都会把入口 `active=false` —— 那时停表也停画，
        // 再出现时从原相位继续（常驻动效不该因为被挡过一次就跳一下）。
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    /** 入口销毁时拆掉（节点随入口一起销毁；这里只是把引用清干净）。 */
    dispose(): void {
        this.disposed = true;
        this.claiming = false;
    }

    // ============================================================
    // 逐帧
    // ============================================================

    private applyFrame(elapsed: number): void {
        const spec = MAIN_TASK_CLAIM_FX;

        // ① 边缘呼吸：只改整层 opacity，描边本身不重画
        const breath = taskClaimBreath(elapsed, spec.edgePeriod);
        const edgeAlpha = spec.edgeAlphaMin + (spec.edgeAlphaMax - spec.edgeAlphaMin) * breath;
        this.edgeOpacity.opacity = Math.round(clamp01(edgeAlpha / 255) * 255);

        // ② 刷光：挪节点 + 整层淡入淡出；歇段整层收起
        const sweep = taskClaimSweepAt(elapsed);
        this.sweepNode.setPosition(taskClaimSweepXOf(this.width, sweep.progress), 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.sweepOpacity.opacity = Math.round(clamp01(sweep.alphaRatio) * 255);
        } else {
            this.sweepNode.active = false;
        }

        // ③ 绿色上升粒子：颗数 / 半径 / 透明度各不相同 ⇒ 每帧整层重画（与 `ChestEntryFx.drawSparks` 同）
        this.drawSparks(elapsed);

        // ④ 绿色绕边流光：一条彗尾沿周长顺时针走，同样每帧重画（线段数固定，不随帧率变）
        this.drawPatrol(elapsed);
    }

    // ============================================================
    // 画（构造时一次；粒子每帧）
    // ============================================================

    /** 边缘描边：两笔同形 —— 6px 淡柔晕垫底、2px 亮描边压上，读起来才是「发光边」而不是「画了个框」。 */
    private drawEdge(graphics: Graphics): void {
        const spec = MAIN_TASK_CLAIM_FX;
        const inset = spec.edgeInset;
        const width = Math.max(1, this.width - inset * 2);
        const height = Math.max(1, this.height - inset * 2);
        graphics.clear();

        graphics.lineWidth = spec.edgeGlowWidth;
        this.applyStroke(graphics, spec.rgb, spec.edgeGlowAlpha);
        graphics.roundRect(-width / 2, -height / 2, width, height, spec.edgeRadius);
        graphics.stroke();

        graphics.lineWidth = spec.edgeLineWidth;
        this.applyStroke(graphics, spec.rgb, 255);
        graphics.roundRect(-width / 2, -height / 2, width, height, spec.edgeRadius);
        graphics.stroke();
    }

    /** 刷光带：三层不同宽度的竖条，宽度由外到内、alpha 由弱到强 ⇒ 近似柔边。 */
    private drawSweep(graphics: Graphics): void {
        const spec = MAIN_TASK_CLAIM_FX;
        const height = Math.max(1, this.height * spec.sweepHeightRatio);
        graphics.clear();
        for (const [width, alphaScale] of spec.sweepBands) {
            this.applyFill(graphics, spec.sweepRgb, spec.sweepAlphaMax * alphaScale);
            graphics.rect(-width / 2, -height / 2, width, height);
            graphics.fill();
        }
    }

    /**
     * 绿色上升粒子：每颗「外圈柔绿 + 亮芯」两个圆，位置 / 半径 / alpha 都随时间变 ⇒ 每帧 `clear` 重画。
     *
     * 圆形几何**落在峰值线以内**：圆心终点是 `峰值 - 外圈半径`（见 `taskSparkPoseAt`），
     * 所以「粒子消失的最高点」= `taskSparkPeakY(height)`，与需求那个 +7px 一一对应。
     */
    private drawSparks(elapsed: number): void {
        const spec = MAIN_TASK_SPARK;
        const graphics = this.sparkGraphics;
        graphics.clear();
        const peakY = taskSparkPeakY(this.height);
        const count = this.sparkHomes.length;
        for (let index = 0; index < count; index += 1) {
            const pose = taskSparkPoseAt(index, elapsed, this.sparkHomes[index], peakY, count);
            // 四舍五入到 0 的粒子是看不见的（与 `ChestEntryFx.drawSparks` 同一条）：
            // 比例曲线只在周期端点归零，这里必须按整数 alpha 再拦一道，别白画三角面。
            if (pose.alphaRatio <= 0) continue;
            const alpha = this.applyFill(graphics, spec.rgb, spec.alphaMax * pose.alphaRatio);
            if (alpha <= 0) continue;
            // 先外圈后芯：同节点内按绘制顺序叠，后画的芯压在柔绿上。
            if (pose.outerRadius > pose.radius) {
                this.applyFill(graphics, spec.haloRgb, spec.alphaMax * pose.alphaRatio * spec.haloAlphaScale);
                graphics.circle(pose.x, pose.y, pose.outerRadius);
                graphics.fill();
                this.applyFill(graphics, spec.rgb, spec.alphaMax * pose.alphaRatio);
            }
            graphics.circle(pose.x, pose.y, Math.max(0, pose.radius));
            graphics.fill();
        }
    }

    /**
     * 绿色绕边流光：从「头」往回铺 `trailPx` 的彗尾，每帧重画。
     *
     * 两遍同一条路径：先宽而淡的外晕（11px），再窄而亮的芯（8px）—— `Graphics` 没有模糊，
     * 这两遍就是「发光」的全部手段。每遍末尾补一块圆角封口：`stroke()` 端点恒为 butt，
     * 粗线走到头是一堵平头墙（只补芯的话外晕那两个直角会从两侧露出来）。
     *
     * 从**尾往头**倒着画：① 每段沿行进方向铺，最后一段终点正好落在头上；
     * ② 尾段几乎透明，先画它能让后画的头把它压住，接缝不会露成一格一格。
     */
    private drawPatrol(elapsed: number): void {
        const graphics = this.patrolGraphics;
        graphics.clear();
        const spec = MAIN_TASK_EDGE_PATROL;
        const head = taskEdgePatrolHeadAt(elapsed, this.patrolRect);
        const segments = spec.segments;
        const passes = [
            { width: spec.haloWidthPx, scale: spec.haloAlpha },
            { width: spec.coreWidthPx, scale: 1 },
        ] as const;
        for (const pass of passes) {
            graphics.lineWidth = pass.width;
            for (let index = segments - 1; index >= 0; index -= 1) {
                const t0 = index / segments;
                const t1 = (index + 1) / segments;
                const alpha = (taskEdgePatrolAlphaAt(t0) + taskEdgePatrolAlphaAt(t1)) * 0.5 * pass.scale;
                // 🔴 尾段不剔：150px 是需求给的量级，剔掉一段就少 6px，而且零报错。
                const from = roundedRectPointAt(head - spec.trailPx * t1, this.patrolRect);
                const to = roundedRectPointAt(head - spec.trailPx * t0, this.patrolRect);
                this.applyStroke(graphics, spec.rgb, alpha * 255);
                graphics.moveTo(from.x, from.y);
                graphics.lineTo(to.x, to.y);
                graphics.stroke();
            }
            // 头部封口：亮度取 `t = 0`（头那一拍，=1），与最后一段的 alpha 几乎一致，看不出接缝。
            this.fillPatrolCap(graphics, head, pass.width, pass.scale);
        }
    }

    /** 填一块「圆角矩形」封口（几何全在 `core/math/RoundedRectPath`，这里只管铺点 + fill）。 */
    private fillPatrolCap(graphics: Graphics, head: number, width: number, scale: number): void {
        const spec = MAIN_TASK_EDGE_PATROL;
        const path = roundedRectCapPath(head, width, this.patrolRect, spec.headRadiusPx);
        if (path.length < 3) return;
        this.applyFill(graphics, spec.rgb, taskEdgePatrolAlphaAt(0) * scale * 255);
        graphics.moveTo(path[0].x, path[0].y);
        for (let index = 1; index < path.length; index += 1) {
            graphics.lineTo(path[index].x, path[index].y);
        }
        // 回到起点再 fill：不依赖 `close()`，填充规则一样是「当前路径围成的区域」。
        graphics.lineTo(path[0].x, path[0].y);
        graphics.fill();
    }

    /** `strokeColor` 的 setter 是拷贝 ⇒ 复用一个 `Color`，只改成员。 */
    private applyStroke(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): void {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        ink.a = Math.round(clamp01(alpha / 255) * 255);
        graphics.strokeColor = ink;
    }

    /**
     * `fillColor` 同理。
     *
     * @returns 落到 0..255 的**整数** alpha（调用方靠它判断「这一刻画了也看不见」）。
     */
    private applyFill(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): number {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        const rounded = Math.round(clamp01(alpha / 255) * 255);
        ink.a = rounded;
        graphics.fillColor = ink;
        return rounded;
    }

    private createNode(name: string, index: number, width: number, height: number, parent: Node = this.root): Node {
        const node = new Node(name);
        node.layer = this.root.layer;
        // 尺寸显式给：`Graphics` 的几何不看 `contentSize`，但框一旦小于可见范围，
        // 合批 / 裁剪就可能把描边或光带切掉一半 ⇒ 照抄入口尺寸最省事。
        // 遮罩容器同理：`Sprite.SizeMode.CUSTOM` 按 `contentSize` 铺模板，给错就和底图错位。
        node.addComponent(UITransform).setContentSize(Math.max(0, width), Math.max(0, height));
        parent.insertChild(node, Math.min(index, parent.children.length));
        return node;
    }

    private applyVisible(visible: boolean): void {
        this.edgeNode.active = visible;
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
        this.sparkNode.active = visible;
        this.patrolNode.active = visible;
    }

    /**
     * 粒子的出生点：入口 `Icon` 子节点的位置与尺寸（线上 48×44 @ x=-77）。
     *
     * 找不到图标（美术换了控件 / 换了结构）就从入口中心冒：粒子仍会上升消失，
     * 只是不在图标头顶 —— 宁可位置退一步，也不拿死坐标去猜（换图后死坐标会落到文字上）。
     */
    private sparkHomesOf(entry: Node): readonly ITaskSparkHome[] {
        const icon = typeof entry.getChildByName === 'function' ? entry.getChildByName('Icon') : null;
        if (!icon) return taskSparkHomes(0, 0, 0, 0);
        const transform = icon.getComponent(UITransform);
        const position = icon.position;
        return taskSparkHomes(
            position ? position.x : 0,
            position ? position.y : 0,
            transform ? transform.width : 0,
            transform ? transform.height : 0,
        );
    }

    /**
     * 入口底图（`Bg`）的帧 —— 刷光遮罩的模板。
     *
     * 找不到（美术换了控件 / 没铺图）时返回 `null`：这时**不挂遮罩**，退化成原来的不裁剪。
     * 宁可不裁，也不拿一张假图去裁 —— 错位的模板会在圆角上啃掉一条边，比溢出的光带更难查。
     */
    private bgFrameOf(entry: Node): SpriteFrame | null {
        const bg = typeof entry.getChildByName === 'function' ? entry.getChildByName('Bg') : null;
        const sprite = bg ? bg.getComponent(Sprite) : null;
        return sprite ? sprite.spriteFrame : null;
    }

    /**
     * 给刷光容器挂「底图像素」遮罩（`Mask.SPRITE_STENCIL`），模板就是入口那张 `mt_entry_tab`。
     *
     * 模板 `Sprite` 由 `Mask` 接管：引擎在 `_createSprite()` 里把它的 `stencilStage` 设成
     * `ENTER_LEVEL` ⇒ 只写 stencil buffer、不写颜色，屏上不会多出一份底图。
     */
    private applySweepStencil(container: Node, frame: SpriteFrame | null): void {
        // 🔴 必须先停用容器，再 `addComponent(Mask)`（与 `ChestEntryFx.applySweepStencil` 同一条）。
        // `Mask` 在节点 active 时会当场跑 `onLoad`，那时 `_type` 还是默认的 `GRAPHICS_RECT`，
        // 它会建一个矩形 `Graphics` 并记进 `_graphics` —— 而 `subComp` 取的是 `_graphics || _sprite`，
        // **Graphics 优先**。之后再改成 `SPRITE_STENCIL` 也只会拿到那个矩形：遮罩退化成矩形，
        // 模板 `Sprite` 还会被当普通图渲染出来（屏上多一份入口底图）。全程不报错。
        container.active = false;
        if (!frame) return;
        const stencil = container.addComponent(Sprite);
        stencil.spriteFrame = frame;
        stencil.type = Sprite.Type.SIMPLE;
        stencil.sizeMode = Sprite.SizeMode.CUSTOM;
        stencil.trim = false;
        const mask = container.addComponent(Mask);
        mask.type = Mask.Type.SPRITE_STENCIL;
        mask.inverted = false;
        mask.alphaThreshold = MAIN_TASK_CLAIM_FX.sweepAlphaThreshold;
    }
}
