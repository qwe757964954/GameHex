import type { ILeagueUnionView } from './LeagueTable';

export const LeagueJoinEvent = {
    Intent: 'league-join:intent',
    Output: 'league-join:output',
} as const;
export enum LeagueJoinIntent {
    Input = 'input',
    Search = 'search',
    QuickJoin = 'quickJoin',
    Create = 'create',
    OpenUnion = 'openUnion',
    Join = 'join',
}

export type LeagueJoinIntentEvent =
    | { readonly kind: LeagueJoinIntent.Input; readonly text: string }
    | { readonly kind: LeagueJoinIntent.Search }
    | { readonly kind: LeagueJoinIntent.QuickJoin }
    | { readonly kind: LeagueJoinIntent.Create }
    | { readonly kind: LeagueJoinIntent.OpenUnion; readonly union: ILeagueUnionView }
    | { readonly kind: LeagueJoinIntent.Join; readonly union: ILeagueUnionView };

export interface ILeagueJoinView {
    readonly render: (rows: readonly ILeagueUnionView[]) => void;
}
export enum LeagueJoinOutput {
    Render = 'render',
    Tip = 'tip',
    Joined = 'joined',
    OpenCreate = 'openCreate',
    OpenUnion = 'openUnion',
}

export type LeagueJoinOutputEvent =
    | { readonly kind: LeagueJoinOutput.Render; readonly rows: readonly ILeagueUnionView[] }
    | { readonly kind: LeagueJoinOutput.Tip; readonly text: string }
    | { readonly kind: LeagueJoinOutput.Joined }
    | { readonly kind: LeagueJoinOutput.OpenCreate }
    | { readonly kind: LeagueJoinOutput.OpenUnion; readonly union: ILeagueUnionView };
