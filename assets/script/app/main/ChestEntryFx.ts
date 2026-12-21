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

export function chestFxSweepAt(elapsed: number, out = { progress: 0, alphaRatio: 0 }): IChestFxSweep {
    const spec = CHEST_ENTRY_FX;
    const cycle = Number.isFinite(elapsed) && elapsed >= 0 ? (elapsed % spec.sweepPeriod) / spec.sweepPeriod : 0;
    const progress = clamp01(cycle / spec.sweepBandRatio);
    const fade = spec.sweepFadeRatio;
    out.progress = progress;
    out.alphaRatio = Math.min(clamp01(progress / fade), clamp01((1 - progress) / fade));
    return out;
}

export interface IChestFxSpark {
    readonly rise: number;
    readonly drift: number;
    readonly alphaRatio: number;
    readonly radiusScale: number;
}

export function chestFxSparkAt(
    index: number,
    elapsed: number,
    count: number = CHEST_ENTRY_FX.sparkCount,
    out = { rise: 0, drift: 0, alphaRatio: 0, radiusScale: 0.6 },
): IChestFxSpark {
    const spec = CHEST_ENTRY_FX;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
    if (!Number.isFinite(elapsed) || elapsed < 0) {
        out.rise = out.drift = out.alphaRatio = 0;
        out.radiusScale = 0.6;
        return out;
    }
    const phase = (i % total) / total;
    const t = ((elapsed / spec.sparkPeriod) + phase) % 1;
    const wave = clamp01(Math.sin(Math.PI * t));
    out.rise = spec.sparkRisePx * t;
    out.drift = spec.sparkDriftPx * Math.sin(2 * Math.PI * (t + phase));
    out.alphaRatio = wave;
    out.radiusScale = 0.6 + 0.5 * wave;
    return out;
}

interface ISparkSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly homeX: number;
    readonly homeY: number;
}

function childOf(parent: Node, name: string): Node {
    const child = parent.getChildByName(name);
    if (!child) throw new Error(`[ChestEntryFx] 预制节点缺失：${parent.name}/${name}`);
    return child;
}

function spriteOf(node: Node): Sprite {
    const sprite = node.getComponent(Sprite);
    if (!sprite) throw new Error(`[ChestEntryFx] 预制节点缺少 Sprite：${node.name}`);
    return sprite;
}

function maskOf(node: Node): Mask {
    const mask = node.getComponent(Mask);
    if (!mask) throw new Error(`[ChestEntryFx] 预制节点缺少 Mask：${node.name}`);
    return mask;
}

function opacityOf(node: Node): UIOpacity {
    const opacity = node.getComponent(UIOpacity);
    if (!opacity) throw new Error(`[ChestEntryFx] 预制节点缺少 UIOpacity：${node.name}`);
    return opacity;
}

function resizeNode(node: Node, width: number, height: number): void {
    const transform = node.getComponent(UITransform);
    if (!transform) throw new Error(`[ChestEntryFx] 预制节点缺少 UITransform：${node.name}`);
    transform.setContentSize(Math.max(0, width), Math.max(0, height));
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
    private readonly sweepFrame = { progress: 0, alphaRatio: 0 };
    private readonly sparkFrame = { rise: 0, drift: 0, alphaRatio: 0, radiusScale: 0.6 };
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
        const softGlowFrame = getSharedSoftGlowFrame();
        const whiteFrame = getSharedWhiteFrame();

        this.haloNode = childOf(entry, 'ChestFxHalo');
        const haloDiameter = CHEST_ENTRY_FX.haloRings[0][0] * 2;
        resizeNode(this.haloNode, haloDiameter, haloDiameter);
        const haloSprite = spriteOf(this.haloNode);
        haloSprite.spriteFrame = softGlowFrame;
        this.applyFillColor(CHEST_ENTRY_FX.rgb, HALO_SPRITE_ALPHA);
        haloSprite.color = this.fill;

        const glowNode = childOf(entry, 'ChestFxGlow');
        const glowSprite = spriteOf(glowNode);
        if (frame) {
            glowSprite.spriteFrame = frame;
            resizeNode(glowNode, width, height);
            this.glowNode = glowNode;
            this.glowSprite = glowSprite;
        } else {
            glowNode.active = false;
            glowSprite.enabled = false;
        }

        this.sweepMaskNode = childOf(entry, 'ChestFxSweepMask');
        resizeNode(this.sweepMaskNode, width, height);
        const maskTemplate = spriteOf(this.sweepMaskNode);
        const mask = maskOf(this.sweepMaskNode);
        if (frame) {
            maskTemplate.spriteFrame = frame;
        } else {
            mask.enabled = false;
            maskTemplate.enabled = false;
        }

        this.sweepNode = childOf(this.sweepMaskNode, 'ChestFxSweep');
        this.sweepNode.angle = CHEST_ENTRY_FX.sweepAngleDeg;
        const sweepWidth = CHEST_ENTRY_FX.sweepBands[0][0];
        resizeNode(this.sweepNode, sweepWidth, CHEST_ENTRY_FX.sweepHeight);
        this.sweepOpacity = opacityOf(this.sweepNode);
        this.bindSweepBands(whiteFrame);

        this.sparkNode = childOf(entry, 'ChestFxSparks');
        resizeNode(this.sparkNode, width, height);
        this.sparkSlots = this.bindSparkSlots(width, height, softGlowFrame);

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

        const sweep = chestFxSweepAt(elapsed, this.sweepFrame);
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

    private bindSweepBands(frame: SpriteFrame | null): void {
        const spec = CHEST_ENTRY_FX;
        for (let index = 0; index < spec.sweepBands.length; index += 1) {
            const [bandWidth, alphaScale] = spec.sweepBands[index];
            const node = childOf(this.sweepNode, `ChestFxSweepBand_${index}`);
            resizeNode(node, bandWidth, spec.sweepHeight);
            const sprite = spriteOf(node);
            sprite.spriteFrame = frame;
            this.applyFillColor(spec.rgb, spec.sweepAlphaMax * alphaScale);
            sprite.color = this.fill;
        }
    }

    private updateSparks(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;
        const count = this.sparkSlots.length;
        for (let index = 0; index < count; index += 1) {
            const slot = this.sparkSlots[index];
            const pose = chestFxSparkAt(index, elapsed, count, this.sparkFrame);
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

    private bindSparkSlots(width: number, height: number, frame: SpriteFrame | null): readonly ISparkSlot[] {
        const spec = CHEST_ENTRY_FX;
        const halfWidth = Math.max(0, width) / 2;
        const halfHeight = Math.max(0, height) / 2;
        const baseDiameter = spec.sparkRadiusPx * SPARK_SPRITE_DIAMETER_FACTOR;
        const slots: ISparkSlot[] = [];
        for (let index = 0; index < spec.sparkCount; index += 1) {
            const slotIndex = index % 3;
            const column = slotIndex === 0 ? -0.82 : slotIndex === 1 ? 0 : 0.82;
            const row = index < 3 ? -0.28 : 0.12;
            const node = childOf(this.sparkNode, `ChestFxSpark_${index}`);
            resizeNode(node, baseDiameter, baseDiameter);
            node.active = false;
            const sprite = spriteOf(node);
            sprite.spriteFrame = frame;
            slots.push({
                node,
                sprite,
                homeX: halfWidth * column,
                homeY: halfHeight * row,
            });
        }
        return slots;
    }

    private applyVisible(visible: boolean): void {
        this.haloNode.active = visible;
        if (this.glowNode) this.glowNode.active = visible;
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
        this.sparkNode.active = visible;
    }
}