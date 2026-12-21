export const MainTabEvent = {
    Warmup: 'main-tab:warmup',
    Select: 'main-tabs:select',
    Output: 'main-tabs:output',
} as const;

export interface IMainTabSelectEvent {
    readonly tab: number;
    readonly source?: 'route';
}
export enum MainTabOutput {
    ShowPage = 'showPage',
    ResumePage = 'resumePage',
    RenderNav = 'renderNav',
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
