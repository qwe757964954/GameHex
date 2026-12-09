/**
 * 主城「快速寻敌」按钮的**常驻待机动效**（2026-12-03）。
 *
 * ⚠️ **2026-12-09 第 167 批起已退役**：按钮换成美术自带的循环动效
 * （`ArenaRoot.prefab` 的 `BeginGame/QuickFindSkeleton`，spine `ChongDXF_Kong_AnNiu_Loop`），
 * `MainPage` 不再挂本类。下面的几何 / 绘制用例仍按「时间轴与 `Graphics` 原语」钉着，
 * 只是最后两条接线守卫反过来钉「不许再挂回去」——否则新按钮上会叠两套流光。
 *
 * 需求原话（配三张参考图）：
 * > 快速寻敌按钮增加一个常驻待机动效
 * > 1. 按钮边缘黄色的流光，参考图的黄色高亮边，流光的长度 80px，沿着按钮边缘顺时针转动
 * > 2. 按钮内侧有和按钮同色系但颜色高亮的刷光效果
 *
 * 分两层钉：
 *
 * | 层 | 真源 | 钉什么 |
 * | :-- | :-- | :-- |
 * | 时间轴 | `main/QuickFindIdleTimeline`（零 `cc`） | 195px、顺时针、周长闭合、圆角裁剪、刷光的「扫 / 歇」节奏 |
 * | 视图 | `main/QuickFindIdleFx`（沙盒跑真代码，`cc` 用记录型桩） | 四层插在文字之前、彗尾真的只有 195px、头在顶部起手、四分之一圈走到右侧、隐藏时不画、`dispose` 收干净 |
 *
 * 🔴 为什么视图那层要「记录型 Graphics」：这两条动效算错了**不会报错**，只会「看起来不对」——
 * 流光少画一段、方向反了、刷光溢出圆角，全都是静默的。所以桩里把每条 `moveTo/lineTo/stroke`
 * 与 `rect/fill`（连同当时的颜色 alpha）都记下来，用例直接量几何。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    QUICK_FIND_CORNER_RADIUS_PX,
    QUICK_FIND_EDGE_RGB,
    QUICK_FIND_IDLE,
    QUICK_FIND_SHEEN_RGB,
    QUICK_FIND_SPARK,
    QUICK_FIND_SPARK_RGB,
    quickFindEdgeAlphaAt,
    quickFindEdgeCapPath,
    quickFindEdgeHeadAt,
    quickFindPerimeterLength,
    quickFindPerimeterPoint,
    quickFindRectHalfHeight,
    quickFindRimRect,
    quickFindSheenAlphaAt,
    quickFindSheenBandAlphaAt,
    quickFindSheenCenterX,
    quickFindSheenProgressAt,
    quickFindSparkAt,
    type IQuickFindRect,
} from '../assets/script/app/main/QuickFindIdleTimeline';

const FX_SRC = readFileSync('assets/script/app/main/QuickFindIdleFx.ts', 'utf8');
const PAGE_SRC = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');

/** 线上那颗按钮的节点尺寸（`ArenaRoot.prefab` 的 `BeginGame`：274×114，底图同比整幅）。 */
const BUTTON_WIDTH = 274;
const BUTTON_HEIGHT = 114;
/** 视图里用的那条描边矩形（内缩 `edgeInsetPx`）。 */
const RECT: IQuickFindRect = quickFindRimRect(BUTTON_WIDTH, BUTTON_HEIGHT, QUICK_FIND_IDLE.edgeInsetPx);

// ============================================================
// 一、时间轴：几何（顺时针 / 周长 / 圆角）
// ============================================================

test('★★需求：流光 195px / 亮芯 15 / 外晕 18（长度 ×1.5、描边 ×3、虚化只留 1~2px）', () => {
    // 三个数都是用户给的倍率算出来的**绝对数**，直接钉死：改观感就是改这几个常量，
    // 钉成「第 97 批 × 倍率」会让倍率与历史值一起漂，最后说不清屏上到底多粗。
    assert.equal(QUICK_FIND_IDLE.edgeTrailPx, 195, '130 × 1.5 ⇒ 195（「长度变长 1.5 倍即可」）');
    assert.equal(QUICK_FIND_IDLE.edgeCoreWidthPx, 15, '5 × 3 ⇒ 15（「流光描边效果整体放粗 3 倍」）');
    assert.equal(QUICK_FIND_IDLE.edgeHaloWidthPx, 18,
        '芯 15 + 单边虚化 1.5 × 2 ⇒ 18（第 103 批：「虚幻变透过渡的部分不能加宽，应该只有 1~2 个像素」）');
    // 🔴 第 103 批的新不变量：**芯 = 线有多粗、晕 = 边缘虚化有多宽**，两者不许再一起乘倍率。
    //    第 100 批跟着 ×3（36）⇒ 单边虚化 10.5px，按钮底下溢出一条 10px+ 的淡黄带
    //    （用户截图红框圈的就是它）。这里把「单边虚化 1~2px」直接钉成数。
    const bleed = (QUICK_FIND_IDLE.edgeHaloWidthPx - QUICK_FIND_IDLE.edgeCoreWidthPx) / 2;
    assert.equal(bleed, QUICK_FIND_IDLE.edgeHaloBleedPx, '外晕宽度 = 芯 + 单边虚化 × 2（两边同宽）');
    assert.ok(bleed >= 1 && bleed <= 2, `单边虚化 ${bleed}px 超出「1~2 个像素」（用户原话）`);
    assert.ok(QUICK_FIND_IDLE.edgeHaloWidthPx > QUICK_FIND_IDLE.edgeCoreWidthPx,
        '外晕要比芯**宽一点**，否则边缘是一刀切的硬边（虚化没了）');
    assert.ok(QUICK_FIND_IDLE.edgeCycleSeconds > 0);
    // 195px / 26 段 = 7.5px 一段，圆角半径只有 10 ⇒ 会被画成折线。段数要跟着长度一起加。
    const perSegment = QUICK_FIND_IDLE.edgeTrailPx / QUICK_FIND_IDLE.edgeSegments;
    assert.ok(perSegment <= 6, `每段 ${perSegment.toFixed(1)}px 太长，圆角处会看出折角`);
    // 粗到 15px 以后，刷光的让位距离必须跟着退：芯的内半边在 `内缩 + 芯/2` 处，
    // 刷光再往边上挤就会跟它叠出一条更亮的线（读成"流光漏进按钮里"）。
    assert.ok(QUICK_FIND_IDLE.sheenInsetPx >= QUICK_FIND_IDLE.edgeInsetPx + QUICK_FIND_IDLE.edgeCoreWidthPx / 2,
        `刷光内缩 ${QUICK_FIND_IDLE.sheenInsetPx}px 压到亮芯上了（至少 ${QUICK_FIND_IDLE.edgeInsetPx + QUICK_FIND_IDLE.edgeCoreWidthPx / 2}px）`);
});

