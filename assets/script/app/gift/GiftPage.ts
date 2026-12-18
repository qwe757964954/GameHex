import { _decorator, Button, Label, Node, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { JumpType, requestMainJump } from '../main/MainJump';
import { loadArt } from '../card/CardLineupIcons';
import { qualityFrameName } from '../common/QualityFrameArt';
import {
    GIFT_ART_NAMES,
    GIFT_ART_ROOT,
    GIFT_SUB_TAB_ART,
    resolveGiftIconRef,
} from './GiftArt';
import { giftRepository, type IGiftRepository, type IGiftSnapshot } from './GiftRepository';
import { loadQualityFrameMap } from '../common/QualityFrameLoader';
import type { IGiftShopRowView } from './GiftShopRow';
import { GiftSpecialView, type IGiftSubTabFrames } from './GiftSpecialView';
import { GiftTabButton } from './GiftTabButton';
import { RechargeDailyView, type IRechargeDailyRowPresent, type IRechargeDailyStagePresent } from './RechargeDailyView';
import { RechargeTotalView, type IRechargeTotalChestPresent, type IRechargeTotalRowPresent } from './RechargeTotalView';
import { rechargeActivityRepository } from './RechargeActivityRepository';
import { pickBoxActivity, RECHARGE_TAB } from './RechargeActivityTable';
import { dailyButtonKey } from './RechargeDailyTable';
import { RechargeStageState } from './RechargeDailyStage';
import { rechargeDailyRepository } from './RechargeDailyRepository';
import type { IGiftSlotFrame } from './GiftRewardSlot';
import { collectGiftRewardResIds, discountTextOf, GIFT_CURRENCY_RES_ID, GIFT_MAIN_TABS, giftBuyButtonOf, giftShopStateOf, limitTextOf, listGiftOfType, listSubTabs, sortGiftRows, type IGiftShopRow, GiftMainTabKey, GiftShopState } from './GiftTable';
import { GIFT_TEXTS, RECHARGE_TEXTS } from './GiftTexts';
import { EventMgr } from '../../framework/event/EventMgr';
import { OfferAction, OfferEvent, OfferState, submitOffer, type OfferOutput } from '../main/OfferEvents';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('GiftPage')
export class GiftPage extends PopupBase {
    static prefabPath = 'ui/Gift/Gift';

    @property({ type: Node, tooltip: 'BackBtn：左下返回按钮（挂 cc.Button）' })
    backButton: Node = null!;

    @property({ type: Node, tooltip: 'TabBar：底部大页签栏（挂 3 个 GiftTabButton）' })
    tabBar: Node = null!;

    @property({ type: Node, tooltip: 'PageRoot：页面容器' })
    pageRoot: Node = null!;

    @property({ type: GiftSpecialView, tooltip: 'PageRoot/SpecialPage：超值礼包页' })
    specialView: GiftSpecialView = null!;

    @property({ type: Node, tooltip: 'PageRoot/RechargeTotalPage：累计充值页' })
    totalViewNode: Node | null = null;

    @property({ type: Node, tooltip: 'PageRoot/DailyPage：每日充值页' })
    dailyViewNode: Node | null = null;

    @property({ type: Label, tooltip: 'Hint：提示行（空配置 / 离线 / 操作失败 / 购买成功）' })
    hintLabel: Label = null!;

    private repo: IGiftRepository = giftRepository;

    private snapshot: IGiftSnapshot | null = null;

    private selectedTab: GiftMainTabKey = GiftMainTabKey.Special;

    private selectedType = 0;

    private selectedDailyRound = 1;

    private selectedTotalTab: number = RECHARGE_TAB.base;

    private dailyView: RechargeDailyView | null = null;

    private totalView: RechargeTotalView | null = null;


    private loading = false;

    private revision = 0;

    private qualityFrames: Map<string, SpriteFrame> | null = null;

    private subTabFrames: IGiftSubTabFrames | null = null;

    private readonly iconFrames = new Map<number, SpriteFrame>();

    private readonly missingIcons = new Set<number>();

    protected onInit(): void {
        EventMgr.instance.on(OfferEvent.Output, this.onOfferOutput, this);
        this.ensureViews();
        this.backButton.on(Button.EventType.CLICK, this.onBackClick, this);

        const tabs = this.tabButtons;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].bind(index, (clicked) => this.onTabClick(clicked));
        }

        this.specialView.onSelectType = (type) => void this.onSelectType(type);
        this.specialView.onBuy = (id) => void this.onBuyGift(id);
        this.bindRechargeViews();
    }

    private bindRechargeViews(): void {
        const daily = this.dailyView;
        if (daily) {
            daily.onSwitchRound = (round) => void this.onSelectDailyRound(round);
            daily.onClaimDay = (round, day) => void this.onClaimDailyReward(round, day, false);
            daily.onClaimAcc = (round, day) => void this.onClaimDailyReward(round, day, true);
            daily.onGoto = () => this.onGotoRecharge();
        }

        const total = this.totalView;
        if (total) {
            total.onSwitchTab = (tab) => void this.onSelectTotalTab(tab);
            total.onClaim = (activityId, rechargeProcess) => void this.onClaimTotalReward(activityId, rechargeProcess);
            total.onGoto = () => this.onGotoRecharge();
        }
    }

    protected async onOpen(): Promise<void> {
        this.selectedTab = GiftMainTabKey.Special;
        this.selectedType = 0;
        this.selectedDailyRound = 1;
        this.selectedTotalTab = RECHARGE_TAB.base;
        this.setHint('');
        await this.reload();
    }

    protected onClose(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
    }

    onDestroy(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    setRepository(repository: IGiftRepository): void {
        this.repo = repository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        this.loading = true;
        try {
            const snapshot = await this.repo.load();
            if (!this.alive || revision !== this.revision) return;
            if (snapshot.shops.length === 0 && snapshot.payChannels.length === 0) {
                this.snapshot = snapshot;
                this.loading = false;
                this.presentEmpty();
                return;
            }
            await this.preloadStaticFrames();
            if (!this.alive || revision !== this.revision) return;
            this.snapshot = snapshot;
            this.loading = false;
            await this.present(revision);
        } finally {
            if (revision === this.revision) this.loading = false;
        }
    }

    private async present(revision: number): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;

        this.ensureViews();
        this.presentTabButtons();
        const isSpecial = this.selectedTab === GiftMainTabKey.Special;
        const isDaily = this.selectedTab === GiftMainTabKey.Daily;
        this.specialView.node.active = isSpecial;
        this.totalViewNode.active = !isSpecial && !isDaily;
        this.dailyViewNode.active = isDaily;

        if (isSpecial) await this.presentSpecial(snapshot, revision);
        else if (isDaily) await this.presentDaily(revision);
        else await this.presentTotal(revision);
    }

    private async presentSpecial(snapshot: IGiftSnapshot, revision: number): Promise<void> {
        const subtabs = listSubTabs(snapshot.shops);
        if (subtabs.length === 0) {
            this.specialView.node.active = false;
            this.setHint(GIFT_TEXTS.empty);
            return;
        }
        if (!subtabs.some((tab) => tab.type === this.selectedType)) {
            this.selectedType = subtabs[0].type;
        }

        const rows = sortGiftRows(
            listGiftOfType(snapshot.shops, this.selectedType),
            (id) => snapshot.buyTimes.get(id) ?? 0,
        );

        await this.loadIconFrames(collectGiftRewardResIds(rows).concat(GIFT_CURRENCY_RES_ID), snapshot.items);
        if (!this.alive || revision !== this.revision) return;

        const qualityFrames = this.qualityFrames;
        if (!qualityFrames || !this.subTabFrames) return;

        const rowViews = rows.map((row) => this.buildRowView(snapshot, row, qualityFrames));
        this.specialView.present({
            subtabs,
            selectedType: this.selectedType,
            subTabFrames: this.subTabFrames,
            rows: rowViews,
        });
    }

    private buildRowView(
        snapshot: IGiftSnapshot,
        row: IGiftShopRow,
        qualityFrames: Map<string, SpriteFrame>,
    ): IGiftShopRowView {
        const buyTimes = snapshot.buyTimes.get(row.id) ?? 0;
        const currencyFrame = this.iconFrames.get(GIFT_CURRENCY_RES_ID) ?? null;
        const buy = giftBuyButtonOf(row, buyTimes, {
            freeText: GIFT_TEXTS.free,
            currencyName: GIFT_TEXTS.currency,
            hasCurrencyIcon: currencyFrame != null,
        });
        return {
            id: row.id,
            title: row.desc,
            limitText: limitTextOf(buyTimes, row.limit),
            discountText: discountTextOf(row.discount),
            soldOut: giftShopStateOf(row, buyTimes) === GiftShopState.SoldOut,
            buyText: buy.text,
            showIcon: buy.showIcon,
            currencyFrame,
            rewards: row.rewards.map((reward) => ({
                qualityFrame: this.qualityFrameOfRes(snapshot.items, reward.resId, qualityFrames),
                iconFrame: this.iconFrames.get(reward.resId) ?? null,
            })),
        };
    }

    private qualityFrameOfRes(
        items: ReadonlyMap<number, { readonly quality: number }>,
        resId: number,
        qualityFrames: Map<string, SpriteFrame>,
    ): SpriteFrame | null {
        const info = items.get(resId);
        const quality = info ? info.quality : 1;
        return qualityFrames.get(qualityFrameName(quality)) ?? null;
    }

    private slotFrameOf(
        items: ReadonlyMap<number, { readonly quality: number; readonly icon: string }>,
        resId: number,
        qualityFrames: Map<string, SpriteFrame>,
    ): IGiftSlotFrame {
        return {
            qualityFrame: this.qualityFrameOfRes(items, resId, qualityFrames),
            iconFrame: this.iconFrames.get(resId) ?? null,
        };
    }

    private ensureViews(): void {
        if (!this.totalViewNode && this.pageRoot) {
            this.totalViewNode = this.pageRoot.getChildByName('RechargeTotalPage');
        }
        if (!this.dailyViewNode && this.pageRoot) {
            this.dailyViewNode = this.pageRoot.getChildByName('DailyPage');
        }
        if (!this.totalView && this.totalViewNode) {
            this.totalView = this.totalViewNode.getComponent(RechargeTotalView);
        }
        if (!this.dailyView && this.dailyViewNode) {
            this.dailyView = this.dailyViewNode.getComponent(RechargeDailyView);
        }
    }

    private async presentTotal(revision: number): Promise<void> {
        const view = this.totalView;
        if (!view) return;

        const snapshot = await rechargeActivityRepository.load();
        if (!this.alive || revision !== this.revision) return;

        if (this.selectedTotalTab === RECHARGE_TAB.advanced && !snapshot.advancedTabVisible) {
            this.selectedTotalTab = RECHARGE_TAB.base;
        }
        const tab = this.selectedTotalTab;
        const page = snapshot.pages.get(tab);
        if (!page || page.activityId <= 0) {
            view.node.active = false;
            this.setHint(GIFT_TEXTS.empty);
            return;
        }

        const qualityFrames = await this.loadQualityFrames();
        await this.loadIconFrames(
            page.rows.flatMap((row) => row.rewards.map((reward) => reward.resId))
                .concat(page.boxes.map((box) => box.reward?.resId ?? 0)),
            snapshot.items,
        );
        if (!this.alive || revision !== this.revision) return;

        const boxActivity = pickBoxActivity(snapshot.activities);
        const tabOrder = snapshot.advancedTabVisible ? [RECHARGE_TAB.base, RECHARGE_TAB.advanced] : [RECHARGE_TAB.base];

        const rows: IRechargeTotalRowPresent[] = page.rows.map((row) => ({
            title: RechargeTotalView.rowTitle(row.rechargeProcess, row.curProcess),
            state: row.state,
            rechargeProcess: row.rechargeProcess,
            slots: row.rewards.map((reward) => this.slotFrameOf(snapshot.items, reward.resId, qualityFrames)),
        }));

        const chests: IRechargeTotalChestPresent[] = page.boxes.map((box) => ({
            rechargeProcess: box.rechargeProcess,
            taken: box.taken,
            reachable: box.touchable && !box.taken,
            progressText: RechargeTotalView.chestProgress(box.curProcess, box.rechargeProcess),
            qualityFrame: box.reward ? this.qualityFrameOfRes(snapshot.items, box.reward.resId, qualityFrames) : null,
            iconFrame: box.reward ? (this.iconFrames.get(box.reward.resId) ?? null) : null,
        }));

        view.present({
            selectedTab: tab,
            tabOrder,
            tabLabels: TOTAL_TAB_LABELS,
            introText: page.desc,
            progressValue: page.progressValue,
            progressMax: page.progressMax,
            listActivityId: page.activityId,
            chestActivityId: boxActivity ? boxActivity.id : 0,
            chests,
            rows,
        });
    }

    private async presentDaily(revision: number): Promise<void> {
        const view = this.dailyView;
        if (!view) return;

        const snapshot = await rechargeDailyRepository.load();
        if (!this.alive || revision !== this.revision) return;

        if (snapshot.rounds.length === 0) {
            view.node.active = false;
            this.setHint(GIFT_TEXTS.empty);
            return;
        }

        const selected = snapshot.rounds.find((round) => round.round === this.selectedDailyRound) ?? snapshot.rounds[0];
        this.selectedDailyRound = selected.round;

        const qualityFrames = await this.loadQualityFrames();
        await this.loadIconFrames(
            selected.days.flatMap((day) => day.rewards.map((reward) => reward.resId))
                .concat(selected.accRewards.map((acc) => acc.reward.resId)),
            snapshot.items,
        );
        if (!this.alive || revision !== this.revision) return;

        const stages: IRechargeDailyStagePresent[] = selected.accRewards.map((acc) => ({
            days: acc.days,
            label: RechargeDailyView.accStageLabel(acc.days),
            state: acc.taken
                ? RechargeStageState.Taken
                : (selected.accProgress >= acc.days ? RechargeStageState.Claimable : RechargeStageState.Locked),
            qualityFrame: this.qualityFrameOfRes(snapshot.items, acc.reward.resId, qualityFrames),
            iconFrame: this.iconFrames.get(acc.reward.resId) ?? null,
        }));

        const rows: IRechargeDailyRowPresent[] = selected.days.map((day) => ({
            desc: RechargeDailyView.rowDesc(day.days, day.targetCoin),
            days: day.days,
            buttonKey: dailyButtonKey(day.state),
            currentCoin: day.currentCoin,
            targetCoin: day.targetCoin,
            slots: day.rewards.map((reward) => this.slotFrameOf(snapshot.items, reward.resId, qualityFrames)),
        }));

        const roundLabels = new Map<number, string>();
        for (const round of snapshot.rounds) roundLabels.set(round.round, RechargeDailyView.roundLabel(round.round));

        view.present({
            rounds: snapshot.rounds.map((round) => round.round),
            selectedRound: selected.round,
            roundLabels,
            accProgress: selected.accProgress,
            accTotal: selected.accTotal,
            stages,
            rows,
        });
    }

    private onBackClick(): void {
        this.closeByButton();
    }

    private onTabClick(index: number): void {
        if (this.loading) return;
        const def = GIFT_MAIN_TABS[index];
        if (!def || def.key === this.selectedTab) return;
        this.selectedTab = def.key;
        this.setHint('');
        void this.present(++this.revision);
    }

    private async onSelectType(type: number): Promise<void> {
        if (this.loading || type === this.selectedType) return;
        this.selectedType = type;
        this.setHint('');
        await this.present(++this.revision);
    }

    private async onSelectDailyRound(round: number): Promise<void> {
        if (this.loading || round === this.selectedDailyRound) return;
        this.selectedDailyRound = round;
        this.setHint('');
        await this.present(++this.revision);
    }

    private async onSelectTotalTab(tab: number): Promise<void> {
        if (this.loading || tab === this.selectedTotalTab) return;
        this.selectedTotalTab = tab;
        this.setHint('');
        await this.present(++this.revision);
    }

    private onClaimTotalReward(activityId: number, rechargeProcess: number): void {
        if (!this.loading) submitOffer(this, { kind: OfferAction.Total, activityId, rechargeProcess });
    }

    private onGotoRecharge(): void {
        requestMainJump(this, { goto: JumpType.Shop });
    }

    private onBuyGift(id: number): void {
        if (!this.loading) submitOffer(this, { kind: OfferAction.Gift, id });
    }

    private onClaimDailyReward(round: number, day: number, isAcc: boolean): void {
        if (!this.loading) submitOffer(this, { kind: OfferAction.Daily, round, day, isAcc });
    }

    private onOfferOutput({ owner, status, action }: OfferOutput): void {
        if (owner !== this || status === OfferState.Started || !this.alive) return;
        if (status !== NetRequestStatus.Ok) {
            this.setHint(status === NetRequestStatus.Offline ? GIFT_TEXTS.offline : GIFT_TEXTS.failed, true);
        } else if (action.kind === OfferAction.Gift) {
            this.setHint(GIFT_TEXTS.buyOk);
            void this.reload();
        } else {
            void this.present(++this.revision);
        }
    }

    private async preloadStaticFrames(): Promise<void> {
        await Promise.all([
            this.loadQualityFrames(),
            this.loadSubTabFrames(),
        ]);
    }

    private async loadQualityFrames(): Promise<Map<string, SpriteFrame>> {
        const cached = this.qualityFrames;
        if (cached) return cached;
        const frames = await loadQualityFrameMap();
        this.qualityFrames = frames;
        return frames;
    }

    private async loadSubTabFrames(): Promise<IGiftSubTabFrames> {
        const cached = this.subTabFrames;
        if (cached) return cached;

        const entries = Object.entries(GIFT_SUB_TAB_ART);
        const loaded = await Promise.all([
            this.loadGiftArt('subTabOff'),
            this.loadGiftArt('subTabOn'),
            ...entries.map(([, artKey]) => this.loadGiftArt(artKey)),
        ]);

        const titles = new Map<string, SpriteFrame>();
        entries.forEach(([artKey], index) => {
            const frame = loaded[index + 2];
            if (frame) titles.set(artKey, frame);
        });

        const frames: IGiftSubTabFrames = { off: loaded[0], on: loaded[1], titles };
        this.subTabFrames = frames;
        return frames;
    }

    private async loadIconFrames(
        resIds: readonly number[],
        items: ReadonlyMap<number, { readonly quality: number; readonly icon: string }>,
    ): Promise<void> {
        const wanted: { readonly resId: number; readonly root: string; readonly name: string }[] = [];
        const seen = new Set<number>();
        for (const resId of resIds) {
            if (resId <= 0 || seen.has(resId)) continue;
            seen.add(resId);
            if (this.iconFrames.has(resId) || this.missingIcons.has(resId)) continue;
            const ref = resolveGiftIconRef(items.get(resId), resId);
            if (ref) wanted.push({ resId, root: ref.root, name: ref.name });
            else this.missingIcons.add(resId);
        }
        if (wanted.length === 0) return;

        await Promise.all(wanted.map(async (item) => {
            const frame = await loadArt(item.name, item.root);
            if (frame) this.iconFrames.set(item.resId, frame);
            else this.missingIcons.add(item.resId);
        }));
    }

    private loadGiftArt(key: string): Promise<SpriteFrame | null> {
        const name = GIFT_ART_NAMES[key];
        if (!name) return Promise.resolve(null);
        return loadArt(name, GIFT_ART_ROOT);
    }

    private get tabButtons(): GiftTabButton[] {
        return this.tabBar.getComponentsInChildren(GiftTabButton)
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private presentTabButtons(): void {
        const tabs = this.tabButtons;
        for (let index = 0; index < tabs.length; index++) {
            const def = GIFT_MAIN_TABS[index];
            if (!def) {
                tabs[index].node.active = false;
                continue;
            }
            tabs[index].node.active = true;
            tabs[index].render('', def.key === this.selectedTab);
        }
    }

    private presentEmpty(): void {
        this.ensureViews();
        this.presentTabButtons();
        this.specialView.node.active = false;
        this.totalViewNode.active = false;
        this.dailyViewNode.active = false;
        this.setHint(GIFT_TEXTS.empty);
    }

    private setHint(text: string, error: boolean = false): void {
        this.hintLabel.string = text;
        this.hintLabel.color = error ? GIFT_HINT_ERROR : GIFT_HINT_IDLE;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}

const GIFT_HINT_IDLE = COMMON_THEME_COLORS.hintIdle;
const GIFT_HINT_ERROR = COMMON_THEME_COLORS.hintError;

const TOTAL_TAB_LABELS: ReadonlyMap<number, string> = new Map<number, string>([
    [RECHARGE_TAB.base, RECHARGE_TEXTS.tabTotal],
    [RECHARGE_TAB.advanced, RECHARGE_TEXTS.tabAdvanced],
]);
