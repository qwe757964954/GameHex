export const LeagueTabEvent = {
    /** 入盟或创建成功后，由当前联盟容器控制器重新读取缓存。 */
    Joined: 'league-tab:joined',
    Refresh: 'league-tab:refresh',
    Output: 'league-tab:output',
} as const;
/** LeagueTabOutput 的 kind 取值。 */
export enum LeagueTabOutput {
    Page = 'page',
    Failed = 'failed',
}



export type LeagueTabOutputEvent =
    | { readonly kind: LeagueTabOutput.Page; readonly joined: boolean }
    | { readonly kind: LeagueTabOutput.Failed; readonly error: unknown };
