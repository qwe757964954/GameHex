import type { TerritoryRandomCellOpenCheck } from '../../../core/territory/TerritoryRandomResourceRules';
import { NetFailureReason } from '../../../core/types/NetResult';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import {
    canClaimTerritoryRandomResource,
    canOpenTerritoryRandomCell,
    selectTerritoryRandomResourceCell,
} from '../../../core/territory/TerritoryRandomResourceRules';
import {
    buildTerritoryHud,
    buildTerritoryLevelInfo,
    buildTerritoryLevelTip,
    buildTerritoryPlayerStage,
    buildTerritoryInventorySummary,
    buildTerritoryIdleRewardNames,
} from './TerritoryProjection';
import type { ZCBattleStart } from '../../battle/BattleStartModel';
import {
    chapterCellBattleParams,
    chapterTreasureBattleParams,
    ZC_BATTLE_TYPE_CHAPTER,
} from '../../battle/BattleStartModel';
import { TERRITORY_BATTLE_STATUS } from '../model/TerritoryBattleStatus';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import type { TerritoryGradeProModifier } from '../model/TerritoryCampaignConfig';
import {
    TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK,
    TERRITORY_LEVEL_AUTO_START_FALLBACK,
} from '../model/TerritoryCampaignConfig';
import type { ITerritoryCellState } from '../model/TerritoryCellBitSet';
import { territoryRevealedCells } from '../model/TerritoryCellReveal';
import { territoryPreviewCells } from '../model/TerritoryPreview';
import type { ITerritoryPreviewRule } from '../model/TerritoryPreviewConfig';
import {
    EMPTY_CHEST_RESCUE_RULES,
    rescueRuleOfCell,
    type ITerritoryChestRescueRule,
} from '../model/TerritoryChestRescueConfig';
import type { ITerritoryChapterChest } from '../model/TerritoryTreasureChests';
import { type ITerritoryGrantedReward, readTerritoryGrantedRewards } from '../model/TerritoryGrantedReward';
import { type TerritoryIdleRewardGain, type TerritoryIdleRewardSource, initializeTerritoryIdleRewards } from '../model/TerritoryIdleReward';
import { type TerritoryMapConfig, type TerritorySite, configureTerritoryMap, isTerritoryBattleSite, isTerritoryChestSite, isTerritoryModelRewardId, TERRITORY_SITE_TYPE, TERRITORY_SILVER_CHEST_REWARD_ID } from '../model/TerritoryMapConfig';
import { buildTerritoryBonusCards, territoryCellHostsModel } from '../model/TerritoryBonusCard';
import { type ITerritoryMapLayout, buildTerritoryMapLayout } from '../model/TerritoryMapLayout';
import type { ITerritoryMapCamera } from '../model/TerritoryMapZoom';
import { territoryPatrolAnchorCell, territoryPatrolChestPreview } from '../model/TerritoryMonsterPatrol';
import { type ITerritoryMonsterBox, withTerritoryMonsterBox } from '../model/TerritoryMonsterBox';
import { type ITerritoryPrerequisiteFocus, territoryPrerequisiteFocus } from '../model/TerritoryPrerequisite';
import { type TerritoryProgressData, TerritoryProgress, normalizeTerritoryChapter } from '../model/TerritoryProgress';
import { buildTerritoryMonsterBoxDetail, type ITerritoryMonsterBoxAttempt, type ITerritoryMonsterBoxDetailContent } from '../model/TerritoryMonsterBoxDetail';
import { type ITerritoryMonsterBoxGroup, gradeByLevelIdOf, lowestGradeOf } from '../model/TerritoryMonsterBoxConfig';
import {
    territoryMonsterBoxItemCountsMapper,
    territoryMonsterBoxSettleReadoutOf,
    type ITerritoryMonsterBoxSettleReadout,
} from '../model/TerritoryMonsterBoxSettle';
import type { TerritoryGuardMonster } from '../model/TerritoryCampaignConfig';
import { TERRITORY_REQUEST_STATUS, type TerritoryRequestFailure, TerritoryRequestStatus, type TerritoryRequestTransportFailure } from '../model/TerritoryRequestStatus';
import { WRITE_TIMEOUT_MS } from '../../net/Timeouts';
import { isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep } from '../../guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_POST_DIALOG } from '../../guide/model/GuideBoss10005Config';
import { LINEUP_GUIDE_CELL_ID, LINEUP_GUIDE_DIALOG } from '../../guide/model/GuideLineupConfig';
import type {
    TerritoryBattleRecord,
    TerritoryBeginBattleResult,
    TerritoryChapterSave,
    TerritoryIdleRewardSaveResult,
    TerritoryWallet,
} from '../model/TerritorySaveStore';
import { applyTerritoryStageUnlocks, bindTerritoryBattleStages, bindTerritoryPatrolStages, bindTerritoryStages, chapterFinalBossCell, expandBindingsToAreaSites, findCurrentTerritoryLevel, findHighestPassedTerritoryLevel, territoryChapterCompletion, type TerritoryChapterCompletion } from '../model/TerritoryStageBinding';
import type {
    TerritoryCellFetchResult,
    TerritoryIdleRewardResult,
    TerritoryMonsterBoxUpgradeResult,
    TerritoryStartBattleResult,
    TerritoryWriteResult,
} from './TerritoryCellRepository';
import type { ITerritoryBattleArt } from './TerritoryPageAssets';
import { TerritoryModelOutput } from './TerritoryEvents';
import {
    TERRITORY_DEFAULT_PLAYER_COUNT,
    TERRITORY_TEXTS,
} from '../model/TerritoryTexts';

export { TerritoryModelOutput };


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
    };
    readonly art: ITerritoryBattleArt;
}

export interface ITerritoryChapterLoader {
    load(chapterId: number): Promise<ITerritoryChapterBundle | null>;
}

export type TerritorySendStatus = TerritoryRequestStatus.Ok | TerritoryRequestTransportFailure;

export interface ITerritoryWriteFailure {
    readonly failed: TerritoryRequestFailure;
}

export enum TERRITORY_WRITE_KIND {
    Unlock = 'unlock',
    Pass = 'pass',
    Sweep = 'sweep',
    IdleReward = 'idleReward',
    MonsterBox = 'monsterBox',
}

const TERRITORY_WRITE_KIND_BY_REQUEST: Readonly<Record<string, TERRITORY_WRITE_KIND>> = {
    CmdCityChapterUnlockCellReqMsg: TERRITORY_WRITE_KIND.Unlock,
    CmdCityChapterPassCellReqMsg: TERRITORY_WRITE_KIND.Pass,
    CmdCityChapterSweepReqMsg: TERRITORY_WRITE_KIND.Sweep,
    CmdCityChapterIdleRewardReqMsg: TERRITORY_WRITE_KIND.IdleReward,
    CmdCityChapterUpMonsterBoxLvReqMsg: TERRITORY_WRITE_KIND.MonsterBox,
};

type TerritoryWriteTexts = Readonly<{
    unlocked: string;
    unlockFailed: string;
    claimed: string;
    claimFailed: string;
}>;

interface ITerritoryWriteTicket {
    readonly id: number;
    readonly kind: TERRITORY_WRITE_KIND;
    readonly cellId: number;
    readonly pending: Set<number> | null;
    readonly loadId: number;
    readonly requestId: number;
    readonly exitBusy: (() => void) | null;
    readonly sentAt: number;
    readonly handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean;
}


function readWriteFailure(result: unknown): TerritoryRequestFailure | null {
    if (!result || typeof result !== 'object') return null;
    if ('failed' in result) return (result as ITerritoryWriteFailure).failed;
    return 'reason' in result ? (result as { readonly reason: TerritoryRequestFailure }).reason : null;
}

function isMonsterBoxRollRejected(result: unknown, failure: TerritoryRequestFailure): boolean {
    return failure === TERRITORY_REQUEST_STATUS.rejected
        && !!result && typeof result === 'object' && !('failed' in result);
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

const EMPTY_CELL_ARRAY: readonly number[] = [];

const EMPTY_GUARD_MONSTERS: ReadonlyMap<number, readonly TerritoryGuardMonster[]> = new Map();

const EMPTY_ITEM_BOX_ITEM_COUNTS: ReadonlyMap<number, number> = new Map();

const EMPTY_PREVIEW_RULES: readonly ITerritoryPreviewRule[] = [];

const EMPTY_TREASURE_CHESTS: readonly ITerritoryChapterChest[] = [];

export interface ITerritoryModelPorts {
    readonly loader: ITerritoryChapterLoader;
    readonly gateway: ITerritoryCellGateway;
    readonly store: ITerritoryChapterStore;
    readonly walletSeed: () => TerritoryWallet;
    readonly readServerWallet: () => TerritoryWallet | null;
    readonly readServerIdleTimeSeconds?: () => number | null;
    readonly writeServerIdleTimeSeconds?: (seconds: number) => void;
    readonly availableChapters: readonly number[];
    readonly selectedChapter?: number;
}

export function resolveInitialTerritoryChapter(
    selectedChapter: number | undefined,
    availableChapters: readonly number[],
): number {
    return selectedChapter !== undefined && availableChapters.includes(selectedChapter)
        ? selectedChapter
        : availableChapters[0] ?? 1;
}

const FIXED_RESOURCE_TWO_STEP_TEXTS = {
    unlocked: '',
    unlockFailed: TERRITORY_TEXTS.fixedResourceUnlockFailed,
    claimed: '',
    claimFailed: TERRITORY_TEXTS.fixedResourceClaimFailed,
} as const;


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
    readonly hud: ITerritoryHudRender | null;
    readonly detail: ITerritoryDetailState;
}

interface TerritoryStageView {
    site: TerritorySite;
    stage: TerritoryCampaignStage;
}

interface ITerritoryChapterContext {
    readonly map: TerritoryMapConfig;
    readonly progress: TerritoryProgress;
    saveState: TerritoryChapterSave;
    serverCellStateCache: ITerritoryCellState | null;
    readonly stages: TerritoryStageView[];
    readonly stageByCell: Map<number, TerritoryCampaignStage>;
    monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
    readonly monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
    readonly itemBoxItemCounts: ReadonlyMap<number, number>;
    readonly previewRules: readonly ITerritoryPreviewRule[];
    readonly chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    readonly treasureChests: readonly ITerritoryChapterChest[];
    readonly layout: ITerritoryMapLayout;
    readonly art: ITerritoryBattleArt;
    readonly playerCardCount: number;
    readonly idleRewardMaxHours: number;
    readonly levelAutoStart: boolean;
    randomResourceCells: number[];
}

interface ITerritoryChapterPushes {
    readonly chapterId: number;
    readonly passCells: Set<number>;
    cellInfo: ITerritoryCellState | null;
}

export type TerritoryModelOutputEvent =
    | { readonly kind: TerritoryModelOutput.Changed; readonly isInitialCellSync?: boolean }
    | { readonly kind: TerritoryModelOutput.Navigate; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly kind: TerritoryModelOutput.Tip; readonly payload: ITerritoryShowTipPayload }
    | { readonly kind: TerritoryModelOutput.Rewards; readonly payload: ITerritoryShowRewardsPayload }
    | { readonly kind: TerritoryModelOutput.Busy; readonly payload: ITerritorySetBusyPayload }
    | { readonly kind: TerritoryModelOutput.ChapterSwitch; readonly fromChapterId: number; readonly toChapterId: number }
    | { readonly kind: TerritoryModelOutput.FocusCell; readonly cellId: number; readonly notice?: boolean };

export class TerritoryModel {
    private readonly outputs = new Set<(output: TerritoryModelOutputEvent) => void>();

