import { _decorator, Button, Color, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('FriendTabButton')
export class FriendTabButton extends Component {
    @property({ type: Sprite, tooltip: 'Bg：页签底图（选中 / 未选 两态切换）' })
    background: Sprite = null;

    @property({ type: Label, tooltip: 'Label：页签文案（好友列表 / 添加好友 / 黑名单）' })
    label: Label = null;

    @property({ type: Button, tooltip: 'Button：本节点上的 cc.Button' })
    button: Button = null;

    private index = 0;

    private clickHandler: ((index: number) => void) | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    bind(index: number, clickHandler: (index: number) => void): void {
        this.index = index;
        this.clickHandler = clickHandler;
    }

    render(text: string, selected: boolean, frameOff: SpriteFrame | null, frameOn: SpriteFrame | null): void {
        this.label.string = text;
        this.label.fontSize = 26;
        this.label.isBold = true;
        this.label.color = selected
            ? new Color(255, 248, 234, 255)
            : new Color(74, 55, 38, 255);
        this.label.enableOutline = selected;
        this.label.outlineColor = new Color(122, 74, 5, 255);
        this.label.outlineWidth = 2;
        this.button.interactable = !selected;

        if (selected) {
            if (frameOn) this.background.spriteFrame = frameOn;
        } else {
            this.background.spriteFrame = frameOff;
        }
    }

    private emitClick(): void {
        this.clickHandler?.(this.index);
    }
}
