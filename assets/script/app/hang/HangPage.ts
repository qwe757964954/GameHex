import { _decorator, Button, Label, Node, ProgressBar, SpriteFrame, UITransform } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { POPUP_BLANK_CATCHER, PopupBase } from '../../framework/ui/PopupBase';
import type { PopupOpenContext } from '../../framework/ui/PopupBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { TerritoryUiEvent, TerritoryViewEvent, type ITerritoryCommandEvent, type ITerritoryRenderEvent, TerritoryIntent } from '../territory/application/TerritoryEvents';
import { findHighestPassedTerritoryLevel } from '../territory/model/TerritoryStageBinding';
import { TERRITORY_IDLE_REWARD_INTERVAL_MS } from '../territory/model/TerritoryIdleReward';
import { TerritoryChapterInfoRepository } from '../territory/application/TerritoryChapterInfoRepository';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import { RewardItemView } from '../common/RewardItemView';
import { MonthCardGiftPage } from '../monthcard/MonthCardGiftPage';
import { TICK_SECONDS } from '../../core/time/TimeMs';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { HJ_COST_ICON_PATH, hjSharedPath } from './HangArt';
import { HJ_DEFAULT_GEAR_INDEX, HJ_MAX_IDLE_MS, contentCenterOffsetY, formatHms, gearLabel, idleCappedMs, idleElapsedMs, idleProgress01, idleReachedMax, nextGearIndex, perHourText, rewardAt, type IHjLocalBox, type IHjReward } from './HangTable';
import { adCountTextOf, costTextOf, freePageOf, goodsOf, hangRepository, monthCardBarVisibleOf, monthCardPriceTextOf, readRoleState, rewardIconRefOf, subscribeRoleChange, sweepTimesOf, type IHangSnapshot } from './HangRepository';
import { HangGainItem } from './HangGainItem';
import { HangGearSwitch } from './HangGearSwitch';
import { HangSweepButton } from './HangSweepButton';
import { TerritoryModelOutput } from '../territory/application/TerritoryModel';

const { ccclass, property } = _decorator;

export const HJ_AD_PLAYBACK_AVAILABLE = false;

const SWEEP_DEBOUNCE_MS = 500;

const DIM_NODE_NAME = 'Dim';

const REWARD_ITEM_SCALE = 102 / 96;

