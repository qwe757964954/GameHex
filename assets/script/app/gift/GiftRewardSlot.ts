import { _decorator, Component, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

export interface IGiftSlotFrame {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

@ccclass('GiftRewardSlot')
export class GiftRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框底图（本节点上的 cc.Sprite）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标（没有映射图时会被隐藏）' })
    icon: Sprite = null!;

    private defaultQualityFrame: SpriteFrame | null = null;

    private defaultCaptured = false;

    render(qualityFrame: SpriteFrame | null, iconFrame: SpriteFrame | null): void {
        if (!this.defaultCaptured) {
            this.defaultCaptured = true;
            this.defaultQualityFrame = this.frame.spriteFrame;
        }
        this.frame.spriteFrame = qualityFrame ?? this.defaultQualityFrame;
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
}
