import { _decorator, Button, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { reportGuideComplete } from '../guide/application/GuideEvents';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { Toast } from '../common/Toast';
import { RewardItemView } from '../common/RewardItemView';
import { mainTaskRepository } from './MainTaskRepository';
import type { IMainTaskRepository, IMainTaskSnapshot } from './MainTaskRepository';
import { MAIN_TASK_TEXTS } from './MainTaskTexts';

const { ccclass, property } = _decorator;

/**
 * 主线任务详情弹窗：onOpen 自己读快照（入口的快照可能已过期）。
 * 不发请求；跳转链路未接，前往只提示不关窗。奖励槽由 RewardList 的 cc.Layout 排布。
 */
@ccclass('MainTaskDetailPage')
export class MainTaskDetailPage extends PopupBase {
    /** 弹窗 prefab 路径；大小写须与磁盘一致（热更 zip 内路径大小写敏感）。 */
    static prefabPath = 'ui/MainTask/MainTaskDetail';

    @property({ type: Node, tooltip: 'CloseBtn：关闭按钮（点它收起，挂 cc.Button）' })
    closeButton: Node = null!;

    @property({ type: Label, tooltip: 'TaskTitle：任务标题 `任务名 (x/y)`' })
    taskTitle: Label = null!;

    @property({ type: Node, tooltip: 'RewardList：奖励格容器（子节点挂公共 RewardItemView，单行从左到右、整块居中）' })
    rewardList: Node = null!;

    @property({ type: Node, tooltip: 'BtnGo：「前往」按钮' })
    btnGo: Node = null!;

    /** 数据端口；测试可替换。 */
    private repo: IMainTaskRepository = mainTaskRepository;
    /** 当前快照。 */
    private snapshot: IMainTaskSnapshot | null = null;
    private rewardSlots: RewardItemView[] = [];
    /** 每次取数递增，用来丢弃过期的异步结果。 */
    private loadRevision = 0;

    protected onInit(): void {
        this.rewardSlots = this.rewardList.children.map(child => child.getComponent(RewardItemView));
        this.closeButton.on(Button.EventType.CLICK, this.handleClose, this);
        this.btnGo.on(Button.EventType.CLICK, this.handleGo, this);
    }

    private readonly handleClose = (): void => {
        this.close(PopupCloseReason.CloseButton);
    };

    private readonly handleGo = (): void => {
        this.onGoClick();
    };

    protected async onOpen(): Promise<void> {
        // 引导 8-1「点开主线任务」：面板一开即算完成，步表里写 pageOpened:task。
        reportGuideComplete('pageOpened', 'task');
        this.snapshot = null;
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        // 关闭由 alive 覆盖，这里不递增 revision。
        this.snapshot = null;
    }

    /** 供测试注入替身 Repository。 */
    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    /** 弹窗还活着吗：关闭 / 淡出 / 销毁时机不同，三个标志都要判；先判 isValid 再摸 node（销毁后 `_node` 为 null）。 */
    private get alive(): boolean {
        return this.isPopupOpen && this.isValid && this.node.isValid;
    }

    /** 重跑一遍「取数 → 铺界面」。 */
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
        // 无条件写：同一实例会被不同任务复用，条件式赋值会留下上一条的标题。
        this.taskTitle.string = snapshot.configured ? snapshot.detailTitle : '';
    }

    /** 奖励格：预置 8 槽，按奖励数量切显隐；几何由 RewardList 的 cc.Layout 负责，超过 4 个会溢出底板。 */
    private presentRewards(snapshot: IMainTaskSnapshot): void {
        const slots = this.rewardSlots;
        const count = Math.min(snapshot.rewards.length, slots.length);

        for (let index = 0; index < slots.length; index += 1) {
            const slot = slots[index];
            if (index >= count) {
                // 多余槽位一律藏掉。
                slot.node.active = false;
                continue;
            }
            slot.node.active = true;
            const reward = snapshot.rewards[index];
            slot.render({ resId: reward.resId, amount: reward.number });
        }
    }

    /** 「前往」：本工程未接跳转链路（同礼包 / 征收），只提示、不关窗 —— 照抄旧版 unload 会变成点了没反应。 */
    private onGoClick(): void {
        Toast.show(MAIN_TASK_TEXTS.jumpNotWired);
    }
}
