import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import type { TerritoryRandomCellOpenCheck } from '../../../core/territory/TerritoryRandomResourceRules';
import {
    canClaimTerritoryRandomResource,
    canOpenTerritoryRandomCell,
    selectTerritoryRandomResourceCell,
} from '../../../core/territory/TerritoryRandomResourceRules';
import { NetFailureReason } from '../../../core/types/NetResult';
import type { ZCBattleStart } from '../../battle/BattleStartModel';
import {
    ZC_BATTLE_TYPE_CHAPTER,
    chapterCellBattleParams,
    chapterTreasureBattleParams,
} from '../../battle/BattleStartModel';
import { isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep } from '../../guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_POST_DIALOG } from '../../guide/model/GuideBoss10005Config';
import { LINEUP_GUIDE_CELL_ID, LINEUP_GUIDE_DIALOG } from '../../guide/model/GuideLineupConfig';
import { WRITE_TIMEOUT_MS } from '../../net/Timeouts';
import { TERRITORY_BATTLE_STATUS } from '../model/TerritoryBattleStatus';
import { buildTerritoryBonusCards, territoryCellHostsModel } from '../model/TerritoryBonusCard';
import type { TerritoryCampaignStage, TerritoryGuardMonster } from '../model/TerritoryCampaignConfig';
import {
    TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK,
    TERRITORY_LEVEL_AUTO_START_FALLBACK,
} from '../model/TerritoryCampaignConfig';
import type { ITerritoryCellState } from '../model/TerritoryCellBitSet';
import { territoryRevealedCells } from '../model/TerritoryCellReveal';
import {
    EMPTY_CHEST_RESCUE_RULES,
    type ITerritoryChestRescueRule,
    rescueRuleOfCell,
} from '../model/TerritoryChestRescueConfig';
import { type ITerritoryGrantedReward, readTerritoryGrantedRewards } from '../model/TerritoryGrantedReward';
import { type TerritoryIdleRewardGain, type TerritoryIdleRewardSource, initializeTerritoryIdleRewards } from '../model/TerritoryIdleReward';
import { TERRITORY_SILVER_CHEST_REWARD_ID, TERRITORY_SITE_TYPE, type TerritoryMapConfig, type TerritorySite, configureTerritoryMap, isTerritoryBattleSite, isTerritoryChestSite, isTerritoryModelRewardId } from '../model/TerritoryMapConfig';
import { type ITerritoryMapLayout, buildTerritoryMapLayout } from '../model/TerritoryMapLayout';
import { type ITerritoryMonsterBox, withTerritoryMonsterBox } from '../model/TerritoryMonsterBox';
import { type ITerritoryMonsterBoxGroup, gradeByLevelIdOf, lowestGradeOf } from '../model/TerritoryMonsterBoxConfig';
import { type ITerritoryMonsterBoxAttempt, buildTerritoryMonsterBoxDetail } from '../model/TerritoryMonsterBoxDetail';
import {
    territoryMonsterBoxItemCountsMapper,
    territoryMonsterBoxSettleReadoutOf
} from '../model/TerritoryMonsterBoxSettle';
import { territoryPatrolAnchorCell, territoryPatrolChestPreview } from '../model/TerritoryMonsterPatrol';
import { type ITerritoryPrerequisiteFocus, territoryPrerequisiteFocus } from '../model/TerritoryPrerequisite';
import { territoryPreviewCells } from '../model/TerritoryPreview';
import type { ITerritoryPreviewRule } from '../model/TerritoryPreviewConfig';
import { TerritoryProgress, normalizeTerritoryChapter } from '../model/TerritoryProgress';
import { TERRITORY_REQUEST_STATUS, type TerritoryRequestFailure, TerritoryRequestStatus } from '../model/TerritoryRequestStatus';
import type {
    TerritoryBattleRecord, TerritoryChapterSave,
    TerritoryIdleRewardSaveResult
} from '../model/TerritorySaveStore';
import { type TerritoryChapterCompletion, applyTerritoryStageUnlocks, bindTerritoryBattleStages, bindTerritoryPatrolStages, bindTerritoryStages, chapterFinalBossCell, expandBindingsToAreaSites, findCurrentTerritoryLevel, findHighestPassedTerritoryLevel, territoryChapterCompletion } from '../model/TerritoryStageBinding';
import {
    TERRITORY_DEFAULT_PLAYER_COUNT,
    TERRITORY_SILVER_RES_KEY,
    TERRITORY_TEXTS,
} from '../model/TerritoryTexts';
import type { ITerritoryChapterChest } from '../model/TerritoryTreasureChests';
import type { IChapterNameCollectRow } from '../model/TerritoryChapterCollectProgress';
import type {
    TerritoryIdleRewardResult,
    TerritoryMonsterBoxUpgradeResult,
    TerritoryStartBattleResult,
    TerritoryWriteResult
} from './TerritoryCellRepository';
import { TerritoryModelOutput } from './TerritoryEvents';
import type { ITerritoryBattleArt } from './TerritoryPageAssets';
import {
    buildTerritoryHud,
    buildTerritoryIdleRewardNames,
    buildTerritoryInventorySummary,
    buildTerritoryLevelInfo,
    buildTerritoryLevelTip,
    buildTerritoryPlayerStage,
} from './TerritoryProjection';
import {
    type ITerritoryWriteHooks,
    type ITerritoryWriteTicket,
    TERRITORY_WRITE_KIND,
    type TerritorySendStatus,
    TerritoryWriteCoordinator,
} from './TerritoryWriteCoordinator';
export { TERRITORY_WRITE_KIND } from './TerritoryWriteCoordinator';
export type { TerritorySendStatus } from './TerritoryWriteCoordinator';

