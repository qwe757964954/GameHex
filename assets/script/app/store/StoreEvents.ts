import type { StoreActionKind, IStoreActionContext } from './StoreActions';

export const StoreEvent = {
    Action: 'store:action',
    Output: 'store:output',
} as const;

export interface IStoreActionEvent {
    readonly kind: StoreActionKind;
    readonly context: IStoreActionContext;
}
export enum StoreOutput {
    Failed = 'failed',
}

export type StoreOutputEvent = { readonly kind: StoreOutput.Failed; readonly error: unknown };
