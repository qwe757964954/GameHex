/**
 * 主城「快速寻敌」按钮的**常驻待机动效**时间轴 —— 纯函数、零 `cc`。
 *
 * 需求原话（2026-12-03，配三张参考图）：
 * > 快速寻敌按钮增加一个常驻待机动效：
 * > 1. 按钮边缘黄色的流光，参考图的黄色高亮边，流光的长度 80px，沿着按钮边缘顺时针转动；
 * > 2. 按钮内侧有和按钮同色系但颜色高亮的刷光效果。
 *
 * ## 两条独立的时间轴
 *
 * | 时间轴 | 周期 | 形状 |
 * | :-- | :-- | :-- |
 * | 边缘流光（{@link quickFindEdgeHeadAt} / {@link quickFindEdgeAlphaAt}） | 5.6s 转一圈，**不停** | 195px 的彗尾：头亮尾暗 |
 * | 内侧刷光（{@link quickFindSheenProgressAt}） | 1.7s 扫过 + 2.8s 休息 | 一条竖向亮带横穿，两端淡入淡出 |
 *
 * ## 为什么用「参数化周长」而不是写死四个边
 *
 * 按钮是圆角矩形（美术图 274×114、圆角约 13px）。流光的头要沿**周长**匀速走，
 * 直接在四条边上分段算，会在四个圆角处「跳一下」（弧长与直线段的换算最容易写错那一处）。
 * 这里统一折算成**弧长**：{@link quickFindPerimeterPoint} 吃「从画布顶点顺时针走了多少 px」，
 * 内部按 直线/圆弧 九段拼接 —— 于是「匀速」「顺时针」「转角不跳」三件事一次解决。
 *
 * 几何全部从**节点尺寸**推导（`UITransform`），不读美术图：按钮换图 / 改尺寸时动效跟着走，
 * 只有圆角半径是需要与美术对齐的那个数（{@link QUICK_FIND_CORNER_RADIUS_PX}）。
 */

/**
 * 按钮圆角半径（逻辑 px）—— 与 `image/main/city/btn_quick_fight.png` 对齐。
 *
 * 实测：图 274×114，y=0 行最左的不透明像素在 x=11，到 y=12 才走到 x=0 ⇒ 圆角 ≈ 12~13。
 * 取 13（描边中心内缩 3px 后仍在圆弧上，不会切出一个方角）。
 * 节点比图小时会被 {@link quickFindRimRect} 夹到 `高度/4`，不会算出倒角的怪形状。
 */
export const QUICK_FIND_CORNER_RADIUS_PX = 13;

