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


const TAP_SLOT_COUNT = 4;

const GLOW_REDRAW_INTERVAL = 1 / 30;

const RING_LINE_WIDTH = 3;

const GLOW_GEOMETRY_RADIUS = TERRITORY_TAP_GLOW_TO / 2;

const GLOW_BANDS = territoryTapGlowBands().map((band) => ({
    radius: band.radius * (GLOW_GEOMETRY_RADIUS / TERRITORY_TAP_GLOW_TO),
    alpha: band.alpha,
}));

interface ITapSlot {
    readonly root: Node;
    readonly glow: Node;
    readonly glowGraphics: Graphics;
    readonly ringGraphics: Graphics;
    readonly glowColor: Color;
    readonly ringColor: Color;
    elapsed: number;
    glowDrawnAt: number;
}

@ccclass('TerritoryTapFeedback')
export class TerritoryTapFeedback extends Component {
    @property({ type: [Node], tooltip: '4 个槽位根节点 TapFx_0..3' })
    slotRoots: Node[] = [];

    @property({ type: [Graphics], tooltip: '4 个 Glow 的 Graphics' })
    glowGraphics: Graphics[] = [];

    @property({ type: [Graphics], tooltip: '4 个 Ring 的 Graphics' })
    ringGraphics: Graphics[] = [];

    private readonly slots: ITapSlot[] = [];
    private readonly glowFx: ITerritoryTapGlowFx = { radius: 0, alpha: 0 };
    private readonly ringFx: ITerritoryTapRingFx = { scale: 0, alpha: 0 };
    private pressedNode: Node | null = null;
    private pressedElapsed = -1;
    private pressedBaseX = 1;
    private pressedBaseY = 1;
    private pressedBaseZ = 1;
    private bound = false;

    protected onLoad(): void {
        if (this.slotRoots.length === 0 && this.glowGraphics.length === 0 && this.ringGraphics.length === 0) return;
        this.bindSlots();
    }

    play(origin: Vec3, pressTarget: Node | null = null): void {
        this.bindSlots();
        const slot = this.acquireSlot();
        slot.elapsed = 0;
        slot.root.active = true;
        slot.root.setPosition(origin.x, origin.y, 0);
        this.apply(slot, 0, true);
        if (pressTarget && pressTarget.isValid) {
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

    step(dt: number): void {
        if (!Number.isFinite(dt) || dt <= 0) return;
        for (const slot of this.slots) {
            if (slot.elapsed < 0) continue;
            slot.elapsed += dt;
            if (!this.apply(slot, slot.elapsed, false)) {
                slot.elapsed = -1;
                slot.root.active = false;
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

    stop(): void {
        for (const slot of this.slots) {
            slot.elapsed = -1;
            if (slot.root && slot.root.isValid !== false) slot.root.active = false;
        }
        this.releasePress();
    }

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
        return elapsed < TERRITORY_TAP_RING_SECONDS;
    }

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
        let oldest = this.slots[0];
        for (const slot of this.slots) {
            if (slot.elapsed < 0) return slot;
            if (slot.elapsed > oldest.elapsed) oldest = slot;
        }
        return oldest;
    }
}
