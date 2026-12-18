import { _decorator, Component, Label, Node, UITransform } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('RechargeProgressBar')
export class RechargeProgressBar extends Component {
    @property({ type: Node, tooltip: 'Bg：底条（满宽，用来取宽度上限）' })
    bg: Node = null!;

    @property({ type: Node, tooltip: 'Bar：填充条（锚点必须 (0,0.5)）' })
    bar: Node = null!;

    @property({ type: Label, tooltip: 'Value：进度文本（有些进度条没有文本，留空即可）' })
    valueLabel: Label | null = null;

    render(value: number, max: number, text: string | null = null): void {
        const full = this.bg.getComponent(UITransform).contentSize.width;
        const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;

        const barTrans = this.bar.getComponent(UITransform);
        barTrans.setContentSize(full * ratio, barTrans.contentSize.height);
        this.bar.setPosition(-full / 2, this.bar.position.y, 0);

        if (this.valueLabel && text !== null) this.valueLabel.string = text;
    }
}