test('★★几何：周长 = 2·(W−2r) + 2·(H−2r) + 2πr（274×114 内缩 3）', () => {
    const half = { w: BUTTON_WIDTH / 2 - QUICK_FIND_IDLE.edgeInsetPx, h: BUTTON_HEIGHT / 2 - QUICK_FIND_IDLE.edgeInsetPx };
    const r = RECT.radius;
    assert.ok(Math.abs(r - (QUICK_FIND_CORNER_RADIUS_PX - QUICK_FIND_IDLE.edgeInsetPx)) < 1e-9,
        `圆角应随内缩同比缩小（实得 ${r}）`);
    const expected = 2 * (BUTTON_WIDTH - 2 * QUICK_FIND_IDLE.edgeInsetPx - 2 * r)
        + 2 * (BUTTON_HEIGHT - 2 * QUICK_FIND_IDLE.edgeInsetPx - 2 * r)
        + 2 * Math.PI * r;
    const actual = quickFindPerimeterLength(RECT);
    assert.ok(Math.abs(actual - expected) < 1e-6, `周长 ${actual} ≠ ${expected}`);
    assert.ok(Math.abs(half.w - RECT.halfWidth) < 1e-9 && Math.abs(half.h - RECT.halfHeight) < 1e-9);
});

test('★★几何：从顶部中点起手、**顺时针**（右上 → 右下 → 底部向左 → 左侧向上）', () => {
    const total = quickFindPerimeterLength(RECT);
    const at = (phase: number): { x: number; y: number } => quickFindPerimeterPoint(phase * total, RECT);

    const start = at(0);
    assert.ok(Math.abs(start.x) < 1e-9 && Math.abs(start.y - RECT.halfHeight) < 1e-9,
        `0 相位必须在顶部中点，实得 (${start.x}, ${start.y})`);

    // 顺时针：稍微往前走一点就该往 +x 去（顶部向右），而不是往 −x
    const rightward = at(0.02);
    assert.ok(rightward.x > 0, `0.02 相位应向右（+x），实得 x=${rightward.x}`);
    assert.ok(Math.abs(rightward.y - RECT.halfHeight) <= RECT.radius + 1e-9, '这一段还贴着顶边');

    // 1/4 圈 = 右侧中点：x 到边、y 回 0
    const quarter = at(0.25);
    assert.ok(Math.abs(quarter.x - RECT.halfWidth) < 1e-6, `1/4 圈应在右边（x=${quarter.x}）`);
    assert.ok(Math.abs(quarter.y) < 1e-6, `1/4 圈的 y 应回到 0（实得 ${quarter.y}）`);

    // 1/2 圈 = 底部中点
    const half = at(0.5);
    assert.ok(Math.abs(half.y + RECT.halfHeight) < 1e-6, `半圈应到底边（y=${half.y}）`);
    assert.ok(Math.abs(half.x) < 1e-6, `半圈应在底部中点（x=${half.x}）`);

    // 3/4 圈 = 左侧中点
    const threeQuarter = at(0.75);
    assert.ok(Math.abs(threeQuarter.x + RECT.halfWidth) < 1e-6, `3/4 圈应在左边（x=${threeQuarter.x}）`);
});

test('★几何：周长闭合、九段接缝连续（转角不跳）', () => {
    const total = quickFindPerimeterLength(RECT);
    const start = quickFindPerimeterPoint(0, RECT);
    const wrapped = quickFindPerimeterPoint(total, RECT);
    assert.ok(Math.hypot(start.x - wrapped.x, start.y - wrapped.y) < 1e-6, '走满一圈必须回到原点');
    const negative = quickFindPerimeterPoint(-1, RECT);
    const tail = quickFindPerimeterPoint(total - 1, RECT);
    assert.ok(Math.hypot(negative.x - tail.x, negative.y - tail.y) < 1e-6, '负弧长要等价于反向取模（流光尾巴会减到负数）');

    // 相邻采样点间距均匀：不能在某一段上突然「跳半个身位」
    let previous = quickFindPerimeterPoint(0, RECT);
    let minStep = Number.POSITIVE_INFINITY;
    let maxStep = 0;
    const samples = 400;
    for (let index = 1; index <= samples; index += 1) {
        const point = quickFindPerimeterPoint((total * index) / samples, RECT);
        const step = Math.hypot(point.x - previous.x, point.y - previous.y);
        // 圆弧上的弦略短于弧长，比值应接近 1
        minStep = Math.min(minStep, step);
        maxStep = Math.max(maxStep, step);
        previous = point;
    }
    assert.ok(maxStep / minStep < 1.06, `相邻采样间距差太多（${minStep.toFixed(3)}~${maxStep.toFixed(3)}）⇒ 段接缝算错了`);
});

test('★★几何：所有采样点都落在圆角矩形上（不外凸、不切角）', () => {
    const total = quickFindPerimeterLength(RECT);
    const straightX = RECT.halfWidth - RECT.radius;
    const straightY = RECT.halfHeight - RECT.radius;
    for (let index = 0; index < 240; index += 1) {
        const point = quickFindPerimeterPoint((total * index) / 240, RECT);
        assert.ok(Math.abs(point.x) <= RECT.halfWidth + 1e-6, `x=${point.x} 超出半宽`);
        assert.ok(Math.abs(point.y) <= RECT.halfHeight + 1e-6, `y=${point.y} 超出半高`);
        // 落在直角区域（不在四条直边上）⇒ 必须满足圆弧方程
        const dx = Math.abs(point.x) - straightX;
        const dy = Math.abs(point.y) - straightY;
        if (dx > 1e-6 && dy > 1e-6) {
            const distance = Math.hypot(dx, dy);
            assert.ok(Math.abs(distance - RECT.radius) < 1e-6,
                `(${point.x.toFixed(2)}, ${point.y.toFixed(2)}) 不在圆角上：半径 ${distance.toFixed(3)} ≠ ${RECT.radius}`);
        }
        // 每条直边只有一条坐标可以浮动
        const onVertical = Math.abs(Math.abs(point.x) - RECT.halfWidth) < 1e-6;
        const onHorizontal = Math.abs(Math.abs(point.y) - RECT.halfHeight) < 1e-6;
        assert.ok(onVertical || onHorizontal || (dx > 0 && dy > 0), '点既不在直边也不在圆角上');
    }
});

test('★几何：头的位置随时间匀速推进，一圈回到起点', () => {
    const total = quickFindPerimeterLength(RECT);
    assert.equal(quickFindEdgeHeadAt(0, RECT), 0);
    const quarter = quickFindEdgeHeadAt(QUICK_FIND_IDLE.edgeCycleSeconds / 4, RECT);
    assert.ok(Math.abs(quarter - total / 4) < 1e-6, `1/4 圈应走 ${total / 4}，实得 ${quarter}`);
    const full = quickFindEdgeHeadAt(QUICK_FIND_IDLE.edgeCycleSeconds, RECT);
    assert.ok(Math.abs(full) < 1e-9, '满一圈回到 0（否则每圈会留下一个固定偏移）');
    assert.ok(quickFindEdgeHeadAt(2.5, RECT) > quickFindEdgeHeadAt(1.5, RECT), '时间往前走，头必须往前走');
});

