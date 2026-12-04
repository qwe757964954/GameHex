import type { ILeagueCostView } from './LeagueTable';

export const LeagueCreateEvent = {
    Intent: 'league-create:intent',
    Output: 'league-create:output',
} as const;
/** ILeagueCreateIntent 的 kind 取值。 */
export enum LeagueCreateIntent {
    Name = 'name',
    Banner = 'banner',
    QuickJoin = 'quickJoin',
    Submit = 'submit',
}



/**
 * 一次创建弹窗会话的意图。
 *
 * 意图只带输入原文、下标或勾选态，
 * **不带回调、不带控制器引用**（见 `docs/agent/MVC设计规范.md`）。
 */
export type LeagueCreateIntentEvent =
    | { readonly kind: LeagueCreateIntent.Name; readonly name: string }
    | { readonly kind: LeagueCreateIntent.Banner; readonly index: number }
    | { readonly kind: LeagueCreateIntent.QuickJoin; readonly quickJoin: boolean }
    | { readonly kind: LeagueCreateIntent.Submit; readonly name: string; readonly quickJoin: boolean };

/** 控制器推给视图的首屏 / 每次状态变化；视图只按它绝对赋值。 */
export interface ILeagueCreateViewState {
    readonly name: string;
    readonly selectIndex: number;
    readonly quickJoin: boolean;
    /** 首屏读表未回来时为 `null`，此时视图不动消耗项。 */
    readonly cost: ILeagueCostView | null;
    readonly submitting: boolean;
}
/** LeagueCreateOutput 的 kind 取值。 */
export enum LeagueCreateOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
    Joined = 'joined',
}



/** 来源为产生输出的联盟创建控制器。 */
export type LeagueCreateOutputEvent =
    | { readonly kind: LeagueCreateOutput.Render; readonly state: ILeagueCreateViewState }
    | { readonly kind: LeagueCreateOutput.Tip; readonly text: string }
    | { readonly kind: LeagueCreateOutput.Close }
    | { readonly kind: LeagueCreateOutput.Joined };
