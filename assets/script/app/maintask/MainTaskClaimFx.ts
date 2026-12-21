import { Graphics, Mask, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';
import { getSharedSoftGlowFrame, getSharedWhiteFrame } from '../common/CommonPrimitiveFrames';
import {
    createRoundedRectCapPathBuffer,
    roundedRectCapPathInto,
    roundedRectOf,
    roundedRectPerimeter,
    roundedRectPointInto,
    type IRoundedRect,
    type IRoundedRectCapPathBuffer,
    type IRoundedRectPointBuffer,
} from '../../core/math/RoundedRectPath';
import {
    MAIN_TASK_CLAIM_FX,
    MAIN_TASK_EDGE_PATROL,
    MAIN_TASK_SPARK,
} from './MainTaskClaimFxSpec';
import { createMainTaskInk } from './MainTaskTheme';

const ELAPSED_WRAP_SECONDS = 3600;

const PATROL_PASSES = [
    { width: MAIN_TASK_EDGE_PATROL.haloWidthPx, scale: MAIN_TASK_EDGE_PATROL.haloAlpha },
    { width: MAIN_TASK_EDGE_PATROL.coreWidthPx, scale: 1 },
] as const;

export function taskEdgePatrolRect(width: number, height: number): IRoundedRect {
    return roundedRectOf(width, height, MAIN_TASK_EDGE_PATROL.insetPx, MAIN_TASK_CLAIM_FX.edgeRadius);
}

export function taskEdgePatrolHeadAt(elapsed: number, rect: IRoundedRect): number {
    const total = roundedRectPerimeter(rect);
    if (!(total > 0)) return 0;
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    const phase = (seconds / MAIN_TASK_EDGE_PATROL.cycleSeconds) % 1;
    return phase * total;
}

export function taskEdgePatrolAlphaAt(t: number): number {
    return Math.pow(1 - clamp01(t), 1.35);
}

const PATROL_SEGMENT_ALPHAS = Object.freeze(Array.from(
    { length: MAIN_TASK_EDGE_PATROL.segments },
    (_, index) => {
        const t0 = index / MAIN_TASK_EDGE_PATROL.segments;
        const t1 = (index + 1) / MAIN_TASK_EDGE_PATROL.segments;
        return (taskEdgePatrolAlphaAt(t0) + taskEdgePatrolAlphaAt(t1)) * 0.5;
    },
));

export interface ITaskSparkHome {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}

interface ITaskSparkPreparedHome extends ITaskSparkHome {
    readonly phase: number;
    readonly outerRadius: number;
}

export function taskSparkPeakY(height: number): number {
    const spec = MAIN_TASK_CLAIM_FX;
    const half = Math.max(0, Number.isFinite(height) ? height : 0) / 2;
    const glowEdge = half - spec.edgeInset + spec.edgeGlowWidth / 2;
    return glowEdge + MAIN_TASK_SPARK.peakAboveEdgeGlowPx;
}

export function taskSparkHomes(
    iconX: number, iconY: number, iconWidth: number, iconHeight: number,
    count: number = MAIN_TASK_SPARK.count,
): readonly ITaskSparkHome[] {
    const spec = MAIN_TASK_SPARK;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const centerX = Number.isFinite(iconX) ? iconX : 0;
    const centerY = Number.isFinite(iconY) ? iconY : 0;
    const halfWidth = Math.max(0, Number.isFinite(iconWidth) ? iconWidth : 0) / 2;
    const halfHeight = Math.max(0, Number.isFinite(iconHeight) ? iconHeight : 0) / 2;
    const spread = halfWidth * spec.birthSpreadRatio;
    const homes: ITaskSparkHome[] = [];
    for (let index = 0; index < total; index += 1) {

        const slot = total === 1 ? 0 : (index / (total - 1)) * 2 - 1;

        const jitter = (index * 0.6180339887) % 1;
        homes.push({
            x: centerX + spread * slot,
            y: centerY + halfHeight * spec.birthOffsetRatio,
            radius: spec.radiusMin + (spec.radiusMax - spec.radiusMin) * jitter,
        });
    }
    return homes;
}

export interface ITaskSparkPose {
    readonly x: number;
    readonly y: number;

    readonly radius: number;

    readonly outerRadius: number;

    readonly alphaRatio: number;
}

export interface ITaskSparkPoseBuffer {
    x: number;
    y: number;
    radius: number;
    outerRadius: number;
    alphaRatio: number;
}

export function taskSparkPoseAt(
    index: number, elapsed: number, home: ITaskSparkHome, peakY: number,
    count: number = MAIN_TASK_SPARK.count,
): ITaskSparkPose {
    return taskSparkPoseInto(index, elapsed, home, peakY, {
        x: 0, y: 0, radius: 0, outerRadius: 0, alphaRatio: 0,
    }, count);
}

export function taskSparkPoseInto(
    index: number, elapsed: number, home: ITaskSparkHome, peakY: number,
    out: ITaskSparkPoseBuffer, count: number = MAIN_TASK_SPARK.count,
): ITaskSparkPoseBuffer {
    const spec = MAIN_TASK_SPARK;
    const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
    const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
    const radius = Math.max(0, Number.isFinite(home.radius) ? home.radius : 0);
    const homeX = Number.isFinite(home.x) ? home.x : 0;
    const homeY = Number.isFinite(home.y) ? home.y : 0;
    const outer = radius * spec.haloRadiusScale;
    const phase = (i % total) / total;
    return writeSparkPose(elapsed, homeX, homeY, radius, outer, phase, peakY, out);
}

function writeSparkPose(
    elapsed: number, homeX: number, homeY: number, radius: number,
    outer: number, phase: number, peakY: number, out: ITaskSparkPoseBuffer,
): ITaskSparkPoseBuffer {
    const spec = MAIN_TASK_SPARK;
    if (!Number.isFinite(elapsed) || elapsed < 0) {
        out.x = homeX;
        out.y = homeY;
        out.radius = radius * 0.55;
        out.outerRadius = outer * 0.55;
        out.alphaRatio = 0;
        return out;
    }
    const t = ((elapsed / spec.lifeSeconds) + phase) % 1;
    const peak = Number.isFinite(peakY) ? peakY : homeY;
    const travel = Math.max(0, peak - outer - homeY);
    const eased = spec.easeOut >= 1 ? 1 - (1 - t) * (1 - t) : t;
    const grow = 0.55 + 0.45 * clamp01(spec.growInRatio > 0 ? t / spec.growInRatio : 1);
    out.x = homeX + spec.driftPx * Math.sin(2 * Math.PI * (t + phase));
    out.y = homeY + travel * eased;
    out.radius = radius * grow;
    out.outerRadius = outer * grow;
    out.alphaRatio = Math.min(clamp01(t / spec.fadeInRatio), clamp01((1 - t) / spec.fadeOutRatio));
    return out;
}

function taskSparkPosePreparedInto(
    elapsed: number, home: ITaskSparkPreparedHome, peakY: number,
    out: ITaskSparkPoseBuffer,
): ITaskSparkPoseBuffer {
    return writeSparkPose(elapsed, home.x, home.y, home.radius, home.outerRadius,
        home.phase, peakY, out);
}

export function taskClaimBreath(elapsed: number, period: number = MAIN_TASK_CLAIM_FX.edgePeriod, phase = 0): number {
    if (!Number.isFinite(elapsed) || !Number.isFinite(period) || period <= 0) return 0;
    const t = ((elapsed / period) + (Number.isFinite(phase) ? phase : 0)) % 1;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
}

export interface ITaskClaimSweep {
    readonly progress: number;
    readonly alphaRatio: number;
}

export interface ITaskClaimSweepBuffer {
    progress: number;
    alphaRatio: number;
}

export function taskClaimSweepAt(elapsed: number): ITaskClaimSweep {
    return taskClaimSweepInto(elapsed, { progress: 0, alphaRatio: 0 });
}

export function taskClaimSweepInto(elapsed: number, out: ITaskClaimSweepBuffer): ITaskClaimSweepBuffer {
    const spec = MAIN_TASK_CLAIM_FX;
    if (!Number.isFinite(elapsed) || elapsed < 0) {
        out.progress = 0;
        out.alphaRatio = 0;
        return out;
    }
    const cycle = (elapsed % spec.sweepPeriod) / spec.sweepPeriod;
    if (cycle >= spec.sweepBandRatio) {
        out.progress = 1;
        out.alphaRatio = 0;
        return out;
    }
    const progress = clamp01(cycle / spec.sweepBandRatio);
    const fade = spec.sweepFadeRatio;
    out.progress = progress;
    out.alphaRatio = Math.min(clamp01(progress / fade), clamp01((1 - progress) / fade));
    return out;
}

export function taskClaimSweepXOf(width: number, progress: number): number {
    const half = Math.max(0, Number.isFinite(width) ? width : 0) / 2;
    const overrun = MAIN_TASK_CLAIM_FX.sweepOverrun;
    const t = clamp01(Number.isFinite(progress) ? progress : 0);
    return -half - overrun + (half * 2 + overrun * 2) * t;
}

interface ITaskSparkSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly home: ITaskSparkPreparedHome;
}