// ============================================================
// 二、时间轴：亮度与裁剪
// ============================================================

test('★彗尾亮度：头最亮、尾端收 0、整段单调（不是一颗跑动的亮点）', () => {
    assert.equal(quickFindEdgeAlphaAt(0), 1);
    assert.equal(quickFindEdgeAlphaAt(1), 0);
    assert.equal(quickFindEdgeAlphaAt(-1), 1, '越界收敛到头');
    assert.equal(quickFindEdgeAlphaAt(2), 0);
    let previous = 2;
    for (let step = 1; step <= 20; step += 1) {
        const alpha = quickFindEdgeAlphaAt(step / 20);
        assert.ok(alpha < previous, `第 ${step} 段没有继续变暗（${previous} → ${alpha}）`);
        previous = alpha;
    }
    // 头两成仍然要有明显亮度：否则 80px 会被看成「一条越来越淡的灰带」
    assert.ok(quickFindEdgeAlphaAt(0.2) > 0.6, `头 20% 只有 ${quickFindEdgeAlphaAt(0.2).toFixed(2)}，太暗`);
});

test('★刷光节奏：扫 1.7s + 歇 2.8s 循环；休息期给 −1（收工信号）', () => {
    const sweep = QUICK_FIND_IDLE.sheenSweepSeconds;
    const rest = QUICK_FIND_IDLE.sheenRestSeconds;
    assert.equal(quickFindSheenProgressAt(-1), -1);
    assert.equal(quickFindSheenProgressAt(0), 0);
    assert.ok(Math.abs(quickFindSheenProgressAt(sweep / 2) - 0.5) < 1e-9);
    assert.equal(quickFindSheenProgressAt(sweep), -1, '扫完那一拍就要给 −1（不能停在 1 上继续画）');
    assert.equal(quickFindSheenProgressAt(sweep + rest - 0.01), -1);
    assert.ok(Math.abs(quickFindSheenProgressAt(sweep + rest) - 0) < 1e-9, '下一趟从 0 重新开始');
    assert.equal(quickFindSheenProgressAt(Number.NaN), -1, '脏入参 ⇒ 当作没在扫，别把 NaN 写进颜色');
});

test('★刷光包络：两端淡入淡出、中段满；带内亮度两侧收 0', () => {
    assert.equal(quickFindSheenAlphaAt(-1), 0);
    assert.equal(quickFindSheenAlphaAt(0), 0);
    assert.equal(quickFindSheenAlphaAt(0.5), 1);
    assert.equal(quickFindSheenAlphaAt(1), 0);
    assert.ok(quickFindSheenBandAlphaAt(0) < 1e-9 && quickFindSheenBandAlphaAt(1) < 1e-9, '带的两侧不许留硬边');
    assert.ok(Math.abs(quickFindSheenBandAlphaAt(0.5) - 1) < 1e-9);
});

test('★★刷光行程：从节点左缘外扫到右缘外（不从中间凭空出现）', () => {
    const band = QUICK_FIND_IDLE.sheenBandPx;
    const left = quickFindSheenCenterX(0, RECT, band);
    const right = quickFindSheenCenterX(1, RECT, band);
    assert.ok(left < -RECT.halfWidth, `起手整条要在左缘外（实得 ${left}）`);
    assert.ok(right > RECT.halfWidth, `收尾整条要在右缘外（实得 ${right}）`);
    assert.ok(quickFindSheenCenterX(0.5, RECT, band) > left && quickFindSheenCenterX(0.5, RECT, band) < right,
        '中段必须单调地落在两端之间');
});

test('★★圆角裁剪：直段满高、圆角段收窄、出界为 0（不许画到圆角外面）', () => {
    const straight = RECT.halfWidth - RECT.radius;
    assert.equal(quickFindRectHalfHeight(0, RECT), RECT.halfHeight);
    assert.equal(quickFindRectHalfHeight(straight, RECT), RECT.halfHeight, '直段与圆角交界处仍是满高');
    const midCorner = quickFindRectHalfHeight(straight + RECT.radius * Math.SQRT1_2, RECT);
    assert.ok(midCorner < RECT.halfHeight && midCorner > 0, `45° 处应比满高矮（实得 ${midCorner}）`);
    assert.equal(quickFindRectHalfHeight(RECT.halfWidth + 1, RECT), 0, '已经出界 ⇒ 不画');
    assert.equal(quickFindRectHalfHeight(Number.NaN, RECT), 0, 'NaN 不许产 NaN 高度');
    // 颜色采样：整条竖带的面积应该比「按满高铺」小（说明真的被圆角削了）
    let clipped = 0;
    let full = 0;
    const band = QUICK_FIND_IDLE.sheenBandPx;
    for (let index = 0; index < 40; index += 1) {
        const x = -RECT.halfWidth + (2 * RECT.halfWidth * index) / 39;
        clipped += quickFindRectHalfHeight(x, RECT) * 2;
        full += RECT.halfHeight * 2;
    }
    assert.ok(clipped < full * 0.95, '圆角没削掉任何面积，说明裁剪没生效');
    void band;
});

test('★矩形兜底：尺寸量不到时给极小矩形，不产 NaN', () => {
    for (const bad of [Number.NaN, 0, -10]) {
        const rect = quickFindRimRect(bad, bad, QUICK_FIND_IDLE.edgeInsetPx);
        assert.ok(Number.isFinite(rect.halfWidth) && rect.halfWidth > 0);
        assert.ok(Number.isFinite(rect.radius) && rect.radius >= 0);
        const point = quickFindPerimeterPoint(10, rect);
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
    }
    // 圆角半径要被「半宽/半高」夹住，不能比按钮还大
    const tiny = quickFindRimRect(10, 8, 0);
    assert.ok(tiny.radius <= Math.min(tiny.halfWidth, tiny.halfHeight));
});

test('配色：流光与内侧刷光都是暖黄系，且刷光更亮', () => {
    const [er, eg, eb] = QUICK_FIND_EDGE_RGB;
    const [sr, sg, sb] = QUICK_FIND_SHEEN_RGB;
    assert.ok(er > 200 && eg > 200 && eb < eg, `流光应偏黄（实得 ${QUICK_FIND_EDGE_RGB}）`);
    assert.ok(sr + sg + sb > er + eg + eb, `刷光要「同色系但更亮」（${QUICK_FIND_SHEEN_RGB} vs ${QUICK_FIND_EDGE_RGB}）`);
});

// ============================================================
// 三、视图：沙盒跑真代码（cc 用记录型桩）
// ============================================================

interface IFakeLine {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
    readonly alpha: number;
    readonly width: number;
}

interface IFakeRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly alpha: number;
}

interface IFakeCircle {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly alpha: number;
}

