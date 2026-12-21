import { Mask, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';
import { getSharedSoftGlowFrame, getSharedWhiteFrame } from '../common/CommonPrimitiveFrames';
import { createChestEntryInk } from './ChestEntryTheme';

const ELAPSED_WRAP_SECONDS = 3600;

const HALO_SPRITE_ALPHA = 92;

const SPARK_SPRITE_DIAMETER_FACTOR = 3.2;

export const CHEST_ENTRY_FX = {
    bodyPeriod: 1.7,
    bodyPhase: 0.45,
    bodyAlphaMin: 40,
    bodyAlphaMax: 132,
    bodyScaleMin: 1,
    bodyScaleMax: 1.04,

    haloPeriod: 2.4,
    haloScaleMin: 0.92,
    haloScaleMax: 1.1,
    haloRings: [[62, 8], [52, 12], [43, 16], [34, 20], [26, 26]] as readonly (readonly [number, number])[],

    sweepPeriod: 2.2,
    sweepBandRatio: 0.55,
    sweepFadeRatio: 0.18,
    sweepAlphaMax: 200,
    sweepTravelPx: 150,
    sweepAngleDeg: -18,
    sweepBands: [[34, 0.35], [20, 0.7], [10, 1]] as readonly (readonly [number, number])[],
    sweepHeight: 132,
    sweepAlphaThreshold: 0.1,

    sparkCount: 6,
    sparkPeriod: 1.7,
    sparkRisePx: 62,
    sparkDriftPx: 10,
    sparkRadiusPx: 2.2,
    sparkAlphaMax: 235,

    rgb: [255, 208, 118] as readonly [number, number, number],
    sparkRgb: [255, 238, 190] as readonly [number, number, number],
} as const;

export function chestFxBreath(elapsed: number, period: number, phase = 0): number {
    if (!Number.isFinite(elapsed) || !Number.isFinite(period) || period <= 0) return 0;
    const t = ((elapsed / period) + (Number.isFinite(phase) ? phase : 0)) % 1;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
}

export interface IChestFxSweep {
    readonly progress: number;
    readonly alphaRatio: number;
}

export function chestFxSweepAt(elapsed: number): IChestFxSweep {
    const spec = CHEST_ENTRY_FX;
    if (!Number.isFinite(elapsed) || elapsed < 0) return { progress: 0, alphaRatio: 0 };
    const cycle = (elapsed % spec.sweepPeriod) / spec.sweepPeriod;
    if (cycle >= spec.sweepBandRatio) return { progress: 1, alphaRatio: 0 };
    const progress = clamp01(cycle / spec.sweepBandRatio);
    const fade = spec.sweepFadeRatio;
    const alphaRatio = Math.min(clamp01(progress / fade), clamp01((1 - progress) / fade));
    return { progress, alphaRatio };
}

export interface IChestFxSpark {
    readonly rise: number;
    readonly drift: number;
    readonly alphaRatio: number;
    readonly radiusScale: number;
}

export function chestFxSparkAt(index: number, elapsed: number, count: number = CHEST_ENTRY_FX.sparkCount): IChestFxSpark {
    const spec = CHEST_ENTRY_FX;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
    if (!Number.isFinite(elapsed) || elapsed < 0) {
        return { rise: 0, drift: 0, alphaRatio: 0, radiusScale: 0.6 };
    }
    const phase = (i % total) / total;
    const t = ((elapsed / spec.sparkPeriod) + phase) % 1;
    const wave = clamp01(Math.sin(Math.PI * t));
    return {
        rise: spec.sparkRisePx * t,
        drift: spec.sparkDriftPx * Math.sin(2 * Math.PI * (t + phase)),
        alphaRatio: wave,
        radiusScale: 0.6 + 0.5 * wave,
    };
}

interface ISparkSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly homeX: number;
    readonly homeY: number;
}

