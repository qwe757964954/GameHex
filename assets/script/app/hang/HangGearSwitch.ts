import { _decorator, Button, Component, Label, Node } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('HangGearSwitch')
export class HangGearSwitch extends Component {
    @property({ type: Label, tooltip: '`x5` 角标（FGUI `times_text`）' })
    timesText: Label = null!;

    @property({ type: Button, tooltip: '整块按钮（FGUI `extention="Button"`）' })
    button: Button = null!;

    @property({ type: Node, tooltip: '内嵌 `按钮_公共_通用` 的小箭头（FGUI `change_btn`）' })
    arrow: Node = null;

    private _onTap: (() => void) | null = null;

    bindTap(handler: (() => void) | null): void {
        this._onTap = handler;
    }

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this._handleClick, this);
    }

    private _handleClick(): void {
        if (this._onTap) this._onTap();
    }

    render(timesLabel: string): void {
        this.timesText.string = timesLabel;
    }
}
