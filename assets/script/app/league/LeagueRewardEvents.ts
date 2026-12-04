import type { LeagueRequestResult } from './LeagueRepository';

export const LeagueRewardEvent = {
    Intent: 'league-reward:intent',
    Output: 'league-reward:output',
    Completed: 'league-reward:completed',
} as const;
/** LeagueRewardOutput 的 kind 取值。 */
export enum LeagueRewardOutput {
    Reward = 'reward',
}



/** 来源为产生输出的联盟奖励控制器。 */
export type LeagueRewardOutputEvent = {
    readonly kind: LeagueRewardOutput.Reward;
    readonly rewards: CmdGoods[];
};
/** LeagueRewardAction 的 kind 取值。 */
export enum LeagueRewardAction {
    Store = 'store',
    Bargain = 'bargain',
    Task = 'task',
    Progress = 'progress',
    Sweep = 'sweep',
}



export type LeagueRewardActionEvent =
    | { readonly kind: LeagueRewardAction.Store; readonly id: number }
    | { readonly kind: LeagueRewardAction.Bargain; readonly buy: boolean }
    | { readonly kind: LeagueRewardAction.Task; readonly resId: number }
    | { readonly kind: LeagueRewardAction.Progress; readonly subType: number }
    | { readonly kind: LeagueRewardAction.Sweep };

export interface ILeagueRewardIntent {
    readonly action: LeagueRewardActionEvent;
}

export interface ILeagueRewardCompletion {
    readonly status: LeagueRequestResult;
}