export class MainTaskClaimFx {
    private readonly root: Node;

    private readonly edgeNode: Node;
    private readonly edgeOpacity: UIOpacity;

    private readonly sweepMaskNode: Node;

    private readonly sweepNode: Node;
    private readonly sweepOpacity: UIOpacity;

    private readonly sparkNode: Node;
    private readonly sparkSlots: readonly ITaskSparkSlot[];

    private readonly patrolNode: Node;
    private readonly patrolGraphics: Graphics;

    private readonly patrolRect: IRoundedRect;

    private readonly width: number;
    private readonly height: number;

    private readonly sparkPeakY: number;

    private readonly ink = createMainTaskInk();

    private readonly patrolFromBuffer: IRoundedRectPointBuffer[] = Array.from(
        { length: MAIN_TASK_EDGE_PATROL.segments },
        () => ({ x: 0, y: 0 }),
    );
    private readonly patrolToBuffer: IRoundedRectPointBuffer[] = Array.from(
        { length: MAIN_TASK_EDGE_PATROL.segments },
        () => ({ x: 0, y: 0 }),
    );

    private readonly capPathBuffer: IRoundedRectCapPathBuffer = createRoundedRectCapPathBuffer();
    private readonly sparkPoseBuffer: ITaskSparkPoseBuffer = { x: 0, y: 0, radius: 0, outerRadius: 0, alphaRatio: 0 };
    private readonly sweepBuffer: ITaskClaimSweepBuffer = { progress: 0, alphaRatio: 0 };
    private elapsed = 0;
    private claiming = false;
    private disposed = false;

