import { _decorator, Component, Sprite, SpriteFrame, UIOpacity } from 'cc';

const { ccclass, property } = _decorator;

const DIM_OPACITY = 150;

@ccclass('FirstRechargeSlot')
export class FirstRechargeSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框（本节点 cc.Sprite）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标（无图时隐藏）' })
    icon: Sprite = null!;

    @property({ type: UIOpacity, tooltip: 'Dim：压暗用（可选）' })
    dim: UIOpacity | null = null;

    private defaultFrame: SpriteFrame | null = null;
    private defaultFrameCaptured = false;

    render(iconFrame: SpriteFrame | null, qualityFrame: SpriteFrame | null): void {
        if (!this.defaultFrameCaptured) {
            this.defaultFrameCaptured = true;
            this.defaultFrame = this.frame.spriteFrame;
        }
        this.frame.spriteFrame = qualityFrame ?? this.defaultFrame;
        if (iconFrame) {
            this.icon.spriteFrame = iconFrame;
            this.icon.node.active = true;
        } else {
            this.icon.node.active = false;
        }
    }

    hide(): void {
        this.node.active = false;
    }

    setDimmed(dimmed: boolean): void {
        if (this.dim) this.dim.opacity = dimmed ? DIM_OPACITY : 255;
    }
}
