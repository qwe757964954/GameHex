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

/** 点击反馈**：地块按压回弹 + 绿色光圈 + 蓝色圆环（规格 §1 的 0.00~0.05s 那一段）。 */

/** 同时最多几组点击反馈（连点也不会超过这个数；超了就抢最早的那组）。 */
const TAP_SLOT_COUNT = 4;

/** 光圈 alpha 的重画间隔（秒）：30fps，半径仍由节点缩放逐帧推进。 */
const GLOW_REDRAW_INTERVAL = 1 / 30;

/** 圆环线宽（设计值）；按当前半径重画，所以扩到大圆环时线宽不变。 */
const RING_LINE_WIDTH = 3;

/** 光圈几何的基准半径：画在最终半径的一半上，节点缩放 0.32~2。 */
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
    private pressedBaseX = 1;
    private pressedBaseY = 1;
    private pressedBaseZ = 1;
    private bound = false;

    protected onLoad(): void {
        // 编辑器刚挂组件、还没拖引用时先放行；运行时首次 play 会再校验一次。
        if (this.slotRoots.length === 0 && this.glowGraphics.length === 0 && this.ringGraphics.length === 0) return;
        this.bindSlots();
    }

    /** 播一次点击反馈。 */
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
            const base = pressTarget.scale;
            this.pressedBaseX = Number.isFinite(base?.x) ? base.x : 1;
            this.pressedBaseY = Number.isFinite(base?.y) ? base.y : 1;
            this.pressedBaseZ = Number.isFinite(base?.z) ? base.z : 1;
            const scale = territoryTapPressScale(0) ?? 1;
            pressTarget.setScale(this.pressedBaseX * scale, this.pressedBaseY * scale, this.pressedBaseZ);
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
            else if (this.pressedNode?.isValid) {
                this.pressedNode.setScale(this.pressedBaseX * scale, this.pressedBaseY * scale, this.pressedBaseZ);
            }
        }
    }

    /** 立刻收掉全部反馈（换章 / 页面销毁前调），并**把按压复位**，别让格子停在压扁的样子。 */
    stop(): void {
        for (const slot of this.slots) {
            slot.elapsed = -1;
            if (slot.root && slot.root.isValid !== false && slot.root.active) slot.root.active = false;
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

    /** 写这一帧的 transform / 颜色。@returns 是否还在播（false = 该槽可以收了）。 */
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

    /** 把按压复位成原始缩放并清状态（幂等）。 */
    private releasePress(): void {
        if (this.pressedNode?.isValid) {
            this.pressedNode.setScale(this.pressedBaseX, this.pressedBaseY, this.pressedBaseZ);
        }
        this.pressedNode = null;
        this.pressedElapsed = -1;
        this.pressedBaseX = 1;
        this.pressedBaseY = 1;
        this.pressedBaseZ = 1;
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
