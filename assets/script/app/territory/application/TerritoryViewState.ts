import type { TerritoryProgress } from '../model/TerritoryProgress';
import {
    buildTerritoryMonsterPatrols,
    territoryPatrolPassedCells,
    type ITerritoryMonsterPatrol,
} from '../model/TerritoryMonsterPatrol';
import { buildTerritoryBossGuards, type ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import {
    buildTerritoryChestRescueHeroes,
    type ITerritoryChestRescueHero,
} from '../model/TerritoryChestRescueHero';
import {
    buildTerritoryChestRescueBubbles,
    type ITerritoryChestRescueBubble,
} from '../model/TerritoryChestRescueBubble';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import {
    isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_SITE_TYPE, territoryStartModelOf,
    type ITerritoryStartModel, type TerritorySite,
} from '../model/TerritoryMapConfig';
import { territoryUnlockShortfall } from '../model/TerritoryCostShortfall';
import { territoryMonsterBoxLvByCell } from '../model/TerritoryMonsterBox';
import {
    buildTerritoryConditionBubbles,
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    territoryBubbleAlternationOf,
    type ITerritoryBubbleAlternation,
    type ITerritoryConditionBubble,
} from '../model/TerritoryConditionBubble';
import { isTerritoryRescueBubbleOnlyRule, type ITerritoryChestRescueRule } from '../model/TerritoryChestRescueConfig';
import { buildTerritoryBonusCards, type ITerritoryBonusCard } from '../model/TerritoryBonusCard';
import { buildTerritoryOpenedProgress, type ITerritoryOpenedProgress } from '../model/TerritoryOpenedProgress';
import {
    buildTerritoryChapterCollectProgress,
    type IChapterCollectProgressState,
} from '../model/TerritoryChapterCollectProgress';
import { territoryMainRoadCells } from '../model/TerritoryMainRoad';
import {
    territoryStageDisplayCells,
    type ITerritoryStageBuildingCell,
    type ITerritoryStageRewardCell,
} from '../model/TerritoryStageReward';
import type { ITerritoryViewState } from './TerritoryModel';

const EMPTY_STAGE_BY_CELL: ReadonlyMap<number, TerritoryCampaignStage> = new Map();

export type ITerritoryProgressView = Pick<TerritoryProgress,
    'isCellUnlocked' | 'isOwned' | 'isAreaPassed' | 'isDisabled' | 'explorationAt' | 'checkUnlock'
    | 'prerequisiteBlockers'
    | 'isPrerequisitePending'> & { readonly serverPassedCellCount?: number };
export enum TERRITORY_STATION_STATE {
    Owned = 'owned',
    Exploring = 'exploring',
    Available = 'available',
    Locked = 'locked',
}

export interface ITerritoryStationState {
    readonly unlocked: boolean;
    readonly owned: boolean;
    readonly opened: boolean;
    readonly battle: boolean;
    readonly areaPassed: boolean;
    readonly openable: boolean;
    readonly pending: boolean;
    readonly phase: TERRITORY_STATION_STATE;
    readonly silverRed: boolean;
    readonly staminaShort: boolean;
    readonly monsterBoxLv: number;
}

function territoryUnlockableChestCells(state: Pick<ITerritoryRenderState, 'map' | 'siteOpenableCells'>): readonly number[] {
    const sites = state.map?.sites;
    if (!sites || sites.length === 0) return [];
    const openableSet = new Set(state.siteOpenableCells);
    const result: number[] = [];
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (isTerritoryChestSite(site) && openableSet.has(site.cellId)) {
            result.push(site.cellId);
        }
    }
    return result;
}

function territoryRescueChestCells(state: Pick<ITerritoryRenderState, 'chestRescueRules' | 'progress'>): readonly number[] {
    const rules = state.chestRescueRules;
    const progress = state.progress;
    if (!rules || !progress) return [];
    const cells: number[] = [];
    for (const [cellId, rule] of rules) {
        // 2026-12-21：只喊「救救我！」的显示行（267 女主）不是可点的救援宝箱，别进引导候选。
        if (isTerritoryRescueBubbleOnlyRule(rule)) continue;
        if (!progress.isOwned(cellId)) cells.push(cellId);
    }
    return cells.sort((a, b) => a - b);
}