export class ChestEntryFx {
    private readonly root: Node;
    private glowSprite: Sprite | null = null;
    private glowNode: Node | null = null;
    private readonly haloNode: Node;
    private readonly sweepMaskNode: Node;
    private readonly sweepNode: Node;
    private readonly sweepOpacity: UIOpacity;
    private readonly sparkNode: Node;
    private readonly sparkSlots: readonly ISparkSlot[];
    private readonly fill = createChestEntryInk();
    private elapsed = 0;
    private ready = false;
    private disposed = false;

    constructor(entry: Node) {
        this.root = entry;
        const bodySprite = entry.getComponent(Sprite);
        const frame = bodySprite ? bodySprite.spriteFrame : null;
        const source = entry.getComponent(UITransform);
        const width = source ? Math.max(0, source.width) : 0;
        const height = source ? Math.max(0, source.height) : 0;
        const haloRadius = CHEST_ENTRY_FX.haloRings[0][0];
        const softGlowFrame = getSharedSoftGlowFrame();
        const whiteFrame = getSharedWhiteFrame();

        this.haloNode = this.createNode('ChestFxHalo', 0, haloRadius * 2, haloRadius * 2);
        const haloSprite = this.attachSimpleSprite(this.haloNode, softGlowFrame);
        this.applyFillColor(CHEST_ENTRY_FX.rgb, HALO_SPRITE_ALPHA);
        haloSprite.color = this.fill;

        if (frame) {
            const glowNode = this.createNode('ChestFxGlow', 1, width, height);
            const sprite = this.attachSimpleSprite(glowNode, frame);
            this.glowNode = glowNode;
            this.glowSprite = sprite;
        }

        this.sweepMaskNode = this.createNode('ChestFxSweepMask', 2, width, height);
        this.applySweepStencil(this.sweepMaskNode, frame);
        this.sweepNode = this.createNode(
            'ChestFxSweep', 0, CHEST_ENTRY_FX.sweepBands[0][0], CHEST_ENTRY_FX.sweepHeight, this.sweepMaskNode,
        );
        this.sweepNode.angle = CHEST_ENTRY_FX.sweepAngleDeg;
        this.sweepOpacity = this.sweepNode.addComponent(UIOpacity);
        this.buildSweepBands(this.sweepNode, whiteFrame);

        this.sparkNode = this.createNode('ChestFxSparks', 3, width, height);
        this.sparkSlots = this.buildSparkSlots(width, height, softGlowFrame);

        this.applyVisible(false);
    }

    get isPlaying(): boolean {
        return this.ready;
    }

    setReady(active: boolean): void {
        if (this.disposed) return;
        const ready = active === true;
        if (this.ready === ready) return;
        this.ready = ready;
        this.elapsed = 0;
        this.applyVisible(ready);
        if (ready) this.applyFrame(0);
    }

