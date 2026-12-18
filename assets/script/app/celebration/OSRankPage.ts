import { _decorator, Button, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { requestMainJump } from '../main/MainJump';
import { CelebrationFrames } from './CelebrationFrames';
import { OSTabButton } from './OSTabButton';
import { OSTargetItem } from './OSTargetItem';
import { OSRankItem } from './OSRankItem';
import { OSShopItem } from './OSShopItem';
import { OSRankRankDetailPage } from './OSRankRankDetailPage';
import {
    CL_NOT_IN_RANK,
    CL_TAB_COUNT,
    celebrationRepository,
    celebrationSelfRoleId,
    countdownTextOf,
    myRankValueTextOf,
    targetHeaderTextOf,
    targetStateOf, CelebrationPayOutcome,
} from './CelebrationRepository';
import type {
    ICelebrationShopRow,
    ICelebrationSnapshot,
    ICelebrationTargetRow,
} from './CelebrationRepository';
import { CL_TEXTS } from './CelebrationTexts';
import { ECelebrationTab, ECelebrationTargetRewardType, countdownOffsetOf } from './CelebrationTable';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const CL_TICK_SECONDS = 1;

export const CL_DEFAULT_TAB = 1;

@ccclass('OSRankPage')
export class OSRankPage extends PopupBase {
    static prefabPath = 'ui/Celebration/OSRank';

    @property({ type: Label, tooltip: 'RefreshTime：倒计时 13:16:55后刷新（FGUI refreshTime）' })
    refreshTime: Label = null!;

    @property({ type: Label, tooltip: 'MyPowerLabel：战力口径名（FGUI lab_proty，运行时被 config.name 覆盖）' })
    myPowerLabel: Label = null!;

    @property({ type: Label, tooltip: 'MyPowerValue：当前进度值（FGUI lab_my_power；老端直接 setText，不缩写）' })
    myPowerValue: Label = null!;

    @property({ type: Label, tooltip: 'MyRankLabel：我的名次:（FGUI n99，静态文案）' })
    myRankLabel: Label = null!;

    @property({ type: Label, tooltip: 'MyRankValue：第3名 / 未上榜（FGUI lab_my_rank）' })
    myRankValue: Label = null!;

    @property({ type: Label, tooltip: 'FooterTip：邮件发放说明（FGUI n105，只在排名页可见；原文「多钱」是错别字，照抄）' })
    footerTip: Label = null!;

    @property({ type: [Node], tooltip: '列头底图 + 文案（FGUI group n123 的 6 个成员，只在排名页可见）：Header1/2/3 + HeaderLabel1/2/3' })
    rankHeaderNodes: Node[] = [];

    @property({ type: Label, tooltip: '列头第三格 {战力口径}要求（FGUI lab_proty1，只在排名页可见）' })
    rankHeaderLabel3: Label = null!;

    @property({ type: VirtualScrollView, tooltip: 'ListTarget：庆典目标列表（FGUI list_target）' })
    listTarget: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'ListRank：庆典排名列表（FGUI list_rank）' })
    listRank: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'ListShop：限时特惠列表（FGUI list_goods）' })
    listShop: VirtualScrollView = null!;

    @property({ type: OSTabButton, tooltip: 'TabTarget：庆典目标页签（FGUI 按钮_庆典目标）' })
    tabTarget: OSTabButton = null!;

    @property({ type: OSTabButton, tooltip: 'TabRank：庆典排名页签（FGUI 按钮_庆典排名）' })
    tabRank: OSTabButton = null!;

    @property({ type: OSTabButton, tooltip: 'TabShop：限时特惠页签（FGUI 按钮_庆典特惠）' })
    tabShop: OSTabButton = null!;

    @property({ type: Node, tooltip: 'BackBtn：返回（FGUI 按钮_返回）' })
    backBtn: Node = null!;

    @property({ type: Node, tooltip: 'RankDetailBtn：详细排名>（FGUI btn_rank）' })
    rankDetailBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'RankDetailBtn/RedDot：老端从不点亮，每趟写 false（工程通用红点）' })
    rankDetailRedDot: RedDot = null!;

    @property({ type: Node, tooltip: 'HelpBtn：帮助（FGUI btn_help）' })
    helpBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'HelpBtn/RedDot：老端从不点亮，每趟写 false（工程通用红点）' })
    helpRedDot: RedDot = null!;

    @property({ type: Node, tooltip: 'GoBuildBtn：前往提升>（FGUI btn_go_build）' })
    goBuildBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'GoBuildBtn/RedDot：老端从不点亮，每趟写 false（工程通用红点）' })
    goBuildRedDot: RedDot = null!;

    private _snapshot: ICelebrationSnapshot | null = null;

    private _frames: CelebrationFrames | null = null;

    private _tab: number = CL_DEFAULT_TAB;

    private _reloadSeq = 0;

    private _rankSeq = 0;

    private _openSeq = 0;

    private _busy = false;

    protected onInit(): void {
        this.backBtn.on(Button.EventType.CLICK, this._onBack, this);
        this.rankDetailBtn.on(Button.EventType.CLICK, this._onRankDetail, this);
        this.helpBtn.on(Button.EventType.CLICK, this._onHelp, this);
        this.goBuildBtn.on(Button.EventType.CLICK, this._onGoBuild, this);

        this.tabTarget.onTap = () => this.selectTab(ECelebrationTab.Target);
        this.tabRank.onTap = () => this.selectTab(ECelebrationTab.Rank);
        this.tabShop.onTap = () => this.selectTab(ECelebrationTab.Shop);

        this.listTarget.renderItemFn = this._renderTargetRow;
        this.listRank.renderItemFn = this._renderRankRow;
        this.listShop.renderItemFn = this._renderShopRow;
    }

    protected async onOpen(): Promise<void> {
        this._openSeq++;
        this._tab = CL_DEFAULT_TAB;
        this._busy = false;
        await this.reload();
        if (!this.isValid || !this.isPopupOpen) return;
        void this.updateMyRank();
        const snapshot = this._snapshot;
        if (snapshot && countdownOffsetOf(snapshot.endTimeMs, Date.now()) > 0) {
            this.schedule(this._tick, CL_TICK_SECONDS);
        }
    }

    protected onClose(): void {
        this.unschedule(this._tick);
        this._openSeq++;
        this._reloadSeq++;
        this._rankSeq++;
        this._busy = false;
        this._snapshot = null;
        this._frames?.dispose();
        this._frames = null;
    }

    async reload(): Promise<void> {
        const seq = ++this._reloadSeq;
        const snapshot = await celebrationRepository.load();
        if (seq !== this._reloadSeq || !this.isValid || !this.isPopupOpen) return;

        const frames = new CelebrationFrames(this.assets);
        await frames.preload(snapshot);
        if (seq !== this._reloadSeq || !this.isValid || !this.isPopupOpen) {
            frames.dispose();
            return;
        }

        this._frames?.dispose();
        this._frames = frames;
        this._snapshot = snapshot;

        this.applySnapshot();
        this.pushList();
    }

    applySnapshot(): void {
        const snapshot = this._snapshot;
        if (!snapshot) return;

        this._refreshCountdown();

        this.myPowerLabel.string = snapshot.config ? snapshot.config.name : CL_TEXTS.powerLabelFallback;
        this.myPowerValue.string = `${Math.floor(snapshot.curValue)}`;
        this.myRankLabel.string = CL_TEXTS.myRankLabel;
        this.footerTip.string = CL_TEXTS.footerTip;
        this.rankHeaderLabel3.string = targetHeaderTextOf(snapshot);

        this.applyTab();
    }

    applyTab(): void {
        const snapshot = this._snapshot;
        const tab = this._tab;
        const targetTab = tab === ECelebrationTab.Target;
        const rankTab = tab === ECelebrationTab.Rank;
        const shopTab = tab === ECelebrationTab.Shop;

        this.listTarget.node.active = targetTab;
        this.listRank.node.active = rankTab;
        this.listShop.node.active = shopTab;

        for (const node of this.rankHeaderNodes) node.active = rankTab;
        this.rankHeaderLabel3.node.active = rankTab;
        this.footerTip.node.active = rankTab;

        const rd = snapshot ? snapshot.rd !== 0 : false;
        this.tabTarget.render(targetTab, rd);
        this.tabRank.render(rankTab, false);
        this.tabShop.render(shopTab, false);

        this.rankDetailRedDot.setRedDot(false);
        this.helpRedDot.setRedDot(false);
        this.goBuildRedDot.setRedDot(false);
    }

    selectTab(index: number): void {
        if (index < 0 || index >= CL_TAB_COUNT) return;
        this._tab = index;
        this.applyTab();
        this.pushList();
    }

    private pushList(): void {
        const list = this._listOfTab();
        if (!list.node.isValid) return;
        list.setTotalCount(this._countOfTab());
        list.scrollToTop(false);
    }

    async updateMyRank(): Promise<void> {
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const seq = ++this._rankSeq;
        const result = await celebrationRepository.requestRank(
            snapshot.rankType,
            1,
            celebrationSelfRoleId(),
            this,
        );
        if (seq !== this._rankSeq || !this.isValid || !this.isPopupOpen) return;
        const rank = result.detail ? result.detail.myRank.rank : CL_NOT_IN_RANK;
        this.myRankValue.string = myRankValueTextOf(rank);
    }

    private _tick(): void {
        this._refreshCountdown();
    }

    private _refreshCountdown(): void {
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const now = Date.now();
        this.refreshTime.string = countdownTextOf(snapshot, now);
        if (countdownOffsetOf(snapshot.endTimeMs, now) <= 0) this.unschedule(this._tick);
    }

    private _onBack(): void {
        this.closeByButton();
    }

    private _onRankDetail(): void {
        const snapshot = this._snapshot;
        if (!snapshot) return;
        void OSRankRankDetailPage.open({
            userData: {
                rankType: snapshot.rankType,
                rankKey: snapshot.config ? snapshot.config.name : '',
            },
        });
    }

    private _onHelp(): void {
        Toast.show(CL_TEXTS.helpUnavailable);
    }

    private _onGoBuild(): void {
        requestMainJump(this, { goto: this._snapshot?.config?.goto ?? 0 });
    }

    private async claimTarget(row: ICelebrationTargetRow): Promise<void> {
        if (this._busy) return;
        const snapshot = this._snapshot;
        if (!snapshot) return;

        const state = targetStateOf(snapshot, row);
        if (state === ECelebrationTargetRewardType.Unfinished) {
            Toast.show(CL_TEXTS.notReachedTip);
            return;
        }
        if (state === ECelebrationTargetRewardType.Received) {
            Toast.show(CL_TEXTS.alreadyClaimedTip);
            return;
        }

        const seq = this._openSeq;
        this._busy = true;
        try {
            const result = await celebrationRepository.claimTargetReward(snapshot.celebrationId, row.subId, this);
            if (seq !== this._openSeq || !this.isValid || !this.isPopupOpen) return;
            if (result === NetRequestStatus.Offline) {
                Toast.show(CL_TEXTS.offlineTip);
                return;
            }
            if (result === NetRequestStatus.Failed) {
                Toast.show(CL_TEXTS.failedTip);
                return;
            }
            Toast.show(CL_TEXTS.claimSuccess);
            await this.reload();
        } finally {
            if (seq === this._openSeq) this._busy = false;
        }
    }

    private async buyShop(row: ICelebrationShopRow): Promise<void> {
        if (this._busy) return;
        const snapshot = this._snapshot;
        if (!snapshot) return;

        const seq = this._openSeq;
        this._busy = true;
        try {
            const result = await celebrationRepository.buyShopGoods(snapshot.celebrationId, row.subId, this);
            if (seq !== this._openSeq || !this.isValid || !this.isPopupOpen) return;
            if (result === NetRequestStatus.Offline) {
                Toast.show(CL_TEXTS.offlineTip);
                return;
            }
            if (result === NetRequestStatus.Failed) {
                Toast.show(CL_TEXTS.failedTip);
                return;
            }
            if (result === CelebrationPayOutcome.Pay) {
                Toast.show(CL_TEXTS.payUnavailable);
                return;
            }
            await this.reload();
        } finally {
            if (seq === this._openSeq) this._busy = false;
        }
    }

    private readonly _renderTargetRow = (node: Node, index: number): void => {
        const snapshot = this._snapshot;
        const frames = this._frames;
        const row = snapshot?.targetArr[index];
        const item = node.getComponent(OSTargetItem);
        if (!snapshot || !frames || !row || !item) return;
        item.onClaim = () => { void this.claimTarget(row); };
        item.onGoto = () => this._onGoBuild();
        item.render(snapshot, row, frames);
    };

    private readonly _renderRankRow = (node: Node, index: number): void => {
        const snapshot = this._snapshot;
        const frames = this._frames;
        const row = snapshot?.rankArr[index];
        const item = node.getComponent(OSRankItem);
        if (!snapshot || !frames || !row || !item) return;
        item.render(snapshot, row, frames);
    };

    private readonly _renderShopRow = (node: Node, index: number): void => {
        const snapshot = this._snapshot;
        const frames = this._frames;
        const row = snapshot?.shopArr[index];
        const item = node.getComponent(OSShopItem);
        if (!snapshot || !frames || !row || !item) return;
        item.onBuy = () => { void this.buyShop(row); };
        item.render(snapshot, row, frames);
    };

    private _listOfTab(): VirtualScrollView {
        if (this._tab === ECelebrationTab.Rank) return this.listRank;
        if (this._tab === ECelebrationTab.Shop) return this.listShop;
        return this.listTarget;
    }

    private _countOfTab(): number {
        const snapshot = this._snapshot;
        if (!snapshot) return 0;
        if (this._tab === ECelebrationTab.Rank) return snapshot.rankArr.length;
        if (this._tab === ECelebrationTab.Shop) return snapshot.shopArr.length;
        return snapshot.targetArr.length;
    }
}