export function isGuideRescueLevelFallback(focusNode: string, state: Pick<ITerritoryRenderState,
    'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>): boolean {
    if (focusNode !== 'Map/Chest_Rescue') return false;
    const cells = territoryRescueChestCells(state);
    if (cells.length === 0) return false;
    const blocked = cells.filter((cellId) => (state.progress?.prerequisiteBlockers?.(cellId)?.length ?? 0) > 0);
    return blocked.length === cells.length;
}

function rescuePrerequisiteLevelCells(
    cellId: number,
    state: Pick<ITerritoryRenderState,
        'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>,
): readonly number[] {
    const blockers = state.progress?.prerequisiteBlockers?.(cellId) ?? [];
    for (const cell of blockers) {
        const stage = state.stageByCell.get(cell);
        if (stage) return guideMapFocusCells(`Map/Level_${stage.levelId}`, state);
    }
    return [];
}

function territoryChestPendingCells(state: Pick<ITerritoryRenderState, 'map' | 'progress'>): readonly number[] {
    const progress = state.progress;
    const sites = state.map?.sites;
    if (!progress || !sites || sites.length === 0) return [];
    const result: number[] = [];
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.type === TERRITORY_SITE_TYPE.FixedResource
            && progress.isCellUnlocked(site.cellId)
            && !progress.isOwned(site.cellId)) {
            result.push(site.cellId);
        }
    }
    return result;
}

export function isTerritoryChestActionable(
    state: Pick<ITerritoryRenderState, 'map' | 'progress' | 'siteOpenableCells'>,
    cellId: number,
): boolean {
    const sites = state.map?.sites;
    if (!sites) return false;
    let site: TerritorySite | null = null;
    for (let i = 0; i < sites.length; i++) {
        if (sites[i].cellId === cellId) {
            site = sites[i];
            break;
        }
    }
    if (!site || !isTerritoryChestSite(site)) return false;
    if (state.siteOpenableCells.includes(cellId)) return true;
    if (site.type === TERRITORY_SITE_TYPE.PatrolChest) return false;
    const progress = state.progress;
    return !!progress && progress.isCellUnlocked(cellId) && !progress.isOwned(cellId);
}

function territoryFlipPool(state: Pick<ITerritoryRenderState, 'map' | 'siteOpenableCells' | 'randomResourceOpenableCells'>): readonly number[] {
    const fixed = territoryUnlockableChestCells(state);
    return fixed.length ? [...state.randomResourceOpenableCells, ...fixed] : state.randomResourceOpenableCells;
}

export function guideMapFocusCells(focusNode: string, state: Pick<ITerritoryRenderState,
    'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>): readonly number[] {
    if (/^Map\/Chest_\d+$/.test(focusNode)) return territoryChestPendingCells(state);
    const tile = /^Map\/Tile_([123])$/.exec(focusNode);
    if (tile) {
        const pool = territoryFlipPool(state);
        if (!pool.length) return [];
        const index = Math.min(Number(tile[1]) - 1, pool.length - 1);
        return [...pool.slice(index), ...pool.slice(0, index)];
    }
    if (focusNode === 'Map/Chest_Rescue') {
        const cells = territoryRescueChestCells(state);
        if (isGuideRescueLevelFallback(focusNode, state)) {
            return rescuePrerequisiteLevelCells(cells[0], state);
        }
        return cells;
    }
    if (focusNode === 'Map/TileNew_1') return territoryFlipPool(state);
    const level = /^Map\/Level_(\d+)$/.exec(focusNode);
    if (!level || !state.progress) return [];
    const levelId = Number(level[1]);
    const progress = state.progress;
    const building: number[] = [];
    const shared: number[] = [];
    let buildingLocked = false;
    for (const site of state.map?.sites ?? []) {
        const stage = state.stageByCell.get(site.cellId);
        if (!stage || stage.levelId !== levelId) continue;
        if (!isTerritoryBattleSite(site)) continue;
        if (progress.isDisabled(site.cellId)) continue;
        const unlocked = progress.isCellUnlocked(site.cellId);
        const locked = !unlocked && (progress.isPrerequisitePending?.(site.cellId) ?? false);
        if (locked) {
            if (site.buildingId) buildingLocked = true;
            continue;
        }
        (site.buildingId ? building : shared).push(site.cellId);
    }
    if (buildingLocked && !building.length) return [];
    return building.length ? [...building, ...shared] : shared;
}