    onOutput(listener: (output: TerritoryModelOutputEvent) => void): () => void {
        this.outputs.add(listener);
        return () => { this.outputs.delete(listener); };
    }

    private publish(output: TerritoryModelOutputEvent): void {
        for (const listener of this.outputs) listener(output);
    }

    private currentChapterId: number;
    private chapter: ITerritoryChapterContext | null = null;
    private serverIdleTimeMs: number | null = null;
    private loadingPushes: ITerritoryChapterPushes | null = null;
    private get map() { return this.chapter ? this.chapter.map : null; }
    private get progress() { return this.chapter ? this.chapter.progress : null; }
    private get saveState() { return this.chapter ? this.chapter.saveState : null; }
    private get stages() { return this.chapter ? this.chapter.stages : []; }
    private get stageByCell() { return this.chapter ? this.chapter.stageByCell : new Map<number, TerritoryCampaignStage>(); }
    private get layout(): ITerritoryMapLayout {
        return this.chapter ? this.chapter.layout : { points: new Map(), width: 0, height: 0, paintOrder: [] };
    }
    private get art() { return this.chapter ? this.chapter.art : this.emptyArt; }
    private get playerCardCount() { return this.chapter ? this.chapter.playerCardCount : 0; }
    private get levelAutoStart(): boolean {
        return this.chapter ? this.chapter.levelAutoStart : TERRITORY_LEVEL_AUTO_START_FALLBACK;
    }

    private get idleRewardMaxHours() {
        return this.chapter?.idleRewardMaxHours ?? TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK;
    }
    private get randomResourceCells() { return this.chapter ? this.chapter.randomResourceCells : []; }
    private requireChapter(): ITerritoryChapterContext {
        if (!this.chapter) throw new Error('Territory chapter is not loaded');
        return this.chapter;
    }
    private readonly emptyArt: ITerritoryBattleArt = {
        background: null,
        levelBubbleFrame: null,
        levelBubblePendingFrame: null,
        pvpBubbleAvatarFrame: null,
        pvpBubbleLevelFrame: null,
        staminaIcon: null,
        tileLocked: null,
        tileCleared: null,
        tileGray: null,
        tileRoad: null,
        lockIcon: null,
        frameBoss: null,
        frameStage: null,
        frameChest: null,
        start: null,
        stage: null,
        boss: null,
        asyncPvp: null,
        fixedResource: null,
        randomResource: null,
        randomSilverIcon: null,
        chestIcon: null,
        bonus: null,
        header: null,
        navButton: null,
        actionButton: null,
        buildFrames: new Map(),
        buildBeforeFrames: new Map(),
        buildScales: new Map(),
        patrolChestFrames: new Map(),
        patrolChestIconScale: 1,
    };
    private startingBattle = false;
    private battleHandoff = false;
    private pendingFixedResourceCells = new Set<number>();
    private pendingRandomResourceCells = new Set<number>();
    private pendingMonsterBoxCells = new Set<number>();
    private monsterBoxAttempt: ITerritoryMonsterBoxAttempt | null = null;
    private monsterBoxAttemptSeq = 0;
    private monsterBoxTipSuppressed = false;
    private readonly monsterBoxFailCounts = new Map<number, number>();
    private readonly writeTickets: ITerritoryWriteTicket[] = [];
    private writeTicketSeq = 0;
    private silentWriteTip = false;
    private readonly reportedPassUnlocks = new Set<number>();
    private reportedPassLoadId = -1;
    private victoryClaimCells: number[] = [];
    private victoryPending = false;
    private victoryBattleCells: number[] = [];
    private chapterClearPending = false;
    private interactionId = 0;
    private interactionCell: number | null = null;
    private busyCount = 0;
    private readonly busyReleases = new Set<() => void>();
    private reportingLoadId: number | null = null;
    private loadId = 0;
    private chapterProgressSync: { focusInteractionId: number | null } | null = null;
    private resultNotice = '';
    private detailStage: TerritoryCampaignStage | null = null;
    private detailSite: TerritorySite | null = null;
    private levelTipOpen = false;
    private bossBattleStart: { readonly battleId: string; readonly seed: string } | null = null;
    private stateCache: ITerritoryViewState | null = null;
    private readonly cachedOpenedSet = new Set<number>();

    constructor(private readonly ports: ITerritoryModelPorts) {
        this.currentChapterId = resolveInitialTerritoryChapter(
            ports.selectedChapter, ports.availableChapters);
        this.loadingPushes = { chapterId: this.currentChapterId, passCells: new Set(), cellInfo: null };
    }


    start(): void {
        void this.loadChapter(this.currentChapterId);
    }

    refreshWalletFromServer(emit = true): void {
        if (!this.map || !this.saveState) return;
        const wallet = this.ports.readServerWallet();
        if (!wallet || !Number.isSafeInteger(wallet.silver) || wallet.silver < 0
            || !Number.isSafeInteger(wallet.stamina) || wallet.stamina < 0) return;
        if (wallet.silver === this.saveState.wallet.silver
            && wallet.stamina === this.saveState.wallet.stamina) return;
        this.requireChapter().saveState = this.ports.store.saveWallet(this.map.chapterId, wallet, this.saveState);
        if (emit) this.emitStateChange();
    }

    refreshCurrentChapterCells(): void {
        const chapter = this.chapter;
        if (!chapter) return;
        const chapterId = chapter.map.chapterId;
        const loadId = this.loadId;
        void this.mergeServerState(chapterId, loadId, true);
    }

    dispose(): void {
        this.loadId += 1;
        this.chapter = null;
        this.loadingPushes = null;
        this.chapterProgressSync = null;
        this.stateCache = null;
        this.cancelInteraction();
        this.battleHandoff = false;
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        for (const release of this.busyReleases) release();
        this.writeTickets.length = 0;
        this.pendingFixedResourceCells.clear();
        this.pendingRandomResourceCells.clear();
        this.pendingMonsterBoxCells.clear();
        this.monsterBoxAttempt = null;
        this.outputs.clear();
    }

    get lastBossBattleStart(): Readonly<{ battleId: string; seed: string }> | null {
        return this.bossBattleStart;
    }

    get detailBattleLevelId(): number {
        return this.detailSite && this.detailStage ? this.detailStage.levelId : 0;
    }

    pendingAutoStartBattleLevel(site: TerritorySite): number {
        if (!this.progress || !this.map || !this.isBattleSite(site)) return 0;
        if (this.loadingPushes || this.busyCount > 0
            || this.pendingFixedResourceCells.size > 0 || this.pendingRandomResourceCells.size > 0) return 0;
        if (this.progress.isCellUnlocked(site.cellId) || this.progress.isAreaPassed(site.cellId)) return 0;
        return this.autoStartStageOf(site)?.levelId ?? 0;
    }


    focusCurrentLevel(): number | null {
        if (this.startingBattle || this.busyCount > 0 || this.pendingRandomResourceCells.size > 0) return null;
        if (!this.map || !this.progress || this.map.chapterId !== this.currentChapterId) {
            this.showTip(TERRITORY_TEXTS.loadingChapter);
            return null;
        }
        if (this.chapterProgressSync) {
            this.chapterProgressSync.focusInteractionId = this.interactionId;
            return null;
        }
        const target = findCurrentTerritoryLevel(this.map.sites, this.stageByCell, this.progress);
        if (!target) {
            this.closeDetail();
            this.showTip(TERRITORY_TEXTS.noLevelTarget);
            return null;
        }
        this.cancelInteraction();
        this.detailSite = target.site;
        this.detailStage = target.stage;
        this.levelTipOpen = false;
        this.emitStateChange();
        return target.site.cellId;
    }