export { TerritoryModelOutput };


    import type {
        ITerritoryBattleNavParams,
        ITerritoryChapterBundle,
        ITerritoryHudRender,
        ITerritoryLevelInfoContent, ITerritoryLevelTipContent,
        ITerritoryModelPorts,
        ITerritoryMonsterBoxDetail,
        ITerritoryNavigateBattlePayload,
        ITerritoryPlayerStageContent,
        ITerritoryRewardPresentation,
        ITerritoryViewState,
        ITerritoryWriteFailure,
        TerritoryModelOutputEvent
    } from './TerritoryModelContracts';
export type {
    ITerritoryBattleNavParams, ITerritoryCellGateway, ITerritoryChapterBundle,
    ITerritoryChapterLoader, ITerritoryChapterStore, ITerritoryDetailState, ITerritoryHudRender, ITerritoryLevelDrop,
    ITerritoryLevelInfoContent, ITerritoryLevelTipContent, ITerritoryLevelTipEnemy, ITerritoryModelPorts,
    ITerritoryMonsterBoxDetail, ITerritoryNavigateBattlePayload, ITerritoryPlayerStageContent, ITerritoryRewardPresentation, ITerritorySetBusyPayload, ITerritoryShowRewardsPayload, ITerritoryShowTipPayload, ITerritoryViewState, ITerritoryWriteFailure, TerritoryModelOutputEvent
} from './TerritoryModelContracts';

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

function readWriteFailure(result: unknown): TerritoryRequestFailure | null {
    if (!result || typeof result !== 'object') return null;
    if ('failed' in result) return (result as ITerritoryWriteFailure).failed;
    return 'reason' in result ? (result as { readonly reason: TerritoryRequestFailure }).reason : null;
}

function isMonsterBoxRollRejected(result: unknown, failure: TerritoryRequestFailure): boolean {
    return failure === TERRITORY_REQUEST_STATUS.rejected
        && !!result && typeof result === 'object' && !('failed' in result);
}


const EMPTY_CELL_ARRAY: readonly number[] = [];

const EMPTY_GUARD_MONSTERS: ReadonlyMap<number, readonly TerritoryGuardMonster[]> = new Map();

const EMPTY_ITEM_BOX_ITEM_COUNTS: ReadonlyMap<number, number> = new Map();

const EMPTY_PREVIEW_RULES: readonly ITerritoryPreviewRule[] = [];

