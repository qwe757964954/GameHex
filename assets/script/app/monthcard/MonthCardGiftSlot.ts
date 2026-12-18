import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MonthCardGiftSlot')
export class MonthCardGiftSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框（本节点上的 cc.Sprite）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：奖励图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Count：数量文案' })
    count: Label = null!;

    render(iconFrame: SpriteFrame | null, countText: string): void {
        if (iconFrame) {
            this.icon.spriteFrame = iconFrame;
            this.icon.node.active = true;
        } else {
            this.icon.node.active = false;
        }

        this.count.string = countText;
    }

    hide(): void {
        this.node.active = false;
    }
}
