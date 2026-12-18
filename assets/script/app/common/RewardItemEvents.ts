export const REWARD_ITEM_DETAIL_INTENT = 'reward-item:detail';

export interface IRewardItemDetailIntent {
    readonly resId: number;
}

export const REWARD_GEM_DETAIL_INTENT = 'reward-item:gem-detail';

export interface IRewardGemDetailIntent {
    readonly gemId: string;
}
