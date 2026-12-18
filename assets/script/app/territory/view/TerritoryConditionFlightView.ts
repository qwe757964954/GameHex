import { Color, Graphics, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    TERRITORY_CONDITION_FLIGHT_ARC_RATIO,
    TERRITORY_CONDITION_FLIGHT_ICON_SIZE,
    TERRITORY_CONDITION_TRAIL_SEGMENTS,
    territoryConditionFlightSecondsOf,
    writeTerritoryConditionFlightFx,
    writeTerritoryConditionFlightPoint,
    writeTerritoryConditionTrailQuads,
    type ITerritoryConditionFlightFxSink,
    type ITerritoryConditionFlightPath,
    type ITerritoryConditionFlightPoint,
    type ITerritoryConditionTrailQuad,
} from '../model/TerritoryConditionBubble';

const TRAIL_RGB = { r: 255, g: 255, b: 255 } as const;

interface ITerritoryConditionFlightSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
    readonly trail: Graphics;
    elapsed: number;
    seconds: number;
    targetCellId: number;
    readonly path: ITerritoryConditionFlightPath;
    targetNode: Node | null;
    onArrive: ((cellId: number) => void) | null;
    active: boolean;
}

export class TerritoryConditionFlightView {
    private readonly slots: ITerritoryConditionFlightSlot[] = [];
    private readonly frame: ITerritoryConditionFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    private readonly point: ITerritoryConditionFlightPoint = { x: 0, y: 0 };
    private readonly quads: ITerritoryConditionTrailQuad[] = [];
    private readonly trailColor = new Color(TRAIL_RGB.r, TRAIL_RGB.g, TRAIL_RGB.b, 255);
    private activeCount = 0;

    constructor(private readonly parent: Node) {
        for (let i = 0; i < TERRITORY_CONDITION_TRAIL_SEGMENTS; i += 1) {
            this.quads.push({ ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
        }
    }

    get hasFlights(): boolean {
        return this.activeCount > 0;
    }

    play(
        origin: ITerritoryConditionFlightPoint,
        target: Node,
        frame: SpriteFrame | null,
        targetCellId: number,
        onArrive: (cellId: number) => void,
    ): boolean {
        if (!this.parent || this.parent.isValid === false) return false;
        if (!target || target.isValid === false) return false;
        const slot = this.acquire();
        slot.targetCellId = targetCellId;
        slot.targetNode = target;
        slot.onArrive = onArrive;
        slot.elapsed = 0;
        const targetPoint = target.position;
        const path = slot.path;
        path.startX = origin.x;
        path.startY = origin.y;
        path.controlX = origin.x + (targetPoint.x - origin.x) * 0.35;
        path.controlY = origin.y + Math.abs(targetPoint.y - origin.y) * TERRITORY_CONDITION_FLIGHT_ARC_RATIO;
        path.targetX = targetPoint.x;
        path.targetY = targetPoint.y;
        slot.seconds = territoryConditionFlightSecondsOf(
            Math.hypot(path.targetX - path.startX, path.targetY - path.startY));
        if (slot.sprite.spriteFrame !== frame) slot.sprite.spriteFrame = frame;
        slot.active = true;
        this.activeCount += 1;
        const flying = writeTerritoryConditionFlightFx(slot.elapsed, this.frame, slot.seconds);
        if (slot.node.active !== flying) slot.node.active = flying;
        if (flying) this.apply(slot);
        return true;
    }

    step(dt: number): void {
        if (this.activeCount === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const slot of this.slots) {
            if (!slot.active) continue;
            slot.elapsed += step;
            if (slot.elapsed >= slot.seconds) {
                slot.active = false;
                if (slot.node.active) slot.node.active = false;
                this.activeCount -= 1;
                const arrived = slot.onArrive;
                const cellId = slot.targetCellId;
                slot.onArrive = null;
                slot.targetNode = null;
                arrived?.(cellId);
                continue;
            }
            const flying = writeTerritoryConditionFlightFx(slot.elapsed, this.frame, slot.seconds);
            if (slot.node.active !== flying) slot.node.active = flying;
            if (!flying) continue;
            this.apply(slot);
        }
    }

    clear(): void {
        for (const slot of this.slots) {
            slot.active = false;
            slot.onArrive = null;
            slot.targetNode = null;
            if (slot.node.isValid !== false && slot.node.active) slot.node.active = false;
        }
        this.activeCount = 0;
    }

    cancel(target: Node): void {
        if (!target) return;
        for (const slot of this.slots) {
            if (!slot.active || slot.targetNode !== target) continue;
            slot.active = false;
            slot.onArrive = null;
            slot.targetNode = null;
            if (slot.node.isValid !== false && slot.node.active) slot.node.active = false;
            this.activeCount -= 1;
        }
    }

    private acquire(): ITerritoryConditionFlightSlot {
        for (const slot of this.slots) {
            if (!slot.active) return slot;
        }
        const node = new Node('ConditionIconFlight');
        node.layer = this.parent.layer;
        node.setParent(this.parent);
        node.addComponent(UITransform)
            .setContentSize(TERRITORY_CONDITION_FLIGHT_ICON_SIZE, TERRITORY_CONDITION_FLIGHT_ICON_SIZE);
        const trail = node.addComponent(Graphics);

        const icon = new Node('Icon');
        icon.layer = this.parent.layer;
        icon.setParent(node);
        icon.addComponent(UITransform)
            .setContentSize(TERRITORY_CONDITION_FLIGHT_ICON_SIZE, TERRITORY_CONDITION_FLIGHT_ICON_SIZE);
        const sprite = icon.addComponent(Sprite);
        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        const opacity = icon.addComponent(UIOpacity);
        node.active = false;
        const slot: ITerritoryConditionFlightSlot = {
            node,
            sprite,
            opacity,
            trail,
            elapsed: -1,
            seconds: 0,
            targetCellId: 0,
            path: { startX: 0, startY: 0, controlX: 0, controlY: 0, targetX: 0, targetY: 0 },
            targetNode: null,
            onArrive: null,
            active: false,
        };
        this.slots.push(slot);
        return slot;
    }

    private apply(slot: ITerritoryConditionFlightSlot): void {
        const frame = this.frame;
        const path = slot.path;
        path.controlY = path.startY + Math.abs(path.targetY - path.startY) * frame.arcRatio;
        writeTerritoryConditionFlightPoint(frame.progress, path, this.point);
        slot.node.setPosition(this.point.x, this.point.y, 0);
        if (slot.node.scale.x !== frame.scale) slot.node.setScale(frame.scale, frame.scale, 1);
        const alpha = Math.max(0, Math.min(255, Math.round(frame.opacity * 255)));
        if (slot.opacity.opacity !== alpha) slot.opacity.opacity = alpha;

        const trail = slot.trail;
        if (!trail.isValid) return;
        trail.clear();
        const count = writeTerritoryConditionTrailQuads(path, frame.progress, frame.opacity, this.quads);
        if (count <= 0) return;
        for (let i = 0; i < count; i += 1) {
            const quad = this.quads[i];
            if (quad.alpha <= 0.004) continue;
            this.trailColor.a = Math.round(255 * quad.alpha);
            trail.fillColor = this.trailColor;
            trail.moveTo(quad.ax - this.point.x, quad.ay - this.point.y);
            trail.lineTo(quad.bx - this.point.x, quad.by - this.point.y);
            trail.lineTo(quad.cx - this.point.x, quad.cy - this.point.y);
            trail.lineTo(quad.dx - this.point.x, quad.dy - this.point.y);
            trail.close();
            trail.fill();
        }
    }
}
