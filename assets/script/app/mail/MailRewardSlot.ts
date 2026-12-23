import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MailRewardSlot')
export class MailRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：道具格底图' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Amount：道具数量' })
    amountLabel: Label = null!;

    render(iconFrame: SpriteFrame | null, amount: number): void {
        this.node.active = true;
        if (iconFrame) {
            this.icon.spriteFrame = iconFrame;
            this.icon.node.active = true;
        } else {
            this.icon.node.active = false;
        }
        const count = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
        this.amountLabel.string = count > 0 ? String(count) : '';
        this.amountLabel.node.active = count > 0;
    }
}