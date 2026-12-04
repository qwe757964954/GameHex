export const LeagueEditEvent = {
    Intent: 'league-edit:intent',
    Output: 'league-edit:output',
} as const;
/** ILeagueEditIntent 的 kind 取值。 */
export enum LeagueEditIntent {
    Change = 'change',
    Submit = 'submit',
}



/** change 同步草稿，submit 提交当前输入原文。 */
export interface ILeagueEditIntent {
    readonly kind: LeagueEditIntent.Change | LeagueEditIntent.Submit;
    readonly content: string;
}

export interface ILeagueEditViewState {
    readonly content: string;
    readonly submitting: boolean;
}
/** LeagueEditOutput 的 kind 取值。 */
export enum LeagueEditOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
}



/** 来源为产生输出的联盟编辑控制器。 */
export type LeagueEditOutputEvent =
    | { readonly kind: LeagueEditOutput.Render; readonly state: ILeagueEditViewState }
    | { readonly kind: LeagueEditOutput.Tip; readonly text: string }
    | { readonly kind: LeagueEditOutput.Close };
