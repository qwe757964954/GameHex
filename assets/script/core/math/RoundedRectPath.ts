/**
 * 圆角矩形边界的**弧长参数化**几何（纯 TS，零 `cc`）。
 *
 * 用途：沿一个 UI 框的边缘匀速跑一条光（「快速寻敌」的黄色流光、主线任务入口的绿色绕边流光），
 * 以及按圆角把一条竖直光带裁进框里。两处都只需要这几个数，放在 `core` 供 `app/*` 复用。
 *
 * ## 为什么按**弧长**而不是「四条边 + 四个角」
 *
 * 直接分成「顶边 / 右上角 / 右边 …」逐段算，最常错的是圆角处的换算：角上的位移不是 `t·边长`，
 * 而是 `r·φ`。四条直边各自写一遍还会在转角处**跳一格**（边长按外框算、弧长按内切算）。
 * 这里统一折算成「从顶部中点顺时针走了多少 px」，九段（直 / 弧）拼起来 —— 匀速、顺时针、
 * 转角连续三件事一次解决。
 *
 * ## 坐标口径
 *
 * 一律以**节点中心**为原点、`+y` 向上（Cocos UI 口径）；`inset` 是从节点边缘往里收多少 px，
 * 圆角半径同比缩小（内缩 3px 后半径也 −3，弧心位置才对）。
 *
 * ## 尺寸量不到时的兜底
 *
 * `width` / `height` 为 0 或 NaN 时退化成 1×1 的极小矩形 —— 让「量不出尺寸」表现为「看不见」，
 * 而不是 `NaN` 坐标（`moveTo(NaN)` 会让整条 `Graphics` 不渲染，且控制台零报错）。
 */

/** 圆角矩形（以中心为原点）。 */
export interface IRoundedRect {
    readonly halfWidth: number;
    readonly halfHeight: number;
    readonly radius: number;
}

/** 边界上的一个点（节点局部坐标）。 */
export interface IRoundedRectPoint {
    readonly x: number;
    readonly y: number;
}

/** 九段（顶半 → 右上弧 → 右 → 右下弧 → 底 → 左下弧 → 左 → 左上弧 → 顶左半）的弧长。 */
function segmentsOf(rect: IRoundedRect): readonly number[] {
    const straightX = Math.max(0, rect.halfWidth - rect.radius);
    const straightY = Math.max(0, rect.halfHeight - rect.radius);
    const arc = (Math.PI * rect.radius) / 2;
    return [
        straightX, arc, straightY * 2, arc, straightX * 2, arc, straightY * 2, arc, straightX,
    ];
}

/**
 * 按节点尺寸与内缩量构造描边矩形。
 *
 * `cornerRadius` 是**美术图上的原始圆角半径**；这里减掉 `inset`，于是内缩后的弧心与原图同心。
 */
export function roundedRectOf(
    width: number, height: number, inset: number, cornerRadius: number,
): IRoundedRect {
    const w = Number.isFinite(width) && width > 0 ? width : 2;
    const h = Number.isFinite(height) && height > 0 ? height : 2;
    const pad = Number.isFinite(inset) && inset > 0 ? inset : 0;
    const corner = Number.isFinite(cornerRadius) && cornerRadius > 0 ? cornerRadius : 0;
    const halfWidth = Math.max(0.5, w / 2 - pad);
    const halfHeight = Math.max(0.5, h / 2 - pad);
    const radius = Math.max(0, Math.min(corner - pad, halfWidth * 0.5, halfHeight * 0.5));
    return { halfWidth, halfHeight, radius };
}

/** 整圈周长（逻辑 px）：光按它取模，转速才与框的尺寸无关地均匀。 */
export function roundedRectPerimeter(rect: IRoundedRect): number {
    let total = 0;
    for (const length of segmentsOf(rect)) total += length;
    return total;
}

/**
 * 从**顶部中点**出发、顺时针走 `arc` 像素后的坐标（`arc` 可任意大小，内部取模）。
 *
 * 顺时针 = 顶部中点 → 右上（+x）→ 右下 → 底部向左 → 左侧向上 → 回到顶部中点。
 */
export function roundedRectPointAt(arc: number, rect: IRoundedRect): IRoundedRectPoint {
    const segments = segmentsOf(rect);
    let total = 0;
    for (const length of segments) total += length;
    if (!(total > 0)) return { x: 0, y: 0 };
    const distance = Number.isFinite(arc) ? ((arc % total) + total) % total : 0;

    const r = rect.radius;
    const cx = Math.max(0, rect.halfWidth - r);
    const cy = Math.max(0, rect.halfHeight - r);
    let walked = 0;
    for (let index = 0; index < segments.length; index += 1) {
        const length = segments[index];
        if (length <= 0) continue;
        if (distance > walked + length) {
            walked += length;
            continue;
        }
        const u = length > 0 ? (distance - walked) / length : 0;
        switch (index) {
            // 顶边：中点 → 右上弧起点
            case 0:
                return { x: u * cx, y: rect.halfHeight };
            // 右上弧：φ 从 π/2 收到 0
            case 1: {
                const phi = (Math.PI / 2) * (1 - u);
                return { x: cx + r * Math.cos(phi), y: cy + r * Math.sin(phi) };
            }
            // 右边：向下
            case 2:
                return { x: rect.halfWidth, y: cy - u * 2 * cy };
            // 右下弧：φ 从 0 收到 -π/2
            case 3: {
                const phi = -(Math.PI / 2) * u;
                return { x: cx + r * Math.cos(phi), y: -cy + r * Math.sin(phi) };
            }
            // 底边：向右 → 左
            case 4:
                return { x: cx - u * 2 * cx, y: -rect.halfHeight };
            // 左下弧：φ 从 -π/2 收到 -π
            case 5: {
                const phi = -Math.PI / 2 - (Math.PI / 2) * u;
                return { x: -cx + r * Math.cos(phi), y: -cy + r * Math.sin(phi) };
            }
            // 左边：向上
            case 6:
                return { x: -rect.halfWidth, y: -cy + u * 2 * cy };
            // 左上弧：φ 从 π 收到 π/2
            case 7: {
                const phi = Math.PI - (Math.PI / 2) * u;
                return { x: -cx + r * Math.cos(phi), y: cy + r * Math.sin(phi) };
            }
            // 顶边左半：→ 中点
            default:
                return { x: -cx + u * cx, y: rect.halfHeight };
        }
    }
    return { x: 0, y: rect.halfHeight };
}

