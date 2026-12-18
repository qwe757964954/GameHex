import type { ILeagueCostView } from './LeagueTable';

export const LeagueCreateEvent = {
    Intent: 'league-create:intent',
    Output: 'league-create:output',
} as const;
export enum LeagueCreateIntent {
    Name = 'name',
    Banner = 'banner',
    QuickJoin = 'quickJoin',
    Submit = 'submit',
}

export type LeagueCreateIntentEvent =
    | { readonly kind: LeagueCreateIntent.Name; readonly name: string }
    | { readonly kind: LeagueCreateIntent.Banner; readonly index: number }
    | { readonly kind: LeagueCreateIntent.QuickJoin; readonly quickJoin: boolean }
    | { readonly kind: LeagueCreateIntent.Submit; readonly name: string; readonly quickJoin: boolean };

export interface ILeagueCreateViewState {
    readonly name: string;
    readonly selectIndex: number;
    readonly quickJoin: boolean;
    readonly cost: ILeagueCostView | null;
    readonly submitting: boolean;
}
export enum LeagueCreateOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
    Joined = 'joined',
}

export type LeagueCreateOutputEvent =
    | { readonly kind: LeagueCreateOutput.Render; readonly state: ILeagueCreateViewState }
    | { readonly kind: LeagueCreateOutput.Tip; readonly text: string }
    | { readonly kind: LeagueCreateOutput.Close }
    | { readonly kind: LeagueCreateOutput.Joined };
