import { _decorator, Color, Component, Graphics, Node, type Vec3 } from 'cc';
import {
    TERRITORY_TAP_GLOW_TO,
    TERRITORY_TAP_RING_RADIUS,
    TERRITORY_TAP_RING_SECONDS,
    territoryTapGlowBands,
    territoryTapGlowFx,
    territoryTapPressScale,
    territoryTapRingFx,
    type ITerritoryTapGlowFx,
    type ITerritoryTapRingFx,
} from './TerritoryTapFeedbackCurve';
import { TERRITORY_TAP_FX_COLORS } from './TerritoryTheme';

const { ccclass, property } = _decorator;

/**
 * **点击反馈**：地块按压回弹 + 绿色光圈 + 蓝色圆环（规格 §1 的 0.00~0.05s 那一段）。
 *
 * 节点层级在 prefab 里
 *
 * `ui/territory/TerritoryTapFeedback.prefab` 已经搭好 4 个槽位，每个槽位
 * `TapFx_N → Glow / Ring`（两个 `Graphics`）。本组件用 `@property` 序列化引用
 * 直接绑定这些节点 / `Graphics`，**不 `new Node`、不 `addComponent`、不按名字查**；
 * 层级与绑定都归编辑器维护。
 *
 * 不采用 `cc.Button` 的 `Transition = SCALE`
 *
 * 引擎那套是「按下放大到 `zoomScale`、抬起还原」，手感读作"按下去变胖、松手跳一下"；
 * 而规格要的是 **PressBounce（先压 94%、再弹 102%、落回 100%）**，且必须**按下当帧**就有反应。
 * 所以按压由这里自己写（见 `view/TerritoryTapFeedbackCurve` 的注释）。
 *
 * 两层环画在哪
 *
 * 页面坐标系（不随地图滚动）。`play(origin)` 的 `origin` 是**格子的台面中心**，
 * 由 `TerritoryMapView` 用 `convertToNodeSpaceAR` 换算好后传进来 —— 本类不碰 ScrollView。
 *
 * 为什么拆成两个 Graphics
 *
 * `Graphics` 的透明度只认 `fillColor / strokeColor` 的 alpha：`UIOpacity` 不会作用到
 * `commitModel` 的图形上。所以每帧只能重画颜色。拆开之后两层按不同频率重画：
 *  - 光圈：几何固定画在基准半径（最终半径的一半）上，半径靠**节点缩放**逐帧推进
 *    （缩放是变换，不重建路径），只有 alpha 变化时重画，30fps 足够（软边看不出台阶）；
 *  - 圆环：一条闭合 `circle()` 描边（圆角连接，替代旧版 32 段 BUTT 折线），每帧按当前
 *    半径重画，线宽恒为 3px，扩得再大也不会变粗。
 * 颜色对象每个槽位只 clone 一次，逐帧不再 `new Color`。
 *
 * 复用
 *
 * 同时最多 4 组（连点时手指不会比这更快）。用**固定槽位**而不是池：
 * 每组就是两个 `Graphics`，比反复建/销毁便宜，也不会漏节点。
 */

/** 同时最多几组点击反馈（连点也不会超过这个数；超了就抢最早的那组）。 */
const TAP_SLOT_COUNT = 4;

/** 光圈 alpha 的重画间隔（秒）：30fps，半径仍由节点缩放逐帧推进。 */
const GLOW_REDRAW_INTERVAL = 1 / 30;

/** 圆环线宽（设计值）；按当前半径重画，所以扩到大圆环时线宽不变。 */
const RING_LINE_WIDTH = 3;

/**
 * 光圈几何的基准半径：画在最终半径的一半上，节点缩放 0.32~2。
 * 这样每次重画的贝塞尔细分按 31px 算，而不是按 62px 算，缩放到最大也不糊。
 */
const GLOW_GEOMETRY_RADIUS = TERRITORY_TAP_GLOW_TO / 2;

/** 光圈各圈的半径 / 相对 alpha，模块加载时算一次；半径换算到基准几何。 */
const GLOW_BANDS = territoryTapGlowBands().map((band) => ({
    radius: band.radius * (GLOW_GEOMETRY_RADIUS / TERRITORY_TAP_GLOW_TO),
    alpha: band.alpha,
}));