type TerritoryStationSource = Pick<ITerritoryRenderState,
    'map' | 'progress' | 'wallet' | 'siteOpenableCells' | 'pendingFixedResourceCells' | 'monsterBoxes'>;

export function buildTerritoryStationStates(state: TerritoryStationSource): ReadonlyMap<number, ITerritoryStationState> {
    const states = new Map<number, ITerritoryStationState>();
    const progress = state.progress;
    if (!state.map || !progress) return states;
    const openableCells = new Set(state.siteOpenableCells);
    const pendingCells = new Set(state.pendingFixedResourceCells);
    const boxLvByCell = territoryMonsterBoxLvByCell(state.monsterBoxes);
    for (const site of state.map.sites) {
        const unlocked = progress.isCellUnlocked(site.cellId);
        const owned = progress.isOwned(site.cellId);
        const openable = openableCells.has(site.cellId);
        const short = territoryUnlockShortfall(state.wallet, site.unlock);
        const phase = owned ? TERRITORY_STATION_STATE.Owned
            : progress.explorationAt(site.cellId) ? TERRITORY_STATION_STATE.Exploring
                : progress.checkUnlock(site.cellId, Number.MAX_SAFE_INTEGER).ok
                    ? TERRITORY_STATION_STATE.Available : TERRITORY_STATION_STATE.Locked;
        states.set(site.cellId, Object.freeze({
            unlocked, owned, opened: unlocked || owned,
            battle: isTerritoryBattleSite(site), areaPassed: progress.isAreaPassed(site.cellId),
            openable, pending: pendingCells.has(site.cellId), phase,
            silverRed: short.silver || (!openable && !short.stamina), staminaShort: short.stamina,
            monsterBoxLv: boxLvByCell.get(site.cellId) ?? 0,
        }));
    }
    return states;
}

export interface ITerritoryRenderState extends Omit<ITerritoryViewState, 'progress'> {
    readonly isInitialCellSync?: boolean;
    readonly renderRevision?: number;
    readonly dirtyCells?: readonly number[] | null;
    readonly monsterPatrols: readonly ITerritoryMonsterPatrol[];
    readonly bossGuards: readonly ITerritoryBossGuard[];
    readonly rescueHeroes: readonly ITerritoryChestRescueHero[];
    readonly rescueBubbles: readonly ITerritoryChestRescueBubble[];
    readonly patrolPassedCells: ReadonlySet<number>;
    readonly conditionBubbles: readonly ITerritoryConditionBubble[];
    readonly bubbleAlternation: ITerritoryBubbleAlternation;
    readonly bonusCards: readonly ITerritoryBonusCard[];
    /** 起始格装饰模型（第一章 367 → 篮球少年 68030）；其他章节 / 老夹具为空。 */
    readonly startModel?: ITerritoryStartModel | null;
    readonly openedProgress: ITerritoryOpenedProgress;
    readonly collectProgress: IChapterCollectProgressState;
    readonly progress: ITerritoryProgressView | null;
    readonly stationStates: ReadonlyMap<number, ITerritoryStationState>;
    /**
     * 关卡领地上的首通奖励展示位（关卡站点空格按格号升序依次落位，每格 1 个图标）。
     *
     * 来自 `levelFirstPassReward.firstPassRewardShow`；可选 —— 老夹具 / 未配展示列的关卡为空。
     */
    readonly stageRewards?: readonly ITerritoryStageRewardCell[];
    /**
     * 关卡空格上的装饰建筑展示位（`levelFirstPassReward.firstPassBuildingShow`）。
     *
     * 按格号升序占该关前 N 个空格，每格 1 个；无奖励光圈、通过后保留、点击弹说明气泡。
     * 可选 —— 老夹具 / 未配展示建筑列的关卡为空。
     */
    readonly stageBuildings?: readonly ITerritoryStageBuildingCell[];
}

function sameStationState(prev: ITerritoryStationState | undefined, next: ITerritoryStationState | undefined): boolean {
    if (!prev || !next) return prev === next;
    return prev.unlocked === next.unlocked
        && prev.owned === next.owned
        && prev.opened === next.opened
        && prev.battle === next.battle
        && prev.areaPassed === next.areaPassed
        && prev.openable === next.openable
        && prev.pending === next.pending
        && prev.phase === next.phase
        && prev.silverRed === next.silverRed
        && prev.staminaShort === next.staminaShort
        && prev.monsterBoxLv === next.monsterBoxLv;
}

