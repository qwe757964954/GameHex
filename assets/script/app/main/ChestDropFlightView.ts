import { Graphics, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import { createCommonScratchColor } from '../common/CommonTheme';
import {
    CHEST_DROP_FLIGHT_SECONDS,
    CHEST_DROP_ICON_SIZE,
    createChestDropFrame,
    createChestDropTrail,
    chestDropFlightFrame,
    chestDropTrailQuads,
    type IChestDropPoint,
} from './ChestDropFlight';

const CHEST_DROP_FX_NODE = 'ChestDropFlight';
const CHEST_DROP_TRAIL_RGB = { r: 255, g: 208, b: 96 } as const;

export class ChestDropFlightView {
    readonly node: Node;

    private readonly frame = createChestDropFrame();
    private readonly quads = createChestDropTrail();
    private readonly trail: Graphics;
    private readonly trailColor = createCommonScratchColor(
        CHEST_DROP_TRAIL_RGB.r, CHEST_DROP_TRAIL_RGB.g, CHEST_DROP_TRAIL_RGB.b, 255,
    );
    private readonly icon: Sprite;
    private readonly iconOpacity: UIOpacity;
    private readonly hostTransform: UITransform;
    private origin: IChestDropPoint = { x: 0, y: 0 };
    private target: IChestDropPoint = { x: 0, y: 0 };
    private elapsed = -1;
    private landed = false;
    private onLanded: (() => void) | null = null;

    constructor(layer: Node, frame: SpriteFrame | null) {
        this.node = new Node(CHEST_DROP_FX_NODE);
        this.node.layer = layer.layer;
        this.node.setParent(layer);
        this.node.setSiblingIndex(layer.children.length - 1);
        this.node.active = false;
        this.hostTransform = this.node.addComponent(UITransform);
        this.trail = this.node.addComponent(Graphics);

        const iconNode = new Node('ChestDropIcon');
        iconNode.layer = layer.layer;
        iconNode.setParent(this.node);
        iconNode.addComponent(UITransform).setContentSize(CHEST_DROP_ICON_SIZE, CHEST_DROP_ICON_SIZE);
        this.icon = iconNode.addComponent(Sprite);
        this.icon.trim = false;
        this.icon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.icon.spriteFrame = frame;
        this.iconOpacity = iconNode.addComponent(UIOpacity);
    }

    play(
        originWorld: IChestDropPoint,
        targetWorld: IChestDropPoint,
        onLanded: (() => void) | null,
    ): boolean {
        if (!this.node.isValid || !this.hostTransform.isValid) return false;
        this.origin = this.toLocal(originWorld);
        this.target = this.toLocal(targetWorld);
        this.elapsed = 0;
        this.landed = false;
        this.onLanded = onLanded;
        this.node.active = true;
        this.apply(0);
        return true;
    }

    step(dt: number): boolean {
        if (this.elapsed < 0) return false;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.elapsed += step;
        if (!this.landed && this.elapsed >= CHEST_DROP_FLIGHT_SECONDS) {
            this.landed = true;
            this.onLanded?.();
        }
        if (this.elapsed >= CHEST_DROP_FLIGHT_SECONDS) {
            this.stop();
            return false;
        }
        this.apply(this.elapsed);
        return true;
    }

    stop(): void {
        this.elapsed = -1;
        this.landed = false;
        this.onLanded = null;
        this.node.active = false;
        if (this.trail?.isValid) this.trail.clear();
    }

    dispose(): void {
        this.stop();
        if (this.node.isValid) this.node.destroy();
    }

    private toLocal(world: IChestDropPoint): IChestDropPoint {
        const point = this.hostTransform.convertToNodeSpaceAR(
            new Vec3(world.x, world.y, 0), new Vec3());
        return { x: point.x, y: point.y };
    }

    private apply(elapsed: number): void {
        const fx = chestDropFlightFrame(elapsed, this.origin, this.target, this.frame);
        if (!this.trail.isValid) return;
        this.trail.clear();
        if (!fx) return;

        const iconNode = this.icon.node;
        iconNode.setPosition(fx.x, fx.y, 0);
        iconNode.setScale(fx.scale, fx.scale, 1);
        this.iconOpacity.opacity = Math.max(0, Math.min(255, Math.round(fx.opacity * 255)));

        const trailColor = this.trailColor;
        const quads = chestDropTrailQuads(fx, this.quads);
        for (let index = 0; index < quads.length; index++) {
            const quad = quads[index];
            if (quad.alpha <= 0.004) continue;
            trailColor.a = Math.round(255 * Math.min(1, quad.alpha));
            this.trail.fillColor = trailColor;
            this.trail.moveTo(quad.ax, quad.ay);
            this.trail.lineTo(quad.bx, quad.by);
            this.trail.lineTo(quad.cx, quad.cy);
            this.trail.lineTo(quad.dx, quad.dy);
            this.trail.close();
            this.trail.fill();
        }
    }
}
