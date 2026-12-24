import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import {
    isTerritoryBattleSite,
    isTerritoryChestSite,
    type TerritoryMapConfig,
    type TerritorySite,
    TERRITORY_SITE_TYPE,
} from './TerritoryMapConfig';
import { territoryNodeMutedCells } from './TerritoryNodeUI';

export enum TERRITORY_HOME_FOCUS_TIER {
    ActivatableStage = 0,
    Stage = 1,
    RandomCell = 2,
    FixedChest = 3,
    AsyncPvp = 4,
    Patrol = 5,
    StartCell = 6,
}

export interface ITerritoryHomeFocusQuery {
    isCellUnlocked(cellId: number): boolean;
    isAreaPassed(cellId: number): boolean;
    isDisabled(cellId: number): boolean;
    isPrerequisitePending(cellId: number): boolean;
}

export interface ITerritoryHomeFocusInput {
    readonly map: Pick<TerritoryMapConfig, 'sites' | 'startCellId'>;
    readonly progress: ITerritoryHomeFocusQuery | null;
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    readonly randomResourceOpenableCells?: readonly number[];
    readonly revealedCells?: readonly number[];
    readonly anchorCellId?: number | null;
    readonly layoutPoints?: ReadonlyMap<number, Readonly<{ x: number; y: number }>>;
}

export interface ITerritoryHomeFocus {
    readonly cellId: number;
    readonly tier: TERRITORY_HOME_FOCUS_TIER;
}

function tierOfSiteType(type: TerritorySite['type']): TERRITORY_HOME_FOCUS_TIER | null {
    switch (type) {
        case TERRITORY_SITE_TYPE.Stage:
        case TERRITORY_SITE_TYPE.Boss:
            return TERRITORY_HOME_FOCUS_TIER.Stage;
        case TERRITORY_SITE_TYPE.FixedResource:
            return TERRITORY_HOME_FOCUS_TIER.FixedChest;
        case TERRITORY_SITE_TYPE.AsyncPvp:
            return TERRITORY_HOME_FOCUS_TIER.AsyncPvp;
        case TERRITORY_SITE_TYPE.PatrolChest:
            return TERRITORY_HOME_FOCUS_TIER.Patrol;
        default:
            return null;
    }
}

const EMPTY_SITES: readonly TerritorySite[] = Object.freeze([]);
const EMPTY_STAGES: ReadonlyMap<number, TerritoryCampaignStage> = new Map();

interface Candidate {
    readonly cellId: number;
    readonly tier: TERRITORY_HOME_FOCUS_TIER;
    readonly stageOrder: number;
    readonly levelOrder: number;
    readonly hasBuilding: number;
    readonly distanceSq: number;
}

function isBetter(candidate: Candidate, best: Candidate): boolean {
    if (candidate.tier !== best.tier) return candidate.tier < best.tier;
    if (candidate.stageOrder !== best.stageOrder) return candidate.stageOrder < best.stageOrder;
    if (candidate.levelOrder !== best.levelOrder) return candidate.levelOrder < best.levelOrder;
    if (candidate.hasBuilding !== best.hasBuilding) return candidate.hasBuilding > best.hasBuilding;
    if (candidate.distanceSq !== best.distanceSq) return candidate.distanceSq < best.distanceSq;
    return candidate.cellId < best.cellId;
}

function distanceSqToAnchor(
    cellId: number,
    anchorPoint: Readonly<{ x: number; y: number }> | null,
    layoutPoints: ReadonlyMap<number, Readonly<{ x: number; y: number }>> | undefined,
): number {
    if (!anchorPoint || !layoutPoints) return Number.POSITIVE_INFINITY;
    const point = layoutPoints.get(cellId);
    if (!point) return Number.POSITIVE_INFINITY;
    const dx = point.x - anchorPoint.x;
    const dy = point.y - anchorPoint.y;
    return dx * dx + dy * dy;
}

export function pickNearestTerritoryCell(
    cells: Iterable<number>,
    anchorCellId: number | null | undefined,
    layoutPoints: ReadonlyMap<number, Readonly<{ x: number; y: number }>> | undefined,
): number | null {
    const anchorPoint = typeof anchorCellId === 'number' && Number.isInteger(anchorCellId) && layoutPoints
        ? (layoutPoints.get(anchorCellId) ?? null)
        : null;
    let bestCell: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const cellId of cells) {
        if (!Number.isInteger(cellId) || cellId < 0) continue;
        const dist = distanceSqToAnchor(cellId, anchorPoint, layoutPoints);
        if (bestCell === null || dist < bestDist || (dist === bestDist && cellId < bestCell)) {
            bestCell = cellId;
            bestDist = dist;
        }
    }
    return bestCell;
}

function hasBuildingId(site: TerritorySite): number {
    return typeof site.buildingId === 'string' && site.buildingId.length > 0 ? 1 : 0;
}

