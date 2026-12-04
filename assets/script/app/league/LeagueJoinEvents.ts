import type { ILeagueUnionView } from './LeagueTable';

export const LeagueJoinEvent = {
    Intent: 'league-join:intent',
    Output: 'league-join:output',
} as const;
/** ILeagueJoinIntent 的 kind 取值。 */
export enum LeagueJoinIntent {
    Input = 'input',
    Search = 'search',
    QuickJoin = 'quickJoin',
    Create = 'create',
    OpenUnion = 'openUnion',
}



/**
 * 加入联盟页的一次会话意图。
 *
 * `openUnion` 直接带行视图对象（列表行 → 详情的同一份不可变数据），
 * 不带任何回调或控制器引用。
 */
export type LeagueJoinIntentEvent =
    | { readonly kind: LeagueJoinIntent.Input; readonly text: string }
    | { readonly kind: LeagueJoinIntent.Search }
    | { readonly kind: LeagueJoinIntent.QuickJoin }
    | { readonly kind: LeagueJoinIntent.Create }
    | { readonly kind: LeagueJoinIntent.OpenUnion; readonly union: ILeagueUnionView };

/** 视图只负责把控制器算好的行铺到列表上（延迟一帧由视图自己处理）。 */
export interface ILeagueJoinView {
    readonly render: (rows: readonly ILeagueUnionView[]) => void;
}
/** LeagueJoinOutput 的 kind 取值。 */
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
