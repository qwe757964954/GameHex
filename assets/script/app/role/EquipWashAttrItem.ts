import { _decorator, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('EquipWashAttrItem')
export class EquipWashAttrItem extends Component {
    @property({ type: Label, tooltip: '词条文字（行内 Label，不是装饰圆点 Dot）' })
    label: Label = null!;

    setEffect(text: string): void {
        this.label.string = text;
        this.node.active = text !== '';
    }
}
