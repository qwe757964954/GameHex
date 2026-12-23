import type { SpriteFrame } from 'cc';
import type { TowerViewState } from './TowerModel';
import type { RecruitAction, RecruitViewState } from './TowerRecruitModel';

export const TowerRecruitEvent = { Intent: 'towerRecruit.intent', Output: 'towerRecruit.output' } as const;

export enum TowerRecruitIntent {
    Select = 'select',
    Retry = 'retry',
    Action = 'action',
    Tower = 'tower',
}

export type TowerRecruitIntentEvent =
    | { readonly kind: TowerRecruitIntent.Select; readonly index: number }
    | { readonly kind: TowerRecruitIntent.Action; readonly action: RecruitAction }
    | { readonly kind: TowerRecruitIntent.Retry | TowerRecruitIntent.Tower };

export enum TowerRecruitOutput {
    Render = 'render',
    Tip = 'tip',
    OpenTower = 'openTower',
}

export type TowerRecruitOutputEvent =
    | { readonly kind: TowerRecruitOutput.Render; readonly state: TowerViewState | null; readonly pending: boolean;
        readonly recruit: RecruitViewState | null; readonly art: RecruitArt | null }
    | { readonly kind: TowerRecruitOutput.OpenTower; readonly towerId: number }
    | { readonly kind: TowerRecruitOutput.Tip; readonly text: string };

export interface RecruitArt {
    readonly forge: SpriteFrame;
    readonly blueprint: SpriteFrame;
    readonly gold: SpriteFrame;
}

export interface ITowerRecruitOpenData {
    readonly towerId?: number;
}