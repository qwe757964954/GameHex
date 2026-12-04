import type { ILeagueDonateSnapshot } from './LeagueRepository';

export const LeagueDonateEvent = {
    Intent: 'league-donate:intent',
    Output: 'league-donate:output',
} as const;
/** ILeagueDonateIntent 的 kind 取值。 */
export enum LeagueDonateIntent {
    Free = 'free',
    Coin = 'coin',
    ConfirmCoin = 'confirmCoin',
}



/**
 * 一次捐献弹窗会话的意图。
 *
 * 三种意图都不带回调；`confirmCoin` 由确认弹窗确定后派发。
 */
export type LeagueDonateIntentEvent =
    | { readonly kind: LeagueDonateIntent.Free }
    | { readonly kind: LeagueDonateIntent.Coin }
    | { readonly kind: LeagueDonateIntent.ConfirmCoin };

export interface ILeagueDonateViewState {
    /** 首屏读快照未回来时为 `null`，视图保持 prefab 静态稿。 */
    readonly snapshot: ILeagueDonateSnapshot | null;
    /** 写请求在飞（防连点）。 */
    readonly busy: boolean;
}
/** LeagueDonateOutput 的 kind 取值。 */
export enum LeagueDonateOutput {
    Render = 'render',
    Tip = 'tip',
    Reward = 'reward',
    Confirm = 'confirm',
}



/** 来源为产生输出的联盟捐献控制器。 */
export type LeagueDonateOutputEvent =
    | { readonly kind: LeagueDonateOutput.Render; readonly state: ILeagueDonateViewState }
    | { readonly kind: LeagueDonateOutput.Tip; readonly text: string }
    | { readonly kind: LeagueDonateOutput.Reward; readonly goods: CmdGoods[] }
    | { readonly kind: LeagueDonateOutput.Confirm; readonly content: string };
