import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ActivityRewardSlot')
export class ActivityRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框底图（本节点上的 cc.Sprite）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标（没有映射图时会被隐藏）' })
    icon: Sprite = null;

    @property({ type: Label, tooltip: 'Num：数量 —— **子节点 `Num` 上**的 cc.Label（锚点 (1,0.5) + overflow=NONE；空串时不显示）' })
    num: Label = null!;

    private defaultFrame: SpriteFrame | null = null;

    protected onLoad(): void {
        this.defaultFrame = this.frame.spriteFrame ?? null;
    }

    render(qualityFrame: SpriteFrame | null, iconFrame: SpriteFrame | null, numberText: string = ''): void {
        this.frame.spriteFrame = qualityFrame ?? this.defaultFrame;
        if (iconFrame) {
            this.icon.spriteFrame = iconFrame;
            this.icon.node.active = true;
        } else {
            this.icon.node.active = false;
        }
        this.num.string = numberText;
        this.num.node.active = numberText.length > 0;
    }

    hide(): void {
        this.node.active = false;
    }
}
