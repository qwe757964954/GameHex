import type { IZCRallyAutoJoin } from '../../zcds/application/ZCGameEntry';
import type { IBigMapSlgReward } from './BigMapSlgRepository';
import type { IBigMapViewState, BigMapMode } from './BigMapViewState';
import type { IZCSlgBattleType, ZCBattleStart } from '../../battle/BattleStartModel';

export const BIGMAP_MOVE_HINT = '点击空地移过去；点这格取消';

export const BigMapUiEvent = { Intent: 'bigmap:ui-intent', Ready: 'bigmap:view-ready', Disposed: 'bigmap:view-disposed' } as const;
export const BigMapViewEvent = { Render: 'bigmap:render', Command: 'bigmap:view-command' } as const;
export const BIGMAP_BATTLE_READY = 'bigmap:battle-ready';
export const BIGMAP_OPEN_RALLY = 'bigmap:open-rally';
export const BIGMAP_OPEN_RALLY_LIST = 'bigmap:open-rally-list';
export const BIGMAP_OPEN_RALLY_AUTO_JOIN = 'bigmap:open-rally-auto-join';
export const BIGMAP_EDIT_LINEUP = 'bigmap:edit-lineup';

let nextBigMapEventScopeId = 0;

export function createBigMapEventScope(): string {
    nextBigMapEventScopeId += 1;
    return `bigmap-session-${nextBigMapEventScopeId}`;
}

export interface IBigMapBattleReady {
    readonly battle: ZCBattleStart;
    readonly battleType: IZCSlgBattleType;
    readonly returnHexId?: number;
    readonly rally?: boolean;
    readonly rallyAutoJoin?: IZCRallyAutoJoin;
}

export interface IBigMapOpenRally {
    readonly monsterId: number;
    readonly instanceId: number;
    readonly scope?: string;
}

export interface IBigMapOpenRallyPanel {
    readonly scope?: string;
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
    ViewBaseDefense = 'viewBaseDefense',
    EnterOtherBase = 'enterOtherBase',
    AttackOtherBase = 'attackOtherBase',
    OpenRallyList = 'openRallyList',
    OpenRallyAutoJoin = 'openRallyAutoJoin',
    /** 「迁城」按钮点击后先由页面弹通用确认弹窗，确定再发 Primary。 */
    ConfirmCampMove = 'confirmCampMove',
    /** 详情弹窗「出战阵容」条：请求打开发出阵容编辑。 */
    EditLineup = 'editLineup',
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

    | { readonly kind: BigMapIntent.SearchMonster | BigMapIntent.CampRoles }
    | { readonly kind: BigMapIntent.ViewBaseDefense | BigMapIntent.EnterOtherBase | BigMapIntent.AttackOtherBase }
    | { readonly kind: BigMapIntent.OpenRallyList | BigMapIntent.OpenRallyAutoJoin | BigMapIntent.ConfirmCampMove | BigMapIntent.EditLineup };

export interface IBigMapIntentEvent { readonly intent: BigMapIntentEvent; readonly scope?: string }

export enum BigMapViewCommand {
    FocusWorld = 'focusWorld',
    FocusBase = 'focusBase',
    Feedback = 'feedback',
    Rewards = 'rewards',
    CampMoveBuilt = 'campMoveBuilt',
}

export type BigMapViewCommandEvent =
    | { readonly kind: BigMapViewCommand.FocusWorld | BigMapViewCommand.FocusBase; readonly hexId: number }
    | { readonly kind: BigMapViewCommand.Feedback; readonly ok: boolean; readonly message: string }
    | { readonly kind: BigMapViewCommand.Rewards; readonly rewards: readonly IBigMapSlgReward[] }
    | { readonly kind: BigMapViewCommand.CampMoveBuilt; readonly hexId: number };
export interface IBigMapViewCommandEvent { readonly command: BigMapViewCommandEvent; readonly scope?: string }
export interface IBigMapRenderEvent { readonly state: IBigMapViewState; readonly scope?: string }