function addArrayDiff(target: Set<number>, prev: readonly number[] | undefined, next: readonly number[] | undefined): void {
    const prevSet = new Set(prev ?? []);
    const nextSet = new Set(next ?? []);
    for (const cellId of prevSet) if (!nextSet.has(cellId)) target.add(cellId);
    for (const cellId of nextSet) if (!prevSet.has(cellId)) target.add(cellId);
}

function addSetDiff(target: Set<number>, prev: ReadonlySet<number> | undefined, next: ReadonlySet<number> | undefined): void {
    for (const cellId of prev ?? []) if (!next?.has(cellId)) target.add(cellId);
    for (const cellId of next ?? []) if (!prev?.has(cellId)) target.add(cellId);
}

function sameNumberSet(prev: readonly number[] | undefined, next: readonly number[] | undefined): boolean {
    const prevSet = new Set(prev ?? []);
    const nextSet = new Set(next ?? []);
    if (prevSet.size !== nextSet.size) return false;
    for (const value of prevSet) if (!nextSet.has(value)) return false;
    return true;
}

function diffTerritoryRenderCells(
    prev: ITerritoryRenderState,
    next: ITerritoryRenderState,
): readonly number[] | null {
    if (prev.chapterId !== next.chapterId || prev.map !== next.map || prev.layout !== next.layout
        || prev.art !== next.art || next.isInitialCellSync) return null;
    if (!sameNumberSet(prev.lockBlockedCells, next.lockBlockedCells)) return null;
    if (prev.chapterCleared !== next.chapterCleared || prev.chapterClearPending !== next.chapterClearPending) {
        return null;
    }
    if (prev.bubbleAlternation !== next.bubbleAlternation) return null;
    const dirty = new Set<number>();
    addArrayDiff(dirty, prev.revealedCells, next.revealedCells);
    addArrayDiff(dirty, prev.previewCells, next.previewCells);
    addArrayDiff(dirty, prev.siteOpenableCells, next.siteOpenableCells);
    addArrayDiff(dirty, prev.randomResourceOpenableCells, next.randomResourceOpenableCells);
    addArrayDiff(dirty, prev.pendingRandomResourceCells, next.pendingRandomResourceCells);
    addArrayDiff(dirty, prev.pendingFixedResourceCells, next.pendingFixedResourceCells);
    addArrayDiff(dirty, prev.victoryClaimCells, next.victoryClaimCells);
    addSetDiff(dirty, prev.patrolPassedCells, next.patrolPassedCells);
    addSetDiff(dirty, prev.mainRoadCells, next.mainRoadCells);
    if (prev.wallet.silver !== next.wallet.silver || prev.wallet.stamina !== next.wallet.stamina) {
        for (const cellId of next.map.randomSites?.candidateCells ?? []) dirty.add(cellId);
    }
    for (const [cellId, state] of prev.stationStates) {
        if (!sameStationState(state, next.stationStates.get(cellId))) dirty.add(cellId);
    }
    for (const cellId of next.stationStates.keys()) {
        if (!prev.stationStates.has(cellId)) dirty.add(cellId);
    }
    const prevBoss = new Set((prev.bossGuards ?? []).map((guard) => guard.cellId));
    const nextBoss = new Set((next.bossGuards ?? []).map((guard) => guard.cellId));
    addSetDiff(dirty, prevBoss, nextBoss);
    if (prev.progress && next.progress) {
        const total = next.map.rows * next.map.columns;
        for (let cellId = 0; cellId < total; cellId += 1) {
            if (dirty.has(cellId)) continue;
            if (prev.progress.isCellUnlocked(cellId) !== next.progress.isCellUnlocked(cellId)
                || prev.progress.isOwned(cellId) !== next.progress.isOwned(cellId)
                || prev.progress.isAreaPassed(cellId) !== next.progress.isAreaPassed(cellId)) {
                dirty.add(cellId);
            }
        }
    }
    return Array.from(dirty);
}

function bubbleAlternationOfRules(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
): ITerritoryBubbleAlternation {
    if (!rules || rules.size === 0) return TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
    for (const rule of rules.values()) {
        if (!rule.bubbleText) continue;
        return territoryBubbleAlternationOf(rule.bubbleSeconds, rule.conditionSeconds);
    }
    return TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
}