const EMPTY_TREASURE_CHESTS: readonly ITerritoryChapterChest[] = [];

export function resolveInitialTerritoryChapter(
    selectedChapter: number | undefined,
    availableChapters: readonly number[],
): number {
    return selectedChapter !== undefined && availableChapters.includes(selectedChapter)
        ? selectedChapter
        : availableChapters[0] ?? 1;
}

function readAvailableChapters(value: ITerritoryModelPorts['availableChapters']): readonly number[] {
    return typeof value === 'function' ? value() : value;
}

const FIXED_RESOURCE_TWO_STEP_TEXTS = {
    unlocked: '',
    unlockFailed: TERRITORY_TEXTS.fixedResourceUnlockFailed,
    claimed: '',
    claimFailed: TERRITORY_TEXTS.fixedResourceClaimFailed,
} as const;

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
    readonly chapterCollect: IChapterNameCollectRow | null;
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


export class TerritoryModel {
    private readonly outputs = new Set<(output: TerritoryModelOutputEvent) => void>();

    onOutput(listener: (output: TerritoryModelOutputEvent) => void): () => void {
        this.outputs.add(listener);
        return () => { this.outputs.delete(listener); };
    }

    private publish(output: TerritoryModelOutputEvent): void {
        for (const listener of this.outputs) listener(output);
    }

    /** 通过地块反馈统一出口：只播本次新通过的格子（历史同步 / 重复确认不补播）。 */
    private publishCellsPassed(cellIds: readonly number[]): void {
        if (!cellIds.length || !this.map) return;
        // 先清状态缓存：控制器收到 CellsPassed 会先推一帧最新 Render（含最新 passedCells），
        // 入口视图用新状态计算飞入基线，避免拿到上一帧旧进度导致进度条倒退/封顶。
        this.stateCache = null;
        this.publish({
            kind: TerritoryModelOutput.CellsPassed,
            chapterId: this.map.chapterId,
            cellIds: cellIds.slice(),
        });
    }

    private currentChapterId: number;
    private chapter: ITerritoryChapterContext | null = null;
    private readonly chapterCollectClaimed = new Map<number, readonly number[]>();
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
    private readonly writes = new TerritoryWriteCoordinator();
    private readonly writeHooks: ITerritoryWriteHooks = {
        emitStateChange: () => this.emitStateChange(),
        setBusy: (busy, text, approach) => this.setBusy(busy, text, approach),
        currentLoadId: () => this.loadId,
        chapterLabel: () => this.map ? this.map.chapterId : '?',
    };
    private get startingBattle() { return this.writes.startingBattle; }
    private set startingBattle(value: boolean) { this.writes.startingBattle = value; }
    private get battleWriteCell() { return this.writes.battleWriteCell; }
    private set battleWriteCell(value: number | null) { this.writes.battleWriteCell = value; }
    private get battleHandoff() { return this.writes.battleHandoff; }
    private set battleHandoff(value: boolean) { this.writes.battleHandoff = value; }
    private get pendingFixedResourceCells() { return this.writes.pendingFixedResourceCells; }
    private get pendingRandomResourceCells() { return this.writes.pendingRandomResourceCells; }
    private get pendingMonsterBoxCells() { return this.writes.pendingMonsterBoxCells; }
    private get writeTickets() { return this.writes.writeTickets; }
    private get interactionId() { return this.writes.interactionId; }
    private set interactionId(value: number) { this.writes.interactionId = value; }
    private get interactionCell() { return this.writes.interactionCell; }
    private set interactionCell(value: number | null) { this.writes.interactionCell = value; }
    private get busyCount() { return this.writes.busyCount; }
    private monsterBoxAttempt: ITerritoryMonsterBoxAttempt | null = null;
    private monsterBoxAttemptSeq = 0;
    private monsterBoxTipSuppressed = false;
    private readonly monsterBoxFailCounts = new Map<number, number>();
    private silentWriteTip = false;
    private readonly reportedPassUnlocks = new Set<number>();
    private reportedPassLoadId = -1;
    private victoryClaimCells: number[] = [];
    private victoryPending = false;
    private victoryBattleCells: number[] = [];
    private chapterClearPending = false;
    private pendingNextChapterAdvance = false;
    private chapterRefreshPending = false;
    private chapterRefreshTried = false;
    private releaseChaptersSubscription: (() => void) | null = null;
    private reportingLoadId: number | null = null;
    private loadId = 0;
    private chapterProgressSync: { focusInteractionId: number | null } | null = null;
    private resultNotice = '';
    private detailStage: TerritoryCampaignStage | null = null;
    private detailSite: TerritorySite | null = null;
    private levelTipOpen = false;
    private bossBattleStart: { readonly battleId: string; readonly seed: string } | null = null;
    private stateCache: ITerritoryViewState | null = null;
    private battleSuspended = false;
    private readonly cachedOpenedSet = new Set<number>();

