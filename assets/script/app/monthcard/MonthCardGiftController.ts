import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { devLog } from '../../framework/log/DevLog';
import { OfferAction, OfferEvent, OfferState, submitOffer, type MonthDelivery, type OfferOutput } from '../main/OfferEvents';
import { NetRequestStatus } from '../net/RequestGuard';
import {
    MonthCardGiftEvent,
    MonthCardGiftIntentKind,
    MonthCardGiftOutputKind,
    type IMonthCardGiftViewState,
    type MonthCardGiftIntentEvent,
    type MonthCardGiftOutputEvent,
} from './MonthCardGiftEvents';
import type { IMonthCardGiftRepository } from './MonthCardGiftRepository';
import { buildView, buildViews, type IMonthCardGiftSnapshot, type IMonthCardGiftView } from './MonthCardGiftTable';
import { MONTHCARD_TEXTS } from './MonthCardGiftTexts';

export class MonthCardGiftController extends ControllerBase {
    private snapshot: IMonthCardGiftSnapshot | null = null;
    private views: IMonthCardGiftView[] = [];
    private hint = '';
    private busy = false;
    private revision = 0;

    constructor(context: IControllerContext, private readonly repository: IMonthCardGiftRepository) {
        super(context, 'monthcard-gift');
        this.own(() => this.close());
    }

    async start(): Promise<void> {
        this.listen(MonthCardGiftEvent.Intent, this.onIntent);
        this.listen(OfferEvent.Output, this.onOfferOutput);
        this.listen(OfferEvent.MonthDelivered, this.onMonthDelivered);
        EventMgr.instance.emit(OfferEvent.OpenMonth, this);
        await this.reload();
    }

    private close(): void {
        ++this.revision;
        EventMgr.instance.emit(OfferEvent.Close, this);
        this.snapshot = null;
        this.views = [];
        this.hint = '';
        this.busy = false;
    }

    private readonly onIntent = (event: MonthCardGiftIntentEvent): void => {
        if (this.isDisposed) return;
        if (event.kind === MonthCardGiftIntentKind.Refresh) {
            void this.reload();
            return;
        }
        if (this.busy) return;
        if (event.kind === MonthCardGiftIntentKind.Buy) this.submitBuy(event.plan);
        else this.submitClaim(event.plan);
    };

    private readonly onOfferOutput = (output: OfferOutput): void => {
        if (output.owner !== this || this.isDisposed) return;
        const { action, status } = output;
        if (action.kind !== OfferAction.MonthBuy && action.kind !== OfferAction.MonthClaim) return;
        if (status === OfferState.TakeDailyFirst) {
            this.emitOutput({ kind: MonthCardGiftOutputKind.Tip, text: MONTHCARD_TEXTS.dailyNotTaken });
            return;
        }
        if (status === OfferState.Invalid) {
            this.emitOutput({ kind: MonthCardGiftOutputKind.Tip, text: MONTHCARD_TEXTS.activityUnavailable });
            return;
        }
        if (status === OfferState.Started) {
            this.busy = true;
            this.hint = '';
            if (action.kind === OfferAction.MonthClaim) this.optimisticClaim(action.activityResId);
            this.publish();
            return;
        }
        this.busy = false;
        if (action.kind === OfferAction.MonthBuy) {
            if (status === NetRequestStatus.Offline) this.setHint(MONTHCARD_TEXTS.offline);
            else if (status === NetRequestStatus.Failed) this.setHint(MONTHCARD_TEXTS.failed);
            else this.publish();
            return;
        }
        if (status === NetRequestStatus.Offline) this.emitOutput({ kind: MonthCardGiftOutputKind.Tip, text: MONTHCARD_TEXTS.offline });
        else if (status === NetRequestStatus.Failed) this.emitOutput({ kind: MonthCardGiftOutputKind.Tip, text: MONTHCARD_TEXTS.failed });
        if (action.activityResId > 0) void this.reload();
        else this.publish();
    };

    private readonly onMonthDelivered = (delivery: MonthDelivery): void => {
        if (delivery.owner !== this || this.isDisposed) return;
        this.emitOutput({ kind: MonthCardGiftOutputKind.Tip, text: MONTHCARD_TEXTS.buySuccess });
        if (delivery.goods.length > 0) {
            this.emitOutput({ kind: MonthCardGiftOutputKind.Reward, goods: delivery.goods });
        }
        void this.reload();
    };

    private submitBuy(plan: number): void {
        const view = this.findView(plan);
        if (!view) return;
        const gift = view.gift;
        submitOffer(this, {
            kind: OfferAction.MonthBuy,
            type: gift.type,
            payId: gift.payId,
            hasDayReward: gift.dayRewards.length > 0,
            endTimeMs: view.endTimeMs,
            claimedToday: view.claimedToday,
        });
    }

    private submitClaim(plan: number): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const state = snapshot.states.get(plan);
        submitOffer(this, { kind: OfferAction.MonthClaim, activityResId: state ? state.activityResId : 0 });
    }

    private optimisticClaim(activityResId: number): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const index = this.views.findIndex((item) => snapshot.states.get(item.gift.plan)?.activityResId === activityResId);
        if (index < 0) return;
        const view = this.views[index];
        this.views[index] = buildView(view.gift, view.endTimeMs, { claimedToday: true, activityResId }, Date.now());
    }

    private findView(plan: number): IMonthCardGiftView | null {
        for (const view of this.views) {
            if (view.gift.plan === plan) return view;
        }
        return null;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        let snapshot: IMonthCardGiftSnapshot;
        try {
            snapshot = await this.repository.load();
        } catch (error) {
            if (this.isDisposed || revision !== this.revision) return;
            console.error('[MonthCardGift] 取数失败', error);
            this.hint = MONTHCARD_TEXTS.failed;
            this.publish();
            return;
        }
        if (this.isDisposed || revision !== this.revision) return;
        this.snapshot = snapshot;
        this.views = buildViews(snapshot);
        this.hint = this.views.length === 0 ? MONTHCARD_TEXTS.empty : '';
        this.publish();
    }

    private setHint(text: string): void {
        this.hint = text;
        if (text.length > 0) devLog(`[MonthCardGift] ${text}`);
        this.publish();
    }

    private publish(): void {
        const state: IMonthCardGiftViewState = { views: this.views, hint: this.hint, busy: this.busy };
        this.emitOutput({ kind: MonthCardGiftOutputKind.Render, state });
    }

    private emitOutput(output: MonthCardGiftOutputEvent): void {
        if (this.isDisposed) return;
        EventMgr.instance.emit(MonthCardGiftEvent.Output, output);
    }
}