    constructor(entry: Node) {
        this.root = entry;
        const transform = entry.getComponent(UITransform);
        this.width = transform ? Math.max(0, transform.width) : 0;
        this.height = transform ? Math.max(0, transform.height) : 0;
        this.sparkPeakY = taskSparkPeakY(this.height);

        this.sweepMaskNode = this.createNode('TaskFxSweepMask', 1, this.width, this.height);
        this.applySweepStencil(this.sweepMaskNode, this.bgFrameOf(entry));
        this.sweepNode = this.createNode('TaskFxSweep', 0, this.width, this.height, this.sweepMaskNode);
        this.sweepNode.angle = MAIN_TASK_CLAIM_FX.sweepAngleDeg;
        this.buildSweepBands(this.sweepNode, getSharedWhiteFrame());
        this.sweepOpacity = this.sweepNode.addComponent(UIOpacity);

        this.edgeNode = this.createNode('TaskFxEdge', 2, this.width, this.height);
        this.drawEdge(this.edgeNode.addComponent(Graphics));
        this.edgeOpacity = this.edgeNode.addComponent(UIOpacity);

        this.sparkNode = this.createNode(
            'TaskFxSparks', Math.max(0, entry.children.length - 1), this.width, this.height,
        );
        this.sparkSlots = this.buildSparkSlots(this.sparkHomesOf(entry), getSharedSoftGlowFrame());

        this.patrolRect = taskEdgePatrolRect(this.width, this.height);
        this.patrolNode = this.createNode(
            'TaskFxPatrol', Math.max(0, entry.children.length - 1), this.width, this.height,
        );
        this.patrolGraphics = this.patrolNode.addComponent(Graphics);

        this.applyVisible(false);
    }

    get isPlaying(): boolean {
        return this.claiming;
    }

    setClaimable(active: boolean): void {
        if (this.disposed) return;
        const claiming = active === true;
        if (this.claiming === claiming) return;
        this.claiming = claiming;
        this.elapsed = 0;
        this.applyVisible(claiming);
        if (claiming) this.applyFrame(0);
    }

