import { _decorator, Color, Component, isValid, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import { applySpriteAlpha } from './TerritoryViewUtil';

const { ccclass } = _decorator;

/**
 * 云块 Item 组件（由静态代码工厂创建，供地图迷雾云与过场云盖层共用）。
 * 封装云图的尺寸模式、贴图切换、缩放、透明度、位置与回池复位，避免外部直接操作内部组件。
 */
@ccclass('TerritoryCloudItemView')
export class TerritoryCloudItemView extends Component {
    viewTransform: UITransform = null!;
    sprite: Sprite = null!;

    /** 代码工厂：创建挂有 UITransform、Sprite（trim=false）与本组件的云块节点。 */
    static create(parent: Node, name: string = 'TerritoryCloudItem'): TerritoryCloudItemView {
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
        node.active = true;
        this.setUniformScale(scale, defaultScale);
        this.setAlpha(1, tint);
        if (frame) this.setFrame(frame);
    }

    /** 归还对象池：抹掉缩放与透明演出、收起节点并移入池容器（超限时直接销毁）。 */
    recycleToPool(defaultScale: number, tint: Color, poolRoot: Node | null, keepInPool: boolean): boolean {
        const node = this.node;
        // 🔴 必须严格判活：父节点树销毁流程里的节点 `isValid` 仍返回 true，
        // 再 `destroy()` 就是 `destroy a object twice or more`。
        if (!isValid(node, true)) return false;
        this.setAlpha(1, tint);
        this.setUniformScale(defaultScale, defaultScale);
        node.active = false;
        if (!keepInPool || !isValid(poolRoot, true)) {
            node.removeFromParent();
            node.destroy();
            return false;
        }
        node.setParent(poolRoot);
        return true;
    }

    /** 切换云帧（同一张帧不重写，避免每次差量同步都重标一次渲染数据）。 */
    setFrame(frame: SpriteFrame | null): void {
        if (!this.sprite?.isValid) return;
        if (this.sprite.spriteFrame === frame) return;
        this.sprite.spriteFrame = frame;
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

    /** 开关节点显示。 */
    setVisible(visible: boolean): void {
        if (this.node?.isValid) this.node.active = visible;
    }
}