function activatedAreaConfigIds(
    progress: ITerritoryHomeFocusQuery,
    sites: readonly TerritorySite[],
): Set<string> {
    const activated = new Set<string>();
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const configId = site.configId;
        if (typeof configId !== 'string' || configId.length === 0) continue;
        if (!isTerritoryBattleSite(site)) continue;
        if (!progress.isCellUnlocked(site.cellId)) continue;
        activated.add(configId);
    }
    return activated;
}

function siteTierOf(
    progress: ITerritoryHomeFocusQuery,
    site: TerritorySite,
    activatedAreas: ReadonlySet<string>,
): TERRITORY_HOME_FOCUS_TIER | null {
    const tier = tierOfSiteType(site.type);
    if (tier === null) return null;
    if (progress.isDisabled(site.cellId)) return null;
    if (progress.isAreaPassed(site.cellId)) return null;
    if (!progress.isCellUnlocked(site.cellId)) {
        if (tier !== TERRITORY_HOME_FOCUS_TIER.Stage) return null;
        if (hasBuildingId(site) !== 1) return null;
        if (progress.isPrerequisitePending(site.cellId)) return null;
        const configId = site.configId;
        if (typeof configId === 'string' && activatedAreas.has(configId)) return null;
        return TERRITORY_HOME_FOCUS_TIER.ActivatableStage;
    }
    return tier;
}

export function isTerritoryActivatableChest(
    progress: ITerritoryHomeFocusQuery | null | undefined,
    site: TerritorySite,
    mutedCells: ReadonlySet<number>,
): boolean {
    if (!progress) return false;
    if (!isTerritoryChestSite(site)) return false;
    const cellId = site.cellId;
    if (mutedCells?.has(cellId)) return false;
    if (progress.isDisabled(cellId)) return false;
    if (progress.isAreaPassed(cellId)) return false;
    if (progress.isCellUnlocked(cellId)) return false;
    return !progress.isPrerequisitePending(cellId);
}

/**
 * 是否为「可自动带镜提示」的新增前置固定宝箱：
 * 排除巡逻宝箱与按累计激活格数触发的支线格，避免玩家在主进度区操作时被跨区拉走。
 */
export function isTerritoryAutoFocusActivatableChest(
    progress: ITerritoryHomeFocusQuery | null | undefined,
    site: TerritorySite,
    mutedCells: ReadonlySet<number>,
): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.FixedResource) return false;
    if (site.unlock?.requiredOpenedCellCount !== undefined) return false;
    return isTerritoryActivatableChest(progress, site, mutedCells);
}

export function isTerritoryActivatableChestCell(input: ITerritoryHomeFocusInput, cellId: number): boolean {
    if (!Number.isInteger(cellId) || cellId < 0) return false;
    const progress = input.progress;
    if (!progress) return false;
    const sites = input.map.sites ?? EMPTY_SITES;
    for (let i = 0; i < sites.length; i++) {
        if (sites[i].cellId !== cellId) continue;
        return isTerritoryActivatableChest(progress, sites[i], territoryNodeMutedCells(sites));
    }
    return false;
}

function isOpenableRandomCell(input: ITerritoryHomeFocusInput, cellId: number): boolean {
    const cells = input.randomResourceOpenableCells;
    if (!cells) return false;
    for (let i = 0; i < cells.length; i++) {
        if (cells[i] === cellId) return true;
    }
    return false;
}

export function territoryHomeFocusTierOf(
    input: ITerritoryHomeFocusInput,
    cellId: number,
): TERRITORY_HOME_FOCUS_TIER | null {
    if (!Number.isInteger(cellId) || cellId < 0) return null;
    const progress = input.progress;
    if (!progress) return null;
    const sites = input.map.sites ?? EMPTY_SITES;
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.cellId !== cellId) continue;
        return siteTierOf(progress, site, activatedAreaConfigIds(progress, sites));
    }
    return isOpenableRandomCell(input, cellId) ? TERRITORY_HOME_FOCUS_TIER.RandomCell : null;
}

