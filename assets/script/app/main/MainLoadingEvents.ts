export const MAIN_LOADING_EVENTS = {
    PROGRESS: 'main-loading:progress',
    FAILED: 'main-loading:failed',
} as const;

export interface IMainLoadingProgress {
    readonly ratio: number;
    readonly message: string;
}
