import { _decorator, Button, Component, Label } from 'cc';

const { ccclass, property } = _decorator;
export const TREASURE_HEADING_TOGGLE = 'treasure-heading-toggle';

/** 藏品图鉴品质标题：标题文本、展开按钮和本地展开事件。 */
@ccclass('TreasureQualityHeading')
export class TreasureQualityHeading extends Component {
    @property(Label) label: Label = null!;
    @property(Button) button: Button = null!;

    private quality = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(quality: number, text: string, interactable: boolean): void {
        this.quality = quality;
        this.label.string = text;
        this.button.interactable = interactable;
    }

    private onClick(): void {
        this.node.emit(TREASURE_HEADING_TOGGLE, this.quality);
    }
}