function createFxSandbox(): {
    load: () => new (button: unknown) => { step(dt: number): void; dispose(): void };
    makeButton: (width: number, height: number) => FakeButton;
} {
    class FakeColor {
        constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
    }
    class FakeGraphics {
        lines: IFakeLine[] = [];
        rects: IFakeRect[] = [];
        circles: IFakeCircle[] = [];
        /** 多边形填充（第 105 批的头部封口走这条）—— `moveTo/lineTo` 累积，`fill()` 落一条。 */
        polys: { points: { x: number; y: number }[]; alpha: number }[] = [];
        clears = 0;
        lineWidth = 1;
        stroke = new FakeColor();
        fill = new FakeColor();
        private strokeColor: FakeColor = new FakeColor();
        private fillColor: FakeColor = new FakeColor();
        private path: { x0: number; y0: number; x1: number; y1: number } | null = null;
        private polyPoints: { x: number; y: number }[] = [];
        private pending: { x: number; y: number; width: number; height: number } | null = null;
        private pendingCircle: { x: number; y: number; radius: number } | null = null;
        set strokeColorValue(color: FakeColor) { this.strokeColor = color; }
        clear(): void {
            this.lines = [];
            this.rects = [];
            this.circles = [];
            this.polys = [];
            this.polyPoints = [];
            this.path = null;
            this.clears += 1;
        }
        moveTo(x: number, y: number): void {
            this.path = { x0: x, y0: y, x1: x, y1: y };
            this.polyPoints = [{ x, y }];
        }
        lineTo(x: number, y: number): void {
            if (this.polyPoints.length > 0) this.polyPoints.push({ x, y });
            if (!this.path) return;
            this.path.x1 = x;
            this.path.y1 = y;
        }
        strokePath(): void {
            if (!this.path) return;
            this.lines.push({ ...this.path, alpha: this.strokeColor.a, width: this.lineWidth });
            this.path = null;
            // cc 的 `stroke()` 画完就把路径吃掉 ⇒ 折线不能再被后面的 `fill()` 当成多边形填一遍。
            this.polyPoints = [];
        }
        rect(x: number, y: number, width: number, height: number): void {
            this.pending = { x, y, width, height };
        }
        circle(x: number, y: number, radius: number): void {
            this.pendingCircle = { x, y, radius };
        }
        fillPath(): void {
            // cc 的 `Graphics.fill()` 把**当前路径**填掉就重置路径 ⇒ 桩按同一语义来：
            // 一颗圆 fill 掉之后不许再被下一次 fill 重填（否则所有粒子都会被最后那颗的颜色盖掉）。
            if (this.pendingCircle) {
                this.circles.push({ ...this.pendingCircle, alpha: this.fillColor.a });
                this.pendingCircle = null;
                return;
            }
            if (this.pending) {
                this.rects.push({ ...this.pending, alpha: this.fillColor.a });
                this.pending = null;
                return;
            }
            if (this.polyPoints.length >= 3) {
                this.polys.push({ points: this.polyPoints.slice(), alpha: this.fillColor.a });
            }
            this.polyPoints = [];
        }
    }
    // 视图里写的是 `graphics.strokeColor = color` / `graphics.stroke()` / `fill()`。
    // 桩用 setter + 同名方法，键名保持与引擎一致。
    class Graphics {
        readonly impl = new FakeGraphics();
        constructor() {
            const impl = this.impl;
            Object.defineProperty(this, 'strokeColor', {
                set: (color: FakeColor) => { impl.strokeColor = new FakeColor(color.r, color.g, color.b, color.a); },
            });
            Object.defineProperty(this, 'fillColor', {
                set: (color: FakeColor) => { impl.fillColor = new FakeColor(color.r, color.g, color.b, color.a); },
            });
        }
        get lineWidth(): number { return this.impl.lineWidth; }
        set lineWidth(value: number) { this.impl.lineWidth = value; }
        get lines(): IFakeLine[] { return this.impl.lines; }
        get rects(): IFakeRect[] { return this.impl.rects; }
        get circles(): IFakeCircle[] { return this.impl.circles; }
        get polys(): { points: { x: number; y: number }[]; alpha: number }[] { return this.impl.polys; }
        get clears(): number { return this.impl.clears; }
        clear(): void { this.impl.clear(); }
        moveTo(x: number, y: number): void { this.impl.moveTo(x, y); }
        lineTo(x: number, y: number): void { this.impl.lineTo(x, y); }
        stroke(): void { this.impl.strokePath(); }
        rect(x: number, y: number, width: number, height: number): void { this.impl.rect(x, y, width, height); }
        circle(x: number, y: number, radius: number): void { this.impl.circle(x, y, radius); }
        fill(): void { this.impl.fillPath(); }
    }
    class UITransform {
        width = 0;
        height = 0;
    }
    class FakeNode {
        readonly name: string;
        layer = 0;
        isValid = true;
        activeInHierarchy = true;
        children: FakeNode[] = [];
        readonly components: { ctor: unknown; instance: unknown }[] = [];
        /** 挂上的那颗 `Graphics`（用例直接读它量几何，不用在 `components` 里猜）。 */
        gfx: unknown = null;
        parent: FakeNode | null = null;
        private readonly transform = new UITransform();
        constructor(name = '') { this.name = name; }
        addComponent(ctor: any): any {
            const instance = ctor === UITransform ? this.transform
                : ctor === Graphics ? new Graphics() : new ctor();
            this.components.push({ ctor, instance });
            if (ctor === Graphics) this.gfx = instance;
            return instance;
        }
        getComponent(ctor: any): any {
            if (ctor === UITransform) return this.transform;
            const found = this.components.find((item) => item.ctor === ctor);
            return found ? found.instance : null;
        }
        insertChild(child: FakeNode, index: number): void {
            child.parent = this;
            this.children.splice(Math.max(0, Math.min(index, this.children.length)), 0, child);
        }
        destroy(): void { this.isValid = false; }
    }

    const code = ts.transpileModule(readFileSync('assets/script/app/main/QuickFindIdleFx.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context: Record<string, unknown> = {};
    context.exports = {};
    context.module = { exports: context.exports };
    context.require = (id: string) => {
        if (id === 'cc') return { Color: FakeColor, Graphics, Node: FakeNode, UITransform };
        if (id.endsWith('/QuickFindIdleTimeline')) {
            return {
                QUICK_FIND_EDGE_RGB,
                QUICK_FIND_IDLE,
                QUICK_FIND_SHEEN_RGB,
                QUICK_FIND_SPARK,
                QUICK_FIND_SPARK_RGB,
                quickFindEdgeAlphaAt,
                quickFindEdgeCapPath,
                quickFindEdgeHeadAt,
                quickFindPerimeterLength,
                quickFindPerimeterPoint,
                quickFindRectHalfHeight,
                quickFindRimRect,
                quickFindSheenAlphaAt,
                quickFindSheenBandAlphaAt,
                quickFindSheenCenterX,
                quickFindSheenProgressAt,
                quickFindSparkAt,
            };
        }
        throw new Error(`Unexpected require: ${id}`);
    };
    runInNewContext(code, context);
    const exported = context.exports as { QuickFindIdleFx: new (button: unknown) => { step(dt: number): void; dispose(): void } };

    const makeButton = (width: number, height: number): FakeButton => {
        const button = new FakeNode('BeginGame') as unknown as FakeButton;
        button.transform.width = width;
        button.transform.height = height;
        // 线上 prefab 里第一颗子节点就是文字（`LoginLab`）：三层特效必须插到它前面。
        const label = new FakeNode('LoginLab');
        button.insertChild(label, 0);
        return button;
    };

    return { load: () => exported.QuickFindIdleFx, makeButton };
}

interface FakeButton {
    readonly name: string;
    layer: number;
    activeInHierarchy: boolean;
    isValid: boolean;
    readonly children: { name: string; layer: number; isValid: boolean }[];
    readonly transform: { width: number; height: number };
    insertChild(child: unknown, index: number): void;
    destroy(): void;
    getComponent(ctor: unknown): unknown;
    addComponent(ctor: unknown): unknown;
}

type FxHandle = { step(dt: number): void; dispose(): void };

type FakeGfx = {
    lines: IFakeLine[];
    rects: IFakeRect[];
    circles: IFakeCircle[];
    polys: { points: { x: number; y: number }[]; alpha: number }[];
    clears: number;
};

function graphicsOf(button: FakeButton, name: string): FakeGfx {
    const node = button.children.find((child) => child.name === name) as unknown as
        { gfx?: FakeGfx | null } | undefined;
    assert.ok(node, `按钮下应挂 ${name}（实得 ${button.children.map((c) => c.name).join('/')}）`);
    const graphics = node!.gfx;
    assert.ok(graphics, `${name} 上应该有 Graphics`);
    return graphics!;
}

test('★★视图：四层特效插在文字之前（压在按钮贴图上、字之下），layer 跟着按钮', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    button.layer = 33554432;
    const fx = new Fx(button);
    void fx;

    const names = button.children.map((child) => child.name);
    assert.deepEqual(names, ['QuickFindRim', 'QuickFindSheen', 'QuickFindTrail', 'QuickFindSpark', 'LoginLab'],
        `四层的顺序必须是「底光 / 刷光 / 流光 / 粒子」再文字，实得 ${names.join('/')}`);
    for (const child of button.children) {
        if (child.name === 'LoginLab') continue;
        assert.equal(child.layer, button.layer, '自建节点要继承按钮的 layer（否则相机不渲染）');
    }
});

test('★★视图：流光就是 195px 长、从顶部中点起手、四分之一圈走到右侧', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    const fx = new Fx(button);

    fx.step(0);
    const trail = graphicsOf(button, 'QuickFindTrail');
    const core = trail.lines.filter((line) => line.width === QUICK_FIND_IDLE.edgeCoreWidthPx);
    assert.ok(core.length >= QUICK_FIND_IDLE.edgeSegments, `亮芯段数不足（${core.length}）`);

    const length = core.reduce((sum, line) => sum + Math.hypot(line.x1 - line.x0, line.y1 - line.y0), 0);
    // 195px 从顶部中点往左铺：直线段占绝大部分，只有尾部一段过左上圆角 ⇒ 弦长差 ≤6px。
    assert.ok(Math.abs(length - QUICK_FIND_IDLE.edgeTrailPx) <= 6,
        `流光总长 ${length.toFixed(2)}px 应等于 ${QUICK_FIND_IDLE.edgeTrailPx}px（弦长与弧长差 ≤6px）`);

    // 头 = 最后一段的终点（alpha 最高）；起手在顶部中点
    const head = core[core.length - 1];
    const brightest = core.reduce((best, line) => (line.alpha > best.alpha ? line : best), core[0]);
    assert.equal(brightest, head, '头必须是最后画的那一段（从尾往头画）');
    assert.ok(Math.abs(head.x1) < 1e-6 && Math.abs(head.y1 - RECT.halfHeight) < 1e-6,
        `起手头应在顶部中点，实得 (${head.x1}, ${head.y1})`);

    // 四分之一圈后：头到右边
    fx.step(QUICK_FIND_IDLE.edgeCycleSeconds / 4);
    const moved = graphicsOf(button, 'QuickFindTrail').lines
        .filter((line) => line.width === QUICK_FIND_IDLE.edgeCoreWidthPx);
    const movedHead = moved[moved.length - 1];
    assert.ok(Math.abs(movedHead.x1 - RECT.halfWidth) < 1e-6,
        `1/4 圈后头应在右边（x=${movedHead.x1}）⇒ 顺时针`);
    assert.ok(Math.abs(movedHead.y1) < 1e-6, `1/4 圈后 y 应回 0（实得 ${movedHead.y1}）`);

    // 所有落点都在圆角矩形边界上（不许画到按钮外面）
    for (const line of trail.lines) {
        for (const [x, y] of [[line.x0, line.y0], [line.x1, line.y1]] as const) {
            assert.ok(Math.abs(x) <= RECT.halfWidth + 1e-6 && Math.abs(y) <= RECT.halfHeight + 1e-6,
                `(${x.toFixed(2)}, ${y.toFixed(2)}) 跑到按钮外面了`);
        }
    }
    fx.dispose();
    void PAGE_SRC;
    void FX_SRC;
});

