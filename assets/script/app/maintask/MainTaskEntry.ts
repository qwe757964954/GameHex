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

    @property({ type: UITransform, tooltip: '根节点 UITransform：供领地视口测算底边距' })
    viewTransform: UITransform = null!;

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
    /** 「可领取」时的边缘呼吸光 + 白色刷光；第一次可领取才建，之后只切开关。 */
    private claimFx: MainTaskClaimFx | null = null;

    protected onDestroy(): void {
        this.claimFx?.dispose();
        this.claimFx = null;
        this.unsubscribe?.();
        this.unsubscribe = null;
        GameNet.instance.removeCaller(this);
    }

    protected update(deltaTime: number): void {
        // 只在可领取时真有节点；不可领取时这里是一次 null 判断。
        this.claimFx?.step(deltaTime);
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
        // 两行：任务名（`taskMain.name`，`{count}` 已替换）+ 进度 `(x/y)` —— 列表上的名称字段直接可见，
        // 不再用「任务」这种固定短标题（详情弹窗仍给完整标题）。
        this.label.string = snapshot.configured ? snapshot.entryLabel : '';
        // 入口右上角那颗「感叹号」红点已隐藏（2026-12-09 需求：任务完成时只留边缘呼吸光 + 白色刷光）。
        // 仍然**每趟无条件写**：入口会被引导门控、切页反复翻成 `active=false`，只在翻转时写会留残影。
        // 恢复红点就把这一行换回「按 `showRedDot` 驱动」的写法 —— `redDot` 引用与 prefab 绑定都还在，
        // `showRedDot` 的判据（`redDotVisibleOf`）也没动。
        this.redDot.hide();
        // 「已完成待领取」才播边缘呼吸光 + 刷光 —— 红点藏起来之后，这是可领取唯一的提示。
        this.applyClaimFx(snapshot.canClaim);
    }

    /**
     * 可领取特效的开关：第一次 `true` 才建两层，之后只切开关（入口每秒被 `CmdTask` 刷新，
     * 每刷新一次就重建一遍节点会看到光带一直在起点闪）。
     */
    private applyClaimFx(claimable: boolean): void {
        if (this.claimFx) {
            this.claimFx.setClaimable(claimable);
            return;
        }
        if (!claimable) return;
        this.claimFx = new MainTaskClaimFx(this.node);
        this.claimFx.setClaimable(true);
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
