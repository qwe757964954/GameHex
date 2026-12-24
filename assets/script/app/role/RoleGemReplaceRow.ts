import { _decorator, Button, Color, Component, Label, Node, Sprite } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('RoleGemReplaceRow')
export class RoleGemReplaceRow extends Component {
    @property(Button)
    button: Button = null!;

    @property(Sprite)
    private background: Sprite = null!;

    @property(Node)
    private selectionRing: Node = null!;

    @property(Sprite)
    frame: Sprite = null!;

    @property(Sprite)
    icon: Sprite = null!;

    @property(Label)
    slotLabel: Label = null!;

    @property(Label)
    keywordLabel: Label = null!;

    @property(Label)
    valueLabel: Label = null!;

    @property(Color)
    private normalBackground: Color = Color.WHITE.clone();

    @property(Color)
    private selectedBackground: Color = Color.WHITE.clone();

    @property(Color)
    private normalKeyword: Color = Color.WHITE.clone();

    @property(Color)
    private normalValue: Color = Color.WHITE.clone();

    @property(Color)
    private selectedKeyword: Color = Color.WHITE.clone();

    @property(Color)
    private selectedValue: Color = Color.WHITE.clone();

    setSelected(selected: boolean): void {
        this.background.color = selected ? this.selectedBackground : this.normalBackground;
        this.selectionRing.active = selected;
        this.slotLabel.color = selected ? this.selectedKeyword : this.normalValue;
        this.keywordLabel.color = selected ? this.selectedKeyword : this.normalKeyword;
        this.valueLabel.color = selected ? this.selectedValue : this.normalValue;
        this.slotLabel.enableOutline = !selected;
        this.keywordLabel.enableOutline = !selected;
        this.valueLabel.enableOutline = !selected;
    }
}
