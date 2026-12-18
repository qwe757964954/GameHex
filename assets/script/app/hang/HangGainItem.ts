import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { HJ_SPRITE_SIMPLE } from './HangArt';

const { ccclass, property } = _decorator;

@ccclass('HangGainItem')
export class HangGainItem extends Component {
    @property({ type: Sprite, tooltip: '货币图标（`icons/resource/*`，`roleProperty.icon`）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '`16/小时` 形态的每小时产出' })
    text: Label = null!;

    render(iconFrame: SpriteFrame | null, perHour: string): void {
        this.node.active = iconFrame !== null;
        if (!iconFrame) return;
        this.icon.spriteFrame = iconFrame;
        this.icon.type = HJ_SPRITE_SIMPLE;
        this.text.string = perHour;
    }

    hide(): void {
        this.node.active = false;
    }
}
