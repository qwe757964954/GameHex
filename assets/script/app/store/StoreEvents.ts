import type { StoreActionKind, IStoreActionContext } from './StoreActions';

export const StoreEvent = {
    /** 分段页 → 商城根页（外壳补上自己的身份后再转发）。 */
    SectionAction: 'store:section-action',
    /** 商城根页 → 控制器。 */
    Action: 'store:action',
    Output: 'store:output',
} as const;

/** 分段按钮的业务意图。 */
export interface IStoreActionEvent {
    readonly kind: StoreActionKind;
    readonly context: IStoreActionContext;
}
/** StoreOutput 的 kind 取值。 */
export enum StoreOutput {
    Failed = 'failed',
}

export type StoreOutputEvent = { readonly kind: StoreOutput.Failed; readonly error: unknown };
