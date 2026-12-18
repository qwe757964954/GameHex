import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MonthCardGiftPrivilegeRow')
export class MonthCardGiftPrivilegeRow extends Component {
    @property({ type: Sprite, tooltip: 'Dot：行首的点' })
    dot: Sprite = null!;

    @property({ type: Label, tooltip: 'Label：特权描述' })
    label: Label = null!;

    render(dotFrame: SpriteFrame | null, text: string): void {
        if (dotFrame) this.dot.spriteFrame = dotFrame;
        this.label.string = text;
    }

    hide(): void {
        this.node.active = false;
    }
}
