import type { TowerViewState } from './TowerModel';

export const TowerEvent = { Intent: 'tower.intent', Output: 'tower.output' } as const;
export type TowerIntent =
    | { readonly kind: 'select' | 'slot'; readonly index: number }
    | { readonly kind: 'retry' | 'level' | 'grade' | 'deployment' };
export type TowerOutput =
    | { readonly kind: 'render'; readonly state: TowerViewState | null; readonly pending: boolean }
    | { readonly kind: 'tip'; readonly text: string };
