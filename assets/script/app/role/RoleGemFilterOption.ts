import { _decorator, Button, Color, Component, Event, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

export class RoleGemFilterPickEvent extends Event {
    static readonly TYPE = 'role-gem-filter-pick';

    constructor(readonly id: number, readonly name: string) {
        super(RoleGemFilterPickEvent.TYPE, true);
    }
}

@ccclass('RoleGemFilterOption')
export class RoleGemFilterOption extends Component {
    private static readonly NormalTextColor = new Color(255, 255, 255, 255);
    private static readonly SelectedTextColor = new Color(75, 27, 8, 255);

    @property({ type: Label })
    label: Label = null!;

    @property({ type: Sprite })
    bg: Sprite = null!;

    @property({ type: SpriteFrame })
    normalFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame })
    selectedFrame: SpriteFrame = null!;

    private filterId = 0;
    private filterName = '';

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(id: number, name: string, selected: boolean): void {
        this.filterId = id;
        this.filterName = name;
        this.label.string = name;
        this.bg.spriteFrame = selected ? this.selectedFrame : this.normalFrame;
        this.label.color = selected ? RoleGemFilterOption.SelectedTextColor : RoleGemFilterOption.NormalTextColor;
    }

    private onClick(): void {
        this.node.dispatchEvent(new RoleGemFilterPickEvent(this.filterId, this.filterName));
    }
}