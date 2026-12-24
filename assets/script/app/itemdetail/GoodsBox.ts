import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('GoodsBox')
export class GoodsBox extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框 —— **子节点 `Frame` 上**的 cc.Sprite（7 档：统一复用 `frame/common_img_pzk_0N`）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：道具图标 —— **子节点 `Icon` 上**的 cc.Sprite（没有映射图时会被整块隐藏）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Num：数量 —— **子节点 `Num` 上**的 cc.Label（锚点 (1,0.5) + overflow=NONE；`0` 时不显示）' })
    num: Label = null!;

    onClick: (() => void) | null = null;

    private defaultFrame: SpriteFrame | null = null;

    protected onLoad(): void {
        this.defaultFrame = this.frame.spriteFrame ?? null;
        this.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    private emitClick(): void {
        this.onClick?.();
    }

    render(
        qualityFrame: SpriteFrame | null,
        iconFrame: SpriteFrame | null,
        numberText: string = '',
        showNumber: boolean = false,
    ): void {
        this.frame.spriteFrame = qualityFrame ?? this.defaultFrame;
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = iconFrame != null;
        this.num.string = numberText;
        this.num.node.active = showNumber && numberText.length > 0;
    }

    hide(): void {
        this.node.active = false;
    }
}
