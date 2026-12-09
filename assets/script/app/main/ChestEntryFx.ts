/**
 * 战斗宝箱入口的「可打开」特效：金光呼吸 + 斜向流光 + 上升星点。
 *
 * 需求 2026-12-08（参考视频 `宝箱特效.mp4`）：有**可开启**（`ChestSlotState.Ready`）的宝箱时，
 * 入口那颗 `hud_chest` 要像视频里那样一直「整体泛光 + 一道光扫过 + 星屑往上飘」，
 * 而不是只有间歇摇晃。
 *
 * ## 照 `QuickFindIdleFx` 的同一套约束（改之前先读它）
 *
 * 1. **不用 `cc.tween`**：主城页每局重建，节点会被引导 / 弹窗 / 宝箱栏反复 `active=false`，
 *    tween 在收起之后仍会写属性。这里由 `MainPage.update(dt)` 每帧调 {@link step}。
 * 2. **不新增美术**：箱子发光的本体就是 `ChestEntry` 上那张 `hud_chest` 复制一层做加色，
 *    光晕 / 流光 / 星点全部用 `Graphics` 现画 —— 换图换尺寸时只有几个半径要跟美术对齐。
 * 3. **节点插在 `ChestEntry` 子节点末**：箱子本体的 `cc.Sprite` 在父节点上，先于子节点绘制，
 *    所以四层都压在箱子之上；顺序 `光环 → 本体发光 → 流光 → 星点`，扫光才扫得过去。
 *
 * ## 与入口其它三条动画的分工（别互相覆盖）
 *
 * | 通道 | 谁在写 |
 * | --- | --- |
 * | 根节点 `angle` | 常驻摇晃（`MainPage.stepChestIdleShake`） |
 * | 根节点 `position` / `scale` | HUD 入场 / 生成 / 落地受击 |
 * | **子节点**的 `color` / `position` / `scale` | 本类 |
 *
 * 所以这里绝不碰 `ChestEntry` 根节点的 position / scale / angle。
 *
 * ## 流光必须被箱子像素裁剪（2026-12-08 第 150 批）
 *
 * 需求原话：「战斗的宝箱的刷光应该只在有像素的地方刷，透明的地方不会刷」。
 * 光带是 `Graphics` 画的矩形，本身不知道箱子长什么样 —— 不裁剪就会在箱子四周的透明区
 * 画出一条完整的光柱（屏上像「箱子后面立了一块玻璃」）。所以给流光套一层
 * `Mask`（`SPRITE_STENCIL`，模板就是 `hud_chest` 本身）：
 * 只在箱子 alpha > `sweepAlphaThreshold` 的像素处出光，箱子轮廓外一律不画。
 *
 * 🔴 别用 `GRAPHICS_RECT` 近似：那是矩形遮罩，光带仍会画在箱子圆角外的空白里。
 */
