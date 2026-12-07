import type { TowerViewState } from './TowerModel';

export const TowerEvent = { Intent: 'tower.intent', Output: 'tower.output' } as const;
/** TowerIntent 的 kind 取值。 */
export enum TowerIntent {
    Select = 'select',
    Slot = 'slot',
    Retry = 'retry',
    Level = 'level',
    Grade = 'grade',
    Deployment = 'deployment',
}

export type TowerIntentEvent =
    | { readonly kind: TowerIntent.Select | TowerIntent.Slot; readonly index: number }
    | { readonly kind: TowerIntent.Retry | TowerIntent.Level | TowerIntent.Grade | TowerIntent.Deployment };
/** TowerOutput 的 kind 取值。 */
export enum TowerOutput {
    Render = 'render',
    Tip = 'tip',
}

export type TowerOutputEvent =
    | { readonly kind: TowerOutput.Render; readonly state: TowerViewState | null; readonly pending: boolean }
    | { readonly kind: TowerOutput.Tip; readonly text: string };
