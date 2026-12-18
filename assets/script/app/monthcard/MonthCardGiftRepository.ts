import type { INetRequestStatus } from '../../core/types/NetResult';
import { toMillis } from '../../core/time/TimeMs';
import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { ACTIVITY_TABLE, ITEM_TABLE, MONTH_CARD_ACT_PLAN_TABLE, PAY_CHANNEL_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { readRefRows } from '../common/TableRead';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import {
    RequestMonthCardBuy,
    RequestTakeMonthCardReward,
} from './RequestMonthCardMsg';
import {
    buildGifts,
    buildPriceResolver,
    buildRewardMeta,
    buildStates,
} from './MonthCardGiftTable';
import type { IMonthCardGiftSnapshot } from './MonthCardGiftTable';

export type MonthCardRequestResult = INetRequestStatus;

export interface IMonthCardGiftRepository {
    load(nowMs?: number): Promise<IMonthCardGiftSnapshot>;
    buy(type: number, payId: number, caller?: object): Promise<MonthCardRequestResult>;
    claim(activityResId: number, caller?: object): Promise<MonthCardRequestResult>;
    listen(caller: object, onReward: (goods: CmdGoods[]) => void): void;
    unlisten(caller: object): void;
}

const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

export class RuntimeMonthCardGiftRepository implements IMonthCardGiftRepository {
    private readonly listeners = new Map<object, (goods: CmdGoods[]) => void>();

    private broadcaster: object | null = null;

    async load(nowMs: number = Date.now()): Promise<IMonthCardGiftSnapshot> {
        const [planRows, payRows, roleRows, itemRows, activityRows] = await Promise.all([
            readRows(MONTH_CARD_ACT_PLAN_TABLE),
            readRows(PAY_CHANNEL_TABLE),
            readRows(ROLE_PROPERTY_TABLE),
            readRows(ITEM_TABLE),
            readRows(ACTIVITY_TABLE),
        ]);

        const rewardMeta = buildRewardMeta(roleRows, itemRows);
        const gifts = buildGifts(planRows, buildPriceResolver(payRows), rewardMeta);

        return {
            gifts,
            states: buildStates(CacheMgr.instance.getTlCmdActivity(), activityRows),
            endTimes: this.readEndTimes(),
            now: nowMs,
        };
    }

    private readEndTimes(): Map<number, number> {
        const map = new Map<number, number>();
        for (const row of CacheMgr.instance.getTlCmdCardCache()) {
            if (row.resId <= 0) continue;
            const endMs = toMillis(row.endTime);
            if (endMs > 0) map.set(row.resId, endMs);
        }
        return map;
    }

    async buy(type: number, payId: number, caller?: object): Promise<MonthCardRequestResult> {
        let ret = false;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestMonthCardBuy({ res_Id: type }, caller, (rsp) => { ret = rsp?.ret === true; }),
                { tag: 'MonthCardGift' },
            );
            if (status !== NetRequestStatus.Ok) return status;
        } catch (error) {
            console.warn('[MonthCardGift] 购买请求失败', error);
            return NetRequestStatus.Failed;
        }
        if (!ret) return NetRequestStatus.Failed;
        FW.pay(payId, 'common', 0);
        return NetRequestStatus.Ok;
    }

    async claim(activityResId: number, caller?: object): Promise<MonthCardRequestResult> {
        let responded = false;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestTakeMonthCardReward(
                    { resId: activityResId },
                    caller,
                    (rsp) => {
                        responded = true;
                        const goods = rsp?.tlReward;
                        if (goods && goods.length > 0) FW.ShowReward(goods);
                    },
                ),
                { tag: 'MonthCardGift' },
            );
            if (status !== NetRequestStatus.Ok) return status;
        } catch (error) {
            console.warn('[MonthCardGift] 领取每日奖励请求失败', error);
            return NetRequestStatus.Failed;
        }
        return responded ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    listen(caller: object, onReward: (goods: CmdGoods[]) => void): void {
        this.listeners.set(caller, onReward);
        if (this.broadcaster) return;
        this.broadcaster = {};
        GameNet.instance.addEvent('CmdCardBuyBroMsg', this.broadcaster, (msg: { tlRewards?: CmdGoods[] }) => {
            const rewards = msg?.tlRewards;
            const goods: CmdGoods[] = Array.isArray(rewards) ? rewards : [];
            for (const fn of this.listeners.values()) fn(goods);
        });
    }

    unlisten(caller: object): void {
        this.listeners.delete(caller);
        if (this.listeners.size === 0 && this.broadcaster) {
            GameNet.instance.removeCallerEvent(this.broadcaster);
            this.broadcaster = null;
        }
    }
}

export const monthCardGiftRepository: IMonthCardGiftRepository = new RuntimeMonthCardGiftRepository();
