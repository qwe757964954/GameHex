import { _decorator, Button, Component, Label, UITransform } from 'cc';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { MainTaskClaimFx } from './MainTaskClaimFx';
import { MainTaskDetailPage } from './MainTaskDetailPage';
import { mainTaskRepository, subscribeMainTaskChange, type IMainTaskRepository, type IMainTaskSnapshot } from './MainTaskRepository';
import { MAIN_TASK_TEXTS } from './MainTaskTexts';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('MainTaskEntry')
export class MainTaskEntry extends Component {
    static guideUnlocked = true;

    @property({ type: Label, tooltip: 'Label: task entry title' })
    label: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（只有 FINISH 才亮）' })
    redDot: RedDot = null!;

    @property({ type: UITransform, tooltip: '根节点 UITransform：供领地视口测算底边距' })
    viewTransform: UITransform = null!;

    private repo: IMainTaskRepository = mainTaskRepository;
    private snapshot: IMainTaskSnapshot | null = null;
    private revision = 0;
    private unsubscribe: (() => void) | null = null;
    private busy = false;
    private claimFx: MainTaskClaimFx | null = null;

    protected onDestroy(): void {
        this.claimFx?.dispose();
        this.claimFx = null;
        this.unsubscribe?.();
        this.unsubscribe = null;
        GameNet.instance.removeCaller(this);
    }

    protected update(deltaTime: number): void {
        this.claimFx?.step(deltaTime);
    }

    protected onLoad(): void {
        this.bindClick();
        this.unsubscribe = subscribeMainTaskChange(this, this.onTaskCacheChanged);
        void this.refresh();
    }

    private readonly onTaskCacheChanged = (): void => {
        void this.refresh();
    };

    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    async refresh(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.loadFirst();
        if (!this.isAlive() || revision !== this.revision) return;
        this.snapshot = snapshot;
        this.applySnapshot(snapshot);
    }

    applySnapshot(snapshot: IMainTaskSnapshot): void {
        this.node.active = snapshot.visible && MainTaskEntry.guideUnlocked;
        this.label.string = snapshot.configured ? snapshot.entryLabel : '';
        this.redDot.hide();
        this.applyClaimFx(snapshot.canClaim);
    }

    private applyClaimFx(claimable: boolean): void {
        if (this.claimFx) {
            this.claimFx.setClaimable(claimable);
            return;
        }
        if (!claimable) return;
        this.claimFx = new MainTaskClaimFx(this.node);
        this.claimFx.setClaimable(true);
    }

    private isAlive(): boolean {
        return this.isValid && this.node.isValid;
    }

    private bindClick(): void {
        const button = this.node.getComponent(Button);
        button.node.on(Button.EventType.CLICK, this.onEntryClick, this);
    }

    private onEntryClick(): void {
        void this.onClick();
    }

    private async onClick(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || !snapshot.configured) {
            await MainTaskDetailPage.open({});
            return;
        }
        if (snapshot.canClaim) {
            await this.claim();
            return;
        }
        await MainTaskDetailPage.open({});
    }

    private async claim(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || this.busy) return;
        this.busy = true;
        try {
            const result = await this.repo.claim(snapshot.resId, this);
            if (!this.isAlive()) return;
            if (result === NetRequestStatus.Ok) {
                Toast.show(MAIN_TASK_TEXTS.claimed);
                await this.refresh();
                return;
            }
            Toast.show(result === NetRequestStatus.Offline ? MAIN_TASK_TEXTS.offlineWarn : MAIN_TASK_TEXTS.claimFailed);
        } finally {
            this.busy = false;
        }
    }
}
