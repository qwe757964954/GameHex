/**
 * 气泡 / 手指 / 光圈描边的呼吸。绝对时间驱动，重渲染和帧率变化不会积累动画误差。
 *
 * `ringAlpha` 是描边的不透明度系数（0.55~1）：只缩放的话描边只是「变大变小」，
 * 加上透明度才像在呼吸（用户 2026-11-17 第 16 条 ③：卡牌那一步的描边要一直呼吸）。
 */
export function guideHintMotion(startedAt: number, now: number): { hintScale: number; handLift: number; ringAlpha: number } {
    const seconds = Math.max(0, now - startedAt) / 1000;
    const wave = (1 - Math.cos(seconds * Math.PI * 2 / 1.2)) / 2;
    return { hintScale: 1 + 0.025 * wave, handLift: 7 * wave, ringAlpha: 0.55 + 0.45 * wave };
}

/**
 * 双指缩放演示：一个动作 2s，放大 / 缩小交替，两个动作一个循环。
 *
 * 口径（用户 2026-12-04 第 2.1 条）：两圆向外扩散 = 【放大地图】，两圆相互靠近 = 【缩小地图】，
 * 各播 2s 交替循环，直到玩家真的捏合过（`completeCond = battleZoomed`）才进下一步。
 */
export const PINCH_HINT_PHASE_SECONDS = 2;

/** 两圆靠得最近 / 张得最开时，圆心到中线的距离（px，设计稿 720×1280）。 */
const PINCH_GAP_NEAR = 34;
const PINCH_GAP_FAR = 96;

export interface IGuidePinchMotion {
    /** 圆心到屏幕中线的水平距离；两圆对称摆在 `±gap`。 */
    readonly gap: number;
    /** true = 正在演示「放大」，文案也换成这一句。 */
    readonly zoomIn: boolean;
    /** 0~1 的整体不透明度：相位交界要换文案，边缘淡一下才不跳字。 */
    readonly alpha: number;
}

/**
 * 双指演示的逐帧取值。绝对时间驱动（与 {@link guideHintMotion} 同一套），重渲染不积累误差。
 *
 * 张合用余弦缓动而不是匀速：捏合手势本身就是「按下去—张开—松手」，匀速像机械臂在拉。
 */
export function pinchHintMotion(startedAt: number, now: number): IGuidePinchMotion {
    const seconds = Math.max(0, now - startedAt) / 1000;
    const phaseTime = seconds % (PINCH_HINT_PHASE_SECONDS * 2);
    const local = (phaseTime % PINCH_HINT_PHASE_SECONDS) / PINCH_HINT_PHASE_SECONDS;
    const zoomIn = phaseTime < PINCH_HINT_PHASE_SECONDS;
    const eased = (1 - Math.cos(local * Math.PI)) / 2;
    const span = PINCH_GAP_FAR - PINCH_GAP_NEAR;
    const gap = zoomIn ? PINCH_GAP_NEAR + span * eased : PINCH_GAP_FAR - span * eased;
    // 0.12 = 交界前后各 12% 的淡出淡入窗（2s × 0.12 ≈ 0.24s）。
    const edge = Math.min(local, 1 - local) / 0.12;
    return { gap, zoomIn, alpha: 0.35 + 0.65 * Math.min(1, edge) };
}

/** 宿主本地坐标里的一块轴对齐矩形（中心 + 半宽半高）。 */
export interface IGuideFocusRect {
    readonly x: number;
    readonly y: number;
    readonly halfWidth: number;
    readonly halfHeight: number;
}

/**
 * 把「主焦点 + 附加节点」并成一块外接矩形 —— 引导孔和光圈都用它。
 *
 * 为什么需要并：领地的关卡编号气泡（`1-1`）挂在 `StationBadgeLayer` 上、抬在建筑顶上方，
 * 和地块节点不是父子关系，只按地块算孔就会出现「气泡在圈外、圈挖在空地上」
 * （用户 2026-11-17 第 17 条：光圈要囊括 `1-1` 气泡）。并集是两者都圈住的唯一解。
 *
 * 入参为空 / 全是非法尺寸 ⇒ `null`，调用方按「没有孔」处理。
 */
