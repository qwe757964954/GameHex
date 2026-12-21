import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { reportGuideComplete } from '../guide/application/GuideEvents';
import { ChestActionRoute, ChestSlotAction, chestActionRoute, type IChestDetailData, type IChestSlotData } from './ChestTypes';
import type { MainPage } from './MainPage';
import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { NewTreasureRepository } from './NewTreasureRepository';

export const newTreasureRepository = new NewTreasureRepository((goods) => {
    EventMgr.instance.emit(CHEST_EVENTS.REWARDS, { goods });
});

const CHEST_TIPS = {
    unavailable: '宝箱数据暂不可用',
    loadFailed: '宝箱数据加载失败',
    offline: '网络未连接',
    failed: '操作失败，请稍后重试',
    missing: '开箱协议消息号未配置',
    blocked: '已经在解锁其他宝箱',
} as const;

type ChestView = Pick<MainPage, 'renderTreasureDisplay' | 'openChestDetail' | 'closeChestDetail'
    | 'showChestTip' | 'startChestBattle'>;

export class MainChestController extends ControllerBase {
    private suspended = false;
    private revision = 0;
    private detail: IChestDetailData | null = null;

    constructor(context: IControllerContext, private readonly view: ChestView,
        private readonly repository = newTreasureRepository) {
        super(context, 'main-chest');
    }

    start(): void {
        this.listen(CHEST_EVENTS.SLOT_ACTION, this.onChestAction);
        this.listen(CHEST_EVENTS.OPEN, this.onOpen);
        this.listen(CHEST_EVENTS.FAST_OPEN, this.onFastOpen);
        this.listen(CHEST_EVENTS.CLOSE, this.onClose);
        this.listen(CHEST_EVENTS.REFRESH, this.refresh);
        this.own(() => this.repository.detach(this.render));
        void this.load();
    }

    suspend(): void {
        this.suspended = true;
        this.revision++;
        this.detail = null;
    }

    resume(): void {
        this.suspended = false;
        this.refresh();
    }

    private async load(): Promise<void> {
        const revision = this.revision;
        const result = await this.repository.loadCached(this, this.render);
        if (this.isDisposed || this.revision !== revision) return;
        if (result === 'offline') this.view.showChestTip(CHEST_TIPS.unavailable);
        else if (result === 'failed') this.view.showChestTip(CHEST_TIPS.loadFailed);
    }

    private readonly render = (slots: readonly IChestSlotData[]): void => {
        if (!this.suspended) this.view.renderTreasureDisplay(slots, this.detail?.index ?? 0);
    };

    private refresh(): void {
        if (!this.suspended) this.render(this.repository.slots);
    }

    private async onChestAction(slot: number): Promise<void> {
        if (this.suspended) return;
        const item = this.repository.slots[slot];
        if (!item) return;
        switch (chestActionRoute(item.action, item.canActivate)) {
            case ChestActionRoute.Battle:
                this.view.startChestBattle();
                return;
            case ChestActionRoute.Blocked:
                this.view.showChestTip(CHEST_TIPS.blocked);
                return;
            case ChestActionRoute.OpenDirect:
                await this.submit('open', item.index, null);
                return;
            case ChestActionRoute.Detail:
                const detail = this.repository.detailOf(item.index);
                if (!detail) return;
                if (this.detail) this.view.closeChestDetail();
                this.detail = detail;
                if (item.action === ChestSlotAction.Activate) reportGuideComplete('chestUnlockTapped');
                if (this.detail !== detail || this.isDisposed) return;
                const opened = await this.view.openChestDetail(detail);
                if (this.isDisposed || this.detail !== detail) return;
                if (opened) this.refresh();
                else this.detail = null;
        }
    }

    private onClose(): void {
        this.detail = null;
    }

    private onFastOpen(): void {
        const detail = this.detail;
        if (detail) void this.submit('fastOpen', detail.index, detail);
    }

    private onOpen(): void {
        const detail = this.detail;
        if (!detail) return;
        const slot = this.repository.slots[detail.index - 1];
        if (!slot) return;
        if (slot.canActivate) void this.submit('activate', detail.index, detail);
        else if (slot.action === ChestSlotAction.Open) void this.submit('open', detail.index, detail);
        else if (slot.action === ChestSlotAction.Activate) this.view.showChestTip(CHEST_TIPS.blocked);
    }

    private async submit(kind: 'activate' | 'open' | 'fastOpen', index: number, detail: IChestDetailData | null): Promise<void> {
        const revision = this.revision;
        const result = await this.repository[kind](index);
        if (this.isDisposed || revision !== this.revision || (detail && this.detail !== detail)) return;
        switch (result) {
            case 'ok':
                if (detail && kind !== 'activate') this.view.closeChestDetail();
                else this.refresh();
                break;
            case 'activation-blocked':
                this.view.showChestTip(CHEST_TIPS.blocked);
                this.refresh();
                break;
            case 'offline': this.view.showChestTip(CHEST_TIPS.offline); break;
            case 'failed': this.view.showChestTip(CHEST_TIPS.failed); break;
            case 'protocol-missing': this.view.showChestTip(CHEST_TIPS.missing); break;
            case 'busy': break;
        }
    }
}
