import { _decorator, Component, Label } from 'cc';
import type { ILeagueLogView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueLogRow')
export class LeagueLogRow extends Component {
    @property({ type: Label, tooltip: 'lab_ctx：整句动态文案' })
    ctxLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_time：MM/DD HH:mm:ss' })
    timeLabel: Label = null;

    render(view: ILeagueLogView | null): void {
        if (!view) {
            this.hide();
            return;
        }
        this.ctxLabel.string = view.ctx;
        this.timeLabel.string = view.timeText;
    }

    hide(): void {
        this.node.active = false;
    }
}
