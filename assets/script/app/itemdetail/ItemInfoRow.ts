import { _decorator, Component, Label, Node } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ItemInfoRow')
export class ItemInfoRow extends Component {
    @property({ type: Label, tooltip: 'Label：途径文案（`viewtype.value`，如「兵种招募」）' })
    label: Label = null!;

    @property({ type: Node, tooltip: 'Arrow：右侧箭头（占位行隐藏）' })
    arrow: Node = null!;

    render(text: string, showArrow: boolean): void {
        this.label.string = text;
        this.arrow.active = showArrow;
    }

    hide(): void {
        this.node.active = false;
    }
}
