import type { IMonthCardGiftView } from './MonthCardGiftTable';

export const MonthCardGiftEvent = {
    Intent: 'monthcard-gift:intent',
    Output: 'monthcard-gift:output',
} as const;

export enum MonthCardGiftIntentKind {
    Buy = 'buy',
    Claim = 'claim',
    Refresh = 'refresh',
}

export type MonthCardGiftIntentEvent =
    | { readonly kind: MonthCardGiftIntentKind.Buy; readonly plan: number }
    | { readonly kind: MonthCardGiftIntentKind.Claim; readonly plan: number }
    | { readonly kind: MonthCardGiftIntentKind.Refresh };

export interface IMonthCardGiftViewState {
    readonly views: readonly IMonthCardGiftView[];
    readonly hint: string;
    readonly busy: boolean;
}

export enum MonthCardGiftOutputKind {
    Render = 'render',
    Tip = 'tip',
    Reward = 'reward',
}

export type MonthCardGiftOutputEvent =
    | { readonly kind: MonthCardGiftOutputKind.Render; readonly state: IMonthCardGiftViewState }
    | { readonly kind: MonthCardGiftOutputKind.Tip; readonly text: string }
    | { readonly kind: MonthCardGiftOutputKind.Reward; readonly goods: CmdGoods[] };