/** 流光 / 刷光 / 头部粒子的全部可调常量（改观感只动这里，别在视图里写魔数）。 */
export const QUICK_FIND_IDLE = {
    /** 流光的长度（逻辑 px）。80（初版）→ 130（第 97 批）→ **195**（第 100 批「长度变长 1.5 倍」）。 */
    edgeTrailPx: 195,
    /** 绕按钮边缘**顺时针**转一圈的时间（秒）。 */
    edgeCycleSeconds: 5.6,
    /** 描边中心相对节点边缘内缩多少（px）：压在美术那条深色描边上，不糊到外面。 */
    edgeInsetPx: 3,
    /**
     * 亮芯线宽 / 外晕「虚化」宽度（px）。
     *
     * 3（初版）→ 5 / 12（第 97 批）→ 15 / 36（第 100 批「整体放粗 3 倍」）
     * → **15 / 18**（第 103 批，用户指着按钮底下那条淡黄带说的原话：
     *   「红色虚幻变透过渡的部分不能加宽，应该只有 1~2 个像素」）。
     *
     * 🔴 **芯＝线有多粗，晕＝边缘虚化有多宽，两件事，不许再一起乘倍率。**
     *
     * 第 100 批把两个数一起 ×3：晕比芯宽 21px ⇒ 单边虚化 10.5px；再叠上「描边中心内缩 3px」，
     * 芯自己就已经探出节点边缘 4.5px，晕再往外铺 15px —— 按钮底下就多出一条 10px+ 的淡黄带
     * （用户截图里用红框圈出来的正是它）。现在单边只多 `edgeHaloBleedPx` ＝1.5px。
     */
    edgeCoreWidthPx: 15,
    /** 虚化的**单边**宽度（px）：`外晕 = 芯 + 这个数 × 2`。改「虚化多宽」只动这一个数。 */
    edgeHaloBleedPx: 1.5,
    edgeHaloWidthPx: 18,
    /** 外晕相对亮芯的亮度（同色，只降 alpha）。 */
    edgeHaloAlpha: 0.34,
    /**
     * 流光**头部封口**的圆角半径（px，第 105 批）。
     *
     * 需求原话（配按钮右下角截图，红框圈住流光末端那个方块）：
     * > 这部分应该是一个圆角的矩形//或者是圆点，corner 大约是3左右
     *
     * 为什么会有那个方块：`Graphics` 的 `stroke()` 端点固定是 **butt**（平头），
     * 15px 的线走到头就是一堵 15px 宽的横墙 —— 越亮的头越像贴了一块方砖。
     * 改成圆角矩形封口后，头是一段 2r 长的「圆角砖」，端面两头收 3px。
     */
    edgeHeadRadiusPx: 3,
    /** 整圈**常驻**底光的不透明度（参考图那条黄色高亮边；0 = 只要转动的流光）。 */
    rimAlpha: 0.3,
    /**
     * 彗尾切几段画（段越多越顺、每帧的 stroke 也越多）。
     *
     * 跟着长度一路加：16（80px）→ 26（130px）→ **33**（195px）。
     * 判据是**每段 ≤6px**：195 ÷ 26 = 7.5px 会在圆角半径 10 处看出折角，33 段 ≈5.9px 刚好。
     */
    edgeSegments: 33,

    /** 内侧刷光的带宽（px）。 */
    sheenBandPx: 58,
    /** 一次横扫的时长（秒）。 */
    sheenSweepSeconds: 1.7,
    /** 两次横扫之间的休息（秒）——常驻动效不能一直扫，会和按钮本身的呼吸撞在一起。 */
    sheenRestSeconds: 2.8,
    /**
     * 刷光相对节点边缘内缩多少（px）：不许压到边缘那条流光上。
     *
     * 芯 5px 时 7 就够；第 100 批芯加到 15px（内缘在 3 + 15/2 = 10.5px）⇒ 跟着让到 **11**，
     * 否则刷光会跟流光的**内半边**叠出一条更亮的边（错读成"流光漏进按钮里"）。
     */
    sheenInsetPx: 11,
    /** 刷光峰值不透明度（0..1）；满 1 会把「快速寻敌」四个字糊掉。 */
    sheenPeakAlpha: 0.45,
    /** 刷光切成几条竖带画（按带内亮度着色 ≤ 圆角裁剪）。 */
    sheenStrips: 22,
} as const;

/** 边缘流光的芯色（美术图自身的高光边实测 `(255,238,90)`，这里取同族更亮一档）。 */
export const QUICK_FIND_EDGE_RGB: readonly [number, number, number] = [255, 244, 132];

/** 内侧刷光的颜色：与按钮面（`(255,193,33)`）同色系、明显更亮（偏奶白黄）。 */
export const QUICK_FIND_SHEEN_RGB: readonly [number, number, number] = [255, 250, 205];

/**
 * 流光头部的**金色圆点粒子**（2026-12-03 第 97 批）。
 *
 * 需求原话：「行进时流光头部，伴随金色圆点粒子消散，（以流光头部向后 15px 为圆心 60px 为直径，
 * 粒子的消散范围）」。
 *
 * ## 为什么不走 `TerritoryTapFeedback` 那套「一颗粒子一个 Graphics」
 *
 * 那颗按钮每局重建、节点会回收，多开 10 个 `Graphics` 就多 10 个渲染批次；
 * 这里把 10 颗粒子画进**同一个** `Graphics`（一次 `circle` + 一次 `fill`），
 * 只多一层节点。粒子数量本来就少（同屏 10 颗），合批比"每颗独立"划算得多。
 *
 * ## 粒子为什么会「留在原地」而不是跟着头跑
 *
 * 每颗粒子的圆心取的是**它出生那一刻**的头部位置（`quickFindEdgeHeadAt(elapsed − age) − 15`），
 * 出生后偏移量只由自己的年龄决定 ⇒ 头往前走了，旧粒子停在原处继续扩散、淡出。
 * 如果每帧都用**当前**头部，粒子会像一串跟着头飞的珠子，消散感全没了。
 */
