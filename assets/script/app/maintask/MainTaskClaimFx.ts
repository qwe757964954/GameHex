/**
 * 主线任务入口的「可领取」特效：边缘呼吸光 2px + 循环间歇的白色刷光。
 *
 * 需求 2026-12-08（第 148 批，附主城截图）：
 * > 任务已完成，可领取奖励时整个 UI 边缘呼吸光 2px 加循环间歇的白色刷光。
 *
 * 只有两件事，别再加：
 * | 元素 | 长什么样 | 这里怎么落 |
 * | :-- | :-- | :-- |
 * | 边缘呼吸光 | 一整圈 2px 的描边，亮度像呼吸一样一涨一落，不闪 | `roundRect` + `stroke` 画一次，逐帧只改 `UIOpacity` |
 * | 白色刷光 | 一道白光从一边斜着扫过去，扫完停一会儿再来 | 三层竖条画一次，逐帧只挪节点 `x`，歇段 `active=false` |
 *
 * ## 照 `ChestEntryFx` / `QuickFindIdleFx` 的同一套约束（改之前先读它们）
 *
 * 1. **不用 `cc.tween`**：入口会被引导、弹窗遮罩、切页反复 `active=false`，tween 在收起之后
 *    仍会写属性。这里由 `MainTaskEntry.update(dt)` 每帧调 {@link step}。
 * 2. **不新增美术、不改 prefab**：描边与光带全用 `Graphics` 现画，两个节点在构造时
 *    `insertChild` 进去，`MainTaskEntry.prefab` 一个字节没动。
 * 3. **亮度不靠重画**：`Graphics` 的 `strokeColor` / `fillColor` 一改就要重建顶点，
 *    而这里每帧只是整体变亮变淡 ⇒ 颜色与 alpha 在构造时画死，呼吸走 `UIOpacity.opacity`。
 *
 * ## 三条静默失效（改之前必看）
 *
 * 1. **刷光必须被底图像素裁剪**（2026-12-09 第 160 批，用户：「刷光范围超出了 UI 的大小，
 *    空白像素的地方不能刷光」）。带子是 `Graphics` 画的矩形，几何上再怎么收都只是**近似**矩形：
 *    入口四角是圆角、`mt_entry_tab` 四周还有半透明边，斜带扫到两端时必然压到「没有像素」的地方。
 *    ⇒ 光带套一层 `Mask`（`SPRITE_STENCIL`，模板就是入口底图 `Bg` 的帧）：只在 alpha > 0 的像素处出光。
 *    构造顺序照 `ChestEntryFx.applySweepStencil`（先 `active = false` 再挂 `Mask`，否则 `onLoad`
 *    会拿默认的 `GRAPHICS_RECT` 建 `Graphics`，遮罩退化成矩形且模板图被当普通图渲染）。
 * 2. **刷光必须在文字与图标之下**：白光扫过白字会把字洗掉。遮罩容器插在 `Bg` 之后、
 *    `Icon` / `Label` 之前 ⇒ 光带从内容后面穿过去。
 * 3. **`UIOpacity` 是整层统一 alpha**：主描边与外晕的强弱差要烘在两笔 stroke 的 alpha 里
 *    （255 / 78），不能指望逐帧分别设 —— 那样只能二选一。
 *
 * ## 与入口其它状态的分工
 *
 * | 通道 | 谁在写 |
 * | :-- | :-- |
 * | 根节点 `active` | `MainTaskEntry.applySnapshot`（引导未解锁 / 没配任务时整颗隐藏） |
 * | `Label.string` / `RedDot` | `MainTaskEntry.applySnapshot` |
 * | **子节点** `active` / `position` / `UIOpacity` | 本类 |
 *
 * 所以这里绝不碰根节点的 `position` / `scale` / `angle` / `active`。
 */
