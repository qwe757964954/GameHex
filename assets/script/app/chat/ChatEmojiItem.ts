import { _decorator, Button, Component, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ChatEmojiItem')
export class ChatEmojiItem extends Component {
    @property({ type: Sprite, tooltip: 'Icon：表情图（ct_emoji_<N>）' })
    icon: Sprite = null;

    onPick: (() => void) | null = null;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.emitPick, this);
    }

    render(frame: SpriteFrame | null): void {
        this.icon.spriteFrame = frame;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitPick(): void {
        this.onPick?.();
    }
}