export const QUICK_FIND_SPARK = {
    /** 同屏颗数：年龄在生命期内均分 ⇒ 这个数就是「同时亮着的颗数」。 */
    count: 10,
    /** 单颗寿命（秒）：寿命越短越像"迸出来就灭"，越长越像星尘。 */
    lifeSeconds: 0.6,
    /**
     * 消散圆的圆心：在流光头部**向后**多少 px（沿彗尾方向）。
     *
     * 15（第 97 批，用户原话）→ **30**（第 100 批「光粒只要 2 倍」）。
     */
    centerBackPx: 30,
    /** 消散范围直径（px）。60 → **120**（2 倍）⇒ 扩散半径 60，粒子最远飘到这里就淡没了。 */
    spreadDiameterPx: 120,
    /** 出生点到圆心的起始半径（px）（5 → **10**）：不是全从一个点蹦出来，起点铺开一圈。 */
    bornRadiusPx: 10,
    /**
     * 单颗圆点半径区间（px）（1.4/2.8 → **2.8/5.6**）—— 有大有小才像"粒子"，
     * 全一样大读成"一串泡泡"。
     */
    dotRadiusMinPx: 2.8,
    dotRadiusMaxPx: 5.6,
    /** 出生时的 alpha（之后按 `fadePower` 收敛到 0）。 */
    bornAlpha: 0.95,
    /** 淡出指数：>1 ⇒ 前期亮、后期快速消失（线性淡出会读成"慢慢变透明"，不像消散）。 */
    fadePower: 1.6,
    /** 扩散指数：<1 ⇒ 一出生冲得远、后面减速（像被甩出去的粉）。 */
    growthPower: 0.65,
} as const;

/** 粒子的金色（比流光芯更暖更浓一点，才读得出"金粉"而不是"同一条光的分身"）。 */
export const QUICK_FIND_SPARK_RGB: readonly [number, number, number] = [255, 214, 92];

/** 某一帧一颗粒子的状态（局部坐标）。`null` = 这一拍没轮到它（视图直接跳过）。 */
export interface IQuickFindSpark {
    readonly x: number;
    readonly y: number;
    /** 圆点半径（px）。 */
    readonly radius: number;
    /** 不透明度 `0..1`。 */
    readonly alpha: number;
    /**
     * 生命进度 `0..1`（`0` = 刚出生、`1` = 快要消失）。
     *
     * 视图不用它（画圆点只吃坐标 / 半径 / alpha）；留着是因为「这颗粒子是从哪儿生出来的」
     * 只有反推 `elapsed − progress × life` 才知道 —— 用例要靠它验「消散圆 = 出生那一刻头部后 15px」。
     */
    readonly progress: number;
}

/** 描边用的圆角矩形（都以节点中心为原点）。 */
export interface IQuickFindRect {
    readonly halfWidth: number;
    readonly halfHeight: number;
    readonly radius: number;
}

/** `0..1` 收敛；非有限值一律 0。 */
function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * 描边矩形：节点尺寸各边内缩 `inset`，圆角同比缩小（内缩 3px 后半径 10，弧心位置才是对的）。
 *
 * 尺寸量不到（0 / NaN）时退化成 1×1 的极小矩形 —— 让「量不出尺寸」表现为「看不见」，
 * 而不是 `NaN` 坐标（`moveTo(NaN)` 会让整条 Graphics 不渲染，且控制台零报错）。
 */
export function quickFindRimRect(width: number, height: number, inset: number): IQuickFindRect {
    const w = Number.isFinite(width) && width > 0 ? width : 2;
    const h = Number.isFinite(height) && height > 0 ? height : 2;
    const pad = Number.isFinite(inset) && inset > 0 ? inset : 0;
    const halfWidth = Math.max(0.5, w / 2 - pad);
    const halfHeight = Math.max(0.5, h / 2 - pad);
    const radius = Math.max(0, Math.min(QUICK_FIND_CORNER_RADIUS_PX - pad, halfWidth * 0.5, halfHeight * 0.5));
    return { halfWidth, halfHeight, radius };
}

/** 九段（顶半 → 右上弧 → 右 → 右下弧 → 底 → 左下弧 → 左 → 左上弧 → 顶左半）的弧长。 */
function quickFindSegments(rect: IQuickFindRect): readonly number[] {
    const straightX = Math.max(0, rect.halfWidth - rect.radius);
    const straightY = Math.max(0, rect.halfHeight - rect.radius);
    const arc = (Math.PI * rect.radius) / 2;
    return [
        straightX, arc, straightY * 2, arc, straightX * 2, arc, straightY * 2, arc, straightX,
    ];
}