import { Color, Graphics, Mask, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import { clamp01Finite as clamp01 } from '../../core/math/Scalar';

/** 秒表绕回阈值（秒）：常驻动效可能跑很久，超过一小时折回，浮点精度不退化。 */
const ELAPSED_WRAP_SECONDS = 3600;

/** 特效的时间轴与幅度（视图参数，与 `CHEST_ENTRY_FX` / `QUICK_FIND_IDLE` 同一分工）。 */
export const MAIN_TASK_CLAIM_FX = {
    /** 边缘呼吸：亮度（0..255 的 alpha）区间与周期。下限 72（约 28%）—— 再高就看不出起伏。 */
    edgePeriod: 1.8,
    edgeAlphaMin: 72,
    edgeAlphaMax: 255,
    /** 需求写明「2px」：主描边线宽就是 2，不随呼吸变粗变细。 */
    edgeLineWidth: 2,
    /** 外侧柔晕：比主描边宽、比主描边淡，只负责让 2px 不发硬。 */
    edgeGlowWidth: 6,
    edgeGlowAlpha: 78,
    /** 描边整体往里收 1px：贴在底图可见边缘的内侧，避免压在抗锯齿的半透明边上发糊。 */
    edgeInset: 1,
    /** 底图四角实测半径约 4px（`mt_entry_tab.png` 第 0 行首个不透明像素在 x=3），描边取 5 更贴。 */
    edgeRadius: 5,

    /** 刷光：一个周期里真正在扫的比例（其余时间是「扫完了，停一下」）。 */
    sweepPeriod: 3.2,
    sweepBandRatio: 0.34,
    sweepFadeRatio: 0.2,
    sweepAlphaMax: 176,
    /** 带子倾角（度）与三层宽度 / alpha 系数（宽 → 窄、弱 → 强，柔边靠叠）。 */
    sweepAngleDeg: -16,
    sweepBands: [[26, 0.26], [15, 0.55], [7, 1]] as readonly (readonly [number, number])[],
    /** 带高占框高的比例。倾斜后包围盒 = `w·sin + h·cos`，0.9×66 ⇒ 26·0.276 + 59.4·0.961 ≈ 64.3 < 66。 */
    sweepHeightRatio: 0.9,
    /** 行程两端各超出半宽多少（带半宽 26 + 余量）：从框外扫进来，扫出框外再消失。 */
    sweepOverrun: 34,
    /**
     * 遮罩的 alpha 阈值：底图里 alpha > 这数的像素才允许出光。
     *
     * 取 0.1（引擎默认）：`mt_entry_tab` 是硬边图，抗锯齿只占一两圈像素；调高会把圆角与描边
     * 边缘的软像素啃掉，读成「光带被削了一圈」。
     */
    sweepAlphaThreshold: 0.1,

    /** 描边暖金（与宝箱入口同族 —— 「可领取」在主城里统一读成金色）。 */
    rgb: [255, 214, 128] as readonly [number, number, number],
    /** 需求明确「白色刷光」，别改成金色（会和描边糊成一片）。 */
    sweepRgb: [255, 255, 255] as readonly [number, number, number],
} as const;

/** 0..1 的呼吸值（余弦，两端平缓）；`phase` 是 0..1 的错相位量。 */
export function taskClaimBreath(elapsed: number, period: number = MAIN_TASK_CLAIM_FX.edgePeriod, phase = 0): number {
    if (!Number.isFinite(elapsed) || !Number.isFinite(period) || period <= 0) return 0;
    const t = ((elapsed / period) + (Number.isFinite(phase) ? phase : 0)) % 1;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
}

/** 刷光某一刻的扫动进度与不透明度比例。 */
export interface ITaskClaimSweep {
    /** 0..1 的扫动进度（`1` = 已扫完，停在终点外）。 */
    readonly progress: number;
    /** 0..1；扫动之外的时段是 0（带子收起，不是停在框外发亮）。 */
    readonly alphaRatio: number;
}

/** 刷光：小段淡入 → 匀速扫过 → 淡出，然后歇到下一周期。 */
export function taskClaimSweepAt(elapsed: number): ITaskClaimSweep {
    const spec = MAIN_TASK_CLAIM_FX;
    if (!Number.isFinite(elapsed) || elapsed < 0) return { progress: 0, alphaRatio: 0 };
    const cycle = (elapsed % spec.sweepPeriod) / spec.sweepPeriod;
    if (cycle >= spec.sweepBandRatio) return { progress: 1, alphaRatio: 0 };
    const progress = clamp01(cycle / spec.sweepBandRatio);
    const fade = spec.sweepFadeRatio;
    const alphaRatio = Math.min(clamp01(progress / fade), clamp01((1 - progress) / fade));
    return { progress, alphaRatio };
}

/**
 * 刷光节点在 `progress` 时刻的横坐标（相对入口中心）。
 *
 * 从 `−width/2 − overrun` 走到 `+width/2 + overrun`：起手在框外，
 * 扫到框外才淡出，屏上不会出现「光带凭空贴在左边边缘」。
 */
export function taskClaimSweepXOf(width: number, progress: number): number {
    const half = Math.max(0, Number.isFinite(width) ? width : 0) / 2;
    const overrun = MAIN_TASK_CLAIM_FX.sweepOverrun;
    const t = clamp01(Number.isFinite(progress) ? progress : 0);
    return -half - overrun + (half * 2 + overrun * 2) * t;
}

/**
 * 入口「可领取」特效。挂在 `MainTaskEntry` 根节点上，由 `MainTaskEntry.update(dt)` 推进。
 *
 * 不是可领取时两层 `active = false`（不跑绘制、不写 opacity），`setClaimable` 幂等。
 */
export class MainTaskClaimFx {
    private readonly root: Node;
    /** 边缘描边层（最上：只占边缘一圈，不压内容）。 */
    private readonly edgeNode: Node;
    private readonly edgeOpacity: UIOpacity;
    /** 白色刷光的遮罩容器（`Mask` + 模板 `Sprite` 挂在它身上，插在 `Bg` 之后）。 */
    private readonly sweepMaskNode: Node;
    /** 白色刷光层（遮罩容器的子节点 ⇒ 只在底图有像素的地方出光）。 */
    private readonly sweepNode: Node;
    private readonly sweepOpacity: UIOpacity;
    private readonly width: number;
    private readonly height: number;
    /** `Graphics.strokeColor` / `fillColor` 的 setter 是**拷贝** ⇒ 实例复用，只改成员。 */
    private readonly ink = new Color();
    private elapsed = 0;
    private claiming = false;
    private disposed = false;

    constructor(entry: Node) {
        this.root = entry;
        const transform = entry.getComponent(UITransform);
        this.width = transform ? Math.max(0, transform.width) : 0;
        this.height = transform ? Math.max(0, transform.height) : 0;

        // ① 刷光：插在 `Bg`（index 0）之后 ⇒ 压在底图上、图标与文字之下。
        //    白光扫过白字会把字洗掉，所以这一层的兄弟序不能往后再排。
        //    外面再套一层「底图像素」遮罩：带子是矩形，几何收敛只是近似，圆角 / 半透明边上
        //    仍会画出没有像素的光（用户 12-08 批：「空白像素的地方不能刷光」）。
        this.sweepMaskNode = this.createNode('TaskFxSweepMask', 1, this.width, this.height);
        this.applySweepStencil(this.sweepMaskNode, this.bgFrameOf(entry));
        this.sweepNode = this.createNode('TaskFxSweep', 0, this.width, this.height, this.sweepMaskNode);
        this.sweepNode.angle = MAIN_TASK_CLAIM_FX.sweepAngleDeg;
        this.drawSweep(this.sweepNode.addComponent(Graphics));
        this.sweepOpacity = this.sweepNode.addComponent(UIOpacity);

        // ② 边缘描边：压在最上面。图标（x=-77）、红点（x=91）都在框内，描边只走边缘一圈，
        //    不会盖住它们；反过来说，插在图标之下也看不出来 —— 但放最上少一次「谁盖谁」的猜。
        this.edgeNode = this.createNode('TaskFxEdge', 2, this.width, this.height);
        this.drawEdge(this.edgeNode.addComponent(Graphics));
        this.edgeOpacity = this.edgeNode.addComponent(UIOpacity);

        this.applyVisible(false);
    }

    /** 供用例读取：当前是否在播。 */
    get isPlaying(): boolean {
        return this.claiming;
    }

    /**
     * 开关特效（幂等）。`true` = 任务已完成待领取（`IMainTaskSnapshot.canClaim`）。
     *
     * 起播从 0 号相位重新开始：刚变成可领的那一下要从「最暗的呼吸起点 + 光带在框外」起手，
     * 接着上一段会读成「亮了一下就没动静」。
     */
    setClaimable(active: boolean): void {
        if (this.disposed) return;
        const claiming = active === true;
        if (this.claiming === claiming) return;
        this.claiming = claiming;
        this.elapsed = 0;
        this.applyVisible(claiming);
        if (claiming) this.applyFrame(0);
    }

    /** 逐帧推进（由 `MainTaskEntry.update` 调用）。没在播 / 不在树上时完全不画。 */
    step(deltaTime: number): void {
        if (this.disposed || !this.claiming) return;
        // 引导、弹窗遮罩、切页都会把入口 `active=false` —— 那时停表也停画，
        // 再出现时从原相位继续（常驻动效不该因为被挡过一次就跳一下）。
        if (!this.root.isValid || !this.root.activeInHierarchy) return;
        const delta = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed = (this.elapsed + delta) % ELAPSED_WRAP_SECONDS;
        this.applyFrame(this.elapsed);
    }

    /** 入口销毁时拆掉（节点随入口一起销毁；这里只是把引用清干净）。 */
    dispose(): void {
        this.disposed = true;
        this.claiming = false;
    }

    // ============================================================
    // 逐帧
    // ============================================================

    private applyFrame(elapsed: number): void {
        const spec = MAIN_TASK_CLAIM_FX;

        // ① 边缘呼吸：只改整层 opacity，描边本身不重画
        const breath = taskClaimBreath(elapsed, spec.edgePeriod);
        const edgeAlpha = spec.edgeAlphaMin + (spec.edgeAlphaMax - spec.edgeAlphaMin) * breath;
        this.edgeOpacity.opacity = Math.round(clamp01(edgeAlpha / 255) * 255);

        // ② 刷光：挪节点 + 整层淡入淡出；歇段整层收起
        const sweep = taskClaimSweepAt(elapsed);
        this.sweepNode.setPosition(taskClaimSweepXOf(this.width, sweep.progress), 0, 0);
        if (sweep.alphaRatio > 0) {
            this.sweepNode.active = true;
            this.sweepOpacity.opacity = Math.round(clamp01(sweep.alphaRatio) * 255);
        } else {
            this.sweepNode.active = false;
        }
    }

    // ============================================================
    // 画（构造时一次）
    // ============================================================

    /** 边缘描边：两笔同形 —— 6px 淡柔晕垫底、2px 亮描边压上，读起来才是「发光边」而不是「画了个框」。 */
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

    /** 刷光带：三层不同宽度的竖条，宽度由外到内、alpha 由弱到强 ⇒ 近似柔边。 */
    private drawSweep(graphics: Graphics): void {
        const spec = MAIN_TASK_CLAIM_FX;
        const height = Math.max(1, this.height * spec.sweepHeightRatio);
        graphics.clear();
        for (const [width, alphaScale] of spec.sweepBands) {
            this.applyFill(graphics, spec.sweepRgb, spec.sweepAlphaMax * alphaScale);
            graphics.rect(-width / 2, -height / 2, width, height);
            graphics.fill();
        }
    }

    /** `strokeColor` 的 setter 是拷贝 ⇒ 复用一个 `Color`，只改成员。 */
    private applyStroke(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): void {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        ink.a = Math.round(clamp01(alpha / 255) * 255);
        graphics.strokeColor = ink;
    }

    /** `fillColor` 同理。 */
    private applyFill(graphics: Graphics, rgb: readonly [number, number, number], alpha: number): void {
        const ink = this.ink;
        ink.r = rgb[0];
        ink.g = rgb[1];
        ink.b = rgb[2];
        ink.a = Math.round(clamp01(alpha / 255) * 255);
        graphics.fillColor = ink;
    }

    private createNode(name: string, index: number, width: number, height: number, parent: Node = this.root): Node {
        const node = new Node(name);
        node.layer = this.root.layer;
        // 尺寸显式给：`Graphics` 的几何不看 `contentSize`，但框一旦小于可见范围，
        // 合批 / 裁剪就可能把描边或光带切掉一半 ⇒ 照抄入口尺寸最省事。
        // 遮罩容器同理：`Sprite.SizeMode.CUSTOM` 按 `contentSize` 铺模板，给错就和底图错位。
        node.addComponent(UITransform).setContentSize(Math.max(0, width), Math.max(0, height));
        parent.insertChild(node, Math.min(index, parent.children.length));
        return node;
    }

    private applyVisible(visible: boolean): void {
        this.edgeNode.active = visible;
        this.sweepMaskNode.active = visible;
        this.sweepNode.active = visible;
    }

    /**
     * 入口底图（`Bg`）的帧 —— 刷光遮罩的模板。
     *
     * 找不到（美术换了控件 / 没铺图）时返回 `null`：这时**不挂遮罩**，退化成原来的不裁剪。
     * 宁可不裁，也不拿一张假图去裁 —— 错位的模板会在圆角上啃掉一条边，比溢出的光带更难查。
     */
    private bgFrameOf(entry: Node): SpriteFrame | null {
        const bg = typeof entry.getChildByName === 'function' ? entry.getChildByName('Bg') : null;
        const sprite = bg ? bg.getComponent(Sprite) : null;
        return sprite ? sprite.spriteFrame : null;
    }

    /**
     * 给刷光容器挂「底图像素」遮罩（`Mask.SPRITE_STENCIL`），模板就是入口那张 `mt_entry_tab`。
     *
     * 模板 `Sprite` 由 `Mask` 接管：引擎在 `_createSprite()` 里把它的 `stencilStage` 设成
     * `ENTER_LEVEL` ⇒ 只写 stencil buffer、不写颜色，屏上不会多出一份底图。
     */
    private applySweepStencil(container: Node, frame: SpriteFrame | null): void {
        // 🔴 必须先停用容器，再 `addComponent(Mask)`（与 `ChestEntryFx.applySweepStencil` 同一条）。
        // `Mask` 在节点 active 时会当场跑 `onLoad`，那时 `_type` 还是默认的 `GRAPHICS_RECT`，
        // 它会建一个矩形 `Graphics` 并记进 `_graphics` —— 而 `subComp` 取的是 `_graphics || _sprite`，
        // **Graphics 优先**。之后再改成 `SPRITE_STENCIL` 也只会拿到那个矩形：遮罩退化成矩形，
        // 模板 `Sprite` 还会被当普通图渲染出来（屏上多一份入口底图）。全程不报错。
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
