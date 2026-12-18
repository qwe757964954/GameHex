import { _decorator, Button, Component } from 'cc';
import { RedDot } from '../common/RedDot';
import { celebrationRepository, type ICelebrationSnapshot } from './CelebrationRepository';
import { OSRankPage } from './OSRankPage';

const { ccclass, property } = _decorator;

@ccclass('OSRankEntryButton')
export class OSRankEntryButton extends Component {
    @property({ type: RedDot, tooltip: 'RedDot：红点（工程通用红点；值 = GetRd()）' })
    redDot: RedDot = null!;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
        void this.refresh();
    }

    onClick(): void {
        void OSRankPage.open();
    }

    async refresh(): Promise<void> {
        const snapshot = await celebrationRepository.load();
        if (!this.isValid) return;
        this.applySnapshot(snapshot);
    }

    applySnapshot(snapshot: ICelebrationSnapshot): void {
        this.node.active = snapshot.enabled;
        this.redDot.setRedDot(snapshot.rd !== 0);
    }
}
