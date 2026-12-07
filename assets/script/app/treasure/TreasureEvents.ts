import type { SpriteFrame } from 'cc';
import type { ITreasureCard, TreasureDetail, TreasureTab } from './TreasureModel';

export enum TreasureEvent {
    Intent = 'treasure-intent',
    Output = 'treasure-output',
}

/** TreasureIntent 的 kind 取值。 */
export enum TreasureIntent {
    Select = 'select',
    Tab = 'tab',
    Back = 'back',
    Submit = 'submit',
    Retry = 'retry',
}

export type TreasureIntentEvent =
    | { readonly kind: TreasureIntent.Select; readonly id: number }
    | { readonly kind: TreasureIntent.Tab; readonly tab: TreasureTab }
    | { readonly kind: TreasureIntent.Back | TreasureIntent.Submit | TreasureIntent.Retry };

export interface ITreasureViewState {
    readonly cards: readonly ITreasureCard[];
    readonly detail: TreasureDetail | null;
    readonly names: ReadonlyMap<number, string>;
    readonly pending: boolean;
    readonly loading: boolean;
    readonly awaitingSync: boolean;
    readonly error: string;
}

/** TreasureOutput 的 kind 取值。 */
export enum TreasureOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
}

export type TreasureOutputEvent =
    | { readonly kind: TreasureOutput.Render; readonly state: ITreasureViewState; readonly icons: ReadonlyMap<string, SpriteFrame> }
    | { readonly kind: TreasureOutput.Tip; readonly text: string }
    | { readonly kind: TreasureOutput.Close };
