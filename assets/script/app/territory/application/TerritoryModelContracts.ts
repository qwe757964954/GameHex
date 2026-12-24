import type { ZCBattleStart } from '../../battle/BattleStartModel';
import type { TerritoryCampaignStage, TerritoryGradeProModifier, TerritoryGuardMonster } from '../model/TerritoryCampaignConfig';
import type { ITerritoryChestRescueRule } from '../model/TerritoryChestRescueConfig';
import type { ITerritoryGrantedReward } from '../model/TerritoryGrantedReward';
import type { TerritoryIdleRewardGain, TerritoryIdleRewardSource } from '../model/TerritoryIdleReward';
import type { TerritoryMapConfig } from '../model/TerritoryMapConfig';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import type { ITerritoryMapCamera } from '../model/TerritoryMapZoom';
import type { ITerritoryMonsterBox } from '../model/TerritoryMonsterBox';
import type { ITerritoryMonsterBoxGroup } from '../model/TerritoryMonsterBoxConfig';
import type { ITerritoryMonsterBoxDetailContent } from '../model/TerritoryMonsterBoxDetail';
import type { ITerritoryMonsterBoxSettleReadout } from '../model/TerritoryMonsterBoxSettle';
import type { ITerritoryPreviewRule } from '../model/TerritoryPreviewConfig';
import type { TerritoryProgress, TerritoryProgressData } from '../model/TerritoryProgress';
import type { TerritoryRequestFailure } from '../model/TerritoryRequestStatus';
import type {
    TerritoryBeginBattleResult,
    TerritoryChapterSave,
    TerritoryIdleRewardSaveResult,
    TerritoryWallet,
} from '../model/TerritorySaveStore';
import type { ITerritoryChapterChest } from '../model/TerritoryTreasureChests';
import type { IChapterNameCollectRow } from '../model/TerritoryChapterCollectProgress';
import type { TerritoryCellFetchResult, TerritoryStartBattleResult } from './TerritoryCellRepository';
import { TerritoryModelOutput } from './TerritoryEvents';
import type { ITerritoryBattleArt } from './TerritoryPageAssets';
import type { TerritorySendStatus } from './TerritoryWriteCoordinator';

export interface ITerritoryChapterBundle {
    readonly mapJson: unknown;
    readonly campaign: {
        readonly stages: TerritoryCampaignStage[];
        readonly playerCardCount: number;
        readonly idleRewardMaxHours: number;
        readonly levelAutoStart: boolean;
        readonly patrolLevelIdByBattleId: ReadonlyMap<number, number>;
        readonly monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
        readonly monsterGroupByLevelId?: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
        readonly itemBoxItemCounts?: ReadonlyMap<number, number>;
        readonly previewRules?: readonly ITerritoryPreviewRule[];
        readonly chestRescueRules?: ReadonlyMap<number, ITerritoryChestRescueRule>;
        readonly treasureChests?: readonly ITerritoryChapterChest[];
        readonly chapterCollect?: IChapterNameCollectRow | null;
    };
    readonly art: ITerritoryBattleArt;
}

export interface ITerritoryChapterLoader {
    load(chapterId: number): Promise<ITerritoryChapterBundle | null>;
}

export interface ITerritoryWriteFailure {
    readonly failed: TerritoryRequestFailure;
}

export interface ITerritoryCellGateway {
    fetchChapterCells(
        chapterId: number, maxCell: number,
    ): Promise<TerritoryCellFetchResult>;
    sendUnlockCell(chapterId: number, cellId: number): TerritorySendStatus;
    sendPassCell(chapterId: number, cellId: number): TerritorySendStatus;
    startBattle(
        battleType: number,
        battleParams: readonly string[],
    ): Promise<TerritoryStartBattleResult>;
    sendIdleReward(): TerritorySendStatus;
    sendSweep(chapterId: number, cellId: number, times: number): TerritorySendStatus;
    sendUpMonsterBoxLv(chapterId: number, cellId: number): TerritorySendStatus;
    clear(): void;
}

