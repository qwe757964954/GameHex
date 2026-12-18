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
import { isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_SITE_TYPE, type TerritorySite } from '../model/TerritoryMapConfig';
import { territoryUnlockShortfall } from '../model/TerritoryCostShortfall';
import { territoryMonsterBoxLvByCell } from '../model/TerritoryMonsterBox';
import {
    buildTerritoryConditionBubbles,
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    territoryBubbleAlternationOf,
    type ITerritoryBubbleAlternation,
    type ITerritoryConditionBubble,
} from '../model/TerritoryConditionBubble';
import type { ITerritoryChestRescueRule } from '../model/TerritoryChestRescueConfig';
import { buildTerritoryBonusCards, type ITerritoryBonusCard } from '../model/TerritoryBonusCard';
import { buildTerritoryOpenedProgress, type ITerritoryOpenedProgress } from '../model/TerritoryOpenedProgress';
import { territoryMainRoadCells } from '../model/TerritoryMainRoad';
import type { ITerritoryViewState } from './TerritoryModel';

const EMPTY_STAGE_BY_CELL: ReadonlyMap<number, TerritoryCampaignStage> = new Map();

export type ITerritoryProgressView = Pick<TerritoryProgress,
    'isCellUnlocked' | 'isOwned' | 'isAreaPassed' | 'isDisabled' | 'explorationAt' | 'checkUnlock'
    | 'prerequisiteBlockers'
    | 'isPrerequisitePending'>;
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
    for (const cellId of rules.keys()) {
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
    readonly monsterPatrols: readonly ITerritoryMonsterPatrol[];
    readonly bossGuards: readonly ITerritoryBossGuard[];
    readonly rescueHeroes: readonly ITerritoryChestRescueHero[];
    readonly rescueBubbles: readonly ITerritoryChestRescueBubble[];
    readonly patrolPassedCells: ReadonlySet<number>;
    readonly conditionBubbles: readonly ITerritoryConditionBubble[];
    readonly bubbleAlternation: ITerritoryBubbleAlternation;
    readonly bonusCards: readonly ITerritoryBonusCard[];
    readonly openedProgress: ITerritoryOpenedProgress;
    readonly progress: ITerritoryProgressView | null;
    readonly stationStates: ReadonlyMap<number, ITerritoryStationState>;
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

export function buildTerritoryViewState(state: ITerritoryViewState, isInitialCellSync = false): ITerritoryRenderState {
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
        });
    }
    return Object.freeze({
        ...state,
        isInitialCellSync,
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
            ) : [],
        patrolPassedCells: state.map && progress
            ? territoryPatrolPassedCells(state.map.sites, progress) : new Set<number>(),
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
        bonusCards: buildTerritoryBonusCards(state.previewRules, state.previewCells),
        openedProgress: buildTerritoryOpenedProgress(state.map, progress),
        stationStates: buildTerritoryStationStates({ ...state, progress }),
    });
}
