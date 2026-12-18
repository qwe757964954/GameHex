import { _decorator, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MilitiaAttrItem')
export class MilitiaAttrItem extends Component {
    @property({ type: Label, tooltip: 'Desc：行文本' })
    desc: Label = null!;

    render(text: string): void {
        this.desc.string = text;
    }
}