/** 把点投到「头部切向 / 法向」这套局部坐标上：`along` 为正 = 往前走，`across` = 横向偏多少。 */
function projectOnHeadAxes(
    points: readonly { x: number; y: number }[],
    head: number,
): { along: number; across: number }[] {
    const tip = quickFindPerimeterPoint(head, RECT);
    const back = quickFindPerimeterPoint(head - 1, RECT);
    const length = Math.hypot(tip.x - back.x, tip.y - back.y);
    const tx = (tip.x - back.x) / length;
    const ty = (tip.y - back.y) / length;
    const nx = -ty;
    const ny = tx;
    return points.map((point) => ({
        along: (point.x - tip.x) * tx + (point.y - tip.y) * ty,
        across: (point.x - tip.x) * nx + (point.y - tip.y) * ny,
    }));
}

test('★★需求：流光头部是 corner = 3 的圆角矩形（第 105 批，不再是平头方块）', () => {
    // 用户原话（配按钮右下角截图，红框圈住流光末端那个方块）：
    //   「这部分应该是一个圆角的矩形//或者是圆点，corner 大约是3左右」
    assert.equal(QUICK_FIND_IDLE.edgeHeadRadiusPx, 3, 'corner 3（原话"大约是3左右"）');

    const width = QUICK_FIND_IDLE.edgeCoreWidthPx;
    const r = QUICK_FIND_IDLE.edgeHeadRadiusPx;
    // 右侧中点：切线是竖的，量起来最干净（但函数本身对任意弧长都成立）。
    const head = quickFindPerimeterLength(RECT) * 0.25;
    const path = quickFindEdgeCapPath(head, width, RECT);
    assert.ok(path.length >= 8, `封口顶点太少（${path.length}），圆角画不出来`);

    const projected = projectOnHeadAxes(path, head);
    const maxAlong = Math.max(...projected.map((p) => p.along));
    const maxAcross = Math.max(...projected.map((p) => Math.abs(p.across)));

    // ① 往前伸 2r：端面处两个圆角刚好各收 r，直边剩 宽 − 2r
    assert.ok(Math.abs(maxAlong - r * 2) < 1e-9, `封口应往前伸 2r = ${r * 2}px（实得 ${maxAlong}）`);
    assert.ok(Math.abs(maxAcross - width / 2) < 1e-9, `封口两侧要压到线体的半宽 ${width / 2}px（实得 ${maxAcross}）`);

    // ② 基座两点与线体端面**完全重合** ⇒ 线体那两个直角被盖在填充里面（这才是"方块消失"的原因）
    const base = projected.filter((p) => Math.abs(p.along) < 1e-9);
    assert.equal(base.length, 2, '基座只能有两个点');
    for (const point of base) {
        assert.ok(Math.abs(Math.abs(point.across) - width / 2) < 1e-9,
            `基座应贴在线体端面(±${width / 2})，实得 ${point.across}`);
    }

    // ③ 端面直边只剩 宽 − 2r = 9px（两个端面点的 |across| 正好是 半宽 − r）
    const face = projected.filter((p) => Math.abs(p.along - maxAlong) < 1e-9);
    assert.equal(face.length, 2, `端面直边应有两个端点（实得 ${face.length}）`);
    for (const point of face) {
        assert.ok(Math.abs(Math.abs(point.across) - (width / 2 - r)) < 1e-9,
            `端面直边应剩 ${width - r * 2}px（across=${point.across}）`);
    }

    // ④ 圆角半径**就是 r**：弧上每一点到各自圆心 (r, ±(半宽−r)) 的距离必须等于 r
    let arcPoints = 0;
    for (const point of projected) {
        if (point.along <= r + 1e-9) continue;
        arcPoints += 1;
        const centerAcross = Math.sign(point.across) * (width / 2 - r);
        const distance = Math.hypot(point.along - r, point.across - centerAcross);
        assert.ok(Math.abs(distance - r) < 1e-9, `圆角半径 ${distance.toFixed(3)} ≠ ${r}（along=${point.along}）`);
    }
    assert.ok(arcPoints >= 6, `圆角采样点太少（${arcPoints}）`);

    // ⑤ 线比 2r 还细时 r 收敛到 半宽 ⇒ 端面直边收成 0，退化成「圆点」（用户给的第二选项）
    const thinWidth = 4;
    const thinR = Math.min(r, thinWidth / 2);
    const thin = projectOnHeadAxes(quickFindEdgeCapPath(head, thinWidth, RECT), head);
    const thinThick = thin.filter((p) => Math.abs(p.along - thinR * 2) < 1e-9);
    assert.equal(thinThick.length, 2, `4px 的线端面该有两点（实得 ${thinThick.length}）`);
    for (const point of thinThick) {
        assert.ok(Math.abs(point.across) < 1e-9, `4px 的线应退化成半圆头（across=${point.across}）`);
    }
    // ⑥ 退化入参不许产生 NaN 坐标（`moveTo(NaN)` 会让整条 Graphics 静默不渲染）
    assert.deepEqual(quickFindEdgeCapPath(head, 0, RECT), [], '线宽 0 ⇒ 不画封口');
    assert.deepEqual(quickFindEdgeCapPath(head, Number.NaN, RECT), [], '线宽 NaN ⇒ 不画封口');
    for (const point of quickFindEdgeCapPath(Number.NaN, QUICK_FIND_IDLE.edgeCoreWidthPx, RECT)) {
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y),
            `弧长 NaN 时应退回起手点，不许算出 NaN 坐标（${point.x}, ${point.y}）`);
    }
});

