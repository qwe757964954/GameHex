import type { ICmdGoodsLike } from '../../common/RewardEntries';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import type { IRankSeat, RankSeatProfiles } from '../model/ZCRankBoard';
import type { IZCSettlementOptions } from '../ui/ZCSettlementPage';

// 单局运行期与结算事件；订阅方随当前对局会话或组合层生命周期解绑。
export const ZC_BATTLE_EVENTS = {
    PVE_RESULT: 'zcds:battle:pve-result',
    RUNTIME_DESTROYED: 'zcds:battle:runtime-destroyed',
    FRAME: 'zcds:battle:frame',
    /** 请求回主界面；组合层用本局入口恢复目标页和焦点。*/
    RETURN_TO_MAIN: 'zcds:battle:return-to-main',
    /** 单向提示，不带回调。*/
    SHOW_TIP: 'zcds:battle:show-tip',
    /** 展示型弹窗命令（由组合层托管开启、刷新、关闭与迟到回收）。*/
    POPUP_COMMAND: 'zcds:battle:popup-command',
    /** 战斗统计弹窗开关状态回告（视图打开完成或关闭时通知对应控制器）。*/
    DAMAGE_POPUP_STATE: 'zcds:battle:damage-popup-state',
} as const;

/** GM / 调试专用事件（放在 application 契约层，避免 GM 依赖 zcds/view）。*/
export const ZC_BATTLE_DEBUG_EVENTS = {
    /** GM：增加本局我方金币，payload 为数量；同步返回 ADD_GOLD_RESULT（message）。*/
    ADD_GOLD: 'zcgame-debug-add-gold',
    ADD_GOLD_RESULT: 'zcgame-debug-add-gold-result',
    /** GM：设置本局我方后续翻格的指定卡；同步返回 DRAW_CARD_RESULT。*/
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
/** ZCBattlePopupCommand 的 kind 取值。 */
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

/** 只有 PVE 发服务端结算；同一会话的重复结果只回写一次。*/
export interface IZCBattleResult {
    readonly victory: boolean;
    /**
     * 本局服务端下发的物品（`CmdBattleResultBroMsg` 解出来的那份）。
     *
     * 领地巡逻宝箱回图时要靠它重播开箱与读条
     * （见 `TerritoryModel.applyStoredBattleResult` / `TerritoryMonsterBoxSettle`）；
     * 缺省表示广播没带内容，结算照旧，只是没有物品可播。
     */
    readonly goods?: readonly ICmdGoodsLike[];
}

export interface IZCBattleShowTip { readonly message: string; }

/** 引擎只给帧脉冲，由当前对局运行控制器消费。*/
export interface IZCBattleFrame { readonly dt: number; }
