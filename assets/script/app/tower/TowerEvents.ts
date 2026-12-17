import type { TowerGrowthTab, TowerGrowthView, TowerViewState } from './TowerModel';
import type { SpriteFrame } from 'cc';
import type { RecruitAction, RecruitViewState } from './TowerRecruitModel';

export const TowerEvent = { Intent: 'tower.intent', Output: 'tower.output' } as const;
/** TowerIntent 的 kind 取值。 */
export enum TowerIntent {
    Select = 'select',
    FormationCard = 'formationCard',
    Slot = 'slot',
    SaveFormation = 'saveFormation',
    DiscardFormation = 'discardFormation',
    Retry = 'retry',
    Level = 'level',
    Grade = 'grade',
    GrowthTab = 'growthTab',
    ConfirmGrowth = 'confirmGrowth',
    CloseGrowth = 'closeGrowth',
    Recruit = 'recruit',
}

export type TowerIntentEvent =
    | { readonly kind: TowerIntent.Recruit; readonly action: RecruitAction }
    | { readonly kind: TowerIntent.GrowthTab; readonly tab: TowerGrowthTab }
    | { readonly kind: TowerIntent.Select | TowerIntent.FormationCard | TowerIntent.Slot; readonly index: number }
    | { readonly kind: TowerIntent.Retry | TowerIntent.Level | TowerIntent.Grade | TowerIntent.ConfirmGrowth
        | TowerIntent.CloseGrowth | TowerIntent.SaveFormation | TowerIntent.DiscardFormation };
/** TowerOutput 的 kind 取值。 */
export enum TowerOutput {
    Render = 'render',
    Tip = 'tip',
}

export type TowerOutputEvent =
    | { readonly kind: TowerOutput.Render; readonly state: TowerViewState | null; readonly pending: boolean;
        readonly recruit: RecruitViewState | null; readonly art: RecruitArt | null;
        readonly growth: TowerGrowthView | null }
    | { readonly kind: TowerOutput.Tip; readonly text: string };

export interface RecruitArt {
    readonly forge: SpriteFrame;
    readonly blueprint: SpriteFrame;
    readonly gold: SpriteFrame;
}
