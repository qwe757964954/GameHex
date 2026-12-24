import type {
    ITerritoryNavigateBattlePayload,
    ITerritorySetBusyPayload,
    ITerritoryShowRewardsPayload,
    ITerritoryShowTipPayload,
} from './TerritoryModel';
import type { ITerritoryRenderState } from './TerritoryViewState';

export const TERRITORY_EVENTS = { STATION_TAP: 'territory:station-tap' } as const;

export interface ITerritoryChestRewardEntry {
    readonly resId: number;
    readonly number: number;
    readonly quality?: number;
}

export const TerritoryUiEvent = {
    Intent: 'territory:ui-intent', Ready: 'territory:view-ready', Disposed: 'territory:view-disposed',
    ChapterSelect: 'territory:chapter-select',
    ChapterTitleRewardClaimed: 'territory:chapter-title-reward-claimed',
    ChestRevealed: 'territory:chest-revealed',
    ChestRewardsReady: 'territory:chest-rewards-ready',
    ChestPresentation: 'territory:chest-presentation',
    BattleCover: 'territory:battle-cover',
} as const;

export interface IChapterTitleRewardClaimedEvent {
    readonly chapterId: number;
    readonly indexes: readonly number[];
}
export const TerritoryViewEvent = {
    Render: 'territory:render',
    Command: 'territory:view-command',
    Presented: 'territory:presented',
} as const;
/** 账号级章节格子状态（解锁 / 通关位图）变化；功能开启锁态随之重算。 */
export const TerritoryCellEvent = {
    StateChanged: 'territory:cell-state-changed',
} as const;
export enum TerritoryIntent {
    SiteTap = 'siteTap',
    RandomTap = 'randomTap',
    EnterBattle = 'enterBattle',
    Chapter = 'chapter',
    SelectChapter = 'selectChapter',
    Battle = 'battle',
    CloseDetail = 'closeDetail',
    OpenLevelTip = 'openLevelTip',
    CloseLevelTip = 'closeLevelTip',
    Scout = 'scout',
    FocusLevel = 'focusLevel',
    FocusNextUnlock = 'focusNextUnlock',
    ClaimIdleRewards = 'claimIdleRewards',
    KeepBattleRequest = 'keepBattleRequest',
    CancelBattleStart = 'cancelBattleStart',
    SweepChapter = 'sweepChapter',
    UpgradeMonsterBox = 'upgradeMonsterBox',
    MonsterBoxRollSettled = 'monsterBoxRollSettled',
    ClaimChapterCollectReward = 'claimChapterCollectReward',
}


export type TerritoryIntentEvent =
    | { readonly kind: TerritoryIntent.SiteTap | TerritoryIntent.RandomTap; readonly cellId: number }
    | { readonly kind: TerritoryIntent.EnterBattle; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly kind: TerritoryIntent.Chapter; readonly offset: number }
    | { readonly kind: TerritoryIntent.SelectChapter; readonly chapterId: number }
    | { readonly kind: TerritoryIntent.Battle | TerritoryIntent.CloseDetail | TerritoryIntent.OpenLevelTip | TerritoryIntent.CloseLevelTip | TerritoryIntent.Scout | TerritoryIntent.FocusLevel
        | TerritoryIntent.FocusNextUnlock
        | TerritoryIntent.ClaimIdleRewards
        | TerritoryIntent.KeepBattleRequest
        | TerritoryIntent.CancelBattleStart
        | TerritoryIntent.ClaimChapterCollectReward }
    | { readonly kind: TerritoryIntent.SweepChapter; readonly times?: number }
    | { readonly kind: TerritoryIntent.UpgradeMonsterBox; readonly cellId: number }
    | { readonly kind: TerritoryIntent.MonsterBoxRollSettled; readonly cellId: number; readonly fxPlayed: boolean };
export interface ITerritoryIntentEvent { readonly intent: TerritoryIntentEvent }
export enum TerritoryModelOutput {
    Changed = 'changed',
    Navigate = 'navigate',
    Tip = 'tip',
    Rewards = 'rewards',
    Busy = 'busy',
    ChapterSwitch = 'chapterSwitch',
    FocusCell = 'focusCell',
    CellsPassed = 'cellsPassed',
}
export enum TerritoryViewCommand {
    Navigate = 'navigate',
    FocusCell = 'focusCell',
    FocusNextUnlock = 'focusNextUnlock',
    PrepareBattle = 'prepareBattle',
    CellsPassed = 'cellsPassed',
}


export type TerritoryViewCommandEvent =
    | { readonly kind: TerritoryModelOutput.Tip; readonly payload: ITerritoryShowTipPayload }
    | { readonly kind: TerritoryModelOutput.Rewards; readonly payload: ITerritoryShowRewardsPayload }
    | { readonly kind: TerritoryModelOutput.Busy; readonly payload: ITerritorySetBusyPayload }
    | { readonly kind: TerritoryModelOutput.ChapterSwitch; readonly fromChapterId: number; readonly toChapterId: number }
    | { readonly kind: TerritoryViewCommand.Navigate; readonly payload: ITerritoryNavigateBattlePayload; readonly ready?: Promise<unknown> }
    | { readonly kind: TerritoryViewCommand.FocusCell; readonly cellId: number; readonly notice?: boolean }
    | { readonly kind: TerritoryViewCommand.FocusNextUnlock }
    | { readonly kind: TerritoryViewCommand.PrepareBattle }
    | { readonly kind: TerritoryViewCommand.CellsPassed; readonly chapterId: number; readonly cellIds: readonly number[] };
export interface ITerritoryCommandEvent { readonly command: TerritoryViewCommandEvent }
export interface ITerritoryRenderEvent { readonly state: ITerritoryRenderState }

export type { ITerritoryRewardPresentation, ITerritoryDetailState, ITerritoryLevelInfoContent,
    ITerritoryLevelTipContent, ITerritoryMonsterBoxDetail, ITerritoryNavigateBattlePayload,
    ITerritoryPlayerStageContent, ITerritoryShowRewardsPayload, ITerritoryShowTipPayload,
    ITerritorySetBusyPayload } from './TerritoryModel';