@ccclass('HangPage')
export class HangPage extends PopupBase {
    static prefabPath = 'ui/Hang/Hang';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Node, tooltip: '「领取」按钮（FGUI `按钮_领取`，`颜色=1` 橙底）' })
    claimButton: Node = null!;

    @property({ type: ProgressBar, tooltip: '征收进度条（FGUI `征收_进度`）' })
    progressBar: ProgressBar = null!;

    @property({ type: Label, tooltip: '已征收时长 `08:00:00`（FGUI `time`，累计时长；读条只读本小时）' })
    timeLabel: Label = null!;

    @property({ type: Node, tooltip: '`MAX` 角标（FGUI `maxImg`，只在到顶时显示）' })
    maxBadge: Node = null!;

    @property({ type: HangGainItem, tooltip: '收益条 1（吃 `mergedRewards[0]`）' })
    gain1: HangGainItem = null!;

    @property({ type: HangGainItem, tooltip: '收益条 2（吃 `mergedRewards[1]`）' })
    gain2: HangGainItem = null!;

    @property({ type: VirtualScrollView, tooltip: '产出奖励网格（4 列虚拟列表，公共 RewardItem 预制体）' })
    rewardList: VirtualScrollView = null!;

    @property({ type: HangSweepButton, tooltip: '「快速征收」按钮' })
    sweepButton: HangSweepButton = null!;

    @property({ type: Label, tooltip: '广告次数行（`今日剩余(3/3)` / `今日看广告次数:5/5` / `无限征收`）' })
    adCountLabel: Label = null!;

    @property({ type: HangGearSwitch, tooltip: '倍率切换角标（FGUI `change_btn`）' })
    gearSwitch: HangGearSwitch = null!;

    @property({ type: Node, tooltip: '月卡销售条（FGUI 组 `n74`，无月卡时显示）' })
    monthCardBar: Node = null!;

    @property({ type: Node, tooltip: '月卡入口图标（FGUI `taskBtn`，点它进月卡礼包页）' })
    monthCardEntry: Node = null!;

    @property({ type: Node, tooltip: '月卡购买按钮（FGUI `月卡_按钮`）' })
    monthCardBuy: Node = null!;

    @property({ type: Label, tooltip: '月卡价格 `30元`（FGUI `月卡_按钮/title`）' })
    monthCardPriceLabel: Label = null!;

    private _snapshot: IHangSnapshot | null = null;

    private _gearIndex: number = HJ_DEFAULT_GEAR_INDEX;

    private _startMs: number | null = null;

    private _idleMaxMs: number = HJ_MAX_IDLE_MS;

    private _territorySynced = false;

    private _atMax = false;

    private _lastSweepMs = 0;

    private _unsubscribeRole: (() => void) | null = null;

    private readonly _frames = new Map<string, SpriteFrame | null>();

    private _territoryRewards: readonly IHjReward[] | null = null;

    private _territoryRewardKey = '';

    protected onInit(): void {
        this.header.bindClose(() => this._onTapClose());
        this.claimButton.on(Button.EventType.CLICK, this._onTapClaim, this);

        this.monthCardEntry.on(Node.EventType.TOUCH_END, this._onTapMonthCard, this);
        this.monthCardBuy.on(Button.EventType.CLICK, this._onTapMonthCard, this);
        this.sweepButton.bindTap(() => { this._onTapSweep(); });
        this.gearSwitch.bindTap(() => this._onTapGear());

        this.rewardList.renderItemFn = (node: Node, index: number) => this._renderRewardItem(node, index);
    }

    protected async onOpen(): Promise<void> {
        this._unsubscribeRole?.();
        this._unsubscribeRole = subscribeRoleChange(this, () => { this._refreshRoleState(); });

        this._territorySynced = false;
        this._startMs = null;
        this._idleMaxMs = HJ_MAX_IDLE_MS;
        this._snapshot = null;
        this._territoryRewards = null;
        this._territoryRewardKey = '';
        this._gearIndex = HJ_DEFAULT_GEAR_INDEX;
        this._lastSweepMs = 0;

        EventMgr.instance.offTarget(this);
        EventMgr.instance.on(TerritoryViewEvent.Command, this._onTerritoryCommand, this);
        EventMgr.instance.on(TerritoryViewEvent.Render, this._onTerritoryRender, this);

        EventMgr.instance.emit(TerritoryUiEvent.Ready);
        await this.reload();
    }

    protected onClose(): void {
        this.unscheduleAllCallbacks();
        this._frames.clear();

        this.rewardList.refreshList(0);

        this._unsubscribeRole?.();
        this._unsubscribeRole = null;
        EventMgr.instance.offTarget(this);
        this._snapshot = null;
        this._territoryRewards = null;
        this._territoryRewardKey = '';
    }

    async reload(): Promise<void> {
        const context = this.popupOpenContext;
        const snapshot = await hangRepository.load();
        if (!this._isActiveContext(context)) return;
        this._snapshot = snapshot;

        if (!this._territorySynced) {
            const start = snapshot.role ? snapshot.role.lastIdleRewardTimeMs : 0;
            this._startMs = this._serverIdleStartMs() ?? (start > 0 ? start : Date.now());
        }

        await this._preloadFrames(snapshot);
        if (!this._isActiveContext(context)) return;
        this._renderGains(snapshot);
        this._renderRewards(snapshot);

        this.rewardList.scrollToTop();
        this._renderMonthCard(snapshot);

        this._refreshTime();
        this._refreshButtons();

        this._fitContentCenter();
        this._restartTimer();
    }

    private _tick(): void {
        this._refreshTime();
        if (this._atMax) this.unschedule(this._tick);
    }

    private _restartTimer(): void {
        this.unschedule(this._tick);
        if (!this._atMax) this.schedule(this._tick, TICK_SECONDS);
    }

    private _elapsed(): number {
        return this._startMs === null ? 0 : idleElapsedMs(this._startMs, Date.now());
    }

    private _isActiveContext(context: PopupOpenContext | null): boolean {
        return context !== null
            && this.popupOpenContext === context
            && !context.cancelled
            && this.isValid
            && !this.resourceScope.disposed;
    }

    private _serverIdleStartMs(): number | null {
        const seconds = TerritoryChapterInfoRepository.instance.current?.idleTime;
        return seconds && seconds > 0 ? seconds * 1000 : null;
    }

    private _syncTerritoryIdle(startedAt: number | null, maxHours: number): void {
        const maxMs = Number.isFinite(maxHours) && maxHours > 0
            ? maxHours * TERRITORY_IDLE_REWARD_INTERVAL_MS
            : HJ_MAX_IDLE_MS;
        if (this._territorySynced && startedAt === this._startMs && maxMs === this._idleMaxMs) return;
        this._territorySynced = true;
        this._startMs = startedAt;
        this._idleMaxMs = maxMs;
        this._refreshTime();
        this._restartTimer();
    }

    private _onTerritoryCommand(event: ITerritoryCommandEvent): void {
        if (event.command.kind !== TerritoryModelOutput.Rewards) return;
        this._refreshRoleState();
    }

    private _refreshRoleState(): void {
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const role = readRoleState();
        if (!role) return;
        const prev = snapshot.role;
        if (prev && prev.sweepTimes === role.sweepTimes
            && prev.lastIdleRewardTimeMs === role.lastIdleRewardTimeMs) return;
        this._snapshot = { ...snapshot, role };
        this._refreshButtons();
    }

    private _onTerritoryRender(event: ITerritoryRenderEvent): void {
        const { map, progress, stageByCell, idleRewardStartedAt, idleRewardMaxHours } = event.state;
        this._syncTerritoryIdle(idleRewardStartedAt, idleRewardMaxHours);
        let next: readonly IHjReward[] | null = null;
        if (map && progress) {
            const target = findHighestPassedTerritoryLevel(map.sites, stageByCell, progress);
            const list: IHjReward[] = [];
            if (target) {
                for (const reward of target.stage.idleRewards) {
                    if (reward.probability <= 0) continue;
                    const amount = Math.floor(reward.amount);
                    if (amount > 0) list.push({ resId: reward.resId, number: amount });
                }
            }
            if (list.length) next = list;
        }
        const key = next ? next.map((reward) => `${reward.resId}:${reward.number}`).join(',') : '';
        if (key === this._territoryRewardKey) return;
        this._territoryRewardKey = key;
        this._territoryRewards = next;
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const context = this.popupOpenContext;
        void this._preloadFrames(snapshot).then(() => {
            if (!this._isActiveContext(context)) return;
            const current = this._snapshot;
            if (!current) return;
            this._renderGains(current);
            this._renderRewards(current);
        });
    }

    private _displayRewards(snapshot: IHangSnapshot): readonly IHjReward[] {
        return this._territoryRewards ?? snapshot.mergedRewards;
    }

    private _refreshTime(): void {
        const elapsed = this._elapsed();

        this.progressBar.progress = idleProgress01(elapsed, this._idleMaxMs);
        this.timeLabel.string = formatHms(idleCappedMs(elapsed, this._idleMaxMs));
        const atMax = idleReachedMax(elapsed, this._idleMaxMs);
        this._atMax = atMax;
        this.maxBadge.active = atMax;
    }

    private _refreshButtons(): void {
        const snapshot = this._snapshot;
        if (!snapshot) return;

        const times = sweepTimesOf(this._gearIndex);
        this.sweepButton.renderCost(costTextOf(snapshot, this._gearIndex));

        this.sweepButton.renderFree(freePageOf(snapshot) === 1);

        this.sweepButton.renderRedDot(false);
        this.sweepButton.renderCostIcon(this._frameOf(HJ_COST_ICON_PATH));
        this.gearSwitch.render(gearLabel(times));
        this.adCountLabel.string = adCountTextOf(snapshot, snapshot.adRest, snapshot.adLimit);
    }

    private _renderGains(snapshot: IHangSnapshot): void {
        const rewards = this._displayRewards(snapshot);
        const first = rewardAt(rewards, 0);
        const second = rewardAt(rewards, 1);
        this.gain1.render(this._iconFrameOf(snapshot, first ? first.resId : 0), perHourText(first));
        this.gain2.render(this._iconFrameOf(snapshot, second ? second.resId : 0), perHourText(second));
    }

    private _renderRewards(snapshot: IHangSnapshot): void {
        this.rewardList.setTotalCount(this._displayRewards(snapshot).length);
    }

    private _renderRewardItem(node: Node, index: number): void {
        const item = node.getComponent(RewardItemView);
        if (!item) return;
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const reward = rewardAt(this._displayRewards(snapshot), index);
        if (!reward) return;

        node.setScale(REWARD_ITEM_SCALE, REWARD_ITEM_SCALE, 1);

        const button = node.getComponent(Button);
        if (button) button.interactable = false;
        item.render({ resId: reward.resId, amount: reward.number });
    }

    private _renderMonthCard(snapshot: IHangSnapshot): void {
        this.monthCardBar.active = monthCardBarVisibleOf(snapshot);
        this.monthCardPriceLabel.string = monthCardPriceTextOf(snapshot);
    }

    private _fitContentCenter(): void {
        const boxes: IHjLocalBox[] = [];
        for (const child of this.node.children) {
            if (child.name === POPUP_BLANK_CATCHER) continue;
            if (PopupBase.isBlankBackdrop(child)) continue;
            if (!child.activeInHierarchy) continue;
            const ui = child.getComponent(UITransform);
            if (!ui) continue;
            const h = ui.height;
            const pos = child.position;
            boxes.push({
                bottom: pos.y - h * ui.anchorPoint.y,
                top: pos.y + h * (1 - ui.anchorPoint.y),
            });
        }
        const offset = contentCenterOffsetY(boxes);
        this.node.setPosition(0, -offset, 0);

        this._keepDimCentered(offset);
    }

    private _keepDimCentered(offset: number): void {
        const dim = this.node.getChildByName(DIM_NODE_NAME);
        if (dim) dim.setPosition(0, offset, 0);
    }

    private _onTapClose(): void {
        void this.close();
    }

    private _onTapClaim(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.ClaimIdleRewards } });
    }

    private _onTapGear(): void {
        if (!this._snapshot) return;
        this._gearIndex = nextGearIndex(this._gearIndex);
        this._refreshButtons();
    }

    private _onTapSweep(): void {
        const now = Date.now();
        if (this._lastSweepMs > 0 && now - this._lastSweepMs < SWEEP_DEBOUNCE_MS) return;
        this._lastSweepMs = now;
        EventMgr.instance.emit(TerritoryUiEvent.Intent, {
            intent: { kind: TerritoryIntent.SweepChapter, times: sweepTimesOf(this._gearIndex) },
        });
    }

    private _onTapMonthCard(): void {
        void MonthCardGiftPage.open({});
    }

    private async _preloadFrames(snapshot: IHangSnapshot): Promise<void> {
        const paths = new Set<string>([HJ_COST_ICON_PATH]);
        const rewards = this._displayRewards(snapshot);
        for (const reward of [rewardAt(rewards, 0), rewardAt(rewards, 1)]) {
            if (!reward) continue;
            const ref = rewardIconRefOf(snapshot, reward.resId);
            if (ref) paths.add(hjSharedPath(ref));
        }
        await Promise.all(Array.from(paths).map((p) => this._loadFrame(p)));
    }

    private _loadFrame(path: string): Promise<SpriteFrame | null> {
        if (this._frames.has(path)) return Promise.resolve(this._frames.get(path) ?? null);

        const context = this.popupOpenContext;
        return this.assets.load(path, SpriteFrame).then((frame) => {
            if (!this._isActiveContext(context)) return null;
            this._frames.set(path, frame);
            return frame;
        }, (error: unknown) => {
            if (!this._isActiveContext(context)) return null;
            if (!isResourceLoadCancelled(error)) console.warn('[Hang] 加载图失败', path, error);
            this._frames.set(path, null);
            return null;
        });
    }

    private _frameOf(path: string): SpriteFrame | null {
        return this._frames.get(path) ?? null;
    }

    private _iconFrameOf(snapshot: IHangSnapshot, resId: number): SpriteFrame | null {
        if (resId <= 0) return null;
        const goods = goodsOf(snapshot, resId);
        if (!goods || !goods.icon) return null;
        const ref = rewardIconRefOf(snapshot, resId);
        return ref ? this._frameOf(hjSharedPath(ref)) : null;
    }
}