interface ITapSlot {
    readonly root: Node;
    readonly glow: Node;
    readonly glowGraphics: Graphics;
    readonly ringGraphics: Graphics;
    /** 复用的颜色对象：每帧只改 a，避免逐帧 `new Color`。 */
    readonly glowColor: Color;
    readonly ringColor: Color;
    elapsed: number;
    /** 上一次真正重画光圈时的 elapsed（alpha 节流用）。 */
    glowDrawnAt: number;
}

@ccclass('TerritoryTapFeedback')
export class TerritoryTapFeedback extends Component {
    /** 4 个槽位根节点（`TapFx_0..3`），编辑器直接拖。 */
    @property({ type: [Node], tooltip: '4 个槽位根节点 TapFx_0..3' })
    slotRoots: Node[] = [];

    /** 4 个 Glow 的 Graphics；同时提供 glow 节点（`graphics.node`）。 */
    @property({ type: [Graphics], tooltip: '4 个 Glow 的 Graphics' })
    glowGraphics: Graphics[] = [];

    /** 4 个 Ring 的 Graphics。 */
    @property({ type: [Graphics], tooltip: '4 个 Ring 的 Graphics' })
    ringGraphics: Graphics[] = [];

    private readonly slots: ITapSlot[] = [];
    private readonly glowFx: ITerritoryTapGlowFx = { radius: 0, alpha: 0 };
    private readonly ringFx: ITerritoryTapRingFx = { scale: 0, alpha: 0 };
    /** 正在被按的节点 → 剩余时长；同一帧只记一个（手指只有一根）。 */
    private pressedNode: Node | null = null;
    private pressedElapsed = -1;
    private bound = false;

    protected onLoad(): void {
        // 编辑器刚挂组件、还没拖引用时先放行；运行时首次 play 会再校验一次。
        if (this.slotRoots.length === 0 && this.glowGraphics.length === 0 && this.ringGraphics.length === 0) return;
        this.bindSlots();
    }

    /**
     * 播一次点击反馈。
     *
     * @param origin 页面坐标系里的格子中心（台面中心）
     * @param pressTarget 要「压一下」的节点（通常是被点地块的六边格节点）；
     * `null` = 只画光圈圆环，不压任何东西（例如点到空地）
     */
    play(origin: Vec3, pressTarget: Node | null = null): void {
        this.bindSlots();
        const slot = this.acquireSlot();
        slot.elapsed = 0;
        slot.root.active = true;
        slot.root.setPosition(origin.x, origin.y, 0);
        this.apply(slot, 0, true);
        if (pressTarget && pressTarget.isValid) {
            // 上一组还没弹完就先把它复位，否则「上一格的缩放」会留在那个格子上。
            this.releasePress();
            this.pressedNode = pressTarget;
            this.pressedElapsed = 0;
            const scale = territoryTapPressScale(0) ?? 1;
            pressTarget.setScale(scale, scale, 1);
        }
    }

    /** 逐帧推进（页面 / 地图视图的 `update` 里调）。 */
    step(dt: number): void {
        if (!Number.isFinite(dt) || dt <= 0) return;
        for (const slot of this.slots) {
            if (slot.elapsed < 0) continue;
            slot.elapsed += dt;
            if (!this.apply(slot, slot.elapsed, false)) {
                slot.elapsed = -1;
                if (slot.root.active) slot.root.active = false;
            }
        }
        if (this.pressedElapsed >= 0) {
            this.pressedElapsed += dt;
            const scale = territoryTapPressScale(this.pressedElapsed);
            if (scale === null) this.releasePress();
            else if (this.pressedNode?.isValid) this.pressedNode.setScale(scale, scale, 1);
        }
    }

    /** 立刻收掉全部反馈（换章 / 页面销毁前调），并**把按压复位**，别让格子停在压扁的样子。 */
    stop(): void {
        for (const slot of this.slots) {
            slot.elapsed = -1;
            if (slot.root.active) slot.root.active = false;
        }
        this.releasePress();
    }