test('★★视图：两遍描边各自补一块封口，位置就在头那一端（只补芯会露出外晕的直角）', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    const fx = new Fx(button);

    fx.step(0);
    const trail = graphicsOf(button, 'QuickFindTrail');
    assert.equal(trail.polys.length, 2, '外晕与亮芯各一块封口（少一块就会在另一遍的端头露出直角）');

    // 外晕那块按 `edgeHaloAlpha` 降亮度，亮芯那块满亮 —— 顺序必须是「先晕后芯」。
    const [haloPoly, corePoly] = trail.polys;
    assert.ok(Math.abs(haloPoly.alpha - Math.round(255 * QUICK_FIND_IDLE.edgeHaloAlpha)) <= 1,
        `外晕封口的 alpha 应为 ${Math.round(255 * QUICK_FIND_IDLE.edgeHaloAlpha)}（实得 ${haloPoly.alpha}）`);
    assert.equal(corePoly.alpha, 255, '亮芯封口必须满亮');

    // 基座中点 = 最后一段亮芯的终点（头）。差一像素就会在头上顶出一块毛刺。
    const core = trail.lines.filter((line) => line.width === QUICK_FIND_IDLE.edgeCoreWidthPx);
    const head = core[core.length - 1];
    const baseMid = {
        x: (corePoly.points[0].x + corePoly.points[1].x) / 2,
        y: (corePoly.points[0].y + corePoly.points[1].y) / 2,
    };
    assert.ok(Math.hypot(baseMid.x - head.x1, baseMid.y - head.y1) < 1e-9,
        `封口基座 (${baseMid.x}, ${baseMid.y}) 应落在头部终点 (${head.x1}, ${head.y1})`);

    // 封口只往前伸，不该把端头往回收（长度守卫按弦长量，`lines` 里也不许混进封口的顶点）。
    assert.ok(corePoly.points.length >= 8, `封口顶点太少（${corePoly.points.length}）`);
    assert.equal(core.length, QUICK_FIND_IDLE.edgeSegments, '弦段数不许被封口改动（195px 靠它量）');

    // 走到别处也跟着走：1/4 圈后封口基座在右边中点
    fx.step(QUICK_FIND_IDLE.edgeCycleSeconds / 4);
    const later = graphicsOf(button, 'QuickFindTrail');
    const laterCore = later.lines.filter((line) => line.width === QUICK_FIND_IDLE.edgeCoreWidthPx);
    const laterHead = laterCore[laterCore.length - 1];
    const laterPoly = later.polys[later.polys.length - 1];
    const laterMid = {
        x: (laterPoly.points[0].x + laterPoly.points[1].x) / 2,
        y: (laterPoly.points[0].y + laterPoly.points[1].y) / 2,
    };
    assert.ok(Math.hypot(laterMid.x - laterHead.x1, laterMid.y - laterHead.y1) < 1e-9,
        '封口必须跟着头走（不能停在起手位置）');
    assert.ok(Math.abs(laterHead.x1 - RECT.halfWidth) < 1e-6);
    fx.dispose();
});

