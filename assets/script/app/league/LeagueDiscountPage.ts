import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { TICK_SECONDS } from '../../core/time/TimeMs';
import { _decorator, Button, Graphics, Label, Node, Sprite, UITransform } from 'cc';
import { FW } from '../../framework/FW';
import { CommonTips } from '../common/CommonTips';
import { RedDot } from '../common/RedDot';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { LEAGUE_THEME_COLORS } from './LeagueTheme';
import { LeagueDiscountRow } from './LeagueDiscountRow';
import { settleLeagueWrite } from './LeagueWriteFlow';
import {
    leagueRepository,
    LeagueACT_TYPE,
    type ILeagueDiscountSnapshot,
    type ILeagueRepository,
    type LeagueRequestResult,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import {
    formatLeagueCountdown,
    LEAGUE_COIN_RES_ID,
    LEAGUE_DISCOUNT_RESET_DAY_SECONDS,
    type ILeagueDiscountRowView,
    type ILeagueDiscountView,
    type ILeagueReward,
} from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

export const LEAGUE_DISCOUNT_PAGE = { bargain: 0, buy: 1, bought: 2 } as const;

const STRIKE_FALLBACK_W = 100;
const STRIKE_FALLBACK_H = 3;

@ccclass('LeagueDiscountPage')
export class LeagueDiscountPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueDiscount';

    @property({ type: VirtualScrollView, tooltip: 'DiscountListView：砍价参与列表（虚拟列表 + Mask）' })
    discountList: VirtualScrollView = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'RewardA：rewards[0]（左格）' })
    rewardA: LeagueRewardSlot = null;

    @property({ type: LeagueRewardSlot, tooltip: 'RewardB：rewards[1]（右格）' })
    rewardB: LeagueRewardSlot = null;

    @property({ type: Sprite, tooltip: 'PriceIcon：金币图标（老端 itemIcon，`roleProperty.coin`）' })
    priceIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'LabPrice：原价（上面压着 Strike 删除线）' })
    priceLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabPriceNow：现价' })
    priceNowLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabUserCount：当前累计N人砍价' })
    userCountLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabEndTime：剩余时间（每秒刷）' })
    endTimeLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnSale：砍价按钮（仅「砍价」页可见）' })
    saleButton: Node = null!;

    @property({ type: Node, tooltip: 'BtnSale/RedDot：砍价红点（= canBargain；「砍价」页之外恒关）' })
    saleRedDot: Node = null!;

    @property({ type: Node, tooltip: 'BtnBuy：购买按钮（「购买」「已购买」页可见）' })
    buyButton: Node = null!;

    @property({ type: Sprite, tooltip: 'BtnBuy 的底图（「已购买」页要染灰 —— FGUI gearLook 的 grayed）' })
    buyButtonBg: Sprite = null!;

    @property({ type: Graphics, tooltip: 'Strike：原价删除线（FGUI n53，100×3）' })
    strike: Graphics = null;

    private snapshot: ILeagueDiscountSnapshot | null = null;

    private art: ILeagueRewardArt | null = null;

    private rows: ILeagueDiscountRowView[] = [];

    private deadlineSec = 0;

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        EventMgr.instance.on(LeagueRewardEvent.Discount.completed, this.onRewardCompleted, this);
        this.discountList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.bindClick(this.saleButton, () => void this.onSale(), 'BtnSale');
        this.bindClick(this.buyButton, () => void this.onBuy(), 'BtnBuy');
        this.drawStrikeThrough();
    }

    protected async onOpen(): Promise<void> {
        await this.reload();
    }

    protected onClose(): void {
        this.busy = false;
        this.stopCountdown();
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const act = await this.repository.requestActList(LeagueACT_TYPE.DISCOUNT, this);
        if (!this.alive || revision !== this.revision) return;

        await this.repository.requestDetail(this);
        if (!this.alive || revision !== this.revision) return;

        const snapshot = await this.repository.loadDiscount();
        if (!this.alive || revision !== this.revision) return;

        const rows = snapshot.rows.slice();
        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.rows = rows;
        this.art = art;
        this.present(snapshot);

        if (act !== NetRequestStatus.Ok) FW.showTip(act === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
    }

    private loadArtFrames(snapshot: ILeagueDiscountSnapshot): Promise<ILeagueRewardArt> {
        const resIds = new Set<number>([LEAGUE_COIN_RES_ID]);
        for (const reward of [snapshot.view?.rewardA, snapshot.view?.rewardB]) {
            if (reward) resIds.add(reward.resId);
        }
        return loadLeagueRewardArt(resIds, snapshot.items, snapshot.resources);
    }

    private present(snapshot: ILeagueDiscountSnapshot): void {
        const view = snapshot.view;
        const art = this.art;

        this.userCountLabel.string = snapshot.countText;

        this.presentReward(this.rewardA, view?.rewardA ?? null, art);
        this.presentReward(this.rewardB, view?.rewardB ?? null, art);

        const frame = art ? art.iconFrameOf(LEAGUE_COIN_RES_ID) : null;
        if (frame) this.priceIcon.spriteFrame = frame;

        this.priceLabel.string = view ? String(view.price) : '';
        this.priceNowLabel.string = view ? String(view.priceNow) : '';

        this.applyPage(view);

        this.discountList.refreshList(this.rows);
        this.discountList.scrollToTop(false);

        this.deadlineSec = view && view.resetTimeSec > 0
            ? view.resetTimeSec + LEAGUE_DISCOUNT_RESET_DAY_SECONDS
            : 0;
        this.startCountdown();
    }

    private presentReward(slot: LeagueRewardSlot | null, reward: ILeagueReward | null, art: ILeagueRewardArt | null): void {
        if (!slot) return;
        if (!reward) {
            slot.hide();
            return;
        }
        slot.node.active = true;
        const frames = art ? art.framesOf(reward.resId) : { frame: null, icon: null };
        slot.render(frames.frame, frames.icon, reward.number, true);
    }

    private applyPage(view: ILeagueDiscountView | null): void {
        const page = view ? view.pageIndex : -1;
        this.saleButton.active = page === LEAGUE_DISCOUNT_PAGE.bargain;
        this.buyButton.active = page === LEAGUE_DISCOUNT_PAGE.buy || page === LEAGUE_DISCOUNT_PAGE.bought;
        this.buyButtonBg.color = page === LEAGUE_DISCOUNT_PAGE.bought
            ? LEAGUE_THEME_COLORS.gray
            : LEAGUE_THEME_COLORS.normal;
        const rd = this.saleRedDot.getComponent(RedDot);
        if (rd) rd.setRedDot(view && this.snapshot?.canBargain ? 1 : 0);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueDiscountRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view, this.art ? this.art.iconFrameOf(LEAGUE_COIN_RES_ID) : null);
    }

    private readonly onSecondTick = (): void => {
        this.updateTime();
    };

    private startCountdown(): void {
        this.stopCountdown();
        this.updateTime();
        this.schedule(this.onSecondTick, TICK_SECONDS);
    }

    private stopCountdown(): void {
        this.unschedule(this.onSecondTick);
    }

    private updateTime(): void {
        const remain = this.deadlineSec - Math.floor(Date.now() / 1000);
        this.endTimeLabel.string = fillLeagueText(LEAGUE_TEXTS.discount.timeTemplate, formatLeagueCountdown(remain));
    }

    private async onSale(): Promise<void> {
        if (!this.snapshot?.canBargain) {
            FW.showTip(LEAGUE_TEXTS.tip.discountDone);
            return;
        }
        await this.sendBargain(false);
    }

    private async onBuy(): Promise<void> {
        const snapshot = this.snapshot;
        const view = snapshot?.view;
        if (!snapshot || !view) return;

        if (!snapshot.canBuy) {
            FW.showTip(LEAGUE_TEXTS.tip.buyTimesLimit);
            return;
        }
        if (!snapshot.enough) {
            FW.showTip(fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, this.coinNameText()));
            return;
        }
        const content = fillLeagueText(LEAGUE_TEXTS.discount.buyConfirm, view.priceNow);
        void CommonTips.open({
            userData: {
                content,
                onSure: () => void this.sendBargain(true),
            },
        });
    }

    private async sendBargain(buy: boolean): Promise<void> {
        if (!this.beginWrite()) return;
        EventMgr.instance.emit(LeagueRewardEvent.Discount.intent, { action: { kind: LeagueRewardAction.Bargain, buy } } satisfies ILeagueRewardIntent);
    }

    private coinNameText(): string {
        return this.snapshot?.resources.get(LEAGUE_COIN_RES_ID)?.name ?? '';
    }

    private drawStrikeThrough(): void {
        const graphics = this.strike;
        const size = graphics.node.getComponent(UITransform)?.contentSize;
        const w = size && size.width > 0 ? size.width : STRIKE_FALLBACK_W;
        const h = size && size.height > 0 ? size.height : STRIKE_FALLBACK_H;
        graphics.clear();
        graphics.fillColor = LEAGUE_THEME_COLORS.bargainStrike;
        graphics.rect(-w / 2, -h / 2, w, h);
        graphics.fill();
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
    }

    private readonly onRewardCompleted = async (event: ILeagueRewardCompletion): Promise<void> => {
        try {
            await this.afterWrite(event.status);
        } finally {
            this.busy = false;
        }
    };

    private async afterWrite(result: LeagueRequestResult): Promise<void> {
        await settleLeagueWrite(result, this.alive, () => this.reload());
    }

    private bindClick(node: Node | null, handler: () => void, what: string): void {
        if (!node) {
            console.warn(`[LeagueDiscount] ${what} 缺失，点击不会生效`);
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[LeagueDiscount] ${what} 缺少 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
