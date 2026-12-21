/**
 * 战斗宝箱入口的「可打开」特效：金光呼吸 + 斜向流光 + 上升星点。
 *
 * 全部表现层均走 Sprite（`prim_soft_glow` / 公共纯白原语 + `hud_chest` 复制加色），
 * 逐帧只写节点 Transform / Color / UIOpacity，零 Graphics、零每帧三角化。
 * 流光容器保留 `Mask(SPRITE_STENCIL)`，确保光带只在箱子有像素处出光。
 */
import { Mask, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';
import { getSharedSoftGlowFrame, getSharedWhiteFrame } from '../common/CommonPrimitiveFrames';
import { createChestEntryInk } from './ChestEntryTheme';

/** 秒表绕回阈值（秒）：常驻动效可能跑很久，超过一小时折回，浮点精度不退化。 */
const ELAPSED_WRAP_SECONDS = 3600;

/** 柔光贴图用于外圈光环时的基础不透明度（等价原 5 圈叠乘后的中心覆盖率）。 */
const HALO_SPRITE_ALPHA = 92;

/** 柔光圆点贴图相对实心圆半径的视觉直径倍率（羽化边需要外扩留柔和光晕）。 */
const SPARK_SPRITE_DIAMETER_FACTOR = 3.2;

/** 特效的时间轴与幅度（视图参数，与 `QuickFindIdleTimeline` 同一分工）。 */
export const CHEST_ENTRY_FX = {
    /** 箱体发光：亮度（0..255 的 alpha）与缩放区间。 */
    bodyPeriod: 1.7,
    bodyPhase: 0.45,
    bodyAlphaMin: 40,
    bodyAlphaMax: 132,
    bodyScaleMin: 1,
    bodyScaleMax: 1.04,

    /** 外圈光环：与本体**错开相位**，两层不会同亮同暗（同亮会读成一次整体闪烁）。 */
    haloPeriod: 2.4,
    haloScaleMin: 0.92,
    haloScaleMax: 1.1,
    /** 同心圆（半径, alpha）基准规格，保留最外半径供光环 Sprite 尺寸与测试对账。 */
    haloRings: [[62, 8], [52, 12], [43, 16], [34, 20], [26, 26]] as readonly (readonly [number, number])[],

    /** 流光：一个整周期里真正在扫的比例（其余时间是「扫完了，停一下」）。 */
    sweepPeriod: 2.2,
    sweepBandRatio: 0.55,
    sweepFadeRatio: 0.18,
    sweepAlphaMax: 200,
    /** 扫动行程（逻辑像素）；带子宽 34，取 150 才能从箱外扫到箱外。 */
    sweepTravelPx: 150,
    /** 带子倾角（度）。 */
    sweepAngleDeg: -18,
    /** 带子的三层宽度与 alpha 系数（宽 → 窄递增，模拟柔边）。 */
    sweepBands: [[34, 0.35], [20, 0.7], [10, 1]] as readonly (readonly [number, number])[],
    sweepHeight: 132,
    /** 遮罩的 alpha 阈值（0..1）：箱子图里 alpha 低于它的像素不参与「有像素」。 */
    sweepAlphaThreshold: 0.1,

    /** 星点：按 `i / count` 错开相位，`sparkRisePx` 是整段上升距离。 */
    sparkCount: 6,
    sparkPeriod: 1.7,
    sparkRisePx: 62,
    sparkDriftPx: 10,
    sparkRadiusPx: 2.2,
    sparkAlphaMax: 235,

    /** 金色主调（与 `hud_chest` 的橙金同族，加色后偏亮）。 */
    rgb: [255, 208, 118] as readonly [number, number, number],
    /** 星点偏白一点，避免整片金糊成一团。 */
    sparkRgb: [255, 238, 190] as readonly [number, number, number],
} as const;

/** 0..1 的呼吸值（余弦，两端平缓）；`phase` 是 0..1 的错相位量。 */
export function chestFxBreath(elapsed: number, period: number, phase = 0): number {
    if (!Number.isFinite(elapsed) || !Number.isFinite(period) || period <= 0) return 0;
    const t = ((elapsed / period) + (Number.isFinite(phase) ? phase : 0)) % 1;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
}

/** 流光某一刻的扫动进度与不透明度比例。 */
export interface IChestFxSweep {
    /** 0..1 的扫动进度（`1` = 已扫完，停在终点外）。 */
    readonly progress: number;
    /** 0..1；扫动之外的时段是 0（带子收起，不是停在终点发亮）。 */
    readonly alphaRatio: number;
}

/** 流光：小段淡入 → 匀速扫过 → 淡出，然后停到下一周期。 */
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

/** 星点某一刻的上升量 / 横摆 / 不透明度 / 半径倍数。 */
export interface IChestFxSpark {
    /** 相对初始位置的上升距离（px，向上为正）。 */
    readonly rise: number;
    /** 横向摆动（px）。 */
    readonly drift: number;
    readonly alphaRatio: number;
    readonly radiusScale: number;
}

/** 星点：`index / count` 错开相位 ⇒ 同一时刻不会有 6 颗一起冒出来。 */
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

/**
 * 入口「可打开」特效。挂在 `MainPage.chestToggle` 上，由页面 `step(dt)` 推进。
 * 没有可开启宝箱时整棵子树 `active = false`，`setReady` 幂等。
 */
export class ChestEntryFx {
    private readonly root: Node;
    /** 箱体发光层（复制 `hud_chest` 做加色）；美术没挂箱子图时为 `null`，其余三层照常。 */
    private glowSprite: Sprite | null = null;
    private glowNode: Node | null = null;
    private readonly haloNode: Node;
    /** 流光的遮罩容器（`Mask` 挂在它身上）；流光本体是它的子节点。 */
    private readonly sweepMaskNode: Node;
    private readonly sweepNode: Node;
    private readonly sweepOpacity: UIOpacity;
    private readonly sparkNode: Node;
    private readonly sparkSlots: readonly ISparkSlot[];
    /** `Sprite.color` 的 setter 是**拷贝** ⇒ 实例逐帧复用，只改成员。 */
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

        // ① 外圈光环：单张柔光 Sprite + 呼吸缩放
        this.haloNode = this.createNode('ChestFxHalo', 0, haloRadius * 2, haloRadius * 2);
        const haloSprite = this.attachSimpleSprite(this.haloNode, softGlowFrame);
        this.applyFillColor(CHEST_ENTRY_FX.rgb, HALO_SPRITE_ALPHA);
        haloSprite.color = this.fill;

        // ② 箱体发光：同一张图再叠一层，加色 ⇒ 轮廓不发糊
        if (frame) {
            const glowNode = this.createNode('ChestFxGlow', 1, width, height);
            const sprite = this.attachSimpleSprite(glowNode, frame);
            this.glowNode = glowNode;
            this.glowSprite = sprite;
        }

        // ③ 流光：套一层「箱子像素」遮罩 + 三层纯白 Sprite 带（逐帧只改节点 x 与 UIOpacity）
        this.sweepMaskNode = this.createNode('ChestFxSweepMask', 2, width, height);
        this.applySweepStencil(this.sweepMaskNode, frame);
        this.sweepNode = this.createNode(
            'ChestFxSweep', 0, CHEST_ENTRY_FX.sweepBands[0][0], CHEST_ENTRY_FX.sweepHeight, this.sweepMaskNode,
        );
        this.sweepNode.angle = CHEST_ENTRY_FX.sweepAngleDeg;
        this.sweepOpacity = this.sweepNode.addComponent(UIOpacity);
        this.buildSweepBands(this.sweepNode, whiteFrame);

        // ④ 星点：6 颗池化柔光 Sprite 子节点（逐帧只写 position / scale / color / active）
        this.sparkNode = this.createNode('ChestFxSparks', 3, width, height);
        this.sparkSlots = this.buildSparkSlots(width, height, softGlowFrame);

        this.applyVisible(false);
    }

    /** 供用例读取：当前是否在播。 */
    get isPlaying(): boolean {
        return this.ready;
    }

    /** 开关特效（幂等）。`true` = 有可开启宝箱。 */
    setReady(active: boolean): void {
        if (this.disposed) return;
        const ready = active === true;
        if (this.ready === ready) return;
        this.ready = ready;
        this.elapsed = 0;
        this.applyVisible(ready);
        if (ready) this.applyFrame(0);
    }

    /** 逐帧推进（由 `MainPage.update` 调用）。没在播 / 不在树上时完全不写。 */
    step(deltaTime: number): void {
        if (this.disposed || !this.ready) return;
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    /** 页面销毁时拆掉（节点挂在页面上，随页面一起销毁）。 */
    dispose(): void {
        this.disposed = true;
        this.ready = false;
    }

    private applyFrame(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;

        // ① 光环：只改节点缩放
        const halo = chestFxBreath(elapsed, spec.haloPeriod);
        const haloScale = spec.haloScaleMin + (spec.haloScaleMax - spec.haloScaleMin) * halo;
        this.haloNode.setScale(haloScale, haloScale, 1);

        // ② 箱体发光：亮度 + 轻微放大；与光环错相位
        if (this.glowSprite && this.glowNode) {
            const body = chestFxBreath(elapsed, spec.bodyPeriod, spec.bodyPhase);
            this.applyFillColor(spec.rgb,
                spec.bodyAlphaMin + (spec.bodyAlphaMax - spec.bodyAlphaMin) * body);
            this.glowSprite.color = this.fill;
            const bodyScale = spec.bodyScaleMin + (spec.bodyScaleMax - spec.bodyScaleMin) * body;
            this.glowNode.setScale(bodyScale, bodyScale, 1);
        }

        // ③ 流光：位置线性走完行程，透明度走 UIOpacity（不重绘几何）
        const sweep = chestFxSweepAt(elapsed);
        const sweepX = -spec.sweepTravelPx / 2 + spec.sweepTravelPx * sweep.progress;
        this.sweepNode.setPosition(sweepX, 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.sweepOpacity.opacity = Math.round(clamp01(sweep.alphaRatio) * 255);
        } else {
            this.sweepNode.active = false;
        }

        // ④ 星点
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

    /**
     * 给流光容器挂「箱子像素」遮罩（`Mask.SPRITE_STENCIL`），模板就是箱子那张 `hud_chest`。
     * 必须先停用容器再 `addComponent(Mask)`，避免 `onLoad` 提前以默认 `GRAPHICS_RECT` 挂出 `Graphics`。
     */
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