/**
 * 圆角矩形在 `x` 处的**半高**（竖向裁剪用）：直段取满高，圆角段按圆弧收窄，出界为 0。
 *
 * 竖直光带被圆角裁开只需要这一个数：比 `cc.Mask` 少一个渲染批次，
 * 也少一次「遮罩与贴图不重合」的风险。
 */
export function roundedRectHalfHeightAt(x: number, rect: IRoundedRect): number {
    const ax = Math.abs(Number.isFinite(x) ? x : Number.POSITIVE_INFINITY);
    const straight = Math.max(0, rect.halfWidth - rect.radius);
    if (ax <= straight) return rect.halfHeight;
    const dx = ax - straight;
    if (dx >= rect.radius) return 0;
    return rect.halfHeight - rect.radius + Math.sqrt(Math.max(0, rect.radius * rect.radius - dx * dx));
}

/** 封口圆角每侧的圆弧切几刀（3 刀 = 每刀 30°，半径 3 时弦高 `r(1−cos15°) ≈ 0.11px`，看不出棱角）。 */
const CAP_ARC_STEPS = 3;

/**
 * 一条描边**端点**的封口多边形顶点（「圆角矩形」，`capRadius` 就是用户说的 corner）。
 *
 * ## 为什么必须自己画一块
 *
 * Cocos Creator 3.x 的 `Graphics` **没有 `lineCap`**（`cc.d.ts` 里 grep 不到），`stroke()`
 * 的端点永远是 butt：粗线走到头是一堵平头墙，读起来像「贴了一块方砖」。
 *
 * ## 几何：接在线体的横截面上、往前伸 `2r`
 *
 * 基座两点与线体端面**完全重合**，那两个直角落在填充内部（被线体盖住）；
 * 往前伸 `2r` 之后端面只剩 `宽 − 2r` 的直边，两头各收 `r` 的圆角。
 * 只让封口往前伸、不把线体截短 —— 线长是需求给的数，几何必须准。
 *
 * 线太细（`宽/2 < r`）时 `r` 收敛到 `宽/2` ⇒ 端面直边收成 0，退化成**半圆头**。
 *
 * @param head 端点弧长（{@link roundedRectPointAt} 口径）
 * @param width 这一遍描边的线宽
 * @param capRadius 封口圆角半径
 * @returns 闭合多边形的顶点（按顺序 `moveTo` / `lineTo` 后 `fill`）；退化时返回空数组
 */
export function roundedRectCapPath(
    head: number, width: number, rect: IRoundedRect, capRadius: number,
): readonly IRoundedRectPoint[] {
    const w = Number.isFinite(width) && width > 0 ? width : 0;
    if (!(w > 0)) return [];
    const limit = Number.isFinite(capRadius) && capRadius > 0 ? capRadius : 0;
    const r = Math.min(limit, w / 2);
    if (!(r > 0)) return [];
    const capLength = r * 2;
    const straight = capLength - r;

    const tip = roundedRectPointAt(head, rect);
    const back = roundedRectPointAt(head - 1, rect);
    let tx = tip.x - back.x;
    let ty = tip.y - back.y;
    const length = Math.hypot(tx, ty);
    if (length > 0) {
        tx /= length;
        ty /= length;
    } else {
        // 周长退化（尺寸量不到）时的兜底方向：与 `roundedRectPointAt` 的兜底一致，朝 +x。
        tx = 1;
        ty = 0;
    }
    // `n` = 切线左法线；`across` 的正方向就是线体的 +半宽方向。
    const nx = -ty;
    const ny = tx;
    const halfWidth = w / 2;

    const points: IRoundedRectPoint[] = [];
    const push = (along: number, across: number): void => {
        points.push({ x: tip.x + tx * along + nx * across, y: tip.y + ty * along + ny * across });
    };

    // ① 基座：与线体端面重合（这两个直角会被线体自己盖住）
    push(0, -halfWidth);
    push(0, halfWidth);
    // ② +半宽那侧直着走到圆角起点
    push(straight, halfWidth);
    // ③ 圆角一：圆心 (straight, 半宽 − r)，从侧边转到端面
    for (let index = 1; index <= CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / CAP_ARC_STEPS);
        push(straight + r * Math.sin(phi), halfWidth - r + r * Math.cos(phi));
    }
    // ④ 圆角二：圆心 (straight, −(半宽 − r))，从端面转到侧边
    for (let index = 0; index <= CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / CAP_ARC_STEPS);
        push(straight + r * Math.cos(phi), -(halfWidth - r) - r * Math.sin(phi));
    }
    // ⑤ 收口：最后一个点 (straight, −半宽) 直连回基座 (0, −半宽)。
    return points;
}