export interface ITerritoryChapterStore {
    load(chapterId: number, walletSeed: TerritoryWallet): TerritoryChapterSave;
    saveProgress(
        chapterId: number,
        progress: TerritoryProgressData,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave;
    saveWallet(chapterId: number, wallet: TerritoryWallet, source: TerritoryChapterSave): TerritoryChapterSave;
    saveMonsterBoxFailCounts?(
        chapterId: number,
        counts: Readonly<Record<string, number>>,
        source: TerritoryChapterSave,
    ): TerritoryChapterSave;
    settleIdleRewards(
        chapterId: number,
        sources: readonly TerritoryIdleRewardSource[],
        maxHours: number,
        now: number,
        source: TerritoryChapterSave,
    ): TerritoryIdleRewardSaveResult;
    beginBattle(
        chapterId: number,
        request: {
            cellId: number;
            levelId: number;
            silverCost: number;
            staminaCost: number;
        },
        source: TerritoryChapterSave,
    ): TerritoryBeginBattleResult;
    clearBattle(chapterId: number, source: TerritoryChapterSave): TerritoryChapterSave;
    markLevelsPassed?(levelIds: readonly number[]): void;
}

export interface ITerritoryBattleNavParams {
    readonly territoryCamera?: ITerritoryMapCamera;
    readonly levelId: number;
    readonly chapterId: number;
    readonly stage: number;
    readonly territoryCellId: number;
    readonly mode: TerritoryCampaignStage['mode'];
    readonly enemyName: string;
    readonly enemyCardIds: number[];
    readonly enemyTeamCardIds: readonly (readonly number[])[];
    readonly playerCount: number;
    readonly hpRate: number;
    readonly attackRate: number;
    readonly openGrideTime: number;
    readonly gradeProModifier?: TerritoryGradeProModifier;
    readonly waves: ReadonlyArray<{
        readonly waveId: number;
        readonly showAtSeconds: number;
        readonly monsterId?: number;
        readonly pvpCardId: number;
        readonly monsterCount: number;
        readonly hpRate: number;
        readonly attackRate: number;
        readonly isBoss: boolean;
        readonly monsterSize: number;
        readonly restMonsterNum?: number;
    }>;
}

export interface ITerritoryNavigateBattlePayload {
    readonly pve: ITerritoryBattleNavParams;
    readonly battle?: ZCBattleStart;
    readonly approach?: boolean;
    readonly battleParams?: readonly string[];
}

export interface ITerritoryShowTipPayload {
    readonly text: string;
    /** 资源不足提示：对应的顶栏资源栏 key（如银币 `gold`），供 HUD 让那一格闪红跳动。 */
    readonly shortageKey?: string;
}

export interface ITerritoryShowRewardsPayload {
    readonly rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[];
    readonly originCellId?: number | null;
    readonly options?: ITerritoryRewardPresentation;
}

export interface ITerritorySetBusyPayload {
    readonly busy: boolean;
    readonly text?: string;
    readonly approach?: boolean;
}

export interface ITerritoryRewardPresentation {
    readonly chest?: boolean;
    readonly silverChest?: boolean;
    readonly shards?: boolean;
    readonly popup?: boolean;
    readonly monsterBoxSettle?: ITerritoryMonsterBoxSettleReadout | null;
}

export interface ITerritoryModelPorts {
    readonly loader: ITerritoryChapterLoader;
    readonly gateway: ITerritoryCellGateway;
    readonly store: ITerritoryChapterStore;
    readonly walletSeed: () => TerritoryWallet;
    readonly readServerWallet: () => TerritoryWallet | null;
    readonly readServerIdleTimeSeconds?: () => number | null;
    readonly writeServerIdleTimeSeconds?: (seconds: number) => void;
    readonly availableChapters: readonly number[] | (() => readonly number[]);
    readonly selectedChapter?: number;
    readonly refreshAvailableChapters?: () => Promise<void>;
    readonly subscribeAvailableChapters?: (listener: () => void) => () => void;
}

export type ITerritoryMonsterBoxDetail = ITerritoryMonsterBoxDetailContent;

export interface ITerritoryDetailState {
    readonly open: boolean;
    readonly playerStage: ITerritoryPlayerStageContent | null;
    readonly levelInfo: ITerritoryLevelInfoContent | null;
    readonly levelTip: ITerritoryLevelTipContent | null;
    readonly monsterBox: ITerritoryMonsterBoxDetail | null;
}

export interface ITerritoryLevelDrop {
    readonly resId: number;
    readonly amount: number;
}

export interface ITerritoryLevelInfoContent {
    readonly levelId: number | null;
    readonly title: string;
    readonly hasTip: boolean;
    readonly objective: string;
    readonly occupy: string;
    readonly drops: readonly ITerritoryLevelDrop[];
    readonly recommend: string;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
    readonly staminaCost: number;
}

export interface ITerritoryLevelTipEnemy {
    readonly headIcon: string;
    readonly name: string;
    readonly description: string;
}

export interface ITerritoryLevelTipContent {
    readonly title: string;
    readonly enemies: readonly ITerritoryLevelTipEnemy[];
    readonly description: string;
}

export interface ITerritoryPlayerStageContent {
    readonly title: string;
    readonly description: string;
    readonly chests: readonly ITerritoryChapterChest[];
    readonly scoutCost: number;
    readonly fightCost: number;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
}

export interface ITerritoryHudRender {
    readonly chapterText: string;
    readonly walletText: string;
    readonly walletHighlight: boolean;
    readonly inventoryText: string;
    readonly hintText: string;
    readonly previousEnabled: boolean;
    readonly nextEnabled: boolean;
    readonly nextCaption: string;
}

export interface ITerritoryViewState {
    readonly ready: boolean;
    readonly idleRewardStartedAt: number | null;
    readonly idleRewardMaxHours: number;
    readonly chapterId: number;
    readonly map: TerritoryMapConfig | null;
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryBattleArt;
    readonly progress: TerritoryProgress | null;
    readonly monsterBoxes: readonly ITerritoryMonsterBox[];
    readonly revealedCells: readonly number[];
    readonly previewCells: readonly number[];
    readonly siteOpenableCells: readonly number[];
    readonly lockBlockedCells: readonly number[];
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    readonly chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    readonly previewRules?: readonly ITerritoryPreviewRule[];
    readonly randomResourceCells: readonly number[];
    readonly randomResourceOpenableCells: readonly number[];
    readonly pendingRandomResourceCells: readonly number[];
    readonly pendingFixedResourceCells: readonly number[];
    readonly pendingMonsterBoxCells: readonly number[];
    readonly victoryClaimCells: readonly number[];
    readonly victoryBattleCells?: readonly number[];
    readonly wallet: Readonly<TerritoryWallet>;
    readonly chapterCleared: boolean;
    readonly chapterClearPending: boolean;
    readonly mainRoadCells?: ReadonlySet<number>;
    readonly chapterCollect?: IChapterNameCollectRow | null;
    readonly chapterCollectClaimedIndexes?: readonly number[];
    readonly hud: ITerritoryHudRender | null;
    readonly detail: ITerritoryDetailState;
}

export type TerritoryModelOutputEvent =
    | { readonly kind: TerritoryModelOutput.Changed; readonly isInitialCellSync?: boolean }
    | { readonly kind: TerritoryModelOutput.Navigate; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly kind: TerritoryModelOutput.Tip; readonly payload: ITerritoryShowTipPayload }
    | { readonly kind: TerritoryModelOutput.Rewards; readonly payload: ITerritoryShowRewardsPayload }
    | { readonly kind: TerritoryModelOutput.Busy; readonly payload: ITerritorySetBusyPayload }
    | { readonly kind: TerritoryModelOutput.ChapterSwitch; readonly fromChapterId: number; readonly toChapterId: number }
    | { readonly kind: TerritoryModelOutput.FocusCell; readonly cellId: number; readonly notice?: boolean }
    | { readonly kind: TerritoryModelOutput.CellsPassed; readonly chapterId: number; readonly cellIds: readonly number[] };