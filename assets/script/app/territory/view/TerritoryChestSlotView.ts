import { _decorator, Component, Label, type Node, Sprite, UIOpacity, type SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 领地宝箱飞行/喷泉粒子 Item 组件（`FountainSlot` / `FlySlot` 模板根组件）。
 * 自洽管理贴图、坐标、缩放、旋转、透明度与数量文本，外部不再直接触碰内部子组件。
 */
@ccclass('TerritoryChestSlotView')
export class TerritoryChestSlotView extends Component {
    @property({ type: Sprite, tooltip: '奖励图标 Sprite' })
    sprite: Sprite = null!;

    @property({ type: UIOpacity, tooltip: '粒子透明度 UIOpacity' })
    opacity: UIOpacity = null!;

    @property({ type: Label, tooltip: '数量文本（仅 FlySlot 使用）' })
    amountLabel: Label | null = null;

    get hasAmountLabel(): boolean {
        return this.amountLabel !== null;
    }

    mount(parent: Node, name: string, active = false): void {
        this.node.name = name;
        this.node.setParent(parent);
        this.node.active = active;
    }

    setFrame(frame: SpriteFrame | null): void {
        if (this.sprite.spriteFrame !== frame) this.sprite.spriteFrame = frame;
    }

    renderFountain(x: number, y: number, scale: number, angleDeg: number, alphaByte: number): void {
        if (!this.node.active) this.node.active = true;
        this.node.setPosition(x, y, 0);
        this.node.setScale(scale, scale, 1);
        this.node.angle = angleDeg;
        if (this.opacity.opacity !== alphaByte) this.opacity.opacity = alphaByte;
    }

    renderFly(x: number, y: number, scale: number, alphaByte: number, amountText: string): void {
        if (!this.node.active) this.node.active = true;
        this.node.setPosition(x, y, 0);
        this.node.setScale(scale, scale, 1);
        if (this.opacity.opacity !== alphaByte) this.opacity.opacity = alphaByte;
        if (this.amountLabel && this.amountLabel.string !== amountText) {
            this.amountLabel.string = amountText;
        }
    }

    hide(): void {
        if (this.node && this.node.isValid !== false && this.node.active) this.node.active = false;
    }
}