    step(deltaTime: number): void {
        if (this.disposed || !this.ready) return;
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    dispose(): void {
        this.disposed = true;
        this.ready = false;
    }

    private applyFrame(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;

        const halo = chestFxBreath(elapsed, spec.haloPeriod);
        const haloScale = spec.haloScaleMin + (spec.haloScaleMax - spec.haloScaleMin) * halo;
        this.haloNode.setScale(haloScale, haloScale, 1);

        if (this.glowSprite && this.glowNode) {
            const body = chestFxBreath(elapsed, spec.bodyPeriod, spec.bodyPhase);
            this.applyFillColor(spec.rgb,
                spec.bodyAlphaMin + (spec.bodyAlphaMax - spec.bodyAlphaMin) * body);
            this.glowSprite.color = this.fill;
            const bodyScale = spec.bodyScaleMin + (spec.bodyScaleMax - spec.bodyScaleMin) * body;
            this.glowNode.setScale(bodyScale, bodyScale, 1);
        }

        const sweep = chestFxSweepAt(elapsed);
        const sweepX = -spec.sweepTravelPx / 2 + spec.sweepTravelPx * sweep.progress;
        this.sweepNode.setPosition(sweepX, 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.sweepOpacity.opacity = Math.round(clamp01(sweep.alphaRatio) * 255);
        } else {
            this.sweepNode.active = false;
        }

        this.updateSparks(elapsed);
    }

    private buildSweepBands(parent: Node, frame: SpriteFrame | null): void {
        const spec = CHEST_ENTRY_FX;
        for (let index = 0; index < spec.sweepBands.length; index += 1) {
            const [bandWidth, alphaScale] = spec.sweepBands[index];
            const node = this.createNode(`ChestFxSweepBand_${index}`, index, bandWidth, spec.sweepHeight, parent);
            const sprite = this.attachSimpleSprite(node, frame);
            this.applyFillColor(spec.rgb, spec.sweepAlphaMax * alphaScale);
            sprite.color = this.fill;
        }
    }

    private applySweepStencil(container: Node, frame: SpriteFrame | null): void {
        container.active = false;
        if (!frame) return;
        this.attachSimpleSprite(container, frame);
        const mask = container.addComponent(Mask);
        mask.type = Mask.Type.SPRITE_STENCIL;
        mask.inverted = false;
        mask.alphaThreshold = CHEST_ENTRY_FX.sweepAlphaThreshold;
    }

    private updateSparks(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;
        const count = this.sparkSlots.length;
        for (let index = 0; index < count; index += 1) {
            const slot = this.sparkSlots[index];
            const pose = chestFxSparkAt(index, elapsed, count);
            const alpha = Math.round(clamp01((spec.sparkAlphaMax * pose.alphaRatio) / 255) * 255);
            if (pose.alphaRatio <= 0 || alpha <= 0) {
                slot.node.active = false;
                continue;
            }
            slot.node.active = true;
            slot.node.setPosition(slot.homeX + pose.drift, slot.homeY + pose.rise, 0);
            slot.node.setScale(pose.radiusScale, pose.radiusScale, 1);
            this.applyFillColor(spec.sparkRgb, alpha);
            slot.sprite.color = this.fill;
        }
    }

    private applyFillColor(rgb: readonly [number, number, number], alpha: number): void {
        const fill = this.fill;
        fill.r = rgb[0];
        fill.g = rgb[1];
        fill.b = rgb[2];
        fill.a = Math.round(clamp01(alpha / 255) * 255);
    }

    private buildSparkSlots(width: number, height: number, frame: SpriteFrame | null): readonly ISparkSlot[] {
        const spec = CHEST_ENTRY_FX;
        const halfWidth = Math.max(0, width) / 2;
        const halfHeight = Math.max(0, height) / 2;
        const baseDiameter = spec.sparkRadiusPx * SPARK_SPRITE_DIAMETER_FACTOR;
        const slots: ISparkSlot[] = [];
        for (let index = 0; index < spec.sparkCount; index += 1) {
            const slotIndex = index % 3;
            const column = slotIndex === 0 ? -0.82 : slotIndex === 1 ? 0 : 0.82;
            const row = index < 3 ? -0.28 : 0.12;
            const node = this.createNode(
                `ChestFxSpark_${index}`, index, baseDiameter, baseDiameter, this.sparkNode,
            );
            node.active = false;
            const sprite = this.attachSimpleSprite(node, frame);
            slots.push({
                node,
                sprite,
                homeX: halfWidth * column,
                homeY: halfHeight * row,
            });
        }
        return slots;
    }

    private attachSimpleSprite(node: Node, frame: SpriteFrame | null): Sprite {
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        return sprite;
    }

    private createNode(
        name: string, index: number, width: number, height: number, parent: Node = this.root,
    ): Node {
        const node = new Node(name);
        node.layer = this.root.layer;
        node.addComponent(UITransform).setContentSize(Math.max(0, width), Math.max(0, height));
        parent.insertChild(node, Math.min(index, parent.children.length));
        return node;
    }

    private applyVisible(visible: boolean): void {
        this.haloNode.active = visible;
        if (this.glowNode) this.glowNode.active = visible;
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
        this.sparkNode.active = visible;
    }
}
