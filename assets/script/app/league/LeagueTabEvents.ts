export const LeagueTabEvent = {
    Joined: 'league-tab:joined',
    Refresh: 'league-tab:refresh',
    Output: 'league-tab:output',
} as const;
export enum LeagueTabOutput {
    Page = 'page',
    Failed = 'failed',
}

export type LeagueTabOutputEvent =
    | { readonly kind: LeagueTabOutput.Page; readonly joined: boolean }
    | { readonly kind: LeagueTabOutput.Failed; readonly error: unknown };
