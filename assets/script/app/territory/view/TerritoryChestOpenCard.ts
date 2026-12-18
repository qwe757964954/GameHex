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
        this.setAlpha(this.glow, 0);
        for (const spark of this.sparks) this.setAlpha(spark, 0);
        this.applyGlowSize();
    }

    applyGlowFrame(frame: SpriteFrame | null): void {
        const glow = this.glow;
        if (!frame || !frame.isValid || !glow || !glow.isValid) return;
        glow.spriteFrame = frame;
    }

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

    captureBase(): void {
        this._base.x = this.node.position.x;
        this._base.y = this.node.position.y;
    }

    render(frame: SpriteFrame | null, icon: SpriteFrame | null, countText: string): void {
        if (frame) this.frame.spriteFrame = frame;
        this.count.string = countText;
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

    applyReveal(visual: IChestOpenCardVisual): void {
        this.node.setScale(visual.scale, visual.scale, 1);
        this.node.setPosition(this._base.x, this._base.y - visual.rise, 0);
        this.opacity.opacity = visual.opacity;
        const glow = this.glow;
        if (glow && glow.isValid) {
            glow.node.active = visual.flash > 0;
            glow.node.setScale(visual.flashScale, visual.flashScale, 1);
            this.setAlpha(glow, 255 * visual.flash);
        }
        this.applySparkVisual(visual.spark);
    }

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
