/**
 * 主城「快速寻敌」按钮的**常驻待机动效**（纯表现，无业务）。
 *
 * ⚠️ **已退役（2026-12-09 第 167 批）**：按钮换成美术自带的循环动效
 * （`ArenaRoot.prefab` 的 `BeginGame/QuickFindSkeleton`，spine `ChongDXF_Kong_AnNiu_Loop`），
 * `MainPage` 不再挂本类 —— 两套流光叠在一起会互相抢亮度，圆角也对不上新底图。
 * 类本身留着当「时间轴 + 绘制原语」的参照（宝箱入口 / 任务入口那几套特效都照它写的）：
 * 要恢复旧效果，在 `MainPage.start()` 判完 `quickFindUnlocked` 之后重新
 * `new QuickFindIdleFx(this.startButton)` 即可，几何仍按按钮 `UITransform`（274×114）推导。
 *
 * 需求（2026-12-03）：
 * ① 按钮边缘一条**黄色流光**，长度 80px，沿按钮边缘**顺时针**转；
 * ② 按钮**内侧**一条同色系但更亮的**刷光**横扫。
 *
 * ## 三条实现约束（改之前先读）
 *
 * 1. **不用 `cc.tween`**：主城页每局重建、按钮还会被引导 / 弹窗遮罩反复 `active=false`，
 *    tween 在节点被收起之后仍会写坐标（同 `MainPage.update` 里「掉落宝箱飞行」的口径）。
 *    这里由 `MainPage.update(dt)` 每帧调 {@link step}，静止时只有一次 `activeInHierarchy` 判断。
 * 2. **全部用 `Graphics` 现画，不新增美术**：流光是「沿周长的一段」，按钮换图 / 改尺寸时
 *    只有圆角半径要跟美术对齐，其余按 `UITransform` 推导（几何在 `QuickFindIdleTimeline`）。
 * 3. **节点插在按钮子节点最前**：`InsertChild(…, 0/1/2)` ⇒ 三层画面压在按钮贴图之上、
 *    「快速寻敌」四个字之下。插到后面会把字盖住（Graphics 不参与九宫格，纯按兄弟序渲染）。
 *
 * 圆角裁剪不用 `cc.Mask`：按钮贴图是整幅 274×114、四角本来就是透明的，
 * 竖带按 {@link quickFindRectHalfHeight} 收窄即可，省一个批次也省一次「遮罩与贴图不重合」的风险。
 */
import { Color, Graphics, Node, UITransform } from 'cc';
import {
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
} from './QuickFindIdleTimeline';

/** 秒表绕回的阈值（秒）：常驻动效会跑很久，超过一小时把 elapsed 折回，浮点精度不退化。 */
const ELAPSED_WRAP_SECONDS = 3600;

export class QuickFindIdleFx {
    private readonly root: Node;
    private readonly rect: IQuickFindRect;
    /** 整圈弧长：流光的头按它取模、底光按它按相位铺点。 */
    private readonly perimeter: number;
    /** 三层画面 + 头部粒子（都插在按钮子节点最前，压在按钮贴图之上、文字之下）。 */
    private readonly rimNode: Node;
    private readonly sheenNode: Node;
    private readonly trailNode: Node;
    private readonly sparkNode: Node;
    private readonly rim: Graphics;
    private readonly sheen: Graphics;
    private readonly trail: Graphics;
    private readonly spark: Graphics;
    /** `Graphics.strokeColor` / `fillColor` 的 setter 是**拷贝** ⇒ 实例逐帧复用，只改 `.a`。 */
    private readonly edgeColor = new Color(
        QUICK_FIND_EDGE_RGB[0], QUICK_FIND_EDGE_RGB[1], QUICK_FIND_EDGE_RGB[2], 255);
    private readonly sheenColor = new Color(
        QUICK_FIND_SHEEN_RGB[0], QUICK_FIND_SHEEN_RGB[1], QUICK_FIND_SHEEN_RGB[2], 255);
    private readonly sparkColor = new Color(
        QUICK_FIND_SPARK_RGB[0], QUICK_FIND_SPARK_RGB[1], QUICK_FIND_SPARK_RGB[2], 255);
    private elapsed = 0;
    private disposed = false;

    constructor(button: Node) {
        this.root = button;
        const transform = button.getComponent(UITransform);
        const width = transform ? transform.width : 0;
        const height = transform ? transform.height : 0;
        this.rect = quickFindRimRect(width, height, QUICK_FIND_IDLE.edgeInsetPx);
        this.perimeter = quickFindPerimeterLength(this.rect);

        this.rimNode = this.createLayer('QuickFindRim', 0);
        this.rim = this.rimNode.getComponent(Graphics)!;
        this.sheenNode = this.createLayer('QuickFindSheen', 1);
        this.sheen = this.sheenNode.getComponent(Graphics)!;
        this.trailNode = this.createLayer('QuickFindTrail', 2);
        this.trail = this.trailNode.getComponent(Graphics)!;
        this.sparkNode = this.createLayer('QuickFindSpark', 3);
        this.spark = this.sparkNode.getComponent(Graphics)!;

        // 常驻底光只画一次（尺寸 / 圆角都是常量，没有动画）。
        this.drawRim();
    }