    selectSite(site: TerritorySite): boolean {
        const blockedBy = this.loadingPushes ? '章节推送还在加载中'
            : this.busyCount > 0 ? `有写请求在途（busy=${this.busyCount}）`
                : this.pendingFixedResourceCells.size > 0
                    ? `固定资源格在途（${Array.from(this.pendingFixedResourceCells).join(',')}）`
                    : this.pendingRandomResourceCells.size > 0
                        ? `随机格在途（${Array.from(this.pendingRandomResourceCells).join(',')}）`
                        : '';
        if (blockedBy) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：${blockedBy}`);
            return false;
        }
        this.beginInteraction(site.cellId);
        if (!this.progress || !this.map) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：章节还没加载完`);
            return false;
        }
        if (!territoryRevealedCells(this.map, this.progress, this.previewCellsNow()).includes(site.cellId)) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：这一格还没揭示（压在云下）`);
            return false;
        }
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            this.levelTipOpen = false;
            if (this.progress.isOwned(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                this.emitStateChange();
                return true;
            }
            if (!this.progress.isCellUnlocked(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                const openAfterUnlock = territoryPatrolChestPreview(site, this.previewCellsNow());
                void this.handleUnlockOnly(site, TERRITORY_TEXTS.stageUnlocked, openAfterUnlock);
                return true;
            }
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.emitStateChange();
            return true;
        }
        if (this.isBattleSite(site) && this.pendingFixedResourceCells.has(site.cellId)) {
            console.warn(`[TerritoryModel] 点击地块 ${site.cellId} 被拦下：这一格的写请求还在途`);
            return false;
        }
        if (this.isBattleSite(site)) {
            if (!this.progress.isCellUnlocked(site.cellId) && !this.progress.isAreaPassed(site.cellId)) {
                this.detailSite = null;
                this.detailStage = null;
                this.levelTipOpen = false;
                this.emitStateChange();
                const lockedStage = this.autoStartStageOf(site);
                if (lockedStage) {
                    void this.handleUnlockThenBattle(site, lockedStage);
                    return true;
                }
                void this.handleUnlockOnly(site, TERRITORY_TEXTS.stageUnlocked);
                return true;
            }
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.levelTipOpen = false;
            this.emitStateChange();
            return true;
        }
        if (isTerritoryChestSite(site)) {
            this.detailSite = null;
            this.detailStage = null;
            this.emitStateChange();
            void this.handleUnlockThenPass(site, FIXED_RESOURCE_TWO_STEP_TEXTS);
            return true;
        }
        this.detailSite = site;
        this.detailStage = this.stageByCell.get(site.cellId) ?? null;
        this.emitStateChange();
        return true;
    }

    selectRandomResource(cellId: number): boolean {
        const chapter = this.chapter;
        if (this.loadingPushes || this.busyCount > 0 || this.pendingRandomResourceCells.size > 0 || !chapter) {
            const blockedBy = this.loadingPushes ? '章节推送还在加载中'
                : !chapter ? '章节还没加载完'
                    : this.busyCount > 0 ? `有写请求在途（busy=${this.busyCount}）`
                        : `随机格在途（${Array.from(this.pendingRandomResourceCells).join(',')}）`;
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：${blockedBy}`);
            return false;
        }
        const candidateCells = chapter.map.randomSites?.candidateCells;
        if (!candidateCells || !candidateCells.includes(cellId)) {
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：不在本章随机格候选池里`);
            return false;
        }
        if (!this.tryRandomResourceOpen(cellId)) return false;
        this.beginInteraction(cellId);
        this.detailSite = null;
        this.detailStage = null;
        this.emitStateChange();
        void this.openRandomResourceCell(cellId);
        return true;
    }

    private tryRandomResourceOpen(cellId: number): boolean {
        const check = this.randomResourceOpenCheck(cellId);
        if (check.ok) return true;
        if ('reason' in check && check.reason !== 'alreadyOpen' && check.reason !== 'notCandidate') {
            const reason = check.reason === 'silver' ? TERRITORY_TEXTS.silverNotEnough
                : check.reason === 'stamina' ? TERRITORY_TEXTS.staminaNotEnough
                    : TERRITORY_TEXTS.randomNeedsNeighbor;
            this.showTip(reason);
        } else if ('reason' in check) {
            console.warn(`[TerritoryModel] 翻格 ${cellId} 被拦下：${check.reason}`);
        }
        return false;
    }

    closeDetail(): void {
        if (this.battleHandoff) this.battleHandoff = false;
        else if (this.pendingRandomResourceCells.size === 0 && this.pendingMonsterBoxCells.size === 0) this.cancelInteraction();
        this.detailSite = null;
        this.detailStage = null;
        this.levelTipOpen = false;
        this.emitStateChange();
    }

    keepBattleRequest(): void {
        this.battleHandoff = true;
    }

    cancelBattleStart(): void {
        this.battleHandoff = false;
        this.startingBattle = false;
        this.emitStateChange();
    }

    openLevelTip(): void {
        if (!this.detailSite) return;
        const tipContent = this.levelTipContent();
        if (!tipContent || !tipContent.enemies.length) return;
        this.levelTipOpen = true;
        this.emitStateChange();
    }

    closeLevelTip(): void {
        if (!this.levelTipOpen) return;
        this.levelTipOpen = false;
        this.emitStateChange();
    }

    canRequestBattle(): boolean {
        const site = this.detailSite;
        const stage = this.detailStage;
        if (this.loadingPushes || this.busyCount > 0 || this.startingBattle
            || !site || !stage || !this.map || !this.saveState || !this.progress) {
            return false;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            if (this.pendingFixedResourceCells.has(site.cellId)) return false;
            if (!this.progress.isCellUnlocked(site.cellId) && !this.progress.isAreaPassed(site.cellId)) {
                return false;
            }
        }
        return this.saveState.wallet.stamina >= stage.staminaCost;
    }

    requestBattle(): void {
        const site = this.detailSite;
        const stage = this.detailStage;
        if (this.loadingPushes || this.busyCount > 0
            || !site || !this.map || !this.saveState || !this.progress) return;
        if (this.startingBattle) return;
        if (!stage) {
            if (site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss) {
                void this.handleUnlockOnly(site);
            }
            return;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            if (this.pendingFixedResourceCells.has(site.cellId)) return;
            void this.handleBattleStationStart(site, stage);
            return;
        }
        void this.startBattle(site, stage);
    }

    private async handleBattleStationStart(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map) return;
        const isAreaPassed = progress.isAreaPassed(site.cellId);
        if (!progress.isCellUnlocked(site.cellId) && !isAreaPassed) {
            await this.handleUnlockOnly(site, TERRITORY_TEXTS.bossUnlocked);
            return;
        }
        if (stage.mode === 'match') {
            this.beginBattle(site, stage);
            return;
        }
        if (!this.saveState) return;
        if (this.saveState.wallet.stamina < stage.staminaCost) {
            this.showTip(TERRITORY_TEXTS.staminaNotEnough);
            return;
        }
        await this.runCellWrite(
            site.cellId, this.pendingFixedResourceCells, TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.startBattle(
                ZC_BATTLE_TYPE_CHAPTER,
                this.battleParamsFor(site, map.chapterId),
            ),
            (result) => this.applyBattleStart(site, stage, result),
        );
    }

    private patrolReportCell(site: TerritorySite): number {
        return territoryPatrolAnchorCell(site, this.map?.sites ?? []);
    }

    private battleParamsFor(site: TerritorySite, chapterId: number): readonly string[] {
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            const boxCellId = this.monsterBoxForSite(site)?.cellId;
            return chapterCellBattleParams(chapterId, boxCellId ?? this.patrolReportCell(site));
        }
        if (site.type !== TERRITORY_SITE_TYPE.AsyncPvp) {
            return chapterCellBattleParams(chapterId, site.cellId);
        }
        return this.progress?.isServerOwned(site.cellId)
            ? chapterTreasureBattleParams(chapterId, site.cellId)
            : chapterCellBattleParams(chapterId, site.cellId);
    }

    private applyBattleStart(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
        result: TerritoryStartBattleResult | null,
        approach = false,
    ): void {
        if (result && !result.ok) {
            this.battleHandoff = false;
            this.showTip(TERRITORY_TEXTS.bossBattleStartFailed);
            return;
        }
        const battle = result?.ok ? result.battle : undefined;
        if (battle) this.bossBattleStart = { battleId: battle.battleId, seed: battle.seed };
        this.beginBattle(site, stage, battle, approach);
    }

    private async handleUnlockThenBattle(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
    ): Promise<void> {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return;
        if (progress.isOwned(site.cellId)) return;
        if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
        if (!this.canAffordUnlock(site)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.sendUnlockCell(map.chapterId, this.patrolReportCell(site)),
            (result, ticket) => {
                if (readWriteFailure(result)) {
                    this.showTip(TERRITORY_TEXTS.bossUnlockFailed);
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (stage.mode === 'match') {
                    this.applyBattleStart(site, stage, null, true);
                    return false;
                }
                void this.startBattleChained(site, stage, ticket);
                return true;
            },
            true,
        );
    }

    private async handleUnlockOnly(
        site: TerritorySite,
        unlockedText: string = TERRITORY_TEXTS.bossUnlocked,
        openPatrolBox = false,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map || progress.isOwned(site.cellId)
            || progress.isCellUnlocked(site.cellId)
            || this.pendingFixedResourceCells.has(site.cellId)) return;
        if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
        if (!this.canAffordUnlock(site)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyUnlock,
            () => this.ports.gateway.sendUnlockCell(map.chapterId, this.patrolReportCell(site)),
            result => {
                if (readWriteFailure(result)) {
                    this.showTip(TERRITORY_TEXTS.bossUnlockFailed);
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (site.type === TERRITORY_SITE_TYPE.PatrolChest && progress.isCellUnlocked(site.cellId)) {
                    if (openPatrolBox) {
                        this.openPatrolBoxAfterUnlock(site, map.chapterId, this.loadId);
                    } else if (!this.monsterBoxForSite(site)?.lv) {
                        void this.mergeServerState(map.chapterId, this.loadId);
                    }
                }
                if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                this.showTip(unlockedText);
                return false;
            },
        );
    }

    private openPatrolBoxAfterUnlock(site: TerritorySite, chapterId: number, loadId: number): void {
        const open = (): void => {
            if (loadId !== this.loadId) return;
            if (!this.map || this.map.chapterId !== chapterId) return;
            if (this.detailSite !== null && this.detailSite.cellId !== site.cellId) return;
            this.detailSite = site;
            this.detailStage = this.stageByCell.get(site.cellId) ?? null;
            this.levelTipOpen = false;
            this.emitStateChange();
        };
        if (this.monsterBoxForSite(site)?.lv) {
            open();
            return;
        }
        void this.mergeServerState(chapterId, loadId).then(() => {
            if (!this.monsterBoxForSite(site)?.lv) return;
            open();
        });
    }

    async upgradeMonsterBox(cellId: number): Promise<void> {
        const context = this.chapter;
        if (!context || this.loadingPushes || this.busyCount > 0 || this.pendingMonsterBoxCells.has(cellId)) return;
        const map = context.map;
        const snapshot = context.serverCellStateCache;
        if (!snapshot || !snapshot.monsterBoxes.some(box => box.cellId === cellId)) {
            console.warn(`[TerritoryModel] 第 ${map.chapterId} 章格子 ${cellId} 不在怪物宝箱快照里，跳过升级`);
            return;
        }
        const chapterId = map.chapterId;
        const loadId = this.loadId;
        this.beginInteraction(cellId);
        this.beginWrite(TERRITORY_WRITE_KIND.MonsterBox, cellId, this.pendingMonsterBoxCells,
            TERRITORY_TEXTS.busyUpgradeMonsterBox,
            () => this.ports.gateway.sendUpMonsterBoxLv(chapterId, cellId),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    if (isMonsterBoxRollRejected(result, failure)) {
                        this.recordMonsterBoxFail(cellId);
                    }
                    this.noteMonsterBoxAttempt(cellId, false);
                    if (failure === TERRITORY_REQUEST_STATUS.rejected) void this.mergeServerState(chapterId, loadId);
                    return false;
                }
                const box = (result as { readonly monsterBox?: ITerritoryMonsterBox | null }).monsterBox ?? null;
                if (!box) {
                    this.resetMonsterBoxFail(cellId);
                    this.noteMonsterBoxAttempt(cellId, true);
                    void this.mergeServerState(chapterId, loadId);
                    return false;
                }
                this.resetMonsterBoxFail(cellId);
                this.noteMonsterBoxAttempt(cellId, true);
                const latest = context.serverCellStateCache;
                if (latest && latest.levelChapter === chapterId) {
                    context.serverCellStateCache = {
                        ...latest,
                        monsterBoxes: withTerritoryMonsterBox(latest.monsterBoxes, box),
                    };
                }
                return false;
            },
        );
    }

    private noteMonsterBoxAttempt(cellId: number, success: boolean): void {
        this.monsterBoxAttemptSeq += 1;
        this.monsterBoxAttempt = { cellId, seq: this.monsterBoxAttemptSeq, success };
        this.monsterBoxTipSuppressed = this.silentWriteTip;
    }

    notifyMonsterBoxRollSettled(cellId: number, fxPlayed = false): void {
        const attempt = this.monsterBoxAttempt;
        if (!attempt || attempt.cellId !== cellId) return;
        if (this.monsterBoxTipSuppressed) return;
        if (!attempt.success) {
            this.showTip(TERRITORY_TEXTS.monsterBoxUpgradeFailed);
            return;
        }
        if (fxPlayed) return;
        const boxes = this.chapter?.serverCellStateCache?.monsterBoxes ?? null;
        const box = boxes?.find(item => item.cellId === cellId) ?? null;
        this.showTip(box ? TERRITORY_TEXTS.monsterBoxUpgraded(box.lv) : TERRITORY_TEXTS.monsterBoxUpgradeSucceeded);
    }

    private hydrateMonsterBoxFailCounts(counts: Readonly<Record<string, number>> | undefined): void {
        this.monsterBoxFailCounts.clear();
        if (!counts) return;
        for (const [key, value] of Object.entries(counts)) {
            const cellId = Number(key);
            const count = Number(value);
            if (Number.isInteger(cellId) && Number.isInteger(count) && count > 0) {
                this.monsterBoxFailCounts.set(cellId, count);
            }
        }
    }

    private persistMonsterBoxFailCounts(): void {
        const chapter = this.chapter;
        if (!chapter || !this.ports.store.saveMonsterBoxFailCounts) return;
        const record: Record<string, number> = {};
        for (const [cellId, count] of this.monsterBoxFailCounts) {
            if (count > 0) record[String(cellId)] = count;
        }
        chapter.saveState = this.ports.store.saveMonsterBoxFailCounts(
            chapter.map.chapterId,
            record,
            chapter.saveState,
        );
    }

    getMonsterBoxFailCount(cellId: number): number {
        return this.monsterBoxFailCounts.get(cellId) ?? 0;
    }

    recordMonsterBoxFail(cellId: number): void {
        const count = (this.monsterBoxFailCounts.get(cellId) ?? 0) + 1;
        this.monsterBoxFailCounts.set(cellId, count);
        this.persistMonsterBoxFailCounts();
    }

    resetMonsterBoxFail(cellId: number): void {
        if (this.monsterBoxFailCounts.has(cellId)) {
            this.monsterBoxFailCounts.delete(cellId);
            this.persistMonsterBoxFailCounts();
        }
    }

    private async handleUnlockThenPass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
    ): Promise<void> {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map || progress.isOwned(site.cellId)) return;
        const isUnlocked = progress.isCellUnlocked(site.cellId);
        if (!isUnlocked) {
            if (!territoryRevealedCells(map, progress, this.previewCellsNow()).includes(site.cellId)) return;
            if (!this.canAffordUnlock(site)) return;
        }
        const kind = isUnlocked ? TERRITORY_WRITE_KIND.Pass : TERRITORY_WRITE_KIND.Unlock;
        this.beginWrite(kind, site.cellId, this.pendingFixedResourceCells,
            isUnlocked ? TERRITORY_TEXTS.busyPass : TERRITORY_TEXTS.busyUnlock,
            () => (isUnlocked
                ? this.ports.gateway.sendPassCell(map.chapterId, site.cellId)
                : this.ports.gateway.sendUnlockCell(map.chapterId, site.cellId)),
            result => {
                if (readWriteFailure(result)) {
                    this.showTip(isUnlocked ? texts.claimFailed : texts.unlockFailed);
                    return false;
                }
                if (isUnlocked) return this.applyFixedResourcePass(site, texts, result);
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                progress.markCellsUnlocked(write.unlockedCellIds ?? [],
                    write.unlockedCellIds === undefined ? site.cellId : undefined);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (texts.unlocked) this.showTip(texts.unlocked);
                if (isTerritoryModelRewardId(site.rewardId)
                    && progress.isCellUnlocked(site.cellId)) {
                    this.requestFixedResourcePass(site, texts, map.chapterId);
                }
                return false;
            },
        );
    }

    private requestFixedResourcePass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
        chapterId: number,
    ): void {
        this.beginWrite(TERRITORY_WRITE_KIND.Pass, site.cellId, this.pendingFixedResourceCells,
            TERRITORY_TEXTS.busyPass,
            () => this.ports.gateway.sendPassCell(chapterId, site.cellId),
            result => this.applyFixedResourcePass(site, texts, result),
        );
    }

    private applyFixedResourcePass(
        site: TerritorySite,
        texts: TerritoryWriteTexts,
        result: unknown,
    ): boolean {
        if (readWriteFailure(result)) {
            this.showTip(texts.claimFailed);
            return false;
        }
        const write = result as { readonly rewards?: readonly ITerritoryGrantedReward[] };
        this.progress?.markCellPassed(site.cellId);
        this.persistProgress();
        this.refreshWalletFromServer(false);
        if (texts.claimed) this.showTip(texts.claimed);
        this.showFixedResourceRewards(site, write.rewards);
        if (site.cellId === LINEUP_GUIDE_CELL_ID) requestGuideEventStep(LINEUP_GUIDE_DIALOG);
        return false;
    }

    private showFixedResourceRewards(
        site: TerritorySite,
        rewards: readonly ITerritoryGrantedReward[] | undefined,
    ): void {
        if (!rewards?.length) return;
        if (site.rewardId === TERRITORY_SILVER_CHEST_REWARD_ID) {
            this.showRewards(rewards, site.cellId, { silverChest: true });
        } else if (this.isModelRewardCell(site)) {
            this.showRewards(rewards, site.cellId, { shards: true });
        } else {
            this.showRewards(rewards, site.cellId);
        }
    }

    private isModelRewardCell(site: TerritorySite): boolean {
        const rules = this.chapter?.previewRules ?? EMPTY_PREVIEW_RULES;
        const cards = rules.length
            ? buildTerritoryBonusCards(rules, this.previewCellsNow())
            : undefined;
        return territoryCellHostsModel(site.buildingId, cards, site.cellId, site.rewardId);
    }

    private canAffordUnlock(site: TerritorySite, silent = false): boolean {
        const chapter = this.chapter;
        if (!chapter) return false;
        const progress = chapter.progress;
        const wallet = chapter.saveState.wallet;
        const check = progress.checkUnlock(site.cellId, Number.MAX_SAFE_INTEGER);
        if (!check.ok) {
            if ('reason' in check && !silent) {
                const focus = check.reason === TERRITORY_TEXTS.prerequisiteNotOwned
                    ? this.prerequisiteFocus(site)
                    : null;
                this.showTip(focus?.text || this.unlockBlockTip(check.reason, site));
                if (focus) {
                    this.publish({ kind: TerritoryModelOutput.FocusCell, cellId: focus.cellId, notice: true });
                }
            }
            return false;
        }
        if (progress.isPrerequisitePending(site.cellId)) {
            if (!silent) {
                const focus = this.prerequisiteFocus(site, progress.unclaimedFixedPrerequisites(site.cellId));
                this.showTip(focus?.text || TERRITORY_TEXTS.notUnlocked);
                if (focus) {
                    this.publish({ kind: TerritoryModelOutput.FocusCell, cellId: focus.cellId, notice: true });
                }
            }
            return false;
        }
        const shortfall = wallet.silver < site.unlock.silverCost ? TERRITORY_TEXTS.silverNotEnough
            : wallet.stamina < site.unlock.staminaCost ? TERRITORY_TEXTS.staminaNotEnough
                : '';
        if (!shortfall) return true;
        if (!silent) this.showTip(shortfall);
        return false;
    }

    private unlockBlockTip(reason: string, site: TerritorySite): string {
        if (reason !== TERRITORY_TEXTS.prerequisiteNotOwned) return reason;
        return this.prerequisiteBlockText(site);
    }

    private prerequisiteBlockText(target: TerritorySite): string {
        const focus = this.prerequisiteFocus(target);
        return focus?.text || TERRITORY_TEXTS.prerequisiteNotOwned;
    }

    private prerequisiteFocus(
        target: TerritorySite,
        blockerCellIds?: readonly number[],
    ): ITerritoryPrerequisiteFocus | null {
        const progress = this.progress;
        const map = this.map;
        if (!progress || !map) return null;
        return territoryPrerequisiteFocus(
            blockerCellIds ?? progress.prerequisiteBlockers(target.cellId), map.sites, this.stageByCell,
            this.patrolChestNames(),
        );
    }

    private patrolChestNames(): ReadonlyMap<number, string> {
        const groups = this.chapter?.monsterBoxGroups;
        const names = new Map<number, string>();
        if (!groups) return names;
        for (const [id, group] of groups) {
            if (group.name) names.set(id, group.name);
        }
        return names;
    }

    private isBattleSite(site: TerritorySite): boolean {
        return isTerritoryBattleSite(site);
    }

    private isAutoStartSite(site: TerritorySite): boolean {
        return this.isBattleSite(site);
    }

    private autoStartStageOf(site: TerritorySite): TerritoryCampaignStage | null {
        if (!this.levelAutoStart || !this.isAutoStartSite(site)) return null;
        return this.stageByCell.get(site.cellId) ?? null;
    }

    private randomResourceOpenCheck(
        cellId: number,
        openedCells?: readonly number[] | ReadonlySet<number>,
    ): TerritoryRandomCellOpenCheck {
        const chapter = this.chapter;
        if (!chapter) return { ok: false, reason: 'notCandidate' };
        const map = chapter.map;
        const progress = chapter.progress;
        const wallet = chapter.saveState.wallet;
        if (!map.randomSites) {
            return { ok: false, reason: 'notCandidate' };
        }
        if (!openedCells) {
            const settled = new Set<number>();
            progress.collectSettledCells(settled);
            openedCells = settled;
        }
        return canOpenTerritoryRandomCell({
            cellId,
            rows: map.rows,
            columns: map.columns,
            candidateCells: map.randomSites.candidateCells,
            openedCells,
            silver: wallet.silver,
            stamina: wallet.stamina,
            silverCost: map.randomSites.triggerSilver,
            staminaCost: map.defaults.staminaCost,
        });
    }

    private async openRandomResourceCell(cellId: number): Promise<void> {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return;
        if (!this.tryRandomResourceOpen(cellId)) return;
        const chapterId = map.chapterId;
        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, cellId, this.pendingRandomResourceCells, null,
            () => this.ports.gateway.sendUnlockCell(chapterId, cellId),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    if (failure === TERRITORY_REQUEST_STATUS.failed) {
                        void this.mergeServerState(chapterId, this.loadId).then(() => {
                            if (!progress.isCellUnlocked(cellId)) this.showTip(TERRITORY_TEXTS.randomOpenFailed);
                        });
                    } else if (!progress.isCellUnlocked(cellId)) {
                        this.showTip(TERRITORY_TEXTS.randomOpenFailed);
                    }
                    return false;
                }
                const write = result as { readonly unlockedCellIds?: readonly number[];
                    readonly rewards?: readonly ITerritoryGrantedReward[] };
                const openedCellIds = write.unlockedCellIds?.length ? write.unlockedCellIds : [cellId];
                const firstCellEver = progress.ownedCells.length === 0;
                progress.markCellsUnlocked(write.unlockedCellIds ?? [], cellId);
                progress.markCellsPassed(openedCellIds);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (write.rewards?.length) {
                    this.showRewards(write.rewards, cellId, { chest: false, ...(firstCellEver ? { popup: true } : {}) });
                }
                return false;
            },
        );
    }


    private hasWriteTicketOf(kind: TERRITORY_WRITE_KIND): boolean {
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].kind === kind) return true;
        }
        return false;
    }

    private monsterBoxForSite(site: TerritorySite): ITerritoryMonsterBox | null {
        const boxes = this.chapter?.serverCellStateCache?.monsterBoxes ?? [];
        const direct = boxes.find(box => box.cellId === site.cellId);
        if (direct?.lv) return direct;
        const anchorCell = this.patrolReportCell(site);
        const anchor = boxes.find(box => box.cellId === anchorCell);
        if (anchor?.lv) return anchor;
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            const groupCells = new Set<number>([site.cellId, anchorCell]);
            for (const item of this.map?.sites ?? []) {
                if (item.type === TERRITORY_SITE_TYPE.PatrolChest && item.id === site.id) groupCells.add(item.cellId);
            }
            const sibling = boxes.find(box => groupCells.has(box.cellId) && box.lv > 0);
            if (sibling) return sibling;
        }
        return direct ?? anchor ?? null;
    }

    applyWriteError(requestName: string, reason: string): void {
        const kind = TERRITORY_WRITE_KIND_BY_REQUEST[requestName];
        if (!kind) return;
        if (!this.hasWriteTicketOf(kind)) return;
        const rejected = reason === NetFailureReason.ServerError;
        const failed = rejected ? TERRITORY_REQUEST_STATUS.rejected : TERRITORY_REQUEST_STATUS.failed;
        console.warn(`[TerritoryModel] ${requestName} 未确认（${reason}），按 ${failed} 当场收尾`);
        this.silentWriteTip = rejected;
        try {
            this.finishNewest(kind, { failed });
        } finally {
            this.silentWriteTip = false;
        }
    }

    applyUnlockRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Unlock, result);
    }

    applyPassRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Pass, result);
    }

    applySweepRsp(result: TerritoryWriteResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.Sweep, result);
    }

    applyIdleRewardRsp(result: TerritoryIdleRewardResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.IdleReward, result);
    }

    applyMonsterBoxRsp(result: TerritoryMonsterBoxUpgradeResult | ITerritoryWriteFailure): void {
        this.finishNewest(TERRITORY_WRITE_KIND.MonsterBox, result);
    }

    private beginWrite(kind: TERRITORY_WRITE_KIND, cellId: number, pending: Set<number> | null,
        busyText: string | null, send: () => TerritorySendStatus,
        handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean, approachBusy = false): void {
        if (pending) {
            if (pending.has(cellId)) return;
            pending.add(cellId);
        }
        const ticket: ITerritoryWriteTicket = {
            id: ++this.writeTicketSeq, kind, cellId, pending,
            loadId: this.loadId, requestId: this.interactionId,
            exitBusy: busyText === null ? null : this.enterBusy(busyText, approachBusy),
            sentAt: Date.now(), handle,
        };
        this.writeTickets.push(ticket);
        this.emitStateChange();
        const status = send();
        if (status === TerritoryRequestStatus.Ok) return;
        this.finishWrite(ticket.id, {
            failed: status === TerritoryRequestStatus.Offline ? TERRITORY_REQUEST_STATUS.offline : TERRITORY_REQUEST_STATUS.failed,
        });
    }

    private finishNewest(kind: TERRITORY_WRITE_KIND, result: unknown): void {
        for (let index = this.writeTickets.length - 1; index >= 0; index--) {
            const ticket = this.writeTickets[index];
            if (ticket.kind === kind) {
                this.finishWrite(ticket.id, result);
                return;
            }
        }
    }

    private finishWrite(ticketId: number, result: unknown): void {
        let index = -1;
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].id === ticketId) {
                index = i;
                break;
            }
        }
        if (index < 0) return;
        const ticket = this.writeTickets.splice(index, 1)[0];
        if (ticket.pending) ticket.pending.delete(ticket.cellId);
        if (ticket.loadId !== this.loadId || ticket.requestId !== this.interactionId) {
            const chapterId = this.map ? this.map.chapterId : '?';
            console.info(
                `[TerritoryModel] 第 ${chapterId} 章格子 ${ticket.cellId} 的写回包被竞态作废`
                + `（交互号 ${ticket.requestId} → ${this.interactionId}），结果不记账`,
            );
            if (ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
            return;
        }
        let chained = false;
        try { chained = ticket.handle(result, ticket); }
        finally {
            if (!chained && ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
        }
    }

    private async startBattleChained(site: TerritorySite, stage: TerritoryCampaignStage,
        ticket: ITerritoryWriteTicket): Promise<void> {
        const chapterId = this.map ? this.map.chapterId : 0;
        try {
            const result = await this.ports.gateway.startBattle(
                ZC_BATTLE_TYPE_CHAPTER, this.battleParamsFor(site, chapterId),
            );
            if (ticket.loadId !== this.loadId || ticket.requestId !== this.interactionId) {
                console.info(`[TerritoryModel] 第 ${chapterId} 章格子 ${site.cellId} 的开战回包被竞态作废`);
                return;
            }
            this.applyBattleStart(site, stage, result, true);
        } finally {
            if (ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === this.loadId) this.emitStateChange();
        }
    }

    private async runCellWrite<T>(
        cellId: number,
        pending: Set<number>,
        busyText: string | null,
        request: () => Promise<T>,
        handle: (result: T) => void,
        approachBusy = false,
    ): Promise<void> {
        if (pending.has(cellId)) return;
        const loadId = this.loadId;
        const requestId = this.interactionId;
        pending.add(cellId);
        this.emitStateChange();
        const exitBusy = busyText === null ? null : this.enterBusy(busyText, approachBusy);
        try {
            const result = await request();
            if (loadId !== this.loadId || requestId !== this.interactionId) {
                const chapterId = this.map ? this.map.chapterId : '?';
                console.info(
                    `[TerritoryModel] 第 ${chapterId} 章格子 ${cellId} 的写回包被竞态作废`
                    + `（交互号 ${requestId} → ${this.interactionId}），结果不记账`,
                );
                return;
            }
            handle(result);
        } finally {
            pending.delete(cellId);
            if (exitBusy) exitBusy();
            if (loadId === this.loadId) this.emitStateChange();
        }
    }

    private enterBusy(text: string, approach = false): () => void {
        const release = () => {
            if (!this.busyReleases.delete(release)) return;
            this.busyCount -= 1;
            if (this.busyCount === 0) this.setBusy(false);
        };
        const wasIdle = this.busyCount === 0;
        this.busyCount += 1;
        this.busyReleases.add(release);
        if (wasIdle) this.setBusy(true, text, approach);
        return release;
    }

    private cancelInteraction(): void {
        this.interactionId += 1;
        this.startingBattle = false;
        this.interactionCell = null;
    }

    private nextInteraction(cellId: number): number {
        this.interactionId += 1;
        this.interactionCell = cellId;
        this.startingBattle = false;
        this.battleHandoff = false;
        return this.interactionId;
    }

    private beginInteraction(cellId: number): void {
        if (this.interactionCell === cellId) return;
        this.nextInteraction(cellId);
    }

    private async startBattle(site: TerritorySite, stage: TerritoryCampaignStage): Promise<void> {
        const chapter = this.chapter;
        if (!chapter) return;
        const map = chapter.map;
        const progress = chapter.progress;
        this.nextInteraction(site.cellId);
        this.startingBattle = true;
        this.emitStateChange();

        if (progress.isCellUnlocked(site.cellId)) {
            this.beginBattle(site, stage);
            return;
        }

        this.beginWrite(TERRITORY_WRITE_KIND.Unlock, site.cellId, null, TERRITORY_TEXTS.busyBattle,
            () => this.ports.gateway.sendUnlockCell(map.chapterId, site.cellId),
            result => {
                const failure = readWriteFailure(result);
                if (failure === TERRITORY_REQUEST_STATUS.rejected) {
                    this.startingBattle = false;
                    this.showTip(TERRITORY_TEXTS.unlockRejected);
                    return false;
                }
                if (failure) {
                    console.warn(`[TerritoryModel] 第 ${map.chapterId} 章格子 ${site.cellId}`
                        + ` 解锁请求未确认（${failure}），按本地继续`);
                } else {
                    const write = result as { readonly unlockedCellIds?: readonly number[];
                        readonly rewards?: readonly ITerritoryGrantedReward[] };
                    progress.markCellsUnlocked(write.unlockedCellIds ?? [], site.cellId);
                    if (write.rewards?.length) this.showRewards(write.rewards, site.cellId);
                }
                this.beginBattle(site, stage);
                return false;
            },
        );
    }

    private beginBattle(
        site: TerritorySite,
        stage: TerritoryCampaignStage,
        battle?: ZCBattleStart,
        approach = false,
    ): void {
        if (!this.map || !this.saveState) return;
        const needsUnlockSilver = !this.progress?.isCellUnlocked(site.cellId)
            && !this.progress?.isAreaPassed(site.cellId)
            && !this.progress?.isOwned(site.cellId);
        const begin = this.ports.store.beginBattle(this.map.chapterId, {
            cellId: site.cellId,
            levelId: stage.levelId,
            silverCost: needsUnlockSilver ? site.unlock.silverCost : 0,
            staminaCost: stage.staminaCost,
        }, this.saveState);
        this.requireChapter().saveState = begin.save;
        if (!begin.ok) {
            const reason = 'reason' in begin ? begin.reason : TERRITORY_TEXTS.resourceNotEnoughFallback;
            this.bossBattleStart = null;
            this.startingBattle = false;
            this.battleHandoff = false;
            this.showTip(reason);
            this.emitStateChange();
            return;
        }
        this.emitStateChange();
        const battleParams = stage.mode === 'match'
            ? this.battleParamsFor(site, this.map.chapterId)
            : undefined;
        const enemyCardIds: number[] = [];
        for (let i = 0; i < stage.enemies.length; i += 1) {
            const cardId = stage.enemies[i].pvpCardId;
            if (cardId) enemyCardIds.push(cardId);
        }
        const waves: ITerritoryBattleNavParams['waves'][number][] = [];
        for (let i = 0; i < stage.waves.length; i += 1) {
            const wave = stage.waves[i];
            if (wave.pvpCardId) {
                waves.push({
                    waveId: wave.waveId,
                    showAtSeconds: wave.showAtSeconds,
                    monsterId: wave.monsterId,
                    pvpCardId: wave.pvpCardId,
                    monsterCount: wave.monsterCount,
                    hpRate: wave.hpRate,
                    attackRate: wave.attackRate,
                    isBoss: wave.isBoss,
                    monsterSize: wave.monsterSize,
                });
            }
        }
        this.navigateToBattle({
            levelId: stage.levelId,
            chapterId: stage.chapterId,
            stage: stage.stage,
            territoryCellId: site.cellId,
            mode: stage.mode,
            enemyName: TERRITORY_TEXTS.stageEnemyName(stage.stage, stage.isBoss),
            enemyCardIds,
            enemyTeamCardIds: stage.enemyTeamCardIds,
            playerCount: TERRITORY_DEFAULT_PLAYER_COUNT,
            hpRate: stage.hpRate,
            attackRate: stage.attackRate,
            openGrideTime: stage.openGrideTime,
            gradeProModifier: stage.gradeProModifier,
            waves,
        }, battle, approach, battleParams);
    }

    switchChapter(offset: number): void {
        const index = this.ports.availableChapters.indexOf(this.currentChapterId);
        const nextChapter = this.ports.availableChapters[index + offset];
        if (nextChapter === undefined || nextChapter === this.currentChapterId) return;
        if (offset > 0) {
            const completion = this.chapterCompletion();
            if (!completion.complete) {
                this.showTip(TERRITORY_TEXTS.requireChapterComplete());
                return;
            }
        }
        this.announceChapterSwitch(nextChapter);
        void this.loadChapter(nextChapter, false);
    }

    selectChapter(chapterId: number): void {
        const chapters = this.ports.availableChapters;
        if (chapterId === this.currentChapterId || !chapters.includes(chapterId)) return;
        if (chapters.indexOf(chapterId) > chapters.indexOf(this.currentChapterId)) {
            const completion = this.chapterCompletion();
            if (!completion.complete) {
                this.showTip(TERRITORY_TEXTS.requireChapterComplete());
                return;
            }
        }
        this.announceChapterSwitch(chapterId);
        void this.loadChapter(chapterId, false);
    }

    private announceChapterSwitch(toChapterId: number): void {
        this.publish({ kind: TerritoryModelOutput.ChapterSwitch, fromChapterId: this.currentChapterId, toChapterId });
    }

    private advanceCompletedChapter(): void {
        if (this.loadingPushes || !this.chapterCompletion().complete) return;
        const index = this.ports.availableChapters.indexOf(this.currentChapterId);
        const nextChapter = index >= 0 ? this.ports.availableChapters[index + 1] : undefined;
        if (nextChapter !== undefined) void this.loadChapter(nextChapter);
    }

    private noteChapterJustCleared(wasComplete: boolean): void {
        if (wasComplete) return;
        if (!this.chapterCompletion().complete) return;
        this.chapterClearPending = true;
    }

    fastTick(now: number): void {
        if (this.writeTickets.length > 0) {
            for (let i = this.writeTickets.length - 1; i >= 0; i--) {
                const ticket = this.writeTickets[i];
                if (!ticket) continue;
                const elapsed = now - ticket.sentAt;
                if (elapsed < WRITE_TIMEOUT_MS) continue;
                console.warn(`[TerritoryModel] ${ticket.kind} 回包超时（等待 ${Math.round(elapsed)}ms，格子 ${ticket.cellId}），按失败收尾`);
                this.finishWrite(ticket.id, { failed: TERRITORY_REQUEST_STATUS.failed });
            }
        }
        if (this.loadingPushes || !this.progress || !this.progress.activeExplorations.length) return;
        const wasComplete = this.chapterCompletion().complete;
        if (!this.settleProgress(now).length) return;
        this.ensureRandomResources();
        this.persistProgress();
        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        if (!wasComplete) this.advanceCompletedChapter();
    }

    slowTick(now: number): void {
        if (this.loadingPushes) return;
        const wasComplete = this.chapterCompletion().complete;
        const claimed = this.settleProgress(now);
        const randomChanged = this.ensureRandomResources();
        if (claimed.length || randomChanged) {
            this.persistProgress();
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        void this.reportPendingPasses();
        if (!wasComplete) this.advanceCompletedChapter();
    }


    private async loadChapter(chapterId: number, autoAdvance = true): Promise<void> {
        const { loader, gateway, store } = this.ports;
        const pushes: ITerritoryChapterPushes = this.loadId === 0
            && this.loadingPushes
            && this.loadingPushes.chapterId === chapterId
            ? this.loadingPushes
            : { chapterId, passCells: new Set(), cellInfo: null };
        this.loadingPushes = pushes;
        const loadId = ++this.loadId;
        const keepFocus = autoAdvance && this.chapterProgressSync?.focusInteractionId === this.interactionId;
        this.cancelInteraction();
        this.chapterProgressSync = { focusInteractionId: keepFocus ? this.interactionId : null };
        this.battleHandoff = false;
        for (const ticket of this.writeTickets) ticket.exitBusy?.();
        this.writeTickets.length = 0;
        this.pendingFixedResourceCells = new Set<number>();
        this.pendingRandomResourceCells = new Set<number>();
        this.pendingMonsterBoxCells = new Set<number>();
        this.monsterBoxAttempt = null;
        this.monsterBoxTipSuppressed = false;
        this.monsterBoxFailCounts.clear();
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        this.chapterClearPending = false;
        this.bossBattleStart = null;
        const previousChapterId = this.chapter ? this.chapter.map.chapterId : this.currentChapterId;
        this.currentChapterId = chapterId;
        gateway.clear();
        this.startingBattle = false;
        this.resultNotice = '';
        this.detailStage = null;
        this.detailSite = null;
        this.levelTipOpen = false;
        this.emitStateChange();

        let bundle: ITerritoryChapterBundle | null;
        try {
            bundle = await loader.load(chapterId);
        } catch (error) {
            if (loadId !== this.loadId) return;
            if (isResourceLoadCancelled(error)) {
                this.loadingPushes = null;
                this.chapterProgressSync = null;
                return;
            }
            console.error('[TerritoryModel] 领地数据加载失败', error);
            this.showTip(TERRITORY_TEXTS.loadFailed);
            this.currentChapterId = previousChapterId;
            this.loadingPushes = null;
            this.emitStateChange();
            this.finishChapterProgressSync(loadId);
            return;
        }
        if (loadId !== this.loadId) return;
        if (bundle == null) {
            this.showTip(TERRITORY_TEXTS.loadFailed);
            this.currentChapterId = previousChapterId;
            this.loadingPushes = null;
            this.emitStateChange();
            this.finishChapterProgressSync(loadId);
            return;
        }

        const { mapJson, campaign, art } = bundle;
        const rawMap = configureTerritoryMap(mapJson);
        const patrolLevelIdByBattleId = bundle.campaign.patrolLevelIdByBattleId;
        let sourceSites: TerritorySite[] = rawMap.sites;
        if (patrolLevelIdByBattleId && patrolLevelIdByBattleId.size > 0) {
            sourceSites = [];
            for (let i = 0; i < rawMap.sites.length; i++) {
                const site = rawMap.sites[i];
                if (site.type !== TERRITORY_SITE_TYPE.PatrolChest || site.battleId === undefined) {
                    sourceSites.push(site);
                } else {
                    const levelId = patrolLevelIdByBattleId.get(site.battleId);
                    sourceSites.push(levelId === undefined ? site : { ...site, patrolLevelId: levelId });
                }
            }
        }
        const sourceMap: TerritoryMapConfig = (sourceSites === rawMap.sites) ? rawMap : {
            ...rawMap,
            sites: sourceSites,
        };
        const bindings = bindTerritoryStages(sourceMap.sites, campaign.stages);
        const battleBindings = bindTerritoryBattleStages(sourceMap.sites, campaign.stages);
        const patrolBindings = bindTerritoryPatrolStages(sourceMap.sites, campaign.stages);
        const stageByCell = expandBindingsToAreaSites(sourceMap.sites, [...battleBindings, ...patrolBindings]);
        const playableMap = applyTerritoryStageUnlocks(sourceMap, bindings);
        const finalSites: TerritorySite[] = [];
        for (let i = 0; i < playableMap.sites.length; i++) {
            const site = playableMap.sites[i];
            if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
                finalSites.push(site);
                continue;
            }
            const stage = stageByCell.get(site.cellId);
            if (stage) {
                finalSites.push({
                    ...site,
                    unlock: {
                        ...site.unlock,
                        staminaCost: stage.staminaCost,
                    },
                });
            } else {
                finalSites.push(site);
            }
        }
        const map: TerritoryMapConfig = {
            ...playableMap,
            sites: finalSites,
        };
        const saveState = store.load(map.chapterId, this.ports.walletSeed());
        const context: ITerritoryChapterContext = {
            map,
            progress: new TerritoryProgress(map, saveState.progress),
            saveState,
            serverCellStateCache: null,
            stages: bindings.map(({ site, stage }) => ({ site, stage })),
            stageByCell,
            monsterBoxGroups: bundle.campaign.monsterBoxGroups,
            monsterGroupByLevelId: bundle.campaign.monsterGroupByLevelId ?? EMPTY_GUARD_MONSTERS,
            itemBoxItemCounts: bundle.campaign.itemBoxItemCounts ?? EMPTY_ITEM_BOX_ITEM_COUNTS,
            previewRules: bundle.campaign.previewRules ?? EMPTY_PREVIEW_RULES,
            chestRescueRules: bundle.campaign.chestRescueRules ?? EMPTY_CHEST_RESCUE_RULES,
            treasureChests: bundle.campaign.treasureChests ?? EMPTY_TREASURE_CHESTS,
            layout: buildTerritoryMapLayout(map),
            art,
            playerCardCount: campaign.playerCardCount,
            idleRewardMaxHours: campaign.idleRewardMaxHours,
            levelAutoStart: campaign.levelAutoStart,
            randomResourceCells: [],
        };
        this.chapter = context;
        this.hydrateMonsterBoxFailCounts(saveState.monsterBoxFailCounts);
        this.serverIdleTimeMs = null;
        this.loadingPushes = null;
        const wasComplete = this.chapterCompletion().complete;
        const returningFromBattle = saveState.battle !== null && saveState.battle !== undefined;
        this.refreshWalletFromServer(false);
        if (pushes.cellInfo) this.mergeCellInfo(context, pushes.cellInfo);
        if (pushes.passCells.size) this.mergePassCells(context, Array.from(pushes.passCells));
        this.ensureRandomResources();

        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        this.refreshServerIdleTime(chapterId);

        await this.mergeServerState(chapterId, loadId, !returningFromBattle);
        if (loadId !== this.loadId) return;

        this.applyStoredBattleResult();
        const now = Date.now();
        this.settleProgress(now);
        this.persistProgress();
        this.noteChapterJustCleared(wasComplete);
        this.emitStateChange();
        void this.reportPendingPasses();
        if (autoAdvance && !wasComplete) this.advanceCompletedChapter();
        this.finishChapterProgressSync(loadId);
    }

    private finishChapterProgressSync(loadId: number): void {
        if (loadId !== this.loadId) return;
        const shouldFocus = this.chapterProgressSync?.focusInteractionId === this.interactionId;
        this.chapterProgressSync = null;
        if (!shouldFocus) return;
        const cellId = this.focusCurrentLevel();
        if (cellId !== null) this.publish({ kind: TerritoryModelOutput.FocusCell, cellId });
    }

    applyPassCellsBro(levelChapter: number, cellIds: readonly number[]): void {
        const chapterId = normalizeTerritoryChapter(levelChapter);
        if (this.loadingPushes) {
            if (chapterId === this.loadingPushes.chapterId) {
                for (const cellId of cellIds) this.loadingPushes.passCells.add(cellId);
            }
            return;
        }
        const context = this.chapter;
        if (!context || chapterId !== context.map.chapterId) return;
        const wasComplete = this.chapterCompletion().complete;
        if (this.mergePassCells(context, cellIds)) {
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        if (!wasComplete) this.advanceCompletedChapter();
    }

    private mergePassCells(context: ITerritoryChapterContext, cellIds: readonly number[]): boolean {
        const unconfirmed: number[] = [];
        for (let i = 0; i < cellIds.length; i += 1) {
            const cellId = cellIds[i];
            if (!context.progress.isServerOwned(cellId)) unconfirmed.push(cellId);
        }
        const pending = context.progress.pendingPassCells.length;
        const added = context.progress.applyServerState({ unlockCells: [], passCells: cellIds });
        let newlyConfirmed = false;
        for (let i = 0; i < unconfirmed.length; i += 1) {
            if (context.progress.isServerOwned(unconfirmed[i])) {
                newlyConfirmed = true;
                break;
            }
        }
        if (!added.length && pending === context.progress.pendingPassCells.length && !newlyConfirmed) return false;
        this.persistChapter(context);
        return true;
    }

    applyCellInfoState(state: ITerritoryCellState): void {
        const chapterId = normalizeTerritoryChapter(state.levelChapter);
        if (this.loadingPushes) {
            if (chapterId === this.loadingPushes.chapterId) {
                const previous = this.loadingPushes.cellInfo;
                const prevUnlock = previous ? previous.unlockCells : [];
                const prevPass = previous ? previous.passCells : [];
                this.loadingPushes.cellInfo = {
                    ...state,
                    unlockCells: Array.from(new Set([...prevUnlock, ...state.unlockCells])),
                    passCells: Array.from(new Set([...prevPass, ...state.passCells])),
                };
            }
            return;
        }
        const context = this.chapter;
        if (!context || chapterId !== context.map.chapterId) return;
        const wasComplete = this.chapterCompletion().complete;
        if (this.mergeCellInfo(context, state)) {
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        if (!wasComplete) this.advanceCompletedChapter();
    }

    private mergeCellInfo(
        context: ITerritoryChapterContext, state: ITerritoryCellState, preserveUnlocks?: readonly number[],
    ): boolean {
        const progress = context.progress;
        const previousBoxes = context.serverCellStateCache?.monsterBoxes ?? [];
        const known = progress.serverStateKnown;
        const unlocked = progress.unlockedCells.length;
        const confirmedOpenedCount = progress.confirmedOpenedCellCount;
        const pending = progress.pendingPassCells.length;
        const unconfirmed: number[] = [];
        for (let i = 0; i < state.passCells.length; i += 1) {
            const cellId = state.passCells[i];
            if (!progress.isServerOwned(cellId)) unconfirmed.push(cellId);
        }
        progress.markServerStateKnown(true);
        const added = progress.applyServerState(state, { replaceUnlocks: true, preserveUnlocks });
        context.serverCellStateCache = state;
        let newlyConfirmed = false;
        for (let i = 0; i < unconfirmed.length; i += 1) {
            if (progress.isServerOwned(unconfirmed[i])) {
                newlyConfirmed = true;
                break;
            }
        }
        const changed = added.length > 0 || !known || unlocked !== progress.unlockedCells.length
            || confirmedOpenedCount !== progress.confirmedOpenedCellCount
            || pending !== progress.pendingPassCells.length
            || newlyConfirmed;
        if (changed) this.persistChapter(context);
        const boxes = state.monsterBoxes ?? [];
        for (let i = 0; i < boxes.length; i += 1) {
            const box = boxes[i];
            const prev = previousBoxes.find(b => b.cellId === box.cellId);
            if (!prev || prev.lv !== box.lv) {
                this.resetMonsterBoxFail(box.cellId);
            }
        }
        return changed || previousBoxes.length !== boxes.length || previousBoxes.some((box, index) =>
            box.cellId !== boxes[index].cellId || box.lv !== boxes[index].lv);
    }

    private ensureRandomResources(): boolean {
        const chapter = this.chapter;
        if (!chapter) return false;
        const map = chapter.map;
        const config = map.randomSites;
        if (!config) return false;
        const progress = chapter.progress;
        const save = chapter.saveState;
        const ownedCells = progress.ownedCells;
        const occupiedCells: number[] = [map.startCellId];
        for (let i = 0; i < ownedCells.length; i += 1) occupiedCells.push(ownedCells[i]);
        for (let i = 0; i < map.sites.length; i += 1) {
            const fp = map.sites[i].footprint;
            for (let j = 0; j < fp.length; j += 1) occupiedCells.push(fp[j]);
        }
        const occupied = new Set(occupiedCells);
        const candidates = new Set(config.candidateCells);
        const adjacentCandidates = new Set<number>();
        const owned = new Set(ownedCells);
        const singleActive = new Set<number>();
        for (let i = 0; i < config.candidateCells.length; i += 1) {
            const cell = config.candidateCells[i];
            if (occupied.has(cell)) continue;
            singleActive.clear();
            singleActive.add(cell);
            if (canClaimTerritoryRandomResource(cell, singleActive, owned, map)) {
                adjacentCandidates.add(cell);
            }
        }
        const rawActive = save.randomResourceCells ?? [];
        const seenActive = new Set<number>();
        const active: number[] = [];
        for (let i = 0; i < rawActive.length; i += 1) {
            const cell = rawActive[i];
            if (seenActive.has(cell)) continue;
            seenActive.add(cell);
            if (candidates.has(cell) && !occupied.has(cell)
                && (!adjacentCandidates.size || adjacentCandidates.has(cell))) {
                active.push(cell);
                if (active.length >= config.maxActive) break;
            }
        }
        while (active.length < config.maxActive) {
            const cell = selectTerritoryRandomResourceCell({
                rows: map.rows,
                columns: map.columns,
                candidateCells: config.candidateCells,
                occupiedCells,
                blockedCells: [],
                activeCells: active,
                claimedCells: [],
                ownedCells,
                maxActive: config.maxActive,
            }, Math.floor(Math.random() * 0x100000000));
            if (cell === null) break;
            active.push(cell);
        }
        let changed = active.length !== this.randomResourceCells.length;
        if (!changed) {
            for (let i = 0; i < active.length; i += 1) {
                if (active[i] !== this.randomResourceCells[i]) {
                    changed = true;
                    break;
                }
            }
        }
        this.requireChapter().randomResourceCells = active;
        this.requireChapter().saveState = { ...save, randomResourceCells: Array.from(active) };
        return changed;
    }

    private async mergeServerState(
        chapterId: number,
        loadId: number,
        isInitialCellSync = false,
    ): Promise<void> {
        const context = this.chapter;
        if (!context) return;
        const total = context.map.rows * context.map.columns;
        const initialUnlocks = isInitialCellSync ? new Set(context.progress.unlockedCells) : null;
        const result = await this.ports.gateway.fetchChapterCells(chapterId, total);
        if (loadId !== this.loadId || context !== this.chapter) return;
        if ('reason' in result) {
            console.warn(`[TerritoryModel] 第 ${chapterId} 章服务端格子状态不可用（${result.reason}），沿用本地存档`);
            return;
        }
        const preserveUnlocks = initialUnlocks
            ? context.progress.unlockedCells.filter(cellId => !initialUnlocks.has(cellId))
            : undefined;
        if (this.mergeCellInfo(context, result.state, preserveUnlocks)) {
            this.emitInitialCellSyncStateChange(isInitialCellSync);
        }
    }


    private applyStoredBattleResult(): void {
        const chapter = this.chapter;
        if (!chapter || !chapter.saveState.battle) return;
        const battle = chapter.saveState.battle;
        this.bossBattleStart = null;
        if (battle.status === TERRITORY_BATTLE_STATUS.Pending) {
            if (chapter.progress.isOwned(battle.cellId)) {
                chapter.saveState = this.ports.store.clearBattle(chapter.map.chapterId, chapter.saveState);
            } else {
                this.resultNotice = TERRITORY_TEXTS.battleIncomplete;
            }
            return;
        }
        if (battle.status === TERRITORY_BATTLE_STATUS.Victory) {
            const wonSite = chapter.map.sites.find((item) => item.cellId === battle.cellId);
            if (wonSite?.type === TERRITORY_SITE_TYPE.PatrolChest) reportGuideComplete('patrolChestWon');
            if (battle.levelId === BOSS_10005_LEVEL_ID && !isGuideEventStepPlayed(BOSS_10005_POST_DIALOG)) {
                requestGuideEventStep(BOSS_10005_POST_DIALOG);
            }
            this.ports.store.markLevelsPassed?.([battle.levelId]);
            this.victoryBattleCells = [battle.cellId];
            const result = this.progress.startExplore(
                battle.cellId,
                Number.MAX_SAFE_INTEGER,
                battle.resolvedAt ?? Date.now(),
            );
            this.resultNotice = result.ok ? TERRITORY_TEXTS.victory : TERRITORY_TEXTS.victoryNoExplore;
            if (result.ok) this.victoryPending = true;
            this.presentPatrolBoxSettle(battle);
        } else if (battle.status === TERRITORY_BATTLE_STATUS.Defeat) {
            this.resultNotice = TERRITORY_TEXTS.defeat;
        }
        this.requireChapter().saveState = this.ports.store.clearBattle(this.map.chapterId, this.saveState);
    }

    private presentPatrolBoxSettle(battle: TerritoryBattleRecord): void {
        const chapter = this.chapter;
        if (!chapter) return;
        if (!battle.goods || battle.goods.length === 0) return;
        const site = chapter.map.sites.find((item) => item.cellId === battle.cellId);
        if (!site || site.type !== TERRITORY_SITE_TYPE.PatrolChest) return;
        const rewards = readTerritoryGrantedRewards(battle.goods);
        if (rewards.length === 0) return;
        const group = site.battleId === undefined ? undefined : chapter.monsterBoxGroups.get(site.battleId);
        const grade = gradeByLevelIdOf(group, battle.levelId) ?? lowestGradeOf(group);
        const readout = grade
            ? territoryMonsterBoxSettleReadoutOf(
                rewards,
                grade.rewards,
                territoryMonsterBoxItemCountsMapper(chapter.itemBoxItemCounts),
            )
            : null;
        this.showRewards(rewards, site.cellId, { monsterBoxSettle: readout });
    }

    private settleProgress(now: number): number[] {
        if (!this.progress) return [];
        const claimed = this.progress.settle(now);
        this.victoryClaimCells = [];
        if (claimed.length) {
            if (this.victoryPending) {
                this.victoryClaimCells = claimed.slice();
                this.victoryPending = false;
            }
            this.resultNotice = TERRITORY_TEXTS.newlyOwned(claimed.length);
            if (this.chapterCompletion().complete) {
                this.resultNotice += TERRITORY_TEXTS.chapterComplete;
            }
            this.persistProgress();
            void this.reportPendingPasses();
        }
        return claimed;
    }

    private reportPendingPasses(): void {
        if (!this.map || !this.progress || this.reportingLoadId === this.loadId) return;
        const loadId = this.loadId;
        if (this.reportedPassLoadId !== loadId) {
            this.reportedPassLoadId = loadId;
            this.reportedPassUnlocks.clear();
        }
        const chapterId = this.map.chapterId;
        const progress = this.progress;
        this.reportingLoadId = loadId;
        try {
            for (const cellId of progress.pendingPassCells) {
                if (!progress.serverStateKnown || !progress.isUnlockable(cellId)) {
                    if (this.reportedPassUnlocks.has(cellId)) continue;
                    if (this.ports.gateway.sendUnlockCell(chapterId, cellId) !== TerritoryRequestStatus.Ok) break;
                    this.reportedPassUnlocks.add(cellId);
                }
            }
        } finally {
            if (this.reportingLoadId === loadId) this.reportingLoadId = null;
        }
    }

    private chapterCompletion(): TerritoryChapterCompletion & { readonly bossCellId: number | null } {
        const progress = this.progress;
        const completedStageCells: number[] = [];
        if (progress) {
            for (let i = 0; i < this.stages.length; i++) {
                const siteCellId = this.stages[i].site.cellId;
                if (progress.isAreaPassed(siteCellId)) {
                    completedStageCells.push(siteCellId);
                }
            }
        }
        const completion = territoryChapterCompletion(this.stages, completedStageCells);
        const bossCellId = chapterFinalBossCell(this.stages);
        const complete = bossCellId === null
            ? completion.complete
            : progress != null && progress.isAreaPassed(bossCellId);
        return { ...completion, complete, bossCellId };
    }

    private persistProgress(): void {
        if (this.chapter) this.persistChapter(this.chapter);
    }

    private persistChapter(context: ITerritoryChapterContext): void {
        context.saveState = {
            ...context.saveState,
            idleRewardAtByLevel: initializeTerritoryIdleRewards(
                context.saveState.idleRewardAtByLevel, this.buildIdleRewardSources(context), Date.now()),
        };
        context.saveState = this.ports.store.saveProgress(
            context.map.chapterId, context.progress.toJSON(), context.saveState,
        );
    }

    private buildIdleRewardSources(context = this.chapter): TerritoryIdleRewardSource[] {
        if (!context) return [];
        const sources: TerritoryIdleRewardSource[] = [];
        for (const item of context.stages) {
            if (!context.progress.isOwned(item.site.cellId) || !item.stage.idleRewards.length) continue;
            sources.push({ levelId: item.stage.levelId, rewards: item.stage.idleRewards });
        }
        return sources;
    }

    async claimIdleRewards(now: number): Promise<void> {
        if (this.loadingPushes || !this.chapter) return;
        if (this.hasWriteTicketOf(TERRITORY_WRITE_KIND.IdleReward)) return;
        this.beginWrite(TERRITORY_WRITE_KIND.IdleReward, 0, null, TERRITORY_TEXTS.busyIdleReward,
            () => this.ports.gateway.sendIdleReward(),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    if (failure !== TERRITORY_REQUEST_STATUS.offline) {
                        this.showTip(TERRITORY_TEXTS.idleRewardFailed);
                        return false;
                    }
                    const idle = this.settleIdleRewards(now);
                    this.emitStateChange();
                    if (idle && idle.rewards.length) this.showRewards(idle.rewards);
                    else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                    return false;
                }
                const write = result as { readonly idleTimeSeconds: number;
                    readonly rewards: readonly ITerritoryGrantedReward[] };
                if (write.idleTimeSeconds > 0) this.applyServerIdleTime(write.idleTimeSeconds);
                if (write.rewards.length) this.showRewards(write.rewards, null, { popup: true });
                else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                return false;
            },
        );
    }

    async sweepIdleRewards(times: number = 1): Promise<void> {
        const chapter = this.chapter;
        if (this.loadingPushes || !chapter) return;
        const target = findHighestPassedTerritoryLevel(chapter.map.sites, this.stageByCell, chapter.progress);
        if (!target) {
            this.showTip(TERRITORY_TEXTS.noSweepTarget);
            return;
        }
        if (this.hasWriteTicketOf(TERRITORY_WRITE_KIND.Sweep)) return;
        const chapterId = chapter.map.chapterId;
        const cellId = target.site.cellId;
        this.beginWrite(TERRITORY_WRITE_KIND.Sweep, cellId, null, TERRITORY_TEXTS.busySweep,
            () => this.ports.gateway.sendSweep(chapterId, cellId, times),
            result => {
                const failure = readWriteFailure(result);
                if (failure) {
                    this.showTip(failure === TERRITORY_REQUEST_STATUS.offline
                        ? TERRITORY_TEXTS.idleRewardOffline : TERRITORY_TEXTS.sweepFailed);
                    return false;
                }
                const write = result as { readonly rewards?: readonly ITerritoryGrantedReward[] };
                if (write.rewards?.length) this.showRewards(write.rewards, cellId, { popup: true });
                else this.showTip(TERRITORY_TEXTS.noIdleRewards);
                return false;
            },
        );
    }

    private applyServerIdleTime(seconds: number): void {
        const ms = Math.floor(seconds) * 1000;
        if (!(ms > 0)) return;
        this.serverIdleTimeMs = ms;
        this.ports.writeServerIdleTimeSeconds?.(Math.floor(seconds));
        const context = this.chapter;
        if (!context) return;
        const ledger = { ...context.saveState.idleRewardAtByLevel };
        for (const key of Object.keys(ledger)) ledger[key] = ms;
        context.saveState = { ...context.saveState, idleRewardAtByLevel: ledger };
        context.saveState = this.ports.store.saveProgress(
            context.map.chapterId, context.progress.toJSON(), context.saveState,
        );
    }

    private refreshServerIdleTime(chapterId: number): void {
        const read = this.ports.readServerIdleTimeSeconds;
        if (!read) return;
        const seconds = read();
        if (!seconds || seconds <= 0) return;
        if (!this.chapter || this.chapter.map.chapterId !== chapterId) return;
        this.applyServerIdleTime(seconds);
        this.emitStateChange();
    }

    private settleIdleRewards(now: number): TerritoryIdleRewardSaveResult | null {
        if (!this.map || !this.saveState) return null;
        const result = this.ports.store.settleIdleRewards(
            this.map.chapterId,
            this.buildIdleRewardSources(),
            this.idleRewardMaxHours,
            now,
            this.saveState,
        );
        this.requireChapter().saveState = result.save;
        return result;
    }


    get state(): ITerritoryViewState {
        return this.stateCache ??= this.buildState();
    }

    private previewCellsNow(): number[] {
        const map = this.map;
        const progress = this.progress;
        if (!map || !progress) return [];
        return territoryPreviewCells({
            sites: map.sites,
            stageByCell: this.stageByCell,
            isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
            rules: this.chapter ? this.chapter.previewRules : EMPTY_PREVIEW_RULES,
            isCellActivated: (cellId) => progress.isCellUnlocked(cellId) || progress.isAreaPassed(cellId),
        });
    }

    private buildState(): ITerritoryViewState {
        const map = this.map;
        const progress = this.progress;
        const ready = this.chapter !== null && this.loadingPushes === null;
        const previewCells = this.previewCellsNow();
        const revealedCells = map && progress ? territoryRevealedCells(map, progress, previewCells) : [];
        const revealedSet = new Set(revealedCells);
        const wallet = this.saveState?.wallet;
        const siteOpenableCells: number[] = [];
        const siteLockCells: number[] = [];
        if (map && progress) {
            for (let i = 0; i < map.sites.length; i++) {
                const site = map.sites[i];
                const cellId = site.cellId;
                if (!revealedSet.has(cellId) || progress.isCellUnlocked(cellId) || progress.isOwned(cellId)) {
                    continue;
                }
                if (progress.isPrerequisitePending(cellId)) {
                    siteLockCells.push(cellId);
                } else if (wallet && this.canAffordUnlock(site, true)) {
                    siteOpenableCells.push(cellId);
                }
            }
        }
        let openedCells: readonly number[] | ReadonlySet<number> = EMPTY_CELL_ARRAY;
        if (progress) {
            this.cachedOpenedSet.clear();
            progress.collectSettledCells(this.cachedOpenedSet);
            openedCells = this.cachedOpenedSet;
        }
        const randomResourceOpenableCells: number[] = [];
        const randomLockCells: number[] = [];
        const candidateCells = map && map.randomSites ? map.randomSites.candidateCells : undefined;
        if (candidateCells) {
            for (let i = 0; i < candidateCells.length; i++) {
                const cellId = candidateCells[i];
                const check = this.randomResourceOpenCheck(cellId, openedCells);
                if (check.ok) {
                    randomResourceOpenableCells.push(cellId);
                } else if (
                    revealedSet.has(cellId) &&
                    progress && !(progress.isCellUnlocked(cellId) || progress.isOwned(cellId)) &&
                    'reason' in check &&
                    check.reason === 'needsNeighbor'
                ) {
                    randomLockCells.push(cellId);
                }
            }
        }
        let idleRewardStartedAt = this.serverIdleTimeMs;
        if (idleRewardStartedAt === null) {
            const sources = this.buildIdleRewardSources();
            for (let i = 0; i < sources.length; i++) {
                const start = this.saveState.idleRewardAtByLevel[String(sources[i].levelId)];
                if (start !== undefined) {
                    idleRewardStartedAt = idleRewardStartedAt === null ? start : Math.min(idleRewardStartedAt, start);
                }
            }
        }
        return {
            ready,
            idleRewardStartedAt,
            idleRewardMaxHours: this.idleRewardMaxHours,
            chapterId: this.currentChapterId,
            map,
            layout: this.layout,
            art: this.art,
            progress,
            monsterBoxes: this.chapter?.serverCellStateCache?.monsterBoxes ?? [],
            revealedCells,
            previewCells,
            siteOpenableCells,
            lockBlockedCells: randomLockCells.length === 0
                ? (siteLockCells.length === 0 ? EMPTY_CELL_ARRAY : siteLockCells)
                : (siteLockCells.length === 0 ? randomLockCells : siteLockCells.concat(randomLockCells)),
            stageByCell: this.stageByCell,
            chestRescueRules: this.chapter?.chestRescueRules ?? EMPTY_CHEST_RESCUE_RULES,
            previewRules: this.chapter?.previewRules ?? EMPTY_PREVIEW_RULES,
            randomResourceCells: this.randomResourceCells,
            randomResourceOpenableCells,
            pendingRandomResourceCells: this.pendingRandomResourceCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingRandomResourceCells),
            pendingFixedResourceCells: this.pendingFixedResourceCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingFixedResourceCells),
            pendingMonsterBoxCells: this.pendingMonsterBoxCells.size === 0 ? EMPTY_CELL_ARRAY : Array.from(this.pendingMonsterBoxCells),
            victoryClaimCells: this.victoryClaimCells,
            victoryBattleCells: this.victoryBattleCells,
            wallet: { silver: wallet?.silver ?? 0, stamina: wallet?.stamina ?? 0 },
            chapterCleared: ready ? this.chapterCompletion().complete : false,
            chapterClearPending: ready ? this.chapterClearPending : false,
            hud: ready ? this.buildHud() : null,
            detail: {
                open: this.detailSite !== null,
                playerStage: this.playerStageContent(),
                levelInfo: this.levelInfoContent(),
                levelTip: this.levelTipOpen ? this.levelTipContent() : null,
                monsterBox: this.monsterBoxDetail(),
            },
        };
    }

    private buildHud(): ITerritoryHudRender {
        const map = this.map;
        if (!map) throw new Error('TerritoryModel 未注入地图配置');
        return buildTerritoryHud({
            map,
            availableChapters: this.ports.availableChapters,
            currentChapterId: this.currentChapterId,
            completion: this.chapterCompletion(),
            playerCardCount: this.playerCardCount,
            wallet: this.saveState?.wallet ?? { silver: 0, stamina: 0 },
            resultNotice: this.resultNotice,
            inventorySummary: this.inventorySummary(),
        });
    }

    private levelInfoContent(): ITerritoryLevelInfoContent | null {
        return buildTerritoryLevelInfo({
            site: this.detailSite,
            stage: this.detailStage,
            progress: this.progress,
            pendingFixedResourceCells: this.pendingFixedResourceCells,
            startingBattle: this.startingBattle,
        });
    }

    private levelTipContent(): ITerritoryLevelTipContent | null {
        return buildTerritoryLevelTip(this.levelInfoContent(), this.detailStage);
    }

    private monsterBoxDetail(): ITerritoryMonsterBoxDetail | null {
        const detailSite = this.detailSite;
        if (!detailSite || detailSite.type !== TERRITORY_SITE_TYPE.PatrolChest) return null;
        const chapter = this.chapter;
        const box = this.monsterBoxForSite(detailSite);
        const battleId = detailSite.battleId;
        const groups = chapter?.monsterBoxGroups;
        const group = battleId === undefined ? null : groups?.get(battleId) ?? null;
        const targetCellId = box?.cellId ?? detailSite.cellId;
        return buildTerritoryMonsterBoxDetail({
            site: detailSite,
            boxCellId: box?.cellId,
            stage: this.detailStage,
            lv: box ? box.lv : 0,
            group,
            monsterGroupByLevelId: chapter?.monsterGroupByLevelId ?? null,
            attempt: this.monsterBoxAttempt,
            failCount: this.getMonsterBoxFailCount(targetCellId),
            upgrading: this.pendingMonsterBoxCells.has(targetCellId),
            rescue: rescueRuleOfCell(chapter?.chestRescueRules, detailSite.cellId),
        });
    }

    private playerStageContent(): ITerritoryPlayerStageContent | null {
        return buildTerritoryPlayerStage({
            site: this.detailSite,
            stage: this.detailStage,
            pendingFixedResourceCells: this.pendingFixedResourceCells,
            startingBattle: this.startingBattle,
            treasureChests: this.chapter?.treasureChests ?? EMPTY_TREASURE_CHESTS,
        });
    }

    private inventorySummary(): string {
        return buildTerritoryInventorySummary(this.saveState, this.idleRewardNames());
    }

    private idleRewardNames(): Map<number, string> {
        return buildTerritoryIdleRewardNames(this.stages);
    }


    private emitStateChange(): void {
        this.stateCache = null;
        this.publish({ kind: TerritoryModelOutput.Changed, isInitialCellSync: false });
        if (this.chapterClearPending && this.state.chapterCleared) {
            this.chapterClearPending = false;
            this.stateCache = null;
        }
    }

    private emitInitialCellSyncStateChange(isInitialCellSync: boolean): void {
        this.stateCache = null;
        this.publish({ kind: TerritoryModelOutput.Changed, isInitialCellSync });
        if (this.chapterClearPending && this.state.chapterCleared) {
            this.chapterClearPending = false;
            this.stateCache = null;
        }
    }

    private navigateToBattle(
        pve: ITerritoryBattleNavParams,
        battle?: ZCBattleStart,
        approach = false,
        battleParams?: readonly string[],
    ): void {
        this.battleHandoff = false;
        const payload: ITerritoryNavigateBattlePayload = approach || battleParams
            ? { pve, battle, approach, battleParams }
            : { pve, battle };
        this.detailSite = null;
        this.detailStage = null;
        this.levelTipOpen = false;
        this.publish({ kind: TerritoryModelOutput.Navigate, payload });
    }

    private showTip(text: string): void {
        if (this.silentWriteTip) return;
        this.publish({ kind: TerritoryModelOutput.Tip, payload: { text } });
    }

    private showRewards(
        rewards: readonly (TerritoryIdleRewardGain | ITerritoryGrantedReward)[],
        originCellId?: number | null,
        options?: ITerritoryRewardPresentation,
    ): void {
        this.publish({ kind: TerritoryModelOutput.Rewards, payload: { rewards, originCellId, options } });
    }

    private setBusy(busy: boolean, text?: string, approach?: boolean): void {
        this.publish({ kind: TerritoryModelOutput.Busy, payload: approach ? { busy, text, approach } : { busy, text } });
    }
}
