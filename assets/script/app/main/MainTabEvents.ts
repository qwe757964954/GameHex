export const MainTabEvent = {
    Warmup: 'main-tab:warmup',
    Select: 'main-tabs:select',
    Output: 'main-tabs:output',
} as const;

/** 底栏用户点击；owner 为宿主实例，程序跳转以 source=route 派发，不产生点击上报。 */
export interface IMainTabSelectEvent {
    readonly tab: number;
    readonly source?: 'route';
}
/** MainTabOutput 的 kind 取值。 */
export enum MainTabOutput {
    ShowPage = 'showPage',
    RenderNav = 'renderNav',
    Failed = 'failed',
}



export type MainTabOutputEvent<T = unknown> =
    | { readonly kind: MainTabOutput.ShowPage; readonly tab: number; readonly page: T }
    | { readonly kind: MainTabOutput.RenderNav; readonly tab: number }
    | { readonly kind: MainTabOutput.Failed; readonly tab: number; readonly error: unknown };
