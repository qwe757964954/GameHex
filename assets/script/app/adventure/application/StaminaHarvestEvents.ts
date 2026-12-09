import type { IStaminaHarvestState } from '../model/StaminaHarvest';

export enum StaminaHarvestEvent {
    Claim = 'stamina-harvest:claim',
    Output = 'stamina-harvest:output',
}

/** id=null 领取全部。各事件携带打开该弹窗的视图实例作为来源。 */
export type StaminaHarvestClaim = string | null;

export enum StaminaHarvestOutput {
    Render = 'render',
    Reward = 'reward',
    Tip = 'tip',
}

export type StaminaHarvestOutputEvent = { readonly source: object } & (
    | { readonly kind: StaminaHarvestOutput.Render; readonly state: IStaminaHarvestState | null }
    | { readonly kind: StaminaHarvestOutput.Reward; readonly amount: number }
    | { readonly kind: StaminaHarvestOutput.Tip; readonly text: string }
);

export const STAMINA_HARVEST_TEXT = {
    loading: '正在加载农场…',
    loadFailed: '农场加载失败，请重新打开',
    offline: '网络已断开，请稍后重试',
    unconfirmed: '领取结果未确认，请稍后重试',
    noReward: '没有可领取的体力',
    claiming: '领取中…',
    claimAll: '领取全部',
    readyAmount: '可领体力',
    harvest: '点收成',
    untilReady: '后完成',
    untilExpired: '后过期',
} as const;
