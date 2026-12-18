import type { ILeagueDonateSnapshot } from './LeagueRepository';

export const LeagueDonateEvent = {
    Intent: 'league-donate:intent',
    Output: 'league-donate:output',
} as const;
export enum LeagueDonateIntent {
    Free = 'free',
    Coin = 'coin',
    ConfirmCoin = 'confirmCoin',
}

export type LeagueDonateIntentEvent =
    | { readonly kind: LeagueDonateIntent.Free }
    | { readonly kind: LeagueDonateIntent.Coin }
    | { readonly kind: LeagueDonateIntent.ConfirmCoin };

export interface ILeagueDonateViewState {
    readonly snapshot: ILeagueDonateSnapshot | null;
    readonly busy: boolean;
}
export enum LeagueDonateOutput {
    Render = 'render',
    Tip = 'tip',
    Reward = 'reward',
    Confirm = 'confirm',
}

export type LeagueDonateOutputEvent =
    | { readonly kind: LeagueDonateOutput.Render; readonly state: ILeagueDonateViewState }
    | { readonly kind: LeagueDonateOutput.Tip; readonly text: string }
    | { readonly kind: LeagueDonateOutput.Reward; readonly goods: CmdGoods[] }
    | { readonly kind: LeagueDonateOutput.Confirm; readonly content: string };
