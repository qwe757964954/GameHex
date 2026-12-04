import type { WallTab, WallViewState } from './model/WallModel';

export const WallEvent = { Intent: 'wall.intent', Output: 'wall.output' } as const;

export type WallIntent =
    | { readonly kind: 'tab'; readonly tab: WallTab }
    | { readonly kind: 'skill' | 'preview' | 'item'; readonly id: number }
    | { readonly kind: 'upgrade' | 'upgradeSkin' | 'equip' | 'retry' };

export type WallOutput =
    | { readonly kind: 'render'; readonly state: WallViewState | null; readonly pending: boolean }
    | { readonly kind: 'tip'; readonly text: string }
    | { readonly kind: 'item'; readonly id: number };