export function territoryHomeFocusCell(input: ITerritoryHomeFocusInput): ITerritoryHomeFocus {
    const fallback: ITerritoryHomeFocus = {
        cellId: input.map.startCellId,
        tier: TERRITORY_HOME_FOCUS_TIER.StartCell,
    };
    const progress = input.progress;
    if (!progress) return fallback;

    let best: Candidate | null = null;
    const sites = input.map.sites ?? EMPTY_SITES;
    const stageByCell = input.stageByCell ?? EMPTY_STAGES;
    const activatedAreas = activatedAreaConfigIds(progress, sites);
    const revealed = input.revealedCells && input.revealedCells.length > 0
        ? new Set(input.revealedCells)
        : null;
    const anchorPoint = typeof input.anchorCellId === 'number' && Number.isInteger(input.anchorCellId) && input.layoutPoints
        ? (input.layoutPoints.get(input.anchorCellId) ?? null)
        : null;
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (revealed && !revealed.has(site.cellId)) continue;
        const tier = siteTierOf(progress, site, activatedAreas);
        if (tier === null) continue;
        const stage = tier === TERRITORY_HOME_FOCUS_TIER.Stage
            || tier === TERRITORY_HOME_FOCUS_TIER.ActivatableStage
            ? stageByCell.get(site.cellId) ?? null
            : null;
        const candidate: Candidate = {
            cellId: site.cellId,
            tier,
            stageOrder: stage ? stage.stage : Number.MAX_SAFE_INTEGER,
            levelOrder: stage ? stage.levelId : Number.MAX_SAFE_INTEGER,
            hasBuilding: hasBuildingId(site),
            distanceSq: distanceSqToAnchor(site.cellId, anchorPoint, input.layoutPoints),
        };
        if (best === null || isBetter(candidate, best)) best = candidate;
    }

    const randomCells = input.randomResourceOpenableCells;
    if (randomCells) {
        for (let i = 0; i < randomCells.length; i++) {
            const cellId = randomCells[i];
            if (!Number.isInteger(cellId) || cellId < 0) continue;
            if (revealed && !revealed.has(cellId)) continue;
            const candidate: Candidate = {
                cellId,
                tier: TERRITORY_HOME_FOCUS_TIER.RandomCell,
                stageOrder: 0,
                levelOrder: 0,
                hasBuilding: 0,
                distanceSq: distanceSqToAnchor(cellId, anchorPoint, input.layoutPoints),
            };
            if (best === null || isBetter(candidate, best)) best = candidate;
        }
    }

    return best === null ? fallback : { cellId: best.cellId, tier: best.tier };
}

export interface ITerritoryDefaultCameraQuery {
    isCellUnlocked(cellId: number): boolean;
    isAreaPassed(cellId: number): boolean;
    isDisabled?(cellId: number): boolean;
}

interface DefaultCameraCandidate {
    readonly cellId: number;
    readonly stageOrder: number;
    readonly levelOrder: number;
    readonly hasBuilding: number;
}

function isBetterDefaultCamera(candidate: DefaultCameraCandidate, best: DefaultCameraCandidate): boolean {
    if (candidate.stageOrder !== best.stageOrder) return candidate.stageOrder > best.stageOrder;
    if (candidate.levelOrder !== best.levelOrder) return candidate.levelOrder > best.levelOrder;
    if (candidate.hasBuilding !== best.hasBuilding) return candidate.hasBuilding > best.hasBuilding;
    return candidate.cellId < best.cellId;
}

export function territoryDefaultCameraCell(
    sites: readonly TerritorySite[] | undefined,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage> | undefined,
    progress: ITerritoryDefaultCameraQuery | null | undefined,
    startCellId: number,
): number {
    if (!sites || !stageByCell || !progress) return startCellId;
    let unpassed: DefaultCameraCandidate | null = null;
    let passed: DefaultCameraCandidate | null = null;
    let firstStageLevelId = 0;
    let firstStage: DefaultCameraCandidate | null = null;
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage) continue;
        if (progress.isDisabled?.(site.cellId)) continue;
        const candidate: DefaultCameraCandidate = {
            cellId: site.cellId,
            stageOrder: stage.stage,
            levelOrder: stage.levelId,
            hasBuilding: hasBuildingId(site),
        };
        if (firstStageLevelId === 0 || stage.levelId < firstStageLevelId) {
            firstStageLevelId = stage.levelId;
            firstStage = candidate;
        } else if (stage.levelId === firstStageLevelId && firstStage !== null
            && candidate.hasBuilding > firstStage.hasBuilding) {
            firstStage = candidate;
        } else if (stage.levelId === firstStageLevelId && firstStage !== null
            && candidate.hasBuilding === firstStage.hasBuilding && candidate.cellId < firstStage.cellId) {
            firstStage = candidate;
        }
        if (progress.isAreaPassed(site.cellId)) {
            if (passed === null || isBetterDefaultCamera(candidate, passed)) passed = candidate;
        } else if (progress.isCellUnlocked(site.cellId)) {
            if (unpassed === null || isBetterDefaultCamera(candidate, unpassed)) unpassed = candidate;
        }
    }
    return unpassed?.cellId ?? passed?.cellId ?? firstStage?.cellId ?? startCellId;
}

/** 指定关卡（如 1-1 = 10001）的承载格：同关多格优先带建筑的主格，其次格 id 小的。 */
export function territoryLevelAnchorCell(
    sites: readonly TerritorySite[] | undefined,
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage> | undefined,
    levelId: number,
): number | null {
    if (!sites || !stageByCell || !Number.isFinite(levelId)) return null;
    let best: { cellId: number; hasBuilding: number } | null = null;
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.type !== TERRITORY_SITE_TYPE.Stage && site.type !== TERRITORY_SITE_TYPE.Boss) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage || stage.levelId !== levelId) continue;
        const candidate = { cellId: site.cellId, hasBuilding: hasBuildingId(site) };
        if (best === null || candidate.hasBuilding > best.hasBuilding
            || (candidate.hasBuilding === best.hasBuilding && candidate.cellId < best.cellId)) {
            best = candidate;
        }
    }
    return best?.cellId ?? null;
}