    constructor(private readonly ports: ITerritoryModelPorts) {
        this.currentChapterId = resolveInitialTerritoryChapter(
            ports.selectedChapter, readAvailableChapters(ports.availableChapters));
        this.loadingPushes = { chapterId: this.currentChapterId, passCells: new Set(), cellInfo: null };
        this.releaseChaptersSubscription = ports.subscribeAvailableChapters?.(() => this.onAvailableChaptersChanged()) ?? null;
    }

    private availableChapters(): readonly number[] {
        return readAvailableChapters(this.ports.availableChapters);
    }

    private onAvailableChaptersChanged(): void {
        if (this.battleSuspended || this.loadingPushes || !this.chapter) return;
        this.emitStateChange();
        if (this.pendingNextChapterAdvance) this.advanceCompletedChapter();
    }


    start(): void {
        void this.loadChapter(this.currentChapterId);
    }

    suspendForBattle(): boolean {
        if (!this.chapter || this.loadingPushes) return false;
        this.battleSuspended = true;
        this.loadId += 1;
        this.cancelInteraction();
        this.writes.resetForLoad();
        this.ports.gateway.clear();
        this.pendingNextChapterAdvance = false;
        this.chapterRefreshPending = false;
        this.chapterRefreshTried = false;
        this.chapterProgressSync = null;
        return true;
    }

    resumeAfterBattle(): void {
        const chapter = this.chapter;
        if (!this.battleSuspended || !chapter) return;
        this.battleSuspended = false;
        const chapterId = chapter.map.chapterId;
        const saveState = this.ports.store.load(chapterId, this.ports.walletSeed());
        // 结算写入发生在对局期间，重新读取存档并沿用本章的静态布局与美术。
        this.chapter = { ...chapter, saveState, progress: new TerritoryProgress(chapter.map, saveState.progress), serverCellStateCache: null };
        this.startingBattle = false;
        this.battleWriteCell = null;
        this.battleHandoff = false;
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        this.chapterClearPending = false;
        this.resultNotice = '';
        this.hydrateMonsterBoxFailCounts(saveState.monsterBoxFailCounts);
        this.refreshWalletFromServer(false);
        this.ensureRandomResources();
        this.emitStateChange();
        this.refreshServerIdleTime(chapterId);
        void this.finishChapterEntry(chapterId, this.loadId, !!saveState.battle, true);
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
        this.releaseChaptersSubscription?.();
        this.releaseChaptersSubscription = null;
        this.pendingNextChapterAdvance = false;
        this.chapterRefreshPending = false;
        this.chapterRefreshTried = false;
        this.chapter = null;
        this.chapterCollectClaimed.clear();
        this.loadingPushes = null;
        this.chapterProgressSync = null;
        this.stateCache = null;
        this.cancelInteraction();
        this.battleHandoff = false;
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        this.writes.releaseAll();
        this.writes.clearPending();
        this.monsterBoxAttempt = null;
        this.outputs.clear();
    }

    get lastBossBattleStart(): Readonly<{ battleId: string; seed: string }> | null {
        return this.bossBattleStart;
    }

    get detailBattleLevelId(): number {
        return this.detailSite && this.detailStage ? this.detailStage.levelId : 0;
    }