/** 整圈周长（逻辑 px）；流光按它取模，转速才与按钮尺寸无关地均匀。 */
export function quickFindPerimeterLength(rect: IQuickFindRect): number {
    const segments = quickFindSegments(rect);
    let total = 0;
    for (const length of segments) total += length;
    return total;
}

/**
 * 从**顶部中点**出发、顺时针走 `arc` 像素后的坐标（`arc` 可任意大小，内部取模）。
 *
 * 顺时针 = 顶部中点 → 右上（+x）→ 右下 → 底部向左 → 左侧向上 → 回到顶部中点。
 * 这条方向就是需求里的「顺时针」，也在用例里逐段钉住了。
 */
export function quickFindPerimeterPoint(arc: number, rect: IQuickFindRect): { x: number; y: number } {
    const segments = quickFindSegments(rect);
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

/** 流光头在周长上的位置（弧长 px）；`elapsed` 为负 / 非法 ⇒ 0（从顶部中点起手）。 */
export function quickFindEdgeHeadAt(elapsed: number, rect: IQuickFindRect): number {
    const total = quickFindPerimeterLength(rect);
    if (!(total > 0)) return 0;
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    const phase = (seconds / QUICK_FIND_IDLE.edgeCycleSeconds) % 1;
    return phase * total;
}

/**
 * 彗尾的亮度：`t = 0` 是头（1），`t = 1` 是尾端（0）。
 *
 * 用 `(1−t)^1.35` 而不是线性：线性尾巴在 195px 上读作「一条灰带」，指数让亮度集中在头两成，
 * 尾巴淡出得更自然（同时保住了「整段都有光」，不会看成一颗跑动的亮点）。
 */
export function quickFindEdgeAlphaAt(t: number): number {
    const k = clamp01(t);
    return Math.pow(1 - k, 1.35);
}

/** 头部圆角封口每侧的圆弧切几刀（3 刀 = 每刀 30°，半径 3 时弦高 `r(1−cos15°) ≈ 0.11px`，看不出棱角）。 */
const EDGE_CAP_ARC_STEPS = 3;

/**
 * 流光**头部封口**的多边形顶点（第 105 批）——「圆角矩形」，`corner = edgeHeadRadiusPx`。
 *
 * ## 为什么必须自己画一块
 *
 * Cocos Creator 3.x 的 `Graphics` **没有 `lineCap` / `lineJoin`**
 * （`temp/declarations/cc.d.ts` 里 grep 不到任何 setter），`stroke()` 的端点永远是 butt。
 * 于是 15px 的亮芯走到头是一堵 15px 宽的平头墙，配上头段那点满亮度，读起来就是「贴了一块方砖」。
 *
 * ## 几何：接在线体的横截面上，往前伸 `2r`
 *
 * 基座两点 `(0, ±宽/2)` 与线体端面**完全重合**，所以线体那两个直角被这块整个盖住
 * （直角落在填充内部，看不见）；往前伸 `2r` 之后，端面只剩 `宽 − 2r` 的直边，两头各收 `r` 的圆角。
 * 15px 的芯 ⇒ 端面 9px 直 + 两侧 3px 圆角，正是用户说的「corner 大约 3」。
 *
 * 只让「封口往前伸」而不是「把线体截短」：截短会让 {@link QUICK_FIND_IDLE.edgeTrailPx} 少几像素
 * （195px 是用户给的数，几何必须准），而往前伸的 2r 只影响端头观感，长度守卫按弦长量，一分不差。
 *
 * 线太细（`宽/2 < r`）时 `r` 收敛到 `宽/2` ⇒ 端面直边收成 0，退化成**半圆头**（用户给的第二选项「圆点」）。
 *
 * @param head 头部弧长（{@link quickFindEdgeHeadAt} 给的数）
 * @param width 这一遍描边的线宽（外晕 18 / 亮芯 15）
 * @returns 闭合多边形的顶点（节点局部坐标，按顺序 `moveTo`/`lineTo` 后 `fill`）；退化时返回空数组
 */
export function quickFindEdgeCapPath(
    head: number,
    width: number,
    rect: IQuickFindRect,
): readonly { x: number; y: number }[] {
    const w = Number.isFinite(width) && width > 0 ? width : 0;
    if (!(w > 0)) return [];
    const r = Math.min(QUICK_FIND_IDLE.edgeHeadRadiusPx, w / 2);
    if (!(r > 0)) return [];
    const capLength = r * 2;
    const straight = capLength - r;

    const tip = quickFindPerimeterPoint(head, rect);
    const back = quickFindPerimeterPoint(head - 1, rect);
    let tx = tip.x - back.x;
    let ty = tip.y - back.y;
    const length = Math.hypot(tx, ty);
    if (length > 0) {
        tx /= length;
        ty /= length;
    } else {
        // 周长退化（尺寸量不到）时的兜底方向：与 {@link quickFindPerimeterPoint} 的兜底一致，朝 +x。
        tx = 1;
        ty = 0;
    }
    // `n` = 切线左法线；`across` 的正方向就是线体的 +半宽方向。
    const nx = -ty;
    const ny = tx;
    const halfWidth = w / 2;

    const points: { x: number; y: number }[] = [];
    const push = (along: number, across: number): void => {
        points.push({ x: tip.x + tx * along + nx * across, y: tip.y + ty * along + ny * across });
    };

    // ① 基座：与线体端面重合（这两个直角会被线体自己盖住）
    push(0, -halfWidth);
    push(0, halfWidth);
    // ② +半宽那侧直着走到圆角起点
    push(straight, halfWidth);
    // ③ 圆角一：圆心 (straight, 半宽 − r)，从侧边转到端面
    for (let index = 1; index <= EDGE_CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / EDGE_CAP_ARC_STEPS);
        push(straight + r * Math.sin(phi), halfWidth - r + r * Math.cos(phi));
    }
    // ④ 圆角二：圆心 (straight, −(半宽 − r))，从端面转到侧边
    for (let index = 0; index <= EDGE_CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / EDGE_CAP_ARC_STEPS);
        push(straight + r * Math.cos(phi), -(halfWidth - r) - r * Math.sin(phi));
    }
    // ⑤ 收口：最后一个点 (straight, −半宽) 直连回基座 (0, −半宽)。
    return points;
}