    /** 把编辑器里拖好的 4 组引用收成运行时槽位；`onLoad` 和首次 `play` 都会调，幂等。 */
    private bindSlots(): void {
        if (this.bound) return;
        if (
            this.slotRoots.length !== TAP_SLOT_COUNT ||
            this.glowGraphics.length !== TAP_SLOT_COUNT ||
            this.ringGraphics.length !== TAP_SLOT_COUNT
        ) {
            throw new Error(
                `TerritoryTapFeedback.prefab: 需要 ${TAP_SLOT_COUNT} 组 slotRoots / glowGraphics / ringGraphics`,
            );
        }
        for (let index = 0; index < TAP_SLOT_COUNT; index += 1) {
            const root = this.slotRoots[index];
            const glowGraphics = this.glowGraphics[index];
            const ringGraphics = this.ringGraphics[index];
            if (!root || !glowGraphics || !ringGraphics) {
                throw new Error(`TerritoryTapFeedback.prefab: 第 ${index} 组引用有空项`);
            }
            this.slots.push({
                root,
                glow: glowGraphics.node,
                glowGraphics,
                ringGraphics,
                glowColor: TERRITORY_TAP_FX_COLORS.glow.clone(),
                ringColor: TERRITORY_TAP_FX_COLORS.ring.clone(),
                elapsed: -1,
                glowDrawnAt: -1,
            });
        }
        this.bound = true;
    }

    /**
     * 写这一帧的 transform / 颜色。@returns 是否还在播（false = 该槽可以收了）。
     *
     * @param force 刚开播时强制重画光圈，避免沿用上一轮的颜色。
     */
    private apply(slot: ITapSlot, elapsed: number, force: boolean): boolean {
        const glow = territoryTapGlowFx(elapsed, this.glowFx);
        const ring = territoryTapRingFx(elapsed, this.ringFx);
        if (!glow && !ring) return false;

        if (glow) {
            const scale = glow.radius / GLOW_GEOMETRY_RADIUS;
            slot.glow.setScale(scale, scale, 1);
            if (force || elapsed - slot.glowDrawnAt >= GLOW_REDRAW_INTERVAL) {
                this.drawGlow(slot, glow.alpha);
                slot.glowDrawnAt = elapsed;
            }
        }

        if (ring) this.drawRing(slot, ring.scale, ring.alpha);
        // 两条曲线的时长一样，但用「两者都没了」判收尾，将来单独拉长其中一条也不会出错。
        return elapsed < TERRITORY_TAP_RING_SECONDS;
    }

    /** 光圈画在基准半径上，节点缩放负责扩散；这里只更新每一圈的 alpha。 */
    private drawGlow(slot: ITapSlot, alpha: number): void {
        const g = slot.glowGraphics;
        const color = slot.glowColor;
        g.clear();
        for (const band of GLOW_BANDS) {
            const bandAlpha = Math.round(band.alpha * alpha * 255);
            if (bandAlpha <= 0) continue;
            color.a = bandAlpha;
            g.fillColor = color;
            g.circle(0, 0, band.radius);
            g.fill();
        }
    }

    /** 圆环按当前半径重画：线宽恒定，闭合路径 + 圆角连接，没有 32 段折线的接头。 */
    private drawRing(slot: ITapSlot, scale: number, alpha: number): void {
        const g = slot.ringGraphics;
        g.clear();
        slot.ringColor.a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
        g.strokeColor = slot.ringColor;
        g.lineWidth = RING_LINE_WIDTH;
        g.lineJoin = Graphics.LineJoin.ROUND;
        g.lineCap = Graphics.LineCap.ROUND;
        g.circle(0, 0, TERRITORY_TAP_RING_RADIUS * scale);
        g.stroke();
    }

    /** 把按压复位成 1 并清状态（幂等）。 */
    private releasePress(): void {
        if (this.pressedNode?.isValid) this.pressedNode.setScale(1, 1, 1);
        this.pressedNode = null;
        this.pressedElapsed = -1;
    }

    private acquireSlot(): ITapSlot {
        // 先找空闲槽；全在播就抢**播得最久**的那组（`elapsed` 最大 = 最接近结束）。
        let oldest = this.slots[0];
        for (const slot of this.slots) {
            if (slot.elapsed < 0) return slot;
            if (slot.elapsed > oldest.elapsed) oldest = slot;
        }
        return oldest;
    }
}
