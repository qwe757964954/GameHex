/**
 * 「宝箱开启」奖励页里的一格卡（模板由 `TerritoryChestOpenPage` 克隆复用）。
 *
 * 只做三件事：换卡框 / 换图标（等比适配 prefab 的图标位）/ 写数量，再把入场动画的视觉量写进节点。
 * 卡片的位置、尺寸、图标位与数量底条全部来自 prefab；这里不计算栅格。
 *
 * 2026-11-30 加了逐个展示的**光效**（对齐「获得奖励」弹窗）：卡后一层柔光 + 四颗飞散闪点，
 * 节点在运行时按 `attachEffects()` 建（贴图由页面加载后传进来），prefab 结构不动 ——
 * 这两层只服务入场那 0.26 秒，留在 prefab 里反而会变成「静止态多了几个空节点」。
 */
import { _decorator, CCFloat, Color, Component, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import type { IChestOpenCardVisual } from '../model/TerritoryChestOpenLayout';
import {
    CHEST_OPEN_SPARK_COUNT,
    chestOpenIconFitOf,
    chestOpenSparkOf,
} from '../model/TerritoryChestOpenLayout';

const { ccclass, property } = _decorator;

/** 卡后柔光的原始尺寸（素材 100×100 撑到卡框的 1.4 倍，正好把四角糊住）。 */
const GLOW_SIZE = 196;
/** 四颗飞散闪点的原始尺寸。 */
const SPARK_SIZE = 30;
/**
 * 光效的暖白：卡框有橙 / 紫 / 绿 / 蓝四色，纯白压上去发灰，
 * 加一点暖调才是「打光」而不是「蒙了层白纸」。
 */
const GLOW_RGB: readonly [number, number, number] = [255, 246, 224];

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

    @property({ type: CCFloat, tooltip: '图标相对图标位最多放大的倍数（prefab 配置）' })
    iconMaxUpscale = 0;

    private readonly _base = { x: 0, y: 0 };
    private _iconUi: UITransform | null = null;
    private _slotWidth = 0;
    private _slotHeight = 0;
    /** 卡后柔光与四颗飞散闪点（下标与 `chestOpenSparkOf` 对齐）。 */
    private _glow: Sprite | null = null;
    private readonly _sparks: Sprite[] = [];

    protected onLoad(): void {
        this._iconUi = this.icon.node.getComponent(UITransform);
        if (this._iconUi) {
            this._slotWidth = this._iconUi.width;
            this._slotHeight = this._iconUi.height;
        }
    }

    /**
     * 建光效节点（幂等；贴图没加载到就整段跳过，入场动画照常播）。
     *
     * 一层柔光 + 四颗闪点、共用同一个贴图源：和「获得奖励」是同一个语汇（柔光托底、点点飞散），
     * 但**不加星芒** —— 卡框本身已经有回弹，再叠星芒会两个节奏打架。
     */
    attachEffects(glowFrame: SpriteFrame | null): void {
        if (!glowFrame || !glowFrame.isValid) return;
        if (this._glow && this._glow.isValid) {
            if (this._glow.spriteFrame !== glowFrame) {
                this._glow.spriteFrame = glowFrame;
                for (const spark of this._sparks) if (spark.isValid) spark.spriteFrame = glowFrame;
            }
            return;
        }
        try {
            const glow = this.makeSprite('UnlockGlow', glowFrame, GLOW_SIZE);
            if (!glow) return;
            // 柔光压在**卡框之上、图标之下**：露在卡框外的一圈是外晕，压在卡框上的那部分是「卡亮了一下」。
            // 压在图标之上会把奖励糊掉，压在最底下又只剩一圈灰边（Sprite 没有加色混合可用）。
            this.node.insertChild(glow.node, this.frame.node.getSiblingIndex() + 1);
            glow.node.setPosition(0, 0, 0);
            this._glow = glow;

            // 闪点插在 Icon 之后、Band 之前：盖得住卡面，盖不住数量条。
            const iconIndex = this.icon.node.getSiblingIndex();
            for (let index = 0; index < CHEST_OPEN_SPARK_COUNT; index++) {
                const spark = this.makeSprite(`Spark${index}`, glowFrame, SPARK_SIZE);
                if (!spark) continue;
                this.node.insertChild(spark.node, Math.min(iconIndex + 1, this.node.children.length));
                spark.node.setPosition(0, 0, 0);
                this._sparks.push(spark);
            }
            this.applySparkVisual(0);
            this.setAlpha(glow, 0);
        } catch (error) {
            console.warn('[TerritoryChestOpenCard] 光效节点创建失败，跳过光效', error);
        }
    }

    /** 建一个 CUSTOM 尺寸的白 Sprite（贴图自己带色，靠 `color.a` 控亮度）。 */
    private makeSprite(name: string, frame: SpriteFrame, size: number): Sprite | null {
        const node = new Node(name);
        node.layer = this.node.layer;
        const transform = node.addComponent(UITransform);
        transform.setContentSize(size, size);
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        // CUSTOM：TRIMMED 会让节点跟着帧自带的裁剪尺寸变，光效大小就不可控了。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.color = new Color(GLOW_RGB[0], GLOW_RGB[1], GLOW_RGB[2], 0);
        return sprite;
    }

    private setAlpha(sprite: Sprite, alpha: number): void {
        if (!sprite || !sprite.isValid) return;
        const byte = Math.max(0, Math.min(255, Math.round(alpha)));
        const color = sprite.color;
        if (color.a === byte) return;
        sprite.color = new Color(color.r, color.g, color.b, byte);
    }

    /** 按本卡进度写四颗闪点的位置 / 粗细 / 亮度（`progress >= 1` 时全部收掉）。 */
    private applySparkVisual(progress: number): void {
        for (let index = 0; index < this._sparks.length; index++) {
            const spark = this._sparks[index];
            if (!spark || !spark.isValid) continue;
            const visual = chestOpenSparkOf(progress, index);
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
        const glow = this._glow;
        if (glow && glow.isValid) {
            // 柔光跟着「卡往哪走」走，但**不跟着卡的缩放**变（卡是小卡时光斑不该一起缩没）。
            glow.node.setScale(visual.flashScale, visual.flashScale, 1);
            this.setAlpha(glow, 255 * visual.flash);
        }
        this.applySparkVisual(visual.progress);
    }

    /** 入场结束：与设计稿静止态完全一致（缩放 1、不透明、落在 prefab 最终位置、光效收干净）。 */
    settle(): void {
        this.node.setScale(1, 1, 1);
        this.node.setPosition(this._base.x, this._base.y, 0);
        this.opacity.opacity = 255;
        if (this._glow && this._glow.isValid) this.setAlpha(this._glow, 0);
        this.applySparkVisual(1);
    }
}
