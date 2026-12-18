import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { NetRequestStatus } from '../../core/types/NetResult';
import type { IBattleTokenRepository, BattleTokenRequestResult } from '../battletoken/BattleTokenRepository';
import type { IFirstRechargeRepository } from '../firstRecharge/FirstRechargeRepository';
import { buttonStateOf, claimableDayOf, FirstRechargeButtonState } from '../firstRecharge/FirstRechargeTable';
import type { IMonthCardGiftRepository } from '../monthcard/MonthCardGiftRepository';
import { mustTakeDailyRewardFirst } from '../monthcard/MonthCardGiftTable';
import type { IGiftRepository } from '../gift/GiftRepository';
import type { IRechargeActivityRepository } from '../gift/RechargeActivityRepository';
import type { IRechargeDailyRepository } from '../gift/RechargeDailyRepository';
import { OfferAction, OfferEvent, OfferState, type OfferOutput, type OfferRequest, type MonthDelivery } from './OfferEvents';

export interface OfferPorts {
    battle: Pick<IBattleTokenRepository, 'openPlan' | 'takeReward'>;
    first: Pick<IFirstRechargeRepository, 'buy' | 'claim'>;
    month: Pick<IMonthCardGiftRepository, 'buy' | 'claim' | 'listen' | 'unlisten'>;
    gift: Pick<IGiftRepository, 'buyGift'>;
    total: Pick<IRechargeActivityRepository, 'claim'>;
    daily: Pick<IRechargeDailyRepository, 'claimDay' | 'claimAcc'>;
}

/** 所有写请求以 OfferController 为网络宿主：弹窗关闭后仍需收到回包完成支付与奖励；结果由 pending 归属决定是否输出给发起页面。 */
export class OfferController extends ControllerBase {
    private readonly subscriptions = new Map<object, (goods: CmdGoods[]) => void>();
    private readonly pending = new Map<object, OfferRequest>();

    constructor(context: IControllerContext, private readonly ports: OfferPorts) {
        super(context, 'main-offers');
        this.own(() => this.pending.clear());
        this.own(() => {
            for (const owner of this.subscriptions.keys()) this.onClose(owner);
        });
    }

    start(): void {
        this.listen(OfferEvent.Submit, this.onSubmit);
        this.listen(OfferEvent.Close, this.onClose);
        this.listen(OfferEvent.OpenMonth, this.onOpenMonth);
    }

    private onOpenMonth(owner: object): void {
        if (this.subscriptions.has(owner) || this.isDisposed) return;
        const deliver = (goods: CmdGoods[]) => {
            if (this.subscriptions.get(owner) !== deliver) return;
            EventMgr.instance.emit(OfferEvent.MonthDelivered, { owner, goods } satisfies MonthDelivery);
        };
        this.subscriptions.set(owner, deliver);
        this.ports.month.listen(owner, deliver);
    }

    private onClose(owner: object): void {
        this.pending.delete(owner);
        if (this.subscriptions.delete(owner)) this.ports.month.unlisten(owner);
    }

    private async onSubmit(request: OfferRequest): Promise<void> {
        const { owner, action } = request;
        if (this.isDisposed || this.pending.has(owner)) return;
        if (action.kind === OfferAction.MonthBuy && mustTakeDailyRewardFirst(
            action.endTimeMs, action.hasDayReward, action.claimedToday, Date.now(),
        )) return this.output(request, OfferState.TakeDailyFirst);
        if (action.kind === OfferAction.MonthClaim && action.activityResId <= 0) {
            return this.output(request, OfferState.Invalid);
        }
        const day = action.kind === OfferAction.First ? claimableDayOf(action.state, action.now) : 0;
        if (action.kind === OfferAction.First && buttonStateOf(action.state, action.now) === FirstRechargeButtonState.Taken) {
            return this.output(request, OfferState.Taken);
        }
        this.pending.set(owner, request);
        let status: BattleTokenRequestResult;
        try {
            this.output(request, OfferState.Started);
            if (this.pending.get(owner) !== request) return;
            status = await this.execute(request, day);
        } catch {
            status = NetRequestStatus.Failed;
        }
        if (this.pending.get(owner) !== request) return;
        this.pending.delete(owner);
        this.output(request, status);
    }

    private execute({ action }: OfferRequest, claimDay: number): Promise<BattleTokenRequestResult> {
        const { battle, first, month, gift, total, daily } = this.ports;
        switch (action.kind) {
            case OfferAction.BattleBuy: return battle.openPlan(action.resId, action.payChannelId, this);
            case OfferAction.BattleClaim: return battle.takeReward(action.type, action.resId, action.level, this);
            case OfferAction.First:
                return claimDay ? first.claim(action.id, claimDay, this) : first.buy(action.rmb, this);
            case OfferAction.MonthBuy: return month.buy(action.type, action.payId, this);
            case OfferAction.MonthClaim: return month.claim(action.activityResId, this);
            case OfferAction.Gift: return gift.buyGift(action.id, this);
            case OfferAction.Total: return total.claim(action.activityId, action.rechargeProcess, this);
            case OfferAction.Daily:
                return action.isAcc ? daily.claimAcc(action.round, action.day, this) : daily.claimDay(action.round, action.day, this);
        }
    }

    private output(request: OfferRequest, status: OfferOutput['status']): void {
        EventMgr.instance.emit(OfferEvent.Output, { ...request, status } satisfies OfferOutput);
    }
}
