import { _decorator, Component, Label, ProgressBar } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('BattleTokenProgressBar')
export class BattleTokenProgressBar extends Component {
    @property({ type: ProgressBar, tooltip: '进度条本体（HORIZONTAL 模式，barSprite = BarFill）' })
    bar: ProgressBar = null!;

    @property({ type: Label, tooltip: '条上的数值文案（FGUI `显示进度文本` 控制器默认显示）' })
    valueLabel: Label = null!;

    setProgress(value: number, max: number, text: string | null = null): void {
        this.bar.progress = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
        this.valueLabel.string = text ?? `${value}`;
    }
}
