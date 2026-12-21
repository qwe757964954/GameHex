import { _decorator, Button, Component, Event, Label, Node } from 'cc';

const { ccclass, property } = _decorator;

export class RoleGemFilterPickEvent extends Event {
    static readonly TYPE = 'role-gem-filter-pick';

    constructor(readonly id: number, readonly name: string) {
        super(RoleGemFilterPickEvent.TYPE, true);
    }
}

@ccclass('RoleGemFilterOption')
export class RoleGemFilterOption extends Component {
    @property({ type: Label })
    label: Label = null!;

    @property({ type: Node })
    selectedBg: Node = null!;

    private filterId = 0;
    private filterName = '';

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(id: number, name: string, selected: boolean): void {
        this.filterId = id;
        this.filterName = name;
        this.label.string = name;
        this.selectedBg.active = selected;
    }

    private onClick(): void {
        this.node.dispatchEvent(new RoleGemFilterPickEvent(this.filterId, this.filterName));
    }
}