import { EventMgr } from '../../framework/event/EventMgr';
import type { IFirstRechargeState } from '../firstRecharge/FirstRechargeTable';
import type { BattleTokenRequestResult } from '../battletoken/BattleTokenRepository';

export const OfferEvent = {
    Submit: 'main-offer:submit',
    OpenMonth: 'main-offer:open-month',
    MonthDelivered: 'main-offer:month-delivered',
    Close: 'main-offer:close',
    Output: 'main-offer:output',
} as const;

export enum OfferAction {
    BattleBuy = 'battleBuy',
    BattleClaim = 'battleClaim',
    First = 'first',
    MonthBuy = 'monthBuy',
    MonthClaim = 'monthClaim',
    Gift = 'gift',
    Total = 'total',
    Daily = 'daily',
}

export type OfferIntent = Readonly<
    | { kind: OfferAction.BattleBuy; resId: number; payChannelId: number }
    | { kind: OfferAction.BattleClaim; type: number; resId: number; level: number }
    | { kind: OfferAction.First; id: number; rmb: number; now: number; state: IFirstRechargeState | undefined }
    | { kind: OfferAction.MonthBuy; type: number; payId: number; hasDayReward: boolean; endTimeMs: number; claimedToday: boolean }
    | { kind: OfferAction.MonthClaim; activityResId: number }
    | { kind: OfferAction.Gift; id: number }
    | { kind: OfferAction.Total; activityId: number; rechargeProcess: number }
    | { kind: OfferAction.Daily; round: number; day: number; isAcc: boolean }
>;

export enum OfferState {
    Started = 'started',
    Taken = 'taken',
    TakeDailyFirst = 'takeDailyFirst',
    Invalid = 'invalid',
}

export interface MonthDelivery {
    readonly owner: object;
    readonly goods: CmdGoods[];
}

export interface OfferRequest {
    readonly owner: object;
    readonly action: OfferIntent;
}

export interface OfferOutput extends OfferRequest {
    readonly status: OfferState | BattleTokenRequestResult;
}

export function submitOffer(owner: object, action: OfferIntent): void {
    EventMgr.instance.emit(OfferEvent.Submit, { owner, action } satisfies OfferRequest);
}