    step(deltaTime: number): void {
        if (this.disposed || !this.claiming) return;

        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    dispose(): void {
        this.disposed = true;
        this.claiming = false;
    }

    private applyFrame(elapsed: number): void {
        const spec = MAIN_TASK_CLAIM_FX;

        const breath = taskClaimBreath(elapsed, spec.edgePeriod);
        const edgeAlpha = spec.edgeAlphaMin + (spec.edgeAlphaMax - spec.edgeAlphaMin) * breath;
        this.edgeOpacity.opacity = Math.round(clamp01(edgeAlpha / 255) * 255);

        const sweep = taskClaimSweepInto(elapsed, this.sweepBuffer);
        this.sweepNode.setPosition(taskClaimSweepXOf(this.width, sweep.progress), 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.sweepOpacity.opacity = Math.round(clamp01(sweep.alphaRatio) * 255);
        } else {
            this.sweepNode.active = false;
        }

        this.updateSparks(elapsed);

        this.drawPatrol(elapsed);
    }

    private drawEdge(graphics: Graphics): void {
        const spec = MAIN_TASK_CLAIM_FX;
        const inset = spec.edgeInset;
        const width = Math.max(1, this.width - inset * 2);
        const height = Math.max(1, this.height - inset * 2);
        graphics.clear();

        graphics.lineWidth = spec.edgeGlowWidth;
        this.applyStroke(graphics, spec.rgb, spec.edgeGlowAlpha);
        graphics.roundRect(-width / 2, -height / 2, width, height, spec.edgeRadius);
        graphics.stroke();

        graphics.lineWidth = spec.edgeLineWidth;
        this.applyStroke(graphics, spec.rgb, 255);
        graphics.roundRect(-width / 2, -height / 2, width, height, spec.edgeRadius);
        graphics.stroke();
    }

    private buildSweepBands(parent: Node, frame: SpriteFrame | null): void {
        const spec = MAIN_TASK_CLAIM_FX;
        const height = Math.max(1, this.height * spec.sweepHeightRatio);
        for (let index = 0; index < spec.sweepBands.length; index += 1) {
            const [bandWidth, alphaScale] = spec.sweepBands[index];
            const node = this.createNode(`TaskFxSweepBand_${index}`, index, bandWidth, height, parent);
            const sprite = this.attachSimpleSprite(node, frame);
            this.writeInk(spec.sweepRgb, spec.sweepAlphaMax * alphaScale);
            sprite.color = this.ink;
        }
    }

    private buildSparkSlots(
        homes: readonly ITaskSparkPreparedHome[],
        frame: SpriteFrame | null,
    ): readonly ITaskSparkSlot[] {
        const slots: ITaskSparkSlot[] = [];
        for (let index = 0; index < homes.length; index += 1) {
            const home = homes[index];
            const diameter = Math.max(1, home.outerRadius * 2);
            const node = this.createNode(`TaskFxSpark_${index}`, index, diameter, diameter, this.sparkNode);
            node.active = false;
            const sprite = this.attachSimpleSprite(node, frame);
            slots.push({ node, sprite, home });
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

    private updateSparks(elapsed: number): void {
        const spec = MAIN_TASK_SPARK;
        const peakY = this.sparkPeakY;
        const count = this.sparkSlots.length;
        for (let index = 0; index < count; index += 1) {
            const slot = this.sparkSlots[index];
            const pose = taskSparkPosePreparedInto(elapsed, slot.home, peakY, this.sparkPoseBuffer);
            const alpha = Math.round(clamp01((spec.alphaMax * pose.alphaRatio) / 255) * 255);
            if (pose.alphaRatio <= 0 || alpha <= 0) {
                slot.node.active = false;
                continue;
            }
            const scale = slot.home.outerRadius > 0 ? pose.outerRadius / slot.home.outerRadius : 1;
            slot.node.active = true;
            slot.node.setPosition(pose.x, pose.y, 0);
            slot.node.setScale(scale, scale, 1);
            this.writeInk(spec.rgb, alpha);
            slot.sprite.color = this.ink;
        }
    }

    private writeInk(rgb: readonly [number, number, number], alpha: number): void {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        ink.a = Math.round(clamp01(alpha / 255) * 255);
    }

    private drawPatrol(elapsed: number): void {
        const graphics = this.patrolGraphics;
        graphics.clear();
        const spec = MAIN_TASK_EDGE_PATROL;
        const head = taskEdgePatrolHeadAt(elapsed, this.patrolRect);
        const segments = Math.min(
            spec.segments, this.patrolFromBuffer.length, this.patrolToBuffer.length, PATROL_SEGMENT_ALPHAS.length,
        );

        for (let index = 0; index < segments; index += 1) {
            const t0 = index / segments;
            const t1 = (index + 1) / segments;
            roundedRectPointInto(head - spec.trailPx * t1, this.patrolRect, this.patrolFromBuffer[index]);
            roundedRectPointInto(head - spec.trailPx * t0, this.patrolRect, this.patrolToBuffer[index]);
        }
        const passes = PATROL_PASSES;
        for (const pass of passes) {
            graphics.lineWidth = pass.width;
            for (let index = segments - 1; index >= 0; index -= 1) {
                const from = this.patrolFromBuffer[index];
                const to = this.patrolToBuffer[index];

                const alpha = PATROL_SEGMENT_ALPHAS[index] * pass.scale;
                this.applyStroke(graphics, spec.rgb, alpha * 255);
                graphics.moveTo(from.x, from.y);
                graphics.lineTo(to.x, to.y);
                graphics.stroke();
            }

            this.fillPatrolCap(graphics, head, pass.width, pass.scale);
        }
    }

    private fillPatrolCap(graphics: Graphics, head: number, width: number, scale: number): void {
        const spec = MAIN_TASK_EDGE_PATROL;
        const cap = roundedRectCapPathInto(head, width, this.patrolRect, spec.headRadiusPx, this.capPathBuffer);
        if (cap.count < 3) return;
        const path = cap.points;
        this.applyFill(graphics, spec.rgb, taskEdgePatrolAlphaAt(0) * scale * 255);
        graphics.moveTo(path[0].x, path[0].y);
        for (let index = 1; index < cap.count; index += 1) {
            graphics.lineTo(path[index].x, path[index].y);
        }

        graphics.lineTo(path[0].x, path[0].y);
        graphics.fill();
    }

    private applyStroke(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): void {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        ink.a = Math.round(clamp01(alpha / 255) * 255);
        graphics.strokeColor = ink;
    }

    private applyFill(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): number {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        const rounded = Math.round(clamp01(alpha / 255) * 255);
        ink.a = rounded;
        graphics.fillColor = ink;
        return rounded;
    }

    private createNode(name: string, index: number, width: number, height: number, parent: Node = this.root): Node {
        const node = new Node(name);
        node.layer = this.root.layer;

        node.addComponent(UITransform).setContentSize(Math.max(0, width), Math.max(0, height));
        parent.insertChild(node, Math.min(index, parent.children.length));
        return node;
    }

    private applyVisible(visible: boolean): void {
        this.edgeNode.active = visible;
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
        this.sparkNode.active = visible;
        this.patrolNode.active = visible;
    }

    private sparkHomesOf(entry: Node): readonly ITaskSparkPreparedHome[] {
        const icon = typeof entry.getChildByName === 'function' ? entry.getChildByName('Icon') : null;
        let homes: readonly ITaskSparkHome[];
        if (!icon) {
            homes = taskSparkHomes(0, 0, 0, 0);
        } else {
            const transform = icon.getComponent(UITransform);
            const position = icon.position;
            homes = taskSparkHomes(
                position ? position.x : 0,
                position ? position.y : 0,
                transform ? transform.width : 0,
                transform ? transform.height : 0,
            );
        }
        const total = Math.max(1, homes.length);
        return homes.map((home, index) => ({
            x: home.x,
            y: home.y,
            radius: home.radius,
            phase: index / total,
            outerRadius: home.radius * MAIN_TASK_SPARK.haloRadiusScale,
        }));
    }

    private bgFrameOf(entry: Node): SpriteFrame | null {
        const bg = typeof entry.getChildByName === 'function' ? entry.getChildByName('Bg') : null;
        const sprite = bg ? bg.getComponent(Sprite) : null;
        return sprite ? sprite.spriteFrame : null;
    }

    private applySweepStencil(container: Node, frame: SpriteFrame | null): void {

        container.active = false;
        if (!frame) return;
        const stencil = container.addComponent(Sprite);
        stencil.spriteFrame = frame;
        stencil.type = Sprite.Type.SIMPLE;
        stencil.sizeMode = Sprite.SizeMode.CUSTOM;
        stencil.trim = false;
        const mask = container.addComponent(Mask);
        mask.type = Mask.Type.SPRITE_STENCIL;
        mask.inverted = false;
        mask.alphaThreshold = MAIN_TASK_CLAIM_FX.sweepAlphaThreshold;
    }
}
