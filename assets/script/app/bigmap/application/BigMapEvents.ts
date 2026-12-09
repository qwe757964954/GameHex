import type { IBigMapSlgReward } from './BigMapSlgRepository';
import type { IBigMapViewState, BigMapMode } from './BigMapViewState';
import type { IZCSlgBattleType, ZCBattleStart } from '../../battle/BattleStartModel';

export const BIGMAP_MOVE_HINT = '点击空地移过去；点这格取消';

export const BigMapUiEvent = { Intent: 'bigmap:ui-intent', Ready: 'bigmap:view-ready', Disposed: 'bigmap:view-disposed' } as const;
export const BigMapViewEvent = { Render: 'bigmap:render', Command: 'bigmap:view-command' } as const;
export const BIGMAP_BATTLE_READY = 'bigmap:battle-ready';

export interface IBigMapBattleReady {
    readonly battle: ZCBattleStart;
    readonly battleType: IZCSlgBattleType;
}
/** BigMapIntent 的 kind 取值。 */
export enum BigMapIntent {
    WorldTap = 'worldTap',
    PlotTap = 'plotTap',
    /** 放置确认：松手只吸附落点，点这颗 ✓ 才真正落位（建造 / 搬移共用）。 */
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
}



export type BigMapIntentEvent =
    | { readonly kind: BigMapIntent.WorldTap | BigMapIntent.PlotTap; readonly hexId: number }
    | { readonly kind: BigMapIntent.Build; readonly buildingKind: number }
    | { readonly kind: BigMapIntent.Harvest; readonly instanceId: number }
    /** 长按建筑：进入移建态（等效于卡片「移动」按钮，但不要求先选中）。 */
    | { readonly kind: BigMapIntent.MoveBegin; readonly instanceId: number }
    | { readonly kind: BigMapIntent.VisibleCamps; readonly campIds: readonly number[] }
    | { readonly kind: BigMapIntent.Mode; readonly mode: BigMapMode }
    | { readonly kind: BigMapIntent.Primary | BigMapIntent.Secondary | BigMapIntent.Clear | BigMapIntent.ToggleBuildMenu | BigMapIntent.CloseBuildMenu | BigMapIntent.HarvestAll | BigMapIntent.PlaceConfirm }
    /** 「探索」：选中并定位到当前可挑战、距离玩家基地最近的野怪。 */
    | { readonly kind: BigMapIntent.SearchMonster | BigMapIntent.CampRoles };

export interface IBigMapIntentEvent { readonly intent: BigMapIntentEvent }
/** BigMapViewCommand 的 kind 取值。 */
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
export interface IBigMapViewCommandEvent { readonly command: BigMapViewCommandEvent }
export interface IBigMapRenderEvent { readonly state: IBigMapViewState }