import { Color, Graphics, Mask, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';

/** 秒表绕回阈值（秒）：常驻动效可能跑很久，超过一小时折回，浮点精度不退化。 */
const ELAPSED_WRAP_SECONDS = 3600;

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
    /** 同心圆（半径, alpha）：外圈淡、内圈亮，叠出柔光边。 */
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
    /**
     * 遮罩的 alpha 阈值（0..1）：箱子图里 alpha 低于它的像素不参与「有像素」。
     *
     * 取 0.1（引擎默认）而不是更高：`hud_chest` 是硬边图（77% 像素 alpha > 240，
     * 中间档只占 3.6%），阈值抬高只会把箱子边缘的软像素削掉，读成「光带被啃掉一圈」。
     */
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

/**
 * 星点：`index / count` 错开相位 ⇒ 同一时刻不会有 6 颗一起冒出来。
 * 透明度走 `sin(πt)`（起落都回到 0），半径同一条曲线，读起来是「飘上来先变大再散掉」。
 */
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

/**
 * 入口「可打开」特效。挂在 `MainPage.chestToggle` 上，由页面 `step(dt)` 推进。
 *
 * 没有可开启宝箱时整棵子树 `active = false`（不跑绘制、不写颜色），`setReady` 幂等。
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
    private readonly sweepGraphics: Graphics;
    private readonly sparkNode: Node;
    private readonly sparkGraphics: Graphics;
    /** `Graphics.fillColor` 的 setter 是**拷贝** ⇒ 实例逐帧复用，只改成员。 */
    private readonly fill = new Color();
    /** 星点在箱子周围的初始位置（相对 `ChestEntry` 中心，只算一次）。 */
    private readonly sparkHomes: readonly { readonly x: number; readonly y: number }[];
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

        // ① 外圈光环（最底，压在箱子贴图之上但排在其它三层之前）
        this.haloNode = this.createNode('ChestFxHalo', 0, haloRadius * 2, haloRadius * 2);
        this.drawHalo(this.haloNode.addComponent(Graphics));
        // ② 箱体发光：同一张图再叠一层，加色 ⇒ 轮廓不发糊（比另做一张 glow 图省素材）
        if (frame) {
            // 🔴 `SizeMode.CUSTOM` 是按**节点 contentSize** 画的 ⇒ 必须照抄入口尺寸。
            // 留默认框（100×100）会和 100×83 的箱子在纵向错开 8px，看起来像「重影」。
            const glowNode = this.createNode('ChestFxGlow', 1, width, height);
            const sprite = glowNode.addComponent(Sprite);
            sprite.spriteFrame = frame;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            this.glowNode = glowNode;
            this.glowSprite = sprite;
        }
        // ③ 流光：套一层「箱子像素」遮罩，光带只在箱子有像素的地方亮。
        //    容器尺寸照抄入口：`Mask` 的模板 Sprite 用 `SizeMode.CUSTOM` 按 contentSize 画，
        //    尺寸给错 ⇒ 遮罩区域和箱子错位，光带会缺一条边（不报错，只有屏上看得见）。
        this.sweepMaskNode = this.createNode('ChestFxSweepMask', 2, width, height);
        this.applySweepStencil(this.sweepMaskNode, frame);
        this.sweepNode = this.createNode(
            'ChestFxSweep', 0, CHEST_ENTRY_FX.sweepBands[0][0], CHEST_ENTRY_FX.sweepHeight, this.sweepMaskNode,
        );
        this.sweepNode.angle = CHEST_ENTRY_FX.sweepAngleDeg;
        this.sweepGraphics = this.sweepNode.addComponent(Graphics);
        this.drawSweep(this.sweepGraphics, 1);
        // ④ 星点（每帧重画：6 颗的 alpha 各不相同，改宽度不值得）
        this.sparkNode = this.createNode('ChestFxSparks', 3, width, height);
        this.sparkGraphics = this.sparkNode.addComponent(Graphics);
        this.sparkHomes = this.buildSparkHomes(width, height);

        this.applyVisible(false);
    }

    /** 供用例读取：当前是否在播。 */
    get isPlaying(): boolean {
        return this.ready;
    }

    /**
     * 开关特效（幂等）。`true` = 有可开启宝箱。
     *
     * 起播从 0 号相位重新开始，不是接着上一段 —— 否则「刚打开一个新宝箱」时会从动画中段闪一下。
     */
    setReady(active: boolean): void {
        if (this.disposed) return;
        const ready = active === true;
        if (this.ready === ready) return;
        this.ready = ready;
        this.elapsed = 0;
        this.applyVisible(ready);
        if (ready) this.applyFrame(0);
    }

    /** 逐帧推进（由 `MainPage.update` 调用）。没在播 / 不在树上时完全不画。 */
    step(deltaTime: number): void {
        if (this.disposed || !this.ready) return;
        // 引导、弹窗遮罩、切页都会把入口 `active=false` —— 那时停表也停画，
        // 再出现时从原相位继续（常驻动效不该因为被挡过一次就跳一下）。
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    /** 页面销毁时拆掉（节点挂在页面上，随页面一起销毁；这里只是把引用清干净）。 */
    dispose(): void {
        this.disposed = true;
        this.ready = false;
    }

    // ============================================================
    // 逐帧
    // ============================================================

    private applyFrame(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;

        // ① 光环：只改节点缩放（圆是构造时按半径画好的）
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

        // ③ 流光：位置线性走完行程，亮度两端淡出（带子本身画在节点局部）
        const sweep = chestFxSweepAt(elapsed);
        const sweepX = -spec.sweepTravelPx / 2 + spec.sweepTravelPx * sweep.progress;
        this.sweepNode.setPosition(sweepX, 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.drawSweep(this.sweepGraphics, sweep.alphaRatio);
        } else {
            // 歇段只收流光本体，**不收遮罩容器**：切它的 `active` 会触发 `Mask.onEnable`
            // → `_createSprite` → `updateMaterial`，每 2.2s 来一次纯属自找。容器留着
            // 只是多一次 stencil 绘制，没有子节点就不会出任何颜色。
            this.sweepNode.active = false;
        }

        // ④ 星点
        this.drawSparks(elapsed);
    }

    // ============================================================
    // 画（构造时一次 / 星点每帧）
    // ============================================================

    /** 同心圆叠柔光：外圈淡、内圈亮。半径与 alpha 见 `CHEST_ENTRY_FX.haloRings`。 */
    private drawHalo(graphics: Graphics): void {
        const spec = CHEST_ENTRY_FX;
        graphics.clear();
        for (const [radius, alpha] of spec.haloRings) {
            this.applyFill(graphics, spec.rgb, alpha);
            graphics.circle(0, 0, radius);
            graphics.fill();
        }
    }

    /** 流光带：三层不同宽度的竖条，宽度由外到内、alpha 由弱到强 ⇒ 近似柔边。 */
    private drawSweep(graphics: Graphics, alphaRatio: number): void {
        const spec = CHEST_ENTRY_FX;
        graphics.clear();
        for (const [width, alphaScale] of spec.sweepBands) {
            this.applyFill(graphics, spec.rgb, spec.sweepAlphaMax * alphaScale * alphaRatio);
            graphics.rect(-width / 2, -spec.sweepHeight / 2, width, spec.sweepHeight);
            graphics.fill();
        }
    }

    /**
     * 给流光容器挂「箱子像素」遮罩（`Mask.SPRITE_STENCIL`），模板就是箱子那张 `hud_chest`。
     *
     * 模板 Sprite 由 `Mask` 接管：引擎在 `_createSprite()` 里把它的 `stencilStage` 设成
     * `ENTER_LEVEL` ⇒ 只写 stencil buffer、不写颜色，屏上**不会**多出一份箱子。
     *
     * 入口没有箱子图（美术没挂 / 换了控件）时**不挂遮罩**：退化成原来的不裁剪。
     * 宁可不裁，也不拿一张假图去裁 —— 错位的遮罩会在箱子上啃掉一条边，比溢出的光带更难查。
     */
    private applySweepStencil(container: Node, frame: SpriteFrame | null): void {
        // 🔴 必须先停用容器，再 `addComponent(Mask)`。
        // `Mask` 在节点 active 时会当场跑 `onLoad`，那时 `_type` 还是默认的 `GRAPHICS_RECT`，
        // 它会 `addComponent(Graphics)` 并把这个实例记进 `_graphics`；而 `subComp` 的取值是
        // `this._graphics || this._sprite` —— **Graphics 优先**。之后再改成 `SPRITE_STENCIL`
        // 也只会拿到那个矩形 Graphics：遮罩退化成矩形，模板 Sprite 还会被当普通图正常渲染
        // （屏上多一份箱子）。全程不报错，只有「刷光照样溢出」和「箱子莫名变亮」两个现象。
        // 停用后 `onLoad` 延后到 `applyVisible(true)` 那一刻，`type` 已经设好了。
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
        mask.alphaThreshold = CHEST_ENTRY_FX.sweepAlphaThreshold;
    }

    /** 星点：每颗一个小圆，位置 / 半径 / alpha 都随时间变 ⇒ 每帧 clear 重画。 */
    private drawSparks(elapsed: number): void {
        const spec = CHEST_ENTRY_FX;
        const graphics = this.sparkGraphics;
        graphics.clear();
        const count = this.sparkHomes.length;
        for (let index = 0; index < count; index += 1) {
            const pose = chestFxSparkAt(index, elapsed, count);
            if (pose.alphaRatio <= 0) continue;
            const home = this.sparkHomes[index];
            // 四舍五入到 0 的星点是**看不见**的：`alphaRatio` 只要还大于 0 就会被
            // `chestFxSparkAt` 放行（正弦只在周期端点归零），这里必须按整数 alpha 再拦一道，
            // 否则每帧都在给一颗全透明的圆做三角面 —— 白画，且用例量 `alpha > 0` 会抓出来。
            const alpha = this.applyFill(graphics, spec.sparkRgb, spec.sparkAlphaMax * pose.alphaRatio);
            if (alpha <= 0) continue;
            graphics.circle(home.x + pose.drift, home.y + pose.rise, spec.sparkRadiusPx * pose.radiusScale);
            graphics.fill();
        }
    }

    /**
     * `Graphics.fillColor` 的 setter 是拷贝 ⇒ 复用一个 `Color`，只改成员。
     *
     * @returns 落到 0..255 的**整数** alpha（调用方靠它判断这一刻画了也看不见）。
     */
    private applyFill(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): number {
        const fill = this.fill;
        fill.r = rgb[0];
        fill.g = rgb[1];
        fill.b = rgb[2];
        const rounded = Math.round(clamp01(alpha / 255) * 255);
        fill.a = rounded;
        graphics.fillColor = fill;
        return rounded;
    }

    /** 给 `Sprite` 用同一套「复用 Color」的写法（`Sprite.color` 的 setter 同样是拷贝）。 */
    private applyFillColor(rgb: readonly [number, number, number], alpha: number): void {
        const fill = this.fill;
        fill.r = rgb[0];
        fill.g = rgb[1];
        fill.b = rgb[2];
        fill.a = Math.round(clamp01(alpha / 255) * 255);
    }

    /** 星点的初始落点：围箱子一圈偏下半，向上飘 62px 正好扫过箱体中上部。 */
    private buildSparkHomes(width: number, height: number): readonly { readonly x: number; readonly y: number }[] {
        const spec = CHEST_ENTRY_FX;
        const halfWidth = Math.max(0, width) / 2;
        const halfHeight = Math.max(0, height) / 2;
        const homes: { x: number; y: number }[] = [];
        for (let index = 0; index < spec.sparkCount; index += 1) {
            // 三等分横向位置（-0.82 / 0 / +0.82 倍半宽），上下按奇偶错开，避免排成一条直线。
            const slot = index % 3;
            const column = slot === 0 ? -0.82 : slot === 1 ? 0 : 0.82;
            const row = index < 3 ? -0.28 : 0.12;
            homes.push({ x: halfWidth * column, y: halfHeight * row });
        }
        return homes;
    }

    private createNode(
        name: string, index: number, width: number, height: number, parent: Node = this.root,
    ): Node {
        const node = new Node(name);
        node.layer = this.root.layer;
        // 尺寸必须显式给：`Sprite.SizeMode.CUSTOM` 与布局都按 `contentSize` 算，
        // 留默认框会让发光层和箱子在纵向上错开（见构造器注释）。
        node.addComponent(UITransform).setContentSize(Math.max(0, width), Math.max(0, height));
        parent.insertChild(node, Math.min(index, parent.children.length));
        return node;
    }

    private applyVisible(visible: boolean): void {
        this.haloNode.active = visible;
        if (this.glowNode) this.glowNode.active = visible;
        // 遮罩容器随整体开关：没有子节点时它也不该留在屏上做 stencil。
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
        this.sparkNode.active = visible;
    }
}
