import type { IBigMapSlgReward } from './BigMapSlgRepository';
import type { IBigMapViewState, BigMapMode } from './BigMapViewState';
import type { IZCSlgBattleType, ZCBattleStart } from '../../battle/BattleStartModel';

export const BIGMAP_MOVE_HINT = '点击空地移过去；点这格取消';

export const BigMapUiEvent = { Intent: 'bigmap:ui-intent', Ready: 'bigmap:view-ready', Disposed: 'bigmap:view-disposed' } as const;
export const BigMapViewEvent = { Render: 'bigmap:render', Command: 'bigmap:view-command' } as const;
export const BIGMAP_BATTLE_READY = 'bigmap:battle-ready';

let nextBigMapEventScopeId = 0;

export function createBigMapEventScope(): string {
    nextBigMapEventScopeId += 1;
    return `bigmap-session-${nextBigMapEventScopeId}`;
}

export interface IBigMapBattleReady {
    readonly battle: ZCBattleStart;
    readonly battleType: IZCSlgBattleType;
    readonly returnHexId?: number;
}

export enum BigMapIntent {
    WorldTap = 'worldTap',
    PlotTap = 'plotTap',

    PlaceConfirm = 'placeConfirm',
    Build = 'build',
    Harvest = 'harvest',
    MoveBegin = 'moveBegin',
    VisibleCamps = 'visibleCamps',
    Mode = 'mode',
    Primary = 'primary',
    Secondary = 'secondary',
    Clear = 'clear',
    ToggleBuildMenu = 'toggleBuildMenu',
    CloseBuildMenu = 'closeBuildMenu',
    HarvestAll = 'harvestAll',
    SearchMonster = 'searchMonster',
    CampRoles = 'campRoles',
    AttackPlayer = 'attackPlayer',
}

export type BigMapIntentEvent =
    | { readonly kind: BigMapIntent.WorldTap | BigMapIntent.PlotTap; readonly hexId: number }
    | { readonly kind: BigMapIntent.AttackPlayer; readonly roleId: string }
    | { readonly kind: BigMapIntent.Build; readonly buildingKind: number }
    | { readonly kind: BigMapIntent.Harvest; readonly instanceId: number }

    | { readonly kind: BigMapIntent.MoveBegin; readonly instanceId: number }
    | { readonly kind: BigMapIntent.VisibleCamps; readonly campIds: readonly number[] }
    | { readonly kind: BigMapIntent.Mode; readonly mode: BigMapMode }
    | { readonly kind: BigMapIntent.Primary | BigMapIntent.Secondary | BigMapIntent.Clear | BigMapIntent.ToggleBuildMenu | BigMapIntent.CloseBuildMenu | BigMapIntent.HarvestAll | BigMapIntent.PlaceConfirm }

    | { readonly kind: BigMapIntent.SearchMonster | BigMapIntent.CampRoles };

export interface IBigMapIntentEvent { readonly intent: BigMapIntentEvent; readonly scope?: string }

export enum BigMapViewCommand {
    FocusWorld = 'focusWorld',
    FocusBase = 'focusBase',
    Feedback = 'feedback',
    Rewards = 'rewards',
}

export type BigMapViewCommandEvent =
    | { readonly kind: BigMapViewCommand.FocusWorld | BigMapViewCommand.FocusBase; readonly hexId: number }
    | { readonly kind: BigMapViewCommand.Feedback; readonly ok: boolean; readonly message: string }
    | { readonly kind: BigMapViewCommand.Rewards; readonly rewards: readonly IBigMapSlgReward[] };
export interface IBigMapViewCommandEvent { readonly command: BigMapViewCommandEvent; readonly scope?: string }
export interface IBigMapRenderEvent { readonly state: IBigMapViewState; readonly scope?: string }
