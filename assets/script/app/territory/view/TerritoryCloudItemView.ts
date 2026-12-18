import { _decorator, Color, Component, isValid, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import { applySpriteAlpha } from './TerritoryViewUtil';

const { ccclass } = _decorator;

@ccclass('TerritoryCloudItemView')
export class TerritoryCloudItemView extends Component {
    viewTransform: UITransform = null!;
    sprite: Sprite = null!;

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

    get spriteFrame(): SpriteFrame | null {
        return this.sprite?.spriteFrame ?? null;
    }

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

    configureRaw(): void {
        this.sprite.trim = false;
        this.sprite.sizeMode = Sprite.SizeMode.RAW;
    }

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

    recycleToPool(defaultScale: number, tint: Color, poolRoot: Node | null, keepInPool: boolean): boolean {
        const node = this.node;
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

    setFrame(frame: SpriteFrame | null): void {
        if (!this.sprite?.isValid) return;
        if (this.sprite.spriteFrame === frame) return;
        this.sprite.spriteFrame = frame;
    }

    setAlpha(alpha: number, tint: Color): void {
        if (!this.sprite?.isValid) return;
        applySpriteAlpha(this.sprite, alpha, tint);
    }

    setUniformScale(scale: number, fallbackScale: number): void {
        const node = this.node;
        if (!node?.isValid) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : fallbackScale;
        if (node.scale.x === value && node.scale.y === value) return;
        node.setScale(value, value, 1);
    }

    setPosition(x: number, y: number): void {
        if (!this.node?.isValid) return;
        if (this.node.position.x !== x || this.node.position.y !== y) {
            this.node.setPosition(x, y, 0);
        }
    }

    setVisible(visible: boolean): void {
        if (this.node?.isValid) this.node.active = visible;
    }
}
