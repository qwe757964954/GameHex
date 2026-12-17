/**
 * 「宝箱开启」奖励页里的一格卡（模板由 `TerritoryChestOpenPage` 克隆复用）。
 *
 * 只做三件事：换卡框 / 换图标（等比适配 prefab 的图标位）/ 写数量，再把入场视觉量写进节点。
 * 位置、尺寸、图标位、数量底条与柔光闪点全部来自 prefab；这里不建节点、不拼组件。
 */
import { _decorator, CCFloat, Color, Component, Label, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import type { IChestOpenCardVisual } from './TerritoryChestOpenLayout';
import { chestOpenGlowSizeOf, chestOpenIconFitOf, chestOpenSparkOf } from './TerritoryChestOpenLayout';

const { ccclass, property } = _decorator;

@ccclass('TerritoryChestOpenCard')
export class TerritoryChestOpenCard extends Component {
    @property({ type: Sprite, tooltip: '品质卡框（整图，按 quality 换 01~04）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: '奖励图标（等比适配 prefab 的图标位，居中）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '数量（道具 X1 / 货币 +4095）' })
    count: Label = null!;

    @property({ type: UIOpacity, tooltip: '整卡透明度（入场淡入）' })
    opacity: UIOpacity = null!;

    @property({ type: Sprite, tooltip: '卡后柔光（prefab 预置，静止态隐藏）' })
    glow: Sprite = null!;

    @property({ type: [Sprite], tooltip: '四颗飞散闪点（prefab 预置，顺序同 chestOpenSparkOf）' })
    sparks: Sprite[] = [];

    @property({ type: UITransform, tooltip: '图标节点 UITransform' })
    iconTransform: UITransform = null!;

    @property({ type: CCFloat, tooltip: '图标相对图标位最多放大的倍数（prefab 配置）' })
    iconMaxUpscale = 0;

    private readonly _base = { x: 0, y: 0 };
    private readonly _scratchColor = Color.WHITE.clone();
    private _iconUi: UITransform | null = null;
    private _slotWidth = 0;
    private _slotHeight = 0;

    protected onLoad(): void {
        this._iconUi = this.iconTransform ?? null;
        if (this._iconUi) {
            this._slotWidth = this._iconUi.width;
            this._slotHeight = this._iconUi.height;
        }
        // 静止态：光效全收（prefab 也是 inactive + alpha 0，这里兜住编辑器里被点亮的可能）。
        this.setAlpha(this.glow, 0);
        for (const spark of this.sparks) this.setAlpha(spark, 0);
        // 光斑尺寸按本卡尺寸算（prefab 里那 196 是照卡高拍的，换成「奖励弹窗同比例」后要重算）。
        this.applyGlowSize();
    }

    /**
     * 卡后柔光换成「获得奖励」弹窗那张（`sr_glow`），由页面加载好传进来。
     *
     * @param frame `null` = 没取到跨包柔光 ⇒ 保留 prefab 里那张首包柔光点（尺寸/颜色/混合照旧），
     *   与「宁可小一号，也不要整格没有光」同口径。
     */
    applyGlowFrame(frame: SpriteFrame | null): void {
        const glow = this.glow;
        if (!frame || !frame.isValid || !glow || !glow.isValid) return;
        glow.spriteFrame = frame;
    }

    /**
     * 写光斑边长（正方形径向图，CUSTOM 模式 ⇒ 直接写 `UITransform`）。
     *
     * 光斑是卡节点的子节点 ⇒ 卡片区整体缩放（短屏 `chestOpenGridPlanOf` 的 `scale`）与
     * 入场缩放都自动跟着走；这里只负责**基准尺寸**与卡牌尺寸同比例（`chestOpenGlowSizeOf`）。
     */
    private applyGlowSize(): void {
        const glow = this.glow;
        if (!glow || !glow.isValid) return;
        const card = this.getComponent(UITransform);
        const size = chestOpenGlowSizeOf(card ? card.width : 0, card ? card.height : 0);
        if (!(size > 0)) return;
        const transform = glow.node.getComponent(UITransform);
        if (!transform) return;
        if (transform.width === size && transform.height === size) return;
        transform.setContentSize(size, size);
    }

    private setAlpha(sprite: Sprite, alpha: number): void {
        if (!sprite || !sprite.isValid) return;
        const byte = Math.max(0, Math.min(255, Math.round(alpha)));
        const color = sprite.color;
        if (color.a === byte) return;
        this._scratchColor.set(color.r, color.g, color.b, byte);
        sprite.color = this._scratchColor;
    }

    /** 按本卡进度写四颗闪点的位置 / 粗细 / 亮度（`progress >= 1` 时全部收起）。 */
    private applySparkVisual(progress: number): void {
        for (let index = 0; index < this.sparks.length; index++) {
            const spark = this.sparks[index];
            if (!spark || !spark.isValid) continue;
            const visual = chestOpenSparkOf(progress, index);
            const visible = visual.opacity > 0 && visual.scale > 0;
            spark.node.active = visible;
            if (!visible) continue;
            spark.node.setPosition(visual.x, visual.y, 0);
            spark.node.setScale(visual.scale, visual.scale, 1);
            this.setAlpha(spark, visual.opacity);
        }
    }

    /** 布局完成后记下 prefab/Layout 给出的最终位置；入场动画只在这个位置附近做临时偏移。 */
    captureBase(): void {
        this._base.x = this.node.position.x;
        this._base.y = this.node.position.y;
    }

    /**
     * 换图 + 文案。
     *
     * @param frame 卡框；`null` 保留 prefab 绑的默认框（蓝框），宁可颜色不对也别整格空白
     * @param icon 图标；`null` 隐藏图标位（表里没登记 / 美术缺失时只留框和数量）
     */
    render(frame: SpriteFrame | null, icon: SpriteFrame | null, countText: string): void {
        if (frame) this.frame.spriteFrame = frame;
        this.count.string = countText;
        // 光斑基准跟着卡尺寸走：prefab 改尺寸 / 换模板时不必再手改那个 196。
        this.applyGlowSize();
        this.icon.node.active = icon !== null;
        if (!icon || !this._iconUi) return;
        if (!(this._slotWidth > 0) || !(this._slotHeight > 0)) {
            this._slotWidth = this._iconUi.width;
            this._slotHeight = this._iconUi.height;
        }
        this.icon.spriteFrame = icon;
        const fit = chestOpenIconFitOf(
            icon.width,
            icon.height,
            this._slotWidth,
            this._slotHeight,
            this.iconMaxUpscale,
        );
        this._iconUi.setContentSize(fit.width, fit.height);
    }

    /** 写一帧入场视觉量（缩放 / 透明 / 上落位 + 柔光 / 闪点）。 */
    applyReveal(visual: IChestOpenCardVisual): void {
        this.node.setScale(visual.scale, visual.scale, 1);
        this.node.setPosition(this._base.x, this._base.y - visual.rise, 0);
        this.opacity.opacity = visual.opacity;
        const glow = this.glow;
        if (glow && glow.isValid) {
            // 柔光跟着卡的落位走，但不跟着卡的缩放变（卡小时光斑不该一起缩没）。
            glow.node.active = visual.flash > 0;
            glow.node.setScale(visual.flashScale, visual.flashScale, 1);
            this.setAlpha(glow, 255 * visual.flash);
        }
        // 闪点比卡慢一档（卡打完后还在飞）⇒ 用独立的 spark 进度，不跟打印进度走。
        this.applySparkVisual(visual.spark);
    }

    /** 入场结束：与设计稿静止态完全一致（缩放 1、不透明、落在 prefab 最终位置、光效收干净）。 */
    settle(): void {
        this.node.setScale(1, 1, 1);
        this.node.setPosition(this._base.x, this._base.y, 0);
        this.opacity.opacity = 255;
        if (this.glow && this.glow.isValid) {
            this.setAlpha(this.glow, 0);
            this.glow.node.active = false;
        }
        this.applySparkVisual(1);
    }
}
