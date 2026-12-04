import { _decorator, Button, Component, Label } from 'cc';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { MainTaskDetailPage } from './MainTaskDetailPage';
import { mainTaskRepository, subscribeMainTaskChange } from './MainTaskRepository';
import type { IMainTaskRepository, IMainTaskSnapshot } from './MainTaskRepository';
import { MAIN_TASK_TEXTS } from './MainTaskTexts';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/**
 * 主界面左侧任务入口（BottomHud 下）：可领直接领奖，否则打开详情。
 * 根节点须初始激活（onLoad 才跑）；不写 onEnable，避免显隐赋值反复触发刷新。
 */
@ccclass('MainTaskEntry')
export class MainTaskEntry extends Component {
    /** 新手引导门控：未走到 8-1（任务那一步）前入口强制隐藏（`GuideComposition` 按进度写）；静态字段以便跨实例保持。 */
    static guideUnlocked = true;

    @property({ type: Label, tooltip: 'Label: task entry title' })
    label: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（只有 FINISH 才亮）' })
    redDot: RedDot = null!;

    /** 数据端口；测试可替换。 */
    private repo: IMainTaskRepository = mainTaskRepository;
    /** 当前快照。 */
    private snapshot: IMainTaskSnapshot | null = null;
    /** 每次 refresh 递增，用来丢弃过期的异步结果。 */
    private revision = 0;
    /** `CmdTask` 缓存订阅的退订函数（`onDestroy` 必须摘掉）。 */
    private unsubscribe: (() => void) | null = null;
    /** 领奖请求进行中（防连点）。 */
    private busy = false;

    protected onDestroy(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        GameNet.instance.removeCaller(this);
    }

    protected onLoad(): void {
        this.bindClick();
        // 入口常驻：进度由 CmdTask 推送，只读一次会停在打开页面那一刻。
        this.unsubscribe = subscribeMainTaskChange(this, this.onTaskCacheChanged);
        void this.refresh();
    }

    /** `CmdTask` 缓存变化 → 重读快照（revision 保证并发时最后一次生效）。 */
    private readonly onTaskCacheChanged = (): void => {
        void this.refresh();
    };

    /** 供测试注入替身 Repository。 */
    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    /** 读表 + 读缓存 → 铺入口；宿主重建时会再调一次。 */
    async refresh(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.loadFirst();
        if (!this.isAlive() || revision !== this.revision) return;
        this.snapshot = snapshot;
        this.applySnapshot(snapshot);
    }

    /** 铺入口：每处都无条件写 —— 节点默认 active，只在翻转时写会在首次赋值时短路，该藏藏不掉。 */
    applySnapshot(snapshot: IMainTaskSnapshot): void {
        // 引导没走到「任务」那一步之前一律藏着（见 `guideUnlocked`）。
        this.node.active = snapshot.visible && MainTaskEntry.guideUnlocked;
        // 入口固定显示短标题，任务名与进度由详情弹窗展示。
        this.label.string = snapshot.configured ? MAIN_TASK_TEXTS.entryLabel : '';
        // 红点走通用 RedDot，布尔交给组件归一化。
        this.redDot.setRedDot(snapshot.showRedDot);
    }

    /** 节点还活着吗；先判 `this.isValid` 再摸 `node`（销毁后 `_node` 为 null）。 */
    private isAlive(): boolean {
        return this.isValid && this.node.isValid;
    }

    /** 根节点挂 cc.Button，绑 CLICK；TOUCH_END 会绕过 interactable，不做兜底。 */
    private bindClick(): void {
        const button = this.node.getComponent(Button);
        button.node.on(Button.EventType.CLICK, this.onEntryClick, this);
    }

    private onEntryClick(): void {
        void this.onClick();
    }

    /** 可领 ⇒ 直接领奖；否则 ⇒ 打开详情。 */
    private async onClick(): Promise<void> {
        const snapshot = this.snapshot;
        // 快照没到 / 没配任务也开面板：8-1 的完成条件是点开面板，入口由引导强制立起，
        // 直接 return 会变成死按钮；非引导期没配任务时入口本来就是隐藏的。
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
            // offline 与 failed 分开提示：前者一个包都没发，说「领取失败」会以为服务端拒了。
            Toast.show(result === NetRequestStatus.Offline ? MAIN_TASK_TEXTS.offlineWarn : MAIN_TASK_TEXTS.claimFailed);
        } finally {
            this.busy = false;
        }
    }
}
