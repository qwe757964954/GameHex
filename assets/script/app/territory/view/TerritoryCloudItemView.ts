import { _decorator, Color, Component, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import { applySpriteAlpha } from './TerritoryViewUtil';

const { ccclass, property } = _decorator;

/**
 * 云块 Item 组件（`ui/main/TerritoryCloudItem.prefab` 根组件）。
 * 封装云图的尺寸模式、贴图切换、缩放、透明度、位置与回池复位，避免地图云层与过场盖层各自外部操作内部组件。
 */
@ccclass('TerritoryCloudItemView')
export class TerritoryCloudItemView extends Component {
    @property({ type: UITransform, tooltip: '根节点 UITransform' })
    viewTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: '云图 Sprite' })
    sprite: Sprite = null!;

    /** 兜底构建：仅服务未绑定 `TerritoryCloudItem.prefab` 时的降级路径。 */
    static createFallback(parent: Node, name: string): TerritoryCloudItemView {
        const node = new Node(name);
        node.layer = parent.layer;
        const transform = node.addComponent(UITransform);
        node.setParent(parent);
        const sprite = node.addComponent(Sprite);
        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.RAW;
        const item = node.addComponent(TerritoryCloudItemView);
        item.viewTransform = transform;
        item.sprite = sprite;
        return item;
    }

    /** 当前云图帧（只读）。 */
    get spriteFrame(): SpriteFrame | null {
        return this.sprite?.spriteFrame ?? null;
    }

    /** 配置为全屏过场云团样式（CUSTOM 固定框 + 缩放/位置/初始透明度）。 */
    configureCover(
        width: number,
        height: number,
        frame: SpriteFrame,
        scaleX: number,
        scaleY: number,
        x: number,
        y: number,
        alpha: number,
        tint: Color,
    ): void {
        this.sprite.trim = false;
        this.sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.sprite.spriteFrame = frame;
        this.viewTransform.setContentSize(width, height);
        this.node.setScale(scaleX, scaleY, 1);
        this.node.setPosition(x, y, 0);
        applySpriteAlpha(this.sprite, alpha, tint);
    }

    /** 配置为地图原生帧尺寸云块（RAW 模式随帧走）。 */
    configureRaw(): void {
        this.sprite.trim = false;
        this.sprite.sizeMode = Sprite.SizeMode.RAW;
    }

    /** 出池激活并挂载到目标绘制层（写入名称、层级、初始缩放/不透明与贴图帧）。 */
    activate(
        parent: Node,
        name: string,
        frame: SpriteFrame | null,
        scale: number,
        defaultScale: number,
        tint: Color,
    ): void {
        const node = this.node;
        node.name = name;
        node.layer = parent.layer;
        if (node.parent !== parent) node.setParent(parent);
        if (!node.active) node.active = true;
        this.setUniformScale(scale, defaultScale);
        this.setAlpha(1, tint);
        if (frame) this.setFrame(frame);
    }

    /** 归还对象池：抹掉缩放与透明演出、收起节点并移入池容器（超限时直接销毁）。 */
    recycleToPool(defaultScale: number, tint: Color, poolRoot: Node | null, keepInPool: boolean): boolean {
        const node = this.node;
        if (!node?.isValid) return false;
        this.setAlpha(1, tint);
        this.setUniformScale(defaultScale, defaultScale);
        node.active = false;
        if (!keepInPool || !poolRoot?.isValid) {
            node.removeFromParent();
            node.destroy();
            return false;
        }
        node.setParent(poolRoot);
        return true;
    }

    /** 切换云帧（未变化不标脏）。 */
    setFrame(frame: SpriteFrame | null): void {
        if (!this.sprite?.isValid) return;
        if (this.sprite.spriteFrame !== frame) this.sprite.spriteFrame = frame;
    }

    /** 写云团透明度。 */
    setAlpha(alpha: number, tint: Color): void {
        if (!this.sprite?.isValid) return;
        applySpriteAlpha(this.sprite, alpha, tint);
    }

    /** 写等比缩放（未变化不标脏；非正值退回基准缩放）。 */
    setUniformScale(scale: number, fallbackScale: number): void {
        const node = this.node;
        if (!node?.isValid) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : fallbackScale;
        if (node.scale.x === value && node.scale.y === value) return;
        node.setScale(value, value, 1);
    }

    /** 写云团坐标（未变化不标脏）。 */
    setPosition(x: number, y: number): void {
        if (!this.node?.isValid) return;
        if (this.node.position.x !== x || this.node.position.y !== y) {
            this.node.setPosition(x, y, 0);
        }
    }

    /** 开关节点显示（未变化不标脏）。 */
    setVisible(visible: boolean): void {
        if (this.node?.isValid && this.node.active !== visible) this.node.active = visible;
    }
}
