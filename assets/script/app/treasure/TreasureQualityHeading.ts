import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;
export const TREASURE_HEADING_TOGGLE = 'treasure-heading-toggle';

/** 藏品图鉴品质标题：按品质切换底条、标题文本、展开按钮和本地展开事件。 */
@ccclass('TreasureQualityHeading')
export class TreasureQualityHeading extends Component {
    @property(Sprite) background: Sprite = null!;
    @property(SpriteFrame) redHeading: SpriteFrame = null!;
    @property(SpriteFrame) goldHeading: SpriteFrame = null!;
    @property(Label) label: Label = null!;
    @property(Button) button: Button = null!;

    private quality = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(quality: number, text: string, interactable: boolean): void {
        this.quality = quality;
        this.background.spriteFrame = quality >= 6 ? this.redHeading : this.goldHeading;
        this.label.string = text;
        this.button.interactable = interactable;
    }

    private onClick(): void {
        this.node.emit(TREASURE_HEADING_TOGGLE, this.quality);
    }
}
