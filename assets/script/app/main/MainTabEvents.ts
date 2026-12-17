export const MainTabEvent = {
    Warmup: 'main-tab:warmup',
    Select: 'main-tabs:select',
    Output: 'main-tabs:output',
} as const;

/** 底栏用户点击；程序跳转以 source=route 派发，不产生点击上报。 */
export interface IMainTabSelectEvent {
    readonly tab: number;
    readonly source?: 'route';
}
/** MainTabOutput 的 kind 取值。 */
export enum MainTabOutput {
    ShowPage = 'showPage',
    /** 复用主城会话内保活的领地页，不重新实例化或加载预制体。 */
    ResumePage = 'resumePage',
    RenderNav = 'renderNav',
    /** `open` 表算出新的底栏锁态（与 `RenderNav` 分开：锁态变化不需要重画页面）。 */
    FeatureLocks = 'featureLocks',
    Failed = 'failed',
}



export type MainTabOutputEvent<T = unknown> =
    | { readonly kind: MainTabOutput.ShowPage; readonly tab: number; readonly page: T }
    | { readonly kind: MainTabOutput.ResumePage; readonly tab: number }
    | { readonly kind: MainTabOutput.RenderNav; readonly tab: number }
    | {
        readonly kind: MainTabOutput.FeatureLocks;
        readonly locks: ReadonlyMap<number, import('./FeatureUnlock').FeatureLockState>;
    }
    | { readonly kind: MainTabOutput.Failed; readonly tab: number; readonly error: unknown };
