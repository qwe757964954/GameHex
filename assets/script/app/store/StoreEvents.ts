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

export type StoreOutput = { readonly kind: 'failed'; readonly error: unknown };