/**
 * 内侧刷光的进度：`0..1` 表示这一趟扫到哪；返回 `-1` 表示此刻在休息（调用方把整条清掉）。
 *
 * `-1` 就是「收工信号」，不要另设 `finished` 布尔：扫完 / 还没开始两种状态在视图里
 * 都要做同一件事（清空 Graphics），两个判断迟早会不一致。
 */
export function quickFindSheenProgressAt(elapsed: number): number {
    const sweep = QUICK_FIND_IDLE.sheenSweepSeconds;
    const cycle = sweep + QUICK_FIND_IDLE.sheenRestSeconds;
    if (!(cycle > 0) || !Number.isFinite(elapsed) || elapsed < 0) return -1;
    const local = elapsed % cycle;
    if (local >= sweep) return -1;
    return local / sweep;
}

/** 刷光带中心的 x（相对节点中心）：从左缘外扫到右缘外，`progress` 两端各伸出去半个带宽。 */
export function quickFindSheenCenterX(progress: number, rect: IQuickFindRect, bandWidth: number): number {
    const band = Number.isFinite(bandWidth) && bandWidth > 0 ? bandWidth : 1;
    const p = clamp01(progress);
    const from = -rect.halfWidth - band / 2;
    const to = rect.halfWidth + band / 2;
    return from + (to - from) * p;
}

/** 刷光整条的亮度包络：两端淡入淡出，中段满。 */
export function quickFindSheenAlphaAt(progress: number): number {
    if (!(progress >= 0)) return 0;
    const p = clamp01(progress);
    const fade = 0.18;
    return Math.min(clamp01(p / fade), clamp01((1 - p) / fade));
}

/** 带内某点的亮度（`u = 0` 左缘、`1` 右缘）：中间最亮，两侧收 0 —— 避免出现硬边竖条。 */
export function quickFindSheenBandAlphaAt(u: number): number {
    return Math.sin(Math.PI * clamp01(u));
}

/**
 * 圆角矩形在 `x` 处的**半高**（竖向裁剪用）：直段取满高，圆角段按圆弧收窄。
 *
 * 刷光不用 `cc.Mask`：一条竖带被圆角裁开只需要这一个数，Mask 反而会多一个渲染批次
 * 和一次「遮罩与按钮贴图不重合」的风险（按钮图是整幅 274×114，四角本来就是透明的）。
 */
