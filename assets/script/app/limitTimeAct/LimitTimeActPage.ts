import { _decorator, Button, game, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase, type PopupOpenContext } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { requestMainJump } from '../main/MainJump';
import {
    LimitTimeRefreshResult,
    limitTimeActRepository,
    type ILimitTimeActRepository,
    type LimitTimeRequestResult,
} from './LimitTimeActRepository';
import {
    goodsPhaseOf,
    goodsRemainOf,
    sortGoodsForDisplay,
    sortTasksForDisplay,
    taskPhaseOf,
    taskProgressText,
    LimitTimeGoodsPhase,
    LimitTimeTaskPhase,
} from './LimitTimeActTable';
import {
    type ILimitTimeActMeta,
    type ILimitTimeActSnapshot,
    type ILimitTimeGoodsRow,
    type ILimitTimeReward,
    type ILimitTimeTaskRow,
    LimitTimeTab,
} from './LimitTimeActTypes';
import { LIMIT_TIME_TEXTS } from './LimitTimeActTexts';
import { LimitTimeActItem, type IRewardSlotView } from './LimitTimeActItem';
import { NetRequestStatus } from '../net/RequestGuard';
import { loadRewardFramesOf } from '../common/RewardFrameLoader';
import { loadRewardGoodsTables, rewardEntryOf, type IRewardGoodsTables } from '../common/RewardEntries';
import type { IControllerResources } from '../../framework/controller/ControllerBase';

const { ccclass, property } = _decorator;
const TAB_LABEL_COLOR_ON = COMMON_THEME_COLORS.tabLabelOn;
const TAB_LABEL_COLOR_OFF = COMMON_THEME_COLORS.tabLabelOff;

const TAB_NODES: ReadonlyArray<readonly [string, LimitTimeTab]> = [
    ['TabTask', LimitTimeTab.Task],
    ['TabDayGift', LimitTimeTab.DayGift],
    ['TabLimitBuy', LimitTimeTab.LimitBuy],
];

const EMPTY_REWARD_VIEW: IRewardSlotView = { frame: null, icon: null };

function tabLabelOf(tab: LimitTimeTab): string {
    if (tab === LimitTimeTab.DayGift) return LIMIT_TIME_TEXTS.tabDayGift;
    if (tab === LimitTimeTab.LimitBuy) return LIMIT_TIME_TEXTS.tabLimitBuy;
    return LIMIT_TIME_TEXTS.tabTask;
}