    /**
     * 建一层 `Graphics`（不挂 `UIOpacity`：亮度全部走颜色 alpha，少一个组件少一次标脏）。
     *
     * `index` 决定渲染序：0 = 最底（被后建的盖住）。三层都排在文字节点之前。
     */
    private createLayer(name: string, index: number): Node {
        const node = new Node(name);
        node.layer = this.root.layer;
        node.addComponent(UITransform);
        node.addComponent(Graphics);
        this.root.insertChild(node, Math.min(index, this.root.children.length));
        return node;
    }

    /** 逐帧推进（由 `MainPage.update` 调用）。没在树上 / 被隐藏时**完全不画**。 */
    step(deltaTime: number): void {
        if (this.disposed) return;
        // 引导、弹窗遮罩、宝箱展开都会把按钮 `active=false` —— 那时停表也停画，
        // 再出现时从原相位继续（常驻动效不该因为被挡过一次就跳一下）。
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.drawTrail();
        this.drawSheen();
        this.drawSparks();
    }

    /** 常驻底光：整圈一条淡黄描边（参考图里那条「黄色高亮边」，只是不抢流光的亮度）。 */
    private drawRim(): void {
        const graphics = this.rim;
        graphics.clear();
        const alpha = QUICK_FIND_IDLE.rimAlpha;
        if (!(alpha > 0)) return;
        graphics.lineWidth = QUICK_FIND_IDLE.edgeCoreWidthPx;
        this.applyStroke(graphics, this.edgeColor, alpha);
        // 一次性绘制，点数给足：圆角处按折线近似，160 点在 755px 周长上约 4.7px 一段，看不出棱角
        // （第 100 批底光跟着芯加粗到 15px，更看不出棱角了，不必跟着加点数）。
        this.tracePerimeter(graphics, 0, 1, 160);
    }

    /**
     * 流光：从「头」往回铺 195px 的彗尾，每帧重画。
     *
     * 两遍同一条路径：先宽而淡的外晕（18px），再窄而亮的芯（15px）—— `Graphics` 没有模糊，
     * 这两遍就是「发光」的全部手段（不做第三遍：33 段上三次 stroke 会明显掉帧）。
     *
     * ## 每遍末尾补一个圆角封口（第 105 批）
     *
     * `Graphics` 没有 `lineCap`（见 `quickFindEdgeCapPath`），`stroke()` 收尾是平头 ⇒ 头部是一块方砖。
     * 所以每遍画完 33 段之后，紧跟着填一块「圆角矩形」把那个平头盖掉。**两遍都要补**：
     * 外晕比芯宽 1.5px，只补芯的话，外晕那两个直角还会在芯两侧露出一小截。
     */
    private drawTrail(): void {
        const graphics = this.trail;
        graphics.clear();
        const head = quickFindEdgeHeadAt(this.elapsed, this.rect);
        const trailLength = QUICK_FIND_IDLE.edgeTrailPx;
        const segments = QUICK_FIND_IDLE.edgeSegments;
        const passes = [
            { width: QUICK_FIND_IDLE.edgeHaloWidthPx, scale: QUICK_FIND_IDLE.edgeHaloAlpha },
            { width: QUICK_FIND_IDLE.edgeCoreWidthPx, scale: 1 },
        ] as const;
        for (const pass of passes) {
            graphics.lineWidth = pass.width;
            // `t = 0` 是头、`1` 是尾端。**从尾往头**倒着画：
            // ① 每段都沿行进方向铺（尾 → 头），最后一段的终点正好落在头上；
            // ② 尾段几乎透明，先画它能让后画的头把它压住，接缝不会露成一格一格。
            for (let index = segments - 1; index >= 0; index -= 1) {
                const t0 = index / segments;
                const t1 = (index + 1) / segments;
                const alpha = (quickFindEdgeAlphaAt(t0) + quickFindEdgeAlphaAt(t1)) * 0.5 * pass.scale;
                // 🔴 **不剔尾段**。尾段（`t ≈ 32/33`）的平均 alpha 只有 0.0035，看着"反正看不见"，
                // 但剔掉它就少画 ≈6px ⇒ 195px 的流光变 189px：用户给的是一个数，几何就得准。
                // 33 段里省一段 stroke 没有意义（同一层 Graphics，不增加批次）。
                // `t1` 在更后面（离头更远）⇒ 起点取 `t1`，终点取 `t0`，线段朝向就是行进方向。
                const from = quickFindPerimeterPoint(head - trailLength * t1, this.rect);
                const to = quickFindPerimeterPoint(head - trailLength * t0, this.rect);
                this.applyStroke(graphics, this.edgeColor, alpha);
                graphics.moveTo(from.x, from.y);
                graphics.lineTo(to.x, to.y);
                graphics.stroke();
            }
            // 头部封口：亮度取 `t=0`（头的那一拍，=1），与最后一段的 alpha 几乎一致，看不出接缝。
            this.fillCap(graphics, head, pass.width, pass.scale);
        }
    }

