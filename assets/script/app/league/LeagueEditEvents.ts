export const LeagueEditEvent = {
    Intent: 'league-edit:intent',
    Output: 'league-edit:output',
} as const;
export enum LeagueEditIntent {
    Change = 'change',
    Submit = 'submit',
}

export interface ILeagueEditIntent {
    readonly kind: LeagueEditIntent.Change | LeagueEditIntent.Submit;
    readonly content: string;
}

export interface ILeagueEditViewState {
    readonly content: string;
    readonly submitting: boolean;
}
export enum LeagueEditOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
}

export type LeagueEditOutputEvent =
    | { readonly kind: LeagueEditOutput.Render; readonly state: ILeagueEditViewState }
    | { readonly kind: LeagueEditOutput.Tip; readonly text: string }
    | { readonly kind: LeagueEditOutput.Close };
