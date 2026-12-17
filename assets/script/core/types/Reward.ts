export interface IRewardAmount {
    readonly resId: number;
    readonly number: number;
}

export interface IResGoodsInfo {
    readonly name: string;
    readonly quality: number;
    readonly icon: string;
    readonly iconIsPath: boolean;
}

export type IRewardGoodsInfo = IResGoodsInfo;