    private hasPendingWrites(): boolean {
        return this.writes.hasPendingWrites();
    }

    private hasInFlightWrites(): boolean {
        return this.loadingPushes !== null || this.writes.hasInFlightWrites();
    }

    private canBeginInteraction(): boolean {
        return !this.hasInFlightWrites();
    }

    private interactionBlockReason(): string {
        if (this.loadingPushes) return '章节推送还在加载中';
        return this.writes.blockReason();
    }

    pendingAutoStartBattleLevel(site: TerritorySite): number {
        if (!this.progress || !this.map || !this.isBattleSite(site)) return 0;
        if (!this.canBeginInteraction()) return 0;
        if (this.progress.isCellUnlocked(site.cellId) || this.progress.isAreaPassed(site.cellId)) return 0;
        return this.autoStartStageOf(site)?.levelId ?? 0;
    }


    focusCurrentLevel(): number | null {
        if (!this.canBeginInteraction()) {
            if (this.loadingPushes) this.showTip(TERRITORY_TEXTS.loadingChapter);
            return null;
        }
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
        const blockedBy = this.interactionBlockReason();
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
        const blockedBy = this.loadingPushes ? '章节推送还在加载中'
            : !chapter ? '章节还没加载完'
                : this.interactionBlockReason();
        if (!chapter || blockedBy) {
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
        else if (this.startingBattle || this.battleWriteCell !== null || !this.hasPendingWrites()) this.cancelInteraction();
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
        this.battleWriteCell = null;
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
        if (!this.canBeginInteraction() || !site || !stage || !this.map || !this.saveState || !this.progress) {
            return false;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
            if (!this.progress.isCellUnlocked(site.cellId) && !this.progress.isAreaPassed(site.cellId)) {
                return false;
            }
        }
        return this.saveState.wallet.stamina >= stage.staminaCost;
    }

    requestBattle(): void {
        const site = this.detailSite;
        const stage = this.detailStage;
        if (!this.canBeginInteraction() || !site || !this.map || !this.saveState || !this.progress) return;
        if (!stage) {
            if (site.type === TERRITORY_SITE_TYPE.Stage || site.type === TERRITORY_SITE_TYPE.Boss) {
                void this.handleUnlockOnly(site);
            }
            return;
        }
        if (this.isBattleSite(site) || site.type === TERRITORY_SITE_TYPE.PatrolChest) {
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
        this.battleWriteCell = site.cellId;
        try {
            await this.runCellWrite(
                site.cellId, this.pendingFixedResourceCells, TERRITORY_TEXTS.busyBattle,
                () => this.ports.gateway.startBattle(
                    ZC_BATTLE_TYPE_CHAPTER,
                    this.battleParamsFor(site, map.chapterId),
                ),
                (result) => this.applyBattleStart(site, stage, result),
            );
        } finally {
            if (this.battleWriteCell === site.cellId) this.battleWriteCell = null;
        }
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
        if (!context || !this.canBeginInteraction()) return;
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
        const newlyPassed = this.progress?.markServerCellPassed(site.cellId) ?? false;
        this.persistProgress();
        this.refreshWalletFromServer(false);
        if (texts.claimed) this.showTip(texts.claimed);
        this.showFixedResourceRewards(site, write.rewards);
        if (newlyPassed) this.publishCellsPassed([site.cellId]);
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
                const newlyPassed = progress.markCellsPassed(openedCellIds);
                this.persistProgress();
                this.refreshWalletFromServer(false);
                if (write.rewards?.length) {
                    this.showRewards(write.rewards, cellId, { chest: false, ...(firstCellEver ? { popup: true } : {}) });
                }
                if (!progress.serverStateKnown) this.publishCellsPassed(newlyPassed);
                return false;
            },
        );
    }


    private hasWriteTicketOf(kind: TERRITORY_WRITE_KIND): boolean {
        return this.writes.hasTicketOf(kind);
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
        this.writes.beginWrite({ kind, cellId, pending, busyText, send, handle, approachBusy }, this.writeHooks);
    }

