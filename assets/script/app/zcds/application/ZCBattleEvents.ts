import type { ICmdGoodsLike } from '../../common/RewardEntries';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import type { IRankSeat, RankSeatProfiles } from '../model/ZCRankBoard';
import type { IZCSettlementOptions } from '../ui/ZCSettlementPage';

export const ZC_BATTLE_EVENTS = {
    PVE_RESULT: 'zcds:battle:pve-result',
    RUNTIME_DESTROYED: 'zcds:battle:runtime-destroyed',
    FRAME: 'zcds:battle:frame',

    RETURN_TO_MAIN: 'zcds:battle:return-to-main',

    SHOW_TIP: 'zcds:battle:show-tip',

    POPUP_COMMAND: 'zcds:battle:popup-command',

    DAMAGE_POPUP_STATE: 'zcds:battle:damage-popup-state',
} as const;

export const ZC_BATTLE_DEBUG_EVENTS = {

    ADD_GOLD: 'zcgame-debug-add-gold',
    ADD_GOLD_RESULT: 'zcgame-debug-add-gold-result',

    DRAW_CARD: 'zcgame-debug-draw-card',
    DRAW_CARD_RESULT: 'zcgame-debug-draw-card-result',
} as const;

export interface IZCDebugDrawCardIntent {
    readonly cardId: string;
    readonly count: number;
}

export interface IZCDebugDrawCardResult {
    readonly message: string;
}

export enum ZCBattlePopupPhase {
    Runtime = 'runtime',
    Settlement = 'settlement',
}

export enum ZCBattlePopupCommand {
    OpenGuide = 'openGuide',
    OpenDamage = 'openDamage',
    RefreshDamage = 'refreshDamage',
    OpenRank = 'openRank',
    CloseRuntimePopups = 'closeRuntimePopups',
    OpenSettlement = 'openSettlement',
    CloseSettlement = 'closeSettlement',
    CloseSettlementPopups = 'closeSettlementPopups',
}

export type ZCBattlePopupCommandEvent =
    | { readonly kind: ZCBattlePopupCommand.OpenGuide; readonly content: IZCGuidePreparedContent }
    | { readonly kind: ZCBattlePopupCommand.OpenDamage; readonly phase: ZCBattlePopupPhase; readonly units: readonly IZCDamageStatsUnit[]; readonly seats?: IZCDamageStatsSeats }
    | { readonly kind: ZCBattlePopupCommand.RefreshDamage; readonly units: readonly IZCDamageStatsUnit[] }
    | { readonly kind: ZCBattlePopupCommand.OpenRank; readonly seats: readonly IRankSeat[]; readonly profiles: RankSeatProfiles }
    | { readonly kind: ZCBattlePopupCommand.CloseRuntimePopups }
    | { readonly kind: ZCBattlePopupCommand.OpenSettlement; readonly options: IZCSettlementOptions; readonly playOutcome: boolean }
    | { readonly kind: ZCBattlePopupCommand.CloseSettlement; readonly reason: 'manual' | 'force' }
    | { readonly kind: ZCBattlePopupCommand.CloseSettlementPopups };

export interface IZCBattleDamagePopupState {
    readonly phase: ZCBattlePopupPhase;
    readonly open: boolean;
}

export interface IZCBattleResult {
    readonly victory: boolean;

    readonly goods?: readonly ICmdGoodsLike[];
}

export interface IZCBattleShowTip { readonly message: string; }

export interface IZCBattleFrame { readonly dt: number; }
