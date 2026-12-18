import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { OS_SPRITE_SIMPLE } from './CelebrationArt';

const { ccclass, property } = _decorator;

export function osNumberTextOf(number: number): string {
    if (!Number.isFinite(number) || Math.floor(number) === 0) return '';
    return String(Math.floor(number));
}

@ccclass('OSRewardSlot')
export class OSRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框（image/frame/common_img_pzk_0N），必须排在 Icon 之前。' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具 / 货币图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Num：数量（0 时为空串，老端 GetNumberStr）' })
    num: Label = null!;

    render(iconFrame: SpriteFrame | null, qualityFrame: SpriteFrame | null, number: number): void {
        this.frame.spriteFrame = qualityFrame;
        this.frame.type = OS_SPRITE_SIMPLE;
        this.frame.node.active = !!qualityFrame;

        this.icon.spriteFrame = iconFrame;
        this.icon.type = OS_SPRITE_SIMPLE;
        this.icon.node.active = !!iconFrame;

        this.num.string = osNumberTextOf(number);
        this.node.active = true;
    }

    hide(): void {
        this.node.active = false;
    }
}