export function unionGuideFocusRects(rects: readonly IGuideFocusRect[]): IGuideFocusRect | null {
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (const rect of rects) {
        if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue;
        if (!(rect.halfWidth > 0) || !(rect.halfHeight > 0)) continue;
        left = Math.min(left, rect.x - rect.halfWidth);
        right = Math.max(right, rect.x + rect.halfWidth);
        bottom = Math.min(bottom, rect.y - rect.halfHeight);
        top = Math.max(top, rect.y + rect.halfHeight);
    }
    if (!(right > left) || !(top > bottom)) return null;
    return { x: (left + right) / 2, y: (bottom + top) / 2, halfWidth: (right - left) / 2, halfHeight: (top - bottom) / 2 };
}

/** 对话条避开焦点及其手指、提示条，其余步骤沿用预制体位置。 */
export function guideDialogBottom(height: number, dialogHeight: number, defaultBottom: number,
    focusY: number, halfHeight: number): number {
    const bottom = defaultBottom - height / 2;
    const focusBottom = focusY - halfHeight - 24;
    const focusTop = focusY + halfHeight + 220;
    if (bottom > focusTop || bottom + dialogHeight < focusBottom) return defaultBottom;
    const above = focusTop + 16 + height / 2;
    if (above + dialogHeight <= height - 16) return above;
    return Math.max(16, focusBottom - 16 - dialogHeight + height / 2);
}

/**
 * 光圈上方那颗黄色气泡的文案；**返回空串 = 这一步不弹气泡**。
 *
 * 用户 2026-12-07：泛指的「点击高亮区域」删掉 —— 手指已经按在那一格上，气泡既重复，
 * 又在底栏上方糊一块黄牌子（5-1 点「卡牌」页签时最明显）。只有**说出了手指表达不出的信息**
 * 的几步才留文案：宝箱、关卡地块、拖拽卡牌、抽到的卡牌、任务入口。
 *
 * 改动前气泡是「兜底一句话」：任何没命中的焦点都落到「点击高亮区域」⇒ 4-2（关卡列表条目）、
 * 5-1（底栏卡牌页签）、5-2（卡牌列表）、5-3（升级按钮）四步都在重复手指的动作。
 */
export function guideFocusHintText(focusNode: string, requireAction: string): string {
    if (focusNode === 'Battle/DrawnCard') return '当前抽到的卡牌';
    if (requireAction === 'drag') return '拖拽卡牌到指定格子';
    if (focusNode.startsWith('Map/Chest')) return '点击打开宝箱';
    // 关卡地块（5-1 前的 4-1）：说「点击关卡」而不是泛指 —— 那一步要玩家花银币进战斗，
    // 地图上同款光圈有一堆，读「高亮区域」不知道该点哪个。
    if (focusNode.startsWith('Map/Level')) return '点击关卡';
    if (focusNode.startsWith('Map/Tile')) return '点击地图上的地块';
    // 8-1：高亮底栏的任务入口，让玩家自己点开主线任务面板（不再由引导代开）。
    if (focusNode === 'Main/TaskEntry') return '点击任务入口';
    return '';
}

/**
 * 立绘盒宽度占宿主宽的比例：**149 / 720**（用户给的绿框口径）。
 *
 * 立绘整体要落在绿框里 —— 720 设计宽下约 149 宽。高度由 Inspector 的 `portraitHeight`
 * （233）给，两者一起构成立绘盒，图按比例 contain 进去，绝不拉伸。
 * 静图 500×800 与骨骼绑定框 654×916（`skel/豌豆射手`）的比例不同，
 * 所以「在框内」只能按 `min(框宽/原宽, 框高/原高)` 缩，两种立绘的显示高度本来就会差一点。
 */
export const PORTRAIT_BOX_WIDTH_RATIO = 149 / 720;

/**
 * 把立绘按比例 contain 进给定盒子（`boxWidth × boxHeight`），返回显示尺寸。
 *
 * 入参非法（0 / 负数 / NaN）返回 0 尺寸，调用方据此隐藏立绘。
 */
export function fitGuidePortrait(rawWidth: number, rawHeight: number,
    boxWidth: number, boxHeight: number): { readonly width: number; readonly height: number } {
    if (!(rawWidth > 0) || !(rawHeight > 0) || !(boxWidth > 0) || !(boxHeight > 0)) return { width: 0, height: 0 };
    const scale = Math.min(boxWidth / rawWidth, boxHeight / rawHeight);
    return { width: rawWidth * scale, height: rawHeight * scale };
}