    private finishNewest(kind: TERRITORY_WRITE_KIND, result: unknown): void {
        this.writes.finishNewest(kind, result, this.writeHooks);
    }

    private finishWrite(ticketId: number, result: unknown): void {
        this.writes.finishWrite(ticketId, result, this.writeHooks);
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
        return this.writes.enterBusy(text, approach, this.writeHooks);
    }

    private cancelInteraction(): void {
        this.writes.cancelInteraction();
    }

    private nextInteraction(cellId: number): number {
        return this.writes.nextInteraction(cellId);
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
                    this.battleWriteCell = null;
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
            this.battleWriteCell = null;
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
                    ...(wave.restMonsterNum ? { restMonsterNum: wave.restMonsterNum } : {}),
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
        const chapters = this.availableChapters();
        const index = chapters.indexOf(this.currentChapterId);
        const nextChapter = chapters[index + offset];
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
        const chapters = this.availableChapters();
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
        const chapters = this.availableChapters();
        const index = chapters.indexOf(this.currentChapterId);
        const nextChapter = index >= 0 ? chapters[index + 1] : undefined;
        if (nextChapter !== undefined) {
            this.pendingNextChapterAdvance = false;
            void this.loadChapter(nextChapter);
            return;
        }
        this.pendingNextChapterAdvance = true;
        this.requestAvailableChaptersRefresh();
    }

    private requestAvailableChaptersRefresh(): void {
        const refresh = this.ports.refreshAvailableChapters;
        if (!refresh || this.chapterRefreshPending || this.chapterRefreshTried) return;
        this.chapterRefreshPending = true;
        this.chapterRefreshTried = true;
        const loadId = this.loadId;
        void refresh().then(() => {
            if (loadId !== this.loadId) return;
            this.chapterRefreshPending = false;
            if (!this.chapter) return;
            this.emitStateChange();
            if (this.pendingNextChapterAdvance) this.advanceCompletedChapter();
        }, () => {
            if (loadId === this.loadId) this.chapterRefreshPending = false;
        });
    }

    private noteChapterJustCleared(wasComplete: boolean): void {
        if (wasComplete) return;
        if (!this.chapterCompletion().complete) return;
        this.chapterClearPending = true;
    }

    fastTick(now: number): void {
        this.writes.expireTimedOut(now, this.writeHooks, WRITE_TIMEOUT_MS);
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
        this.writes.resetForLoad();
        this.monsterBoxAttempt = null;
        this.monsterBoxTipSuppressed = false;
        this.monsterBoxFailCounts.clear();
        this.victoryClaimCells = [];
        this.victoryPending = false;
        this.victoryBattleCells = [];
        this.chapterClearPending = false;
        this.pendingNextChapterAdvance = false;
        this.chapterRefreshPending = false;
        this.chapterRefreshTried = false;
        this.bossBattleStart = null;
        const previousChapterId = this.chapter ? this.chapter.map.chapterId : this.currentChapterId;
        this.currentChapterId = chapterId;
        gateway.clear();
        this.startingBattle = false;
        this.battleWriteCell = null;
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
            chapterCollect: bundle.campaign.chapterCollect ?? null,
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
        const returningFromBattle = saveState.battle !== null && saveState.battle !== undefined;
        this.refreshWalletFromServer(false);
        if (pushes.cellInfo) this.mergeCellInfo(context, pushes.cellInfo);
        if (pushes.passCells.size) this.mergePassCells(context, Array.from(pushes.passCells));
        this.ensureRandomResources();

        this.emitStateChange();
        this.refreshServerIdleTime(chapterId);

        await this.finishChapterEntry(chapterId, loadId, returningFromBattle, autoAdvance);
    }