export function quickFindRectHalfHeight(x: number, rect: IQuickFindRect): number {
    const ax = Math.abs(Number.isFinite(x) ? x : Number.POSITIVE_INFINITY);
    const straight = Math.max(0, rect.halfWidth - rect.radius);
    if (ax <= straight) return rect.halfHeight;
    const dx = ax - straight;
    if (dx >= rect.radius) return 0;
    return rect.halfHeight - rect.radius + Math.sqrt(Math.max(0, rect.radius * rect.radius - dx * dx));
}

/**
 * 第 `index` 颗粒子这一刻的状态；不在生命期内返回 `null`。
 *
 * 纯函数、零 `cc`：粒子位置只由「槽号 + 时间」决定，同一拍反复算结果一致
 * （用 `Math.random` 会让粒子每帧乱跳，而且没法在沙盒里钉范围）。
 *
 * 年龄分摊：第 `slot` 颗粒子的年龄是 `(elapsed + slot/count·life) mod life` ——
 * 于是 `count` 颗粒子在生命期内**均匀错开**，任意时刻都有 `count` 颗亮着、每 `life/count` 秒新生一颗。
 * 这比"每帧按概率发射"好在：不依赖帧率（掉帧不会突然少一半粒子）。
 */
export function quickFindSparkAt(
    index: number,
    elapsed: number,
    rect: IQuickFindRect,
): IQuickFindSpark | null {
    const { count, lifeSeconds, centerBackPx, spreadDiameterPx, bornRadiusPx,
        dotRadiusMinPx, dotRadiusMaxPx, bornAlpha, fadePower, growthPower } = QUICK_FIND_SPARK;
    if (!Number.isFinite(index) || !Number.isFinite(elapsed)) return null;
    if (!(count > 0) || !(lifeSeconds > 0)) return null;
    const slot = ((Math.floor(index) % count) + count) % count;

    const age = modulo(elapsed + (slot / count) * lifeSeconds, lifeSeconds);
    const progress = clamp01(age / lifeSeconds);

    // 出生那一刻的头部弧长：粒子从这里出发，之后头往前走、它留在原地扩散。
    // 出生时刻可能为负（开局第一秒）⇒ 加整周期（头部位置本来就按周期取模，等价）。
    const bornAt = elapsed - age;
    const cycle = QUICK_FIND_IDLE.edgeCycleSeconds;
    const safeBorn = bornAt < 0 ? bornAt + Math.ceil(-bornAt / cycle) * cycle : bornAt;
    const center = quickFindPerimeterPoint(quickFindEdgeHeadAt(safeBorn, rect) - centerBackPx, rect);

    // 每颗的朝向 / 终点半径 / 起点半径 / 尺寸都固定（换颗粒子才换），否则每帧抖动。
    const angle = sparkNoise(slot, 11) * Math.PI * 2;
    const reach = spreadDiameterPx * 0.5 * (0.72 + 0.28 * sparkNoise(slot, 13));
    const bornRadius = bornRadiusPx * (0.25 + 0.75 * sparkNoise(slot, 17));
    const dotRadius = dotRadiusMinPx + (dotRadiusMaxPx - dotRadiusMinPx) * sparkNoise(slot, 19);

    const distance = bornRadius + (reach - bornRadius) * Math.pow(progress, growthPower);
    return {
        x: center.x + Math.cos(angle) * distance,
        y: center.y + Math.sin(angle) * distance,
        // 越飘越小：到终点比出生时小 40%，读成"被吹散"而不是"平移的实心点"。
        radius: dotRadius * (1 - 0.4 * progress),
        alpha: bornAlpha * Math.pow(1 - progress, fadePower),
        progress,
    };
}

/** `[0, period)` 内的余数（负数也拉回正区间）。 */
function modulo(value: number, period: number): number {
    if (!(period > 0) || !Number.isFinite(value)) return 0;
    return ((value % period) + period) % period;
}

/**
 * `[0,1)` 确定性噪声：只吃槽号 + 盐，同一颗粒子一辈子同一个值。
 *
 * 与 `core/math/DeterministicNoise` / `TerritoryCloudIdle` 里那份同算法（内联避免 model 多一层依赖）。
 */
function sparkNoise(slot: number, salt: number): number {
    let h = Math.imul(slot + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 0x2545f491);
    h = (h ^ (h >>> 13)) | 0;
    return (h >>> 0) / 4294967296;
}