test('★★视图：内侧刷光是真的被圆角裁开（两侧条更矮），休息期一条都不留', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    const fx = new Fx(button);

    // 时间轴：1.7s 扫一趟 + 2.8s 休息 = 4.5s 一个循环。下面按「进度」反推要走多久。
    const cycle = QUICK_FIND_IDLE.sheenSweepSeconds + QUICK_FIND_IDLE.sheenRestSeconds;
    const restElapsed = QUICK_FIND_IDLE.sheenSweepSeconds + 0.5;

    // ① 休息期（第一趟扫完、下一趟还没开始）⇒ 整条清掉
    fx.step(restElapsed);
    assert.equal(graphicsOf(button, 'QuickFindSheen').rects.length, 0, '休息期必须一条都不留（否则等于常亮）');

    // ② 扫到正中（进度 0.5）⇒ 带子在按钮中央，一条都不该被圆角削（别把「全矮」当成裁剪生效）
    fx.step(cycle - restElapsed + QUICK_FIND_IDLE.sheenSweepSeconds * 0.5);
    const middle = graphicsOf(button, 'QuickFindSheen').rects;
    assert.ok(middle.length > 0, '扫过时应该有竖带');
    const middleHeights = new Set(middle.map((rect) => rect.height));
    assert.equal(middleHeights.size, 1, `中央那一段是全高，不该有高矮差（实得 ${[...middleHeights].join('/')}）`);

    // ③ 扫到右端（进度 0.93）⇒ 越靠边的条越矮（圆角裁剪真的生效）
    fx.step(QUICK_FIND_IDLE.sheenSweepSeconds * (0.93 - 0.5));
    const rects = graphicsOf(button, 'QuickFindSheen').rects;
    assert.ok(rects.length > 0, '扫过时应该有竖带');
    for (const rect of rects) {
        assert.ok(Math.abs(rect.x) <= RECT.halfWidth + QUICK_FIND_IDLE.sheenBandPx, `竖带跑出按钮：x=${rect.x}`);
        assert.ok(rect.height <= RECT.halfHeight * 2 + 1e-6, '高度不许超过按钮内高');
        assert.ok(rect.alpha > 0 && rect.alpha <= 255);
    }
    const tallest = Math.max(...rects.map((rect) => rect.height));
    const shortest = Math.min(...rects.map((rect) => rect.height));
    assert.ok(tallest - shortest > 5,
        `圆角裁剪没生效：最高 ${tallest.toFixed(2)} / 最矮 ${shortest.toFixed(2)}`);
    fx.dispose();
});

// ============================================================
// 三·B 头部金色粒子（第 97 批）
// ============================================================

/** 某一拍「消散圆」的圆心：头部向后 `centerBackPx`（`elapsed` 可为开局那点负值）。 */
function spreadCenterAt(elapsed: number): { x: number; y: number } {
    const cycle = QUICK_FIND_IDLE.edgeCycleSeconds;
    const safe = elapsed < 0 ? elapsed + Math.ceil(-elapsed / cycle) * cycle : elapsed;
    return quickFindPerimeterPoint(quickFindEdgeHeadAt(safe, RECT) - QUICK_FIND_SPARK.centerBackPx, RECT);
}

test('★★粒子：消散圆 = 头部向后 30px 为圆心、直径 120px（第 100 批「光粒只要 2 倍」）', () => {
    // 第 97 批的原话是 15 / 60；第 100 批「光粒只要 2 倍」（描边是 3 倍，粒子单独 2 倍）。
    assert.equal(QUICK_FIND_SPARK.centerBackPx, 30, '15 × 2');
    assert.equal(QUICK_FIND_SPARK.spreadDiameterPx, 120, '60 × 2');
    // 倍数要对得上：粒子这一族整体 2 倍，别只放大消散圆而圆点还是原来那么大。
    assert.equal(QUICK_FIND_SPARK.dotRadiusMaxPx, 5.6, '2.8 × 2');
    assert.equal(QUICK_FIND_SPARK.bornRadiusPx, 10, '5 × 2');
    assert.equal(QUICK_FIND_SPARK.dotRadiusMinPx * 2, QUICK_FIND_SPARK.dotRadiusMaxPx,
        '半径区间要同比放大（min/max 差一倍的关系别丢）');
    assert.ok(QUICK_FIND_SPARK.count > 0 && QUICK_FIND_SPARK.lifeSeconds > 0);
    // 金色：红最高、蓝最低（偏暖黄），且比流光芯更浓（蓝通道更低）。
    const [r, g, b] = QUICK_FIND_SPARK_RGB;
    assert.ok(r >= 200 && b < g && b < QUICK_FIND_EDGE_RGB[2],
        `粒子要读成"金粉"（实得 ${QUICK_FIND_SPARK_RGB}）`);
});

test('★★粒子：任何一颗都不飘出「直径 60」的消散圆（按它**自己出生那一刻**的圆心量）', () => {
    const radius = QUICK_FIND_SPARK.spreadDiameterPx / 2;
    const life = QUICK_FIND_SPARK.lifeSeconds;
    // 扫两圈（5.6s × 2），每 0.05s 取一拍：所有槽位的所有相位都会被覆盖。
    for (let elapsed = 0; elapsed <= QUICK_FIND_IDLE.edgeCycleSeconds * 2; elapsed += 0.05) {
        for (let index = 0; index < QUICK_FIND_SPARK.count; index += 1) {
            const spark = quickFindSparkAt(index, elapsed, RECT);
            assert.ok(spark, `第 ${index} 颗在 t=${elapsed.toFixed(2)} 应该活着`);
            // 圆心在动（约 131px/s），必须用「出生那一刻」的圆心：elapsed − progress × life。
            const center = spreadCenterAt(elapsed - spark!.progress * life);
            const distance = Math.hypot(spark!.x - center.x, spark!.y - center.y);
            assert.ok(distance <= radius + QUICK_FIND_SPARK.dotRadiusMaxPx + 1e-6,
                `第 ${index} 颗飘到 ${distance.toFixed(1)}px（半径上限 ${radius}）`);
        }
    }
});

test('★★粒子：出生点贴着圆心，之后越飘越远、越小、越淡（消散而非平移）', () => {
    const slot = 0;
    const life = QUICK_FIND_SPARK.lifeSeconds;
    // 浮点下 `3 × 0.6 % 0.6` 不一定是 0 ⇒ 扫一遍取**进度最小**的那一拍当"刚出生"。
    let bornAt = 0;
    let minProgress = 1;
    for (let t = 0; t < 3; t += 0.001) {
        const spark = quickFindSparkAt(slot, t, RECT);
        if (spark && spark.progress < minProgress) {
            minProgress = spark.progress;
            bornAt = t;
        }
    }
    assert.ok(minProgress < 0.01, `扫不到"刚出生"的相位（最小进度 ${minProgress.toFixed(3)}）`);
    const born = quickFindSparkAt(slot, bornAt, RECT)!;
    const bornCenter = spreadCenterAt(bornAt - born.progress * life);
    const bornDistance = Math.hypot(born.x - bornCenter.x, born.y - bornCenter.y);
    assert.ok(bornDistance <= QUICK_FIND_SPARK.bornRadiusPx + QUICK_FIND_SPARK.dotRadiusMaxPx + 1e-6,
        `刚出生应该贴着圆心（实得 ${bornDistance.toFixed(2)}px）`);

    const half = quickFindSparkAt(slot, bornAt + life / 2, RECT)!;
    assert.ok(half.alpha < born.alpha, '半程必须比刚出生淡');
    assert.ok(half.radius < born.radius, '半程必须比刚出生小');
    // 半程时它离**当前**圆心更远（圆心自己往前走了，粒子留在原地）。
    const halfCenter = spreadCenterAt(bornAt + life / 2 - half.progress * life);
    const halfDistance = Math.hypot(half.x - halfCenter.x, half.y - halfCenter.y);
    assert.ok(halfDistance > bornDistance,
        `半程应该已经飘开（${halfDistance.toFixed(2)} vs ${bornDistance.toFixed(2)}）`);
    // 而且和"当前头部"对不上 ⇒ 证明它没有跟着头跑。
    const currentCenter = spreadCenterAt(bornAt + life / 2);
    assert.ok(Math.hypot(half.x - currentCenter.x, half.y - currentCenter.y) > 5,
        '粒子跟着头跑 ⇒ 这一颗画错成了"串在头上的珠子"');

    // 寿命末尾：几乎透明（视图那边 `alpha <= 0.01` 就跳过，等于消失）。
    const dying = quickFindSparkAt(slot, bornAt + life * 0.999, RECT)!;
    assert.ok(dying.alpha < 0.02, `末尾要淡到看不见（实得 ${dying.alpha.toFixed(3)}）`);
});