    private async finishChapterEntry(chapterId: number, loadId: number, returningFromBattle: boolean, autoAdvance: boolean): Promise<void> {
        const wasCompleteBeforeBattle = this.chapterCompletion().complete;
        await this.mergeServerState(chapterId, loadId, !returningFromBattle);
        if (loadId !== this.loadId) return;

        // 重进已通关的旧章不能当成首次通关自动切下一章；但战斗胜利返回时，
        // 即使服务端快照已经带上通关结果，只要出战前还没通关，仍应自动切下一章。
        const wasComplete = returningFromBattle
            ? wasCompleteBeforeBattle
            : this.chapterCompletion().complete;
        const now = Date.now();
        this.applyStoredBattleResult(now);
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

    setChapterCollectClaimedIndexes(chapterId: number, indexes: readonly number[]): void {
        const chapter = normalizeTerritoryChapter(chapterId);
        const set = new Set<number>();
        for (let i = 0; i < indexes.length; i++) {
            const idx = Math.floor(Number(indexes[i]));
            if (Number.isSafeInteger(idx) && idx >= 1) set.add(idx);
        }
        const next = Object.freeze(Array.from(set).sort((a, b) => a - b));
        const prev = this.chapterCollectClaimed.get(chapter);
        if (prev && prev.length === next.length && prev.every((v, i) => v === next[i])) return;
        this.chapterCollectClaimed.set(chapter, next);
        if (this.chapter && this.chapter.map.chapterId === chapter) this.emitStateChange();
    }

    mergeChapterCollectClaimedIndexes(chapterId: number, indexes: readonly number[]): void {
        if (!indexes.length) return;
        const chapter = normalizeTerritoryChapter(chapterId);
        const prev = this.chapterCollectClaimed.get(chapter) ?? [];
        this.setChapterCollectClaimedIndexes(chapter, prev.concat(indexes));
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
        const merged = this.mergePassCells(context, cellIds);
        if (merged.changed) {
            this.noteChapterJustCleared(wasComplete);
            this.emitStateChange();
        }
        this.publishCellsPassed(merged.newlyPassed);
        if (!wasComplete) this.advanceCompletedChapter();
    }

    private mergePassCells(
        context: ITerritoryChapterContext,
        cellIds: readonly number[],
    ): { readonly changed: boolean; readonly newlyPassed: readonly number[] } {
        const unconfirmed: number[] = [];
        const locallyPassed = new Set<number>();
        const seenUnconfirmed = new Set<number>();
        for (let i = 0; i < cellIds.length; i += 1) {
            const cellId = cellIds[i];
            if (!context.progress.isServerOwned(cellId) && !seenUnconfirmed.has(cellId)) {
                seenUnconfirmed.add(cellId);
                unconfirmed.push(cellId);
                // 仅未同步时沿用本地进度，已播放过的格子无需在确认时重播。
                if (!context.progress.serverStateKnown && context.progress.isOwned(cellId)) locallyPassed.add(cellId);
            }
        }
        const pending = context.progress.pendingPassCells.length;
        const added = context.progress.applyServerState({ unlockCells: [], passCells: cellIds });
        const confirmed: number[] = [];
        const newlyPassed: number[] = [];
        for (let i = 0; i < unconfirmed.length; i += 1) {
            const cellId = unconfirmed[i];
            if (context.progress.isServerOwned(cellId)) {
                confirmed.push(cellId);
                if (!locallyPassed.has(cellId)) newlyPassed.push(cellId);
            }
        }
        const changed = added.length > 0
            || pending !== context.progress.pendingPassCells.length
            || confirmed.length > 0;
        if (changed) this.persistChapter(context);
        return { changed, newlyPassed };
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


    private applyStoredBattleResult(now = Date.now()): void {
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
                now,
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
            if (!this.progress.serverStateKnown) this.publishCellsPassed(claimed);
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
            chapterCollect: this.chapter?.chapterCollect ?? null,
            chapterCollectClaimedIndexes: this.chapterCollectClaimed.get(this.currentChapterId) ?? EMPTY_CELL_ARRAY,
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
            availableChapters: this.availableChapters(),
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
        const shortageKey = text === TERRITORY_TEXTS.silverNotEnough ? TERRITORY_SILVER_RES_KEY : '';
        this.publish({
            kind: TerritoryModelOutput.Tip,
            payload: shortageKey ? { text, shortageKey } : { text },
        });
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
