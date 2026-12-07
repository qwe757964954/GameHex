import type { LeagueRequestResult } from './LeagueRepository';

export interface ILeagueRewardChannel {
    readonly intent: string;
    readonly output: string;
    readonly completed: string;
}

function rewardChannel(scope: string): ILeagueRewardChannel {
    return {
        intent: `league-reward:${scope}:intent`,
        output: `league-reward:${scope}:output`,
        completed: `league-reward:${scope}:completed`,
    };
}

export const LeagueRewardEvent = {
    Store: rewardChannel('store'),
    Discount: rewardChannel('discount'),
    Task: rewardChannel('task'),
    NorthReward: rewardChannel('north-reward'),
    NorthExpedition: rewardChannel('north-expedition'),
} as const;
/** LeagueRewardOutput 的 kind 取值。 */
export enum LeagueRewardOutput {
    Reward = 'reward',
}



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