test('★★粒子：同一拍反复算结果一致（确定性），且不依赖帧率', () => {
    const a = quickFindSparkAt(3, 1.234, RECT)!;
    const b = quickFindSparkAt(3, 1.234, RECT)!;
    assert.deepEqual({ ...a }, { ...b }, '带随机数就会每帧乱跳，沙盒里也没法钉范围');
    // 年龄按寿命取模 ⇒ 隔一个寿命回到同一**相位**（大小 / 亮度一致）。
    // 🔴 位置**不该**一致：出生点取的是"出生那一刻的头部"，隔 0.6s 头已经走了 78px。
    const c = quickFindSparkAt(3, 1.234 + QUICK_FIND_SPARK.lifeSeconds, RECT)!;
    assert.ok(Math.abs(a.progress - c.progress) < 1e-6, `相位应相同（${a.progress} vs ${c.progress}）`);
    assert.ok(Math.abs(a.alpha - c.alpha) < 1e-6 && Math.abs(a.radius - c.radius) < 1e-6);
    assert.ok(Math.hypot(a.x - c.x, a.y - c.y) > 10, '位置应随出生时刻前进（跟着头走就错了）');
    assert.equal(quickFindSparkAt(Number.NaN, 1, RECT), null);
    assert.equal(quickFindSparkAt(0, Number.NaN, RECT), null);
});

test('★★视图：粒子画成圆点（circle + fill），压在流光之上、文字之下', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    const fx = new Fx(button);
    fx.step(0.4);

    const spark = graphicsOf(button, 'QuickFindSpark');
    assert.ok(spark.circles.length > 0, '一颗粒子都没画出来');
    assert.ok(spark.circles.length <= QUICK_FIND_SPARK.count, '同时亮的颗数不许超过 count');
    for (const circle of spark.circles) {
        assert.ok(circle.radius > 0 && circle.radius <= QUICK_FIND_SPARK.dotRadiusMaxPx,
            `圆点半径 ${circle.radius} 越界`);
        assert.ok(circle.alpha > 0 && circle.alpha <= 255);
    }
    // 层序：粒子排在流光之后、文字之前。
    const names = button.children.map((child) => child.name);
    assert.ok(names.indexOf('QuickFindSpark') > names.indexOf('QuickFindTrail'));
    assert.ok(names.indexOf('QuickFindSpark') < names.indexOf('LoginLab'));

    // 隐藏时一并停画（与其余三层同一口径）。
    const before = spark.circles.length;
    void before;
    const clears = graphicsOf(button, 'QuickFindSpark').clears;
    button.activeInHierarchy = false;
    fx.step(0.1);
    assert.equal(graphicsOf(button, 'QuickFindSpark').clears, clears, '按钮不可见时不该再擦重画粒子');
    fx.dispose();
});

test('★视图：按钮被隐藏（引导 / 弹窗遮罩）时停表也停画；dispose 收干净', () => {
    const sandbox = createFxSandbox();
    const Fx = sandbox.load();
    const button = sandbox.makeButton(BUTTON_WIDTH, BUTTON_HEIGHT);
    const fx = new Fx(button);
    fx.step(0.1);
    const before = graphicsOf(button, 'QuickFindTrail').clears;

    button.activeInHierarchy = false;
    fx.step(0.1);
    assert.equal(graphicsOf(button, 'QuickFindTrail').clears, before,
        '按钮不可见时不该再重画（引导期 / 弹窗遮罩期常驻空转很浪费）');

    button.activeInHierarchy = true;
    fx.step(0.1);
    assert.ok(graphicsOf(button, 'QuickFindTrail').clears > before, '重新可见后要接着画');

    fx.dispose();
    for (const name of ['QuickFindRim', 'QuickFindSheen', 'QuickFindTrail', 'QuickFindSpark']) {
        const node = button.children.find((child) => child.name === name);
        assert.equal(node?.isValid, false, `dispose 必须销毁 ${name}`);
    }
    fx.step(0.1);
});

// ============================================================
// 四、接线守卫
// ============================================================

test('★★接线（已退役）：MainPage 不再挂这套 Graphics 动效，按钮的流光交给美术动画', () => {
    // 换美术那版（第 163 批）：底图是 `BeginGame/QuickFindSkeleton` 的 spine 循环动画，
    // 这里再挂一套 `Graphics` 流光会叠两层、还会按旧 274×114 的圆角画到新底图外面。
    // 注释里点名它是允许的（第 163 批就是在 `start()` 写了「为什么不再挂」），
    // 所以先剥注释再看代码 —— 否则守卫会被自己的说明绊倒。
    const pageCode = PAGE_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(pageCode, /QuickFindIdleFx/,
        '`MainPage` 不许再 import / new / step 这套动效；要恢复就把判据一起加回来');
    assert.doesNotMatch(pageCode, /ensureQuickFindIdleFx|quickFindIdleFx/);
    // 判据仍在：按钮显隐还是那三处（`open` 702 / 弹窗遮罩 / 宝箱栏收起），别顺手删
    assert.match(PAGE_SRC, /this\.startButton\.active = this\.quickFindUnlocked;/);
});

test('★★接线：动效里不许用 tween，也不许自己 schedule（一律由外部 step 驱动）', () => {
    // 头注释里本来就写着「不用 cc.tween」——检查前先把注释剥掉，否则守卫会被自己的说明绊倒。
    const code = FX_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\btween\b|Tween\./, '主城页每局重建，tween 会写已回收的节点');
    assert.doesNotMatch(code, /schedule\(|scheduleOnce\(/, '时间轴只按 `elapsed` 采样，不要自带调度');
    // 颜色实例逐帧复用：全文件只许 new 三次（`edgeColor` / `sheenColor` / `sparkColor`），step 里一次都不许
    assert.equal((code.match(/new Color\(/g) ?? []).length, 3,
        '颜色实例要逐帧复用（Graphics 的颜色 setter 是拷贝，只改 .a 就够）');
    // 三层节点都插在最前：插到后面会盖住「快速寻敌」四个字
    assert.match(FX_SRC, /this\.root\.insertChild\(node, Math\.min\(index, this\.root\.children\.length\)\);/);
});
