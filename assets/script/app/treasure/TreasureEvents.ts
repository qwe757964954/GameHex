import type { SpriteFrame } from 'cc';
import type { ITreasureCard, TreasureDetail, TreasureTab } from './TreasureModel';

export enum TreasureEvent {
    Intent = 'treasure-intent',
    Output = 'treasure-output',
}

export type TreasureIntent =
    | { readonly kind: 'select'; readonly id: number }
    | { readonly kind: 'tab'; readonly tab: TreasureTab }
    | { readonly kind: 'back' | 'submit' | 'retry' };

export interface ITreasureViewState {
    readonly cards: readonly ITreasureCard[];
    readonly detail: TreasureDetail | null;
    readonly names: ReadonlyMap<number, string>;
    readonly pending: boolean;
    readonly loading: boolean;
    readonly awaitingSync: boolean;
    readonly error: string;
}

export type TreasureOutput =
    | { readonly kind: 'render'; readonly state: ITreasureViewState; readonly icons: ReadonlyMap<string, SpriteFrame> }
    | { readonly kind: 'tip'; readonly text: string }
    | { readonly kind: 'close' };
