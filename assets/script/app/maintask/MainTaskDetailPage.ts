import { _decorator, Button, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { reportGuideComplete } from '../guide/application/GuideEvents';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { requestMainJump } from '../main/MainJump';
import { RewardItemView } from '../common/RewardItemView';
import { mainTaskRepository, type IMainTaskRepository, type IMainTaskSnapshot } from './MainTaskRepository';

const { ccclass, property } = _decorator;

@ccclass('MainTaskDetailPage')
export class MainTaskDetailPage extends PopupBase {
    static prefabPath = 'ui/MainTask/MainTaskDetail';

    @property({ type: Node, tooltip: 'CloseBtn：关闭按钮（点它收起，挂 cc.Button）' })
    closeButton: Node = null!;

    @property({ type: Label, tooltip: 'TaskTitle：任务标题 `任务名 (x/y)`' })
    taskTitle: Label = null!;

    @property({ type: Node, tooltip: 'RewardList：奖励格容器（子节点挂公共 RewardItemView，单行从左到右、整块居中）' })
    rewardList: Node = null!;

    @property({ type: Node, tooltip: 'BtnGo：「前往」按钮' })
    btnGo: Node = null!;

    private repo: IMainTaskRepository = mainTaskRepository;
    private snapshot: IMainTaskSnapshot | null = null;
    private rewardSlots: RewardItemView[] = [];
    private loadRevision = 0;

    protected onInit(): void {
        this.rewardSlots = this.rewardList.children.map(child => child.getComponent(RewardItemView));
        this.closeButton.on(Button.EventType.CLICK, this.handleClose, this);
        this.btnGo.on(Button.EventType.CLICK, this.onGoClick, this);
    }

    private readonly handleClose = (): void => {
        this.close(PopupCloseReason.CloseButton);
    };

    protected async onOpen(): Promise<void> {
        reportGuideComplete('pageOpened', 'task');
        this.snapshot = null;
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.snapshot = null;
    }

    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    private get alive(): boolean {
        return this.isPopupOpen && this.isValid && this.node.isValid;
    }

    async refresh(): Promise<void> {
        await this.reload();
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        const snapshot = await this.repo.loadFirst();
        if (!this.alive || revision !== this.loadRevision) return;
        this.snapshot = snapshot;
        this.present();
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        this.presentTitle(snapshot);
        this.presentRewards(snapshot);
    }

    private presentTitle(snapshot: IMainTaskSnapshot): void {
        this.taskTitle.string = snapshot.configured ? snapshot.detailTitle : '';
    }

    private presentRewards(snapshot: IMainTaskSnapshot): void {
        const slots = this.rewardSlots;
        const count = Math.min(snapshot.rewards.length, slots.length);

        for (let index = 0; index < slots.length; index += 1) {
            const slot = slots[index];
            if (index >= count) {
                slot.node.active = false;
                continue;
            }
            slot.node.active = true;
            const reward = snapshot.rewards[index];
            slot.render({ resId: reward.resId, amount: reward.number });
        }
    }

    private onGoClick(): void {
        const task = this.snapshot;
        if (task) requestMainJump(this, { mainTaskType: task.targetType, goto: task.goto });
    }
}
