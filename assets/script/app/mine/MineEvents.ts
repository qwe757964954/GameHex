import type { MineViewState } from './model/MineModel';

export const MineEvent = { Intent: 'mine.intent', Output: 'mine.output' } as const;

/** MineIntent 的 kind 取值。 */
export enum MineIntent {
    Submit = 'submit',
    Retry = 'retry',
}

export type MineIntentEvent = {
    readonly kind: MineIntent.Submit | MineIntent.Retry;
};

/** MineOutput 的 kind 取值。 */
export enum MineOutput {
    Render = 'render',
    Tip = 'tip',
}

export type MineOutputEvent =
    | { readonly kind: MineOutput.Render; readonly state: MineViewState | null; readonly pending: boolean }
    | { readonly kind: MineOutput.Tip; readonly text: string };