export function buildTerritoryViewState(
    state: ITerritoryViewState,
    isInitialCellSync = false,
    previous: ITerritoryRenderState | null = null,
    renderRevision?: number,
): ITerritoryRenderState {
    const source = state.progress;
    let progress: ITerritoryProgressView | null = null;
    if (source && state.map) {
        const snapshot = source.snapshot();
        progress = Object.freeze({
            isCellUnlocked: (id: number) => snapshot.isCellUnlocked(id),
            isOwned: (id: number) => snapshot.isOwned(id),
            isAreaPassed: (id: number) => snapshot.isAreaPassed(id),
            isDisabled: (id: number) => snapshot.isDisabled(id),
            explorationAt: (id: number) => snapshot.explorationAt(id),
            checkUnlock: (id: number, power: number) => snapshot.checkUnlock(id, power),
            prerequisiteBlockers: (id: number) => snapshot.prerequisiteBlockers(id),
            isPrerequisitePending: (id: number) => snapshot.isPrerequisitePending(id),
            serverPassedCellCount: snapshot.serverPassedCellCount,
        });
    }
    const patrolPassedCells: ReadonlySet<number> = state.map && progress
        ? territoryPatrolPassedCells(state.map.sites, progress) : new Set<number>();
    const openedProgress = buildTerritoryOpenedProgress(state.map, progress);
    const stageDisplay = state.map
        ? territoryStageDisplayCells(state.map.sites, state.stageByCell ?? EMPTY_STAGE_BY_CELL)
        : null;
    const chapterCollect = state.chapterCollect ?? null;
    const collectProgress = buildTerritoryChapterCollectProgress({
        chapterId: state.chapterId,
        chapterTitle: chapterCollect?.chapterTitle,
        chapterName: chapterCollect?.chapterName || state.map?.name,
        totalCells: openedProgress.total,
        passedCells: source?.passedCellCount ?? 0,
        configs: chapterCollect?.chapterCollectReward,
        claimedIndexes: state.chapterCollectClaimedIndexes,
    });
    const renderState: ITerritoryRenderState = Object.freeze({
        ...state,
        isInitialCellSync,
        renderRevision,
        dirtyCells: null,
        wallet: Object.freeze({ silver: state.wallet.silver, stamina: state.wallet.stamina }),
        progress,
        monsterPatrols: state.map && progress ? buildTerritoryMonsterPatrols(state.map, progress) : [],
        bossGuards: state.map && progress
            ? buildTerritoryBossGuards(
                state.map.sites,
                state.stageByCell ?? EMPTY_STAGE_BY_CELL,
                progress,
                state.revealedCells,
            ) : [],
        rescueHeroes: progress
            ? buildTerritoryChestRescueHeroes(
                state.chestRescueRules, progress,
                state.map?.sites, state.stageByCell ?? EMPTY_STAGE_BY_CELL,
            ) : [],
        rescueBubbles: progress
            ? buildTerritoryChestRescueBubbles(
                state.chestRescueRules, progress, state.revealedCells, state.previewCells,
                patrolPassedCells,
            ) : [],
        patrolPassedCells,
        mainRoadCells: state.map && progress
            ? territoryMainRoadCells(
                state.map,
                state.stageByCell ?? EMPTY_STAGE_BY_CELL,
                progress,
                new Set(state.lockBlockedCells ?? []),
            )
            : new Set<number>(),
        conditionBubbles: buildTerritoryConditionBubbles(
            state.map, source, source?.confirmedOpenedCellCount ?? 0, state.revealedCells,
        ),
        bubbleAlternation: bubbleAlternationOfRules(state.chestRescueRules),
        bonusCards: buildTerritoryBonusCards(state.previewRules, state.previewCells, patrolPassedCells),
        startModel: territoryStartModelOf(state.map),
        stageRewards: stageDisplay?.rewards ?? [],
        stageBuildings: stageDisplay?.buildings ?? [],
        openedProgress,
        collectProgress,
        stationStates: buildTerritoryStationStates({ ...state, progress }),
    });
    const dirtyCells = previous && !isInitialCellSync
        ? diffTerritoryRenderCells(previous, renderState)
        : null;
    return dirtyCells === null
        ? renderState
        : Object.freeze({ ...renderState, dirtyCells });
}