    /** 填一块「圆角矩形」封口（几何全在 `quickFindEdgeCapPath`，这里只管铺点 + fill）。 */
    private fillCap(graphics: Graphics, head: number, width: number, scale: number): void {
        const path = quickFindEdgeCapPath(head, width, this.rect);
        if (path.length < 3) return;
        this.applyFill(graphics, this.edgeColor, quickFindEdgeAlphaAt(0) * scale);
        graphics.moveTo(path[0].x, path[0].y);
        for (let index = 1; index < path.length; index += 1) {
            graphics.lineTo(path[index].x, path[index].y);
        }
        // 回到起点再 fill：不依赖 `close()`，填充规则一样是「当前路径围成的区域」。
        graphics.lineTo(path[0].x, path[0].y);
        graphics.fill();
    }

    /** 内侧刷光：一条竖向亮带横扫，按圆角矩形收窄（`progress < 0` = 休息，整条清掉）。 */
    private drawSheen(): void {
        const graphics = this.sheen;
        graphics.clear();
        const progress = quickFindSheenProgressAt(this.elapsed);
        if (progress < 0) return;
        const envelope = quickFindSheenAlphaAt(progress) * QUICK_FIND_IDLE.sheenPeakAlpha;
        if (envelope <= 0.01) return;

        const band = QUICK_FIND_IDLE.sheenBandPx;
        const center = quickFindSheenCenterX(progress, this.rect, band);
        const strips = QUICK_FIND_IDLE.sheenStrips;
        const left = center - band / 2;
        for (let index = 0; index < strips; index += 1) {
            const u0 = index / strips;
            const u1 = (index + 1) / strips;
            const x0 = left + band * u0;
            const x1 = left + band * u1;
            // 整条在节点外 ⇒ 跳过；跨出边缘的那几条由 `quickFindRectHalfHeight` 收窄。
            if (x1 <= -this.rect.halfWidth || x0 >= this.rect.halfWidth) continue;
            const half = quickFindRectHalfHeight((x0 + x1) / 2, this.rect);
            if (!(half > 0)) continue;
            const alpha = envelope * quickFindSheenBandAlphaAt((u0 + u1) / 2);
            if (alpha <= 0.01) continue;
            this.applyFill(graphics, this.sheenColor, alpha);
            graphics.rect(x0, -half, x1 - x0, half * 2);
            graphics.fill();
        }
    }

    /**
     * 头部金色圆点粒子：`count` 颗，年龄在生命期内均分，所以每帧「几颗亮着」是恒定的。
     *
     * 每颗一次 `circle` + 一次 `fill` —— 粒子太少（10 颗），合进同一层比"一颗粒子一个节点"划算。
     * `quickFindSparkAt` 已经把「按出生时刻的头部定位、之后留在原地扩散」算完了，这里只管画。
     */
    private drawSparks(): void {
        const graphics = this.spark;
        graphics.clear();
        const count = QUICK_FIND_SPARK.count;
        for (let index = 0; index < count; index += 1) {
            const spark = quickFindSparkAt(index, this.elapsed, this.rect);
            if (!spark) continue;
            if (!(spark.alpha > 0.01) || !(spark.radius > 0.15)) continue;
            this.applyFill(graphics, this.sparkColor, spark.alpha);
            graphics.circle(spark.x, spark.y, spark.radius);
            graphics.fill();
        }
    }

    /** 沿周长从 `from` 走到 `to`（`0..1` 的相位）铺一条折线（底光用，一次 stroke）。 */
    private tracePerimeter(graphics: Graphics, from: number, to: number, steps: number): void {
        for (let index = 0; index <= steps; index += 1) {
            const phase = from + (to - from) * (index / steps);
            const point = quickFindPerimeterPoint(phase * this.perimeter, this.rect);
            if (index === 0) graphics.moveTo(point.x, point.y);
            else graphics.lineTo(point.x, point.y);
        }
        graphics.stroke();
    }

    private applyStroke(graphics: Graphics, color: Color, alpha: number): void {
        color.a = Math.round(255 * Math.max(0, Math.min(1, alpha)));
        graphics.strokeColor = color;
    }

    private applyFill(graphics: Graphics, color: Color, alpha: number): void {
        color.a = Math.round(255 * Math.max(0, Math.min(1, alpha)));
        graphics.fillColor = color;
    }

    /** 连同四层子节点一起收（主城页销毁时按钮本身也会走，这里只清引用，避免写已释放的节点）。 */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const node of [this.sparkNode, this.trailNode, this.sheenNode, this.rimNode]) {
            if (node && node.isValid) node.destroy();
        }
    }
}
