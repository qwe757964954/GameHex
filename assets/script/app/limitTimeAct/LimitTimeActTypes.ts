import type { IRewardAmount } from '../../core/types/Reward';

export enum LimitTimeTab {
    Task = 0,
    DayGift = 1,
    LimitBuy = 2,
}

export enum LimitTimeTaskState {
    Undone = 0,
    Finish = 1,
    Rewarded = 2,
}

export type ILimitTimeReward = IRewardAmount;

export interface ILimitTimeTaskRow {
    readonly resId: number;
    readonly name: string;
    readonly sort: number;
    readonly desc: string;
    readonly targetType: number;
    readonly count: number;
    readonly rewards: readonly ILimitTimeReward[];
}

export interface ILimitTimeTaskState {
    readonly resId: number;
    readonly count: number;
    readonly state: number;
}

export interface ILimitTimeGoodsRow {
    readonly resId: number;
    readonly title: string;
    readonly desc: string;
    readonly rewards: readonly ILimitTimeReward[];
    readonly priceType: number;
    readonly cost: number;
    readonly count: number;
    readonly discount: number;
}

export interface ILimitTimeGoodsState {
    readonly resId: number;
    readonly times: number;
}

export interface ILimitTimeActMeta {
    readonly id: string;
    readonly type: number;
    readonly jsonNames: readonly string[];
    readonly endTime: number;
    readonly title: string;
    readonly icon: string;
}

export interface ILimitTimeActConfig {
    readonly tasks: readonly ILimitTimeTaskRow[];
    readonly dayGifts: readonly ILimitTimeGoodsRow[];
    readonly limitBuys: readonly ILimitTimeGoodsRow[];
}

export interface ILimitTimeActData {
    readonly tasks: readonly ILimitTimeTaskState[];
    readonly dayGifts: readonly ILimitTimeGoodsState[];
    readonly limitBuys: readonly ILimitTimeGoodsState[];
}

export interface ILimitTimeActSnapshot {
    readonly meta: ILimitTimeActMeta;
    readonly config: ILimitTimeActConfig;
    readonly data: ILimitTimeActData;
}