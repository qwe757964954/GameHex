import { _decorator, Component, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('SevenDayRewardSlot')
export class SevenDayRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框底图（本节点上的 cc.Sprite）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标（没有映射图时会被隐藏）' })
    icon: Sprite = null!;

    private defaultFrame: SpriteFrame | null = null;
    private defaultFrameCaptured = false;

    render(qualityFrame: SpriteFrame | null, iconFrame: SpriteFrame | null): void {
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
}