@ccclass('LimitTimeActPage')
export class LimitTimeActPage extends PopupBase {
    static prefabPath = 'ui/LimitTimeAct/LimitTimeAct';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Label, tooltip: 'TimeLabel：倒计时' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: 'DescLabel：页签描述' })
    descLabel: Label = null!;

    @property({ type: VirtualScrollView, tooltip: 'List：三页签共用的虚拟列表' })
    list: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'HintLabel：提示行（未开 / 离线 / 失败）' })
    hintLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '页签选中底板（主页同款 city/nav_sel）' })
    selectedTabFrame: SpriteFrame = null!;

    private repo: ILimitTimeActRepository = limitTimeActRepository;

    private snapshot: ILimitTimeActSnapshot | null = null;
    private activeTab: LimitTimeTab = LimitTimeTab.Task;
    private busy = false;

    private rows: readonly (ILimitTimeTaskRow | ILimitTimeGoodsRow)[] = [];
    private rewardViews = new Map<number, IRewardSlotView>();
    private rewardTablesPromise: Promise<IRewardGoodsTables> | null = null;
    private presentRevision = 0;
    private countdownMetaId = '';
    private countdownEndTime = 0;
    private countdownDeadlineFrameMs = 0;
    private countdownEnded = false;

    protected onInit(): void {
        for (const [name, tab] of TAB_NODES) {
            const node = this.node.getChildByName(name);
            if (!node) continue;
            const button = node.getComponent(Button);
            if (button) button.node.on(Button.EventType.CLICK, this.onTabButtonClick, this);
            const label = node.getComponentInChildren(Label);
            if (label) label.string = tabLabelOf(tab);
        }
        this.header.bindClose(this.onHeaderClose);
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        this.activeTab = LimitTimeTab.Task;
        this.presentRevision += 1;
        this.snapshot = null;
        this.rows = [];
        this.rewardViews = new Map();
        this.rewardTablesPromise = null;
        this.resetCountdown();
        this.timeLabel.string = '';
        this.descLabel.string = '';
        this.setHint('');
        this.header.setTitle(LIMIT_TIME_TEXTS.title);
        this.renderTabSelection();
        this.list.refreshList(0);
        this.unschedule(this.updateTime);
        await this.refreshAndPresent();
    }

    protected onClose(): void {
        this.unschedule(this.updateTime);
        this.busy = false;
        this.presentRevision += 1;
        this.snapshot = null;
        this.rows = [];
        this.rewardViews = new Map();
        this.rewardTablesPromise = null;
        this.resetCountdown();
    }

    setRepository(repository: ILimitTimeActRepository): void {
        this.repo = repository;
    }

    private readonly onHeaderClose = (): void => {
        this.closeByButton();
    };

    private async refreshAndPresent(): Promise<void> {
        const context = this.popupOpenContext;
        if (!context) return;
        this.busy = true;
        try {
            let result: LimitTimeRefreshResult;
            try {
                result = await this.repo.refresh(this);
            } catch (error) {
                console.warn('[LimitTimeAct] 刷新失败', error);
                result = LimitTimeRefreshResult.Failed;
            }
            if (!this.aliveCheck(context)) return;
            if (result === LimitTimeRefreshResult.NotOpen) {
                this.setHint(LIMIT_TIME_TEXTS.notOpen);
                return;
            }
            if (result === LimitTimeRefreshResult.Offline) {
                this.setHint(LIMIT_TIME_TEXTS.offline);
                return;
            }
            if (result === LimitTimeRefreshResult.Failed) {
                this.setHint(LIMIT_TIME_TEXTS.failed);
                return;
            }
            const snapshot = this.repo.load();
            if (!this.aliveCheck(context)) return;
            if (!snapshot) {
                this.setHint(LIMIT_TIME_TEXTS.notOpen);
                return;
            }
            this.applySnapshot(snapshot);
            await this.presentTabSafely();
        } finally {
            if (this.popupOpenContext === context) this.busy = false;
        }
    }

    private async reloadAndPresent(): Promise<void> {
        const context = this.popupOpenContext;
        if (!context) return;
        const snapshot = this.repo.load();
        if (!this.aliveCheck(context)) return;
        if (!snapshot) {
            this.clearPresented();
            this.setHint(LIMIT_TIME_TEXTS.notOpen);
            return;
        }
        this.applySnapshot(snapshot);
        await this.presentTabSafely();
    }

    private applySnapshot(snapshot: ILimitTimeActSnapshot): void {
        this.snapshot = snapshot;
        this.header.setTitle(snapshot.meta.title || LIMIT_TIME_TEXTS.title);
        this.unschedule(this.updateTime);
        this.countdownEnded = false;
        this.updateTime();
        if (!this.countdownEnded) this.schedule(this.updateTime, 1);
    }

    private clearPresented(): void {
        this.presentRevision += 1;
        this.snapshot = null;
        this.rows = [];
        this.rewardViews = new Map();
        this.descLabel.string = '';
        this.header.setTitle(LIMIT_TIME_TEXTS.title);
        this.resetCountdown();
        this.timeLabel.string = '';
        this.unschedule(this.updateTime);
        this.list.refreshList(0);
    }

    private async presentTabSafely(): Promise<void> {
        try {
            await this.presentTab();
        } catch (error) {
            console.warn('[LimitTimeAct] 展示页签失败', error);
        }
    }

    private async presentTab(): Promise<void> {
        const snapshot = this.snapshot;
        const context = this.popupOpenContext;
        if (!snapshot || !context) return;
        const revision = ++this.presentRevision;
        const rewards: ILimitTimeReward[] = [];
        let rows: readonly (ILimitTimeTaskRow | ILimitTimeGoodsRow)[];
        if (this.activeTab === LimitTimeTab.Task) {
            const taskRows = sortTasksForDisplay(snapshot.config.tasks, snapshot.data.tasks);
            rows = taskRows;
            for (const task of taskRows) rewards.push(...task.rewards);
        } else {
            const states = this.activeTab === LimitTimeTab.DayGift ? snapshot.data.dayGifts : snapshot.data.limitBuys;
            const configRows = this.activeTab === LimitTimeTab.DayGift ? snapshot.config.dayGifts : snapshot.config.limitBuys;
            const goodsRows = sortGoodsForDisplay(configRows, states);
            rows = goodsRows;
            for (const goods of goodsRows) rewards.push(...goods.rewards);
        }
        const ready = await this.loadRewardViews(rewards, context, revision);
        if (!ready || !this.aliveCheck(context) || revision !== this.presentRevision) return;
        this.rows = rows;
        this.descLabel.string = this.tabDescOf(this.activeTab);
        this.list.renderItemFn = this.renderItem;
        this.list.onItemClickFn = this.onItemClick;
        this.list.refreshList(this.rows.length);
    }

    private async loadRewardViews(
        rewards: readonly ILimitTimeReward[],
        context: PopupOpenContext,
        revision: number,
    ): Promise<boolean> {
        const unique = new Map<number, ILimitTimeReward>();
        for (const reward of rewards) {
            if (!this.rewardViews.has(reward.resId) && !unique.has(reward.resId)) {
                unique.set(reward.resId, reward);
            }
        }
        if (unique.size === 0) return true;
        const tables = await this.rewardTables();
        if (!this.aliveCheck(context) || revision !== this.presentRevision) return false;
        const resources = this.rewardResources();
        const loaded = new Map<number, IRewardSlotView>();
        await Promise.all(Array.from(unique.values()).map(async (reward) => {
            const entry = rewardEntryOf(reward, tables.items, tables.resources, tables.gems, tables.equips);
            const frames = await loadRewardFramesOf(entry, resources);
            loaded.set(reward.resId, { frame: frames.qualityFrame, icon: frames.iconFrame });
        }));
        if (!this.aliveCheck(context) || revision !== this.presentRevision) return false;
        for (const [resId, view] of loaded) this.rewardViews.set(resId, view);
        return true;
    }

    private rewardTables(): Promise<IRewardGoodsTables> {
        if (!this.rewardTablesPromise) {
            this.rewardTablesPromise = loadRewardGoodsTables(this.configs).catch((error) => {
                console.warn('[LimitTimeAct] 奖励表读取失败', error);
                const empty: IRewardGoodsTables = {
                    items: new Map(),
                    resources: new Map(),
                    gems: { gems: new Map(), qualities: new Map() },
                };
                return empty;
            });
        }
        return this.rewardTablesPromise;
    }

    private rewardResources(): IControllerResources {
        return {
            assets: this.assets,
            configs: this.configs,
            sessionAssets: this.sessionAssets,
            scope: this.resourceScope,
        };
    }

    private rewardViewsOf(rewards: readonly ILimitTimeReward[]): IRewardSlotView[] {
        return rewards.map((reward) => this.rewardViews.get(reward.resId) ?? EMPTY_REWARD_VIEW);
    }

    private readonly renderItem = (node: Node, index: number): void => {
        const row = this.rows[index];
        const item = node.getComponent(LimitTimeActItem);
        const snapshot = this.snapshot;
        if (!row || !snapshot || !item) return;
        if (this.activeTab === LimitTimeTab.Task) {
            const task = row as ILimitTimeTaskRow;
            item.renderTask({
                title: taskProgressText(task, snapshot.data.tasks),
                phase: taskPhaseOf(task, snapshot.data.tasks),
                rewards: this.rewardViewsOf(task.rewards),
            });
        } else {
            const goods = row as ILimitTimeGoodsRow;
            const states = this.activeTab === LimitTimeTab.DayGift ? snapshot.data.dayGifts : snapshot.data.limitBuys;
            const remain = goodsRemainOf(goods, states);
            const soldout = goodsPhaseOf(goods, states) === LimitTimeGoodsPhase.Soldout;
            item.renderGoods({
                title: goods.title,
                priceText: String(goods.cost),
                limitText: LIMIT_TIME_TEXTS.limitSale.replace('{0}', String(remain)).replace('{1}', String(goods.count)),
                discountText: goods.discount > 0 ? LIMIT_TIME_TEXTS.discount.replace('{0}', String(goods.discount)) : '',
                soldout,
                rewards: this.rewardViewsOf(goods.rewards),
            });
        }
    };

    private readonly onItemClick = (_node: Node, index: number): void => {
        const snapshot = this.snapshot;
        const row = this.rows[index];
        if (!snapshot || !row || this.busy) return;
        if (this.activeTab === LimitTimeTab.Task) {
            void this.onTaskClick(row as ILimitTimeTaskRow, snapshot);
        } else {
            void this.onGoodsClick(row as ILimitTimeGoodsRow);
        }
    };

    private async onTaskClick(task: ILimitTimeTaskRow, snapshot: ILimitTimeActSnapshot): Promise<void> {
        const phase = taskPhaseOf(task, snapshot.data.tasks);
        if (phase === LimitTimeTaskPhase.Taken) return;
        if (phase === LimitTimeTaskPhase.Goto) {
            requestMainJump(this, { limitTimeTaskType: task.targetType });
            return;
        }
        if (phase === LimitTimeTaskPhase.Claimable) {
            await this.doClaim(() => this.repo.claimTask(task.resId, this));
        }
    }

    private async onGoodsClick(goods: ILimitTimeGoodsRow): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const states = this.activeTab === LimitTimeTab.DayGift ? snapshot.data.dayGifts : snapshot.data.limitBuys;
        if (goodsPhaseOf(goods, states) === LimitTimeGoodsPhase.Soldout) return;
        const type = this.activeTab === LimitTimeTab.DayGift ? 2 : 3;
        await this.doClaim(() => this.repo.buyGoods(type, goods.resId, this));
    }

    private async doClaim(action: () => Promise<LimitTimeRequestResult>): Promise<void> {
        const context = this.popupOpenContext;
        if (!context || this.busy) return;
        this.busy = true;
        try {
            let result: LimitTimeRequestResult;
            try {
                result = await action();
            } catch (error) {
                console.warn('[LimitTimeAct] 操作失败', error);
                result = NetRequestStatus.Failed;
            }
            if (!this.aliveCheck(context)) return;
            if (result === NetRequestStatus.Offline) {
                this.setHint(LIMIT_TIME_TEXTS.offline);
                return;
            }
            if (result === NetRequestStatus.Failed) {
                this.setHint(LIMIT_TIME_TEXTS.failed);
                return;
            }
            this.setHint('');
            await this.reloadAndPresent();
        } finally {
            if (this.popupOpenContext === context) this.busy = false;
        }
    }

    private onTabButtonClick(button?: Button): void {
        if (!button) return;
        const node = button.node;
        if (!node) return;
        const entry = TAB_NODES.find(([name]) => name === node.name);
        if (entry) this.onClickTab(entry[1]);
    }

    private onClickTab(tab: LimitTimeTab): void {
        if (this.activeTab === tab || this.busy) return;
        this.activeTab = tab;
        this.renderTabSelection();
        void this.switchTabAndPresent();
    }

    private async switchTabAndPresent(): Promise<void> {
        const context = this.popupOpenContext;
        if (!context) return;
        this.busy = true;
        try {
            await this.presentTabSafely();
        } finally {
            if (this.popupOpenContext === context) this.busy = false;
        }
    }

    private renderTabSelection(): void {
        for (const [name, tab] of TAB_NODES) {
            const node = this.node.getChildByName(name);
            if (!node) continue;
            const selected = tab === this.activeTab;
            const background = node.getComponent(Sprite);
            if (background) background.spriteFrame = selected ? this.selectedTabFrame : null;
            for (const label of node.getComponentsInChildren(Label)) {
                label.color = selected ? TAB_LABEL_COLOR_ON : TAB_LABEL_COLOR_OFF;
            }
        }
    }

    private tabDescOf(tab: LimitTimeTab): string {
        if (tab === LimitTimeTab.DayGift) return LIMIT_TIME_TEXTS.tabDayGiftDesc;
        if (tab === LimitTimeTab.LimitBuy) return LIMIT_TIME_TEXTS.tabLimitBuyDesc;
        return LIMIT_TIME_TEXTS.tabTaskDesc;
    }

    private readonly updateTime = (): void => {
        const snapshot = this.snapshot;
        if (!snapshot) {
            this.timeLabel.string = '';
            return;
        }
        const meta = snapshot.meta;
        this.syncCountdown(meta);
        const remain = Math.floor((this.countdownDeadlineFrameMs - game.totalTime) / 1000);
        if (remain <= 0) {
            this.timeLabel.string = LIMIT_TIME_TEXTS.actEnd;
            this.countdownEnded = true;
            this.unschedule(this.updateTime);
            return;
        }
        this.timeLabel.string = LIMIT_TIME_TEXTS.remainTime.replace('{0}', formatHms(remain));
    };

    private syncCountdown(meta: ILimitTimeActMeta): void {
        if (this.countdownMetaId === meta.id && this.countdownEndTime === meta.endTime) return;
        this.countdownMetaId = meta.id;
        this.countdownEndTime = meta.endTime;
        this.countdownDeadlineFrameMs = game.totalTime + (meta.endTime - Date.now());
    }

    private resetCountdown(): void {
        this.countdownMetaId = '';
        this.countdownEndTime = 0;
        this.countdownDeadlineFrameMs = 0;
        this.countdownEnded = false;
    }

    private setHint(text: string): void {
        this.hintLabel.string = text;
    }

    private aliveCheck(context: PopupOpenContext | null): boolean {
        return this.node.isValid && this.isPopupOpen
            && context !== null && this.popupOpenContext === context && !context.cancelled;
    }
}

function formatHms(sec: number): string {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
}