import { LEVEL_INFO_TABLE, OPEN_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { createTerritorySaveStore, readTerritorySaveOwner } from '../territory/application/TerritorySaveStoreAdapter';
import { readTerritoryChapterCellState } from '../territory/application/TerritoryChapterCellStateRepository';
import { createGuidePersistence } from '../guide/application/GuideStorageAdapter';
import { CacheMgr } from '../cache/CacheMgr';
import { isLevelPassed } from './BattleLevelPassed';
import { isChapterEntryVisible } from './ChapterEntryGate';
import { isFundEntryVisible } from './FundEntryGate';
import {
    findOpenRowByUrl,
    isLevelPassedAnywhere,
    resolveFeatureLock,
    TERRITORY_LEVEL_ID_BASE,
    type FeatureLockState,
    type FeatureOpenRow,
    type LevelStageLookup,
    type LevelStagePos,
} from './FeatureUnlock';
import { FEATURE_URL } from './MainFeatureKeys';
import { EMPTY_ENTRANCE_PLAYER_STATE, indexOpenRowsByRefId, type EntrancePlayerState } from './MainEntranceVisible';
import {
    planFeatureUnlockPopups,
    type FeatureUnlockPopupContent,
    type FeatureUnlockPopupRow,
} from './FeatureUnlockPopup';
import { readRoleRow } from './MainRoleRow';
import { toCount } from '../net/RequestGuard';

interface ITerritoryLevelArchive {
    readonly passed: ReadonlySet<number>;
    readonly activated: ReadonlySet<number>;
}

const EMPTY_TERRITORY_ARCHIVE: ITerritoryLevelArchive = Object.freeze({
    passed: new Set<number>(),
    activated: new Set<number>(),
});

function territoryLevelArchive(): ITerritoryLevelArchive {
    try {
        const store = createTerritorySaveStore(readTerritorySaveOwner());
        return {
            passed: new Set(store.loadPassedLevels()),
            activated: new Set(store.loadActivatedLevels()),
        };
    } catch (error) {
        console.warn('[MainFeatureAccess] 读领地关卡进度失败', error);
        return EMPTY_TERRITORY_ARCHIVE;
    }
}

/** 当前账号引导存档里已完成的主链步骤号（`guideStep` 条件用；读不到按未完成处理）。 */
function guideCompletedStepIds(): ReadonlySet<string> {
    try {
        const saved = createGuidePersistence().store.load();
        return new Set(saved?.completedSteps ?? []);
    } catch (error) {
        console.warn('[MainFeatureAccess] 读引导存档失败', error);
        return new Set<string>();
    }
}

/** 当前账号引导存档里是否已完成某一步（`guideStep` 与解锁展示延迟门槛共用；读不到按未完成处理）。 */
export function isGuideStepCompletedSync(stepId: string): boolean {
    const key = typeof stepId === 'string' ? stepId.trim() : '';
    return !!key && guideCompletedStepIds().has(key);
}

export function featurePlayerState(): EntrancePlayerState {
    const role = readRoleRow();
    const archive = territoryLevelArchive();
    const cellState = readTerritoryChapterCellState();
    const guideCompleted = guideCompletedStepIds();
    return {
        ...EMPTY_ENTRANCE_PLAYER_STATE,
        hasRole: role != null,
        roleLevel: toCount(role?.lv),
        isLevelPassed: (level: number) => isLevelPassedAnywhere(level, isLevelPassed, (levelId) => archive.passed.has(levelId)),
        isTerritoryLevelPassed: (levelId: number) => archive.passed.has(levelId),
        isTerritoryLevelActivated: (levelId: number) => archive.activated.has(levelId),
        isChapterCellUnlocked: (chapter: number, cellId: number) => cellState != null && cellState.isCellUnlocked(chapter, cellId),
        isChapterCellPassed: (chapter: number, cellId: number) => cellState != null && cellState.isCellPassed(chapter, cellId),
        isGuideStepCompleted: (stepId: string) => guideCompleted.has(stepId),
    };
}

function cachedRows(): readonly FeatureOpenRow[] | null {
    try {
        return (RefUtil.instance.getRefAll(OPEN_TABLE) ?? null) as readonly FeatureOpenRow[] | null;
    } catch (error) {
        console.warn('[MainFeatureAccess] 读 open 表缓存失败', error);
        return null;
    }
}

interface ILevelStageRefRow {
    readonly levelId?: unknown;
    readonly levelChapter?: unknown;
    readonly chapterStage?: unknown;
}

let stageLookupRows: readonly ILevelStageRefRow[] | null = null;
let stageLookup: LevelStageLookup | null = null;

export function featureLevelStageLookup(): LevelStageLookup | null {
    let rows: readonly ILevelStageRefRow[] | null = null;
    try {
        rows = (RefUtil.instance.tryGetRefAll(LEVEL_INFO_TABLE) ?? null) as readonly ILevelStageRefRow[] | null;
    } catch (error) {
        console.warn('[MainFeatureAccess] 读 levelInfo 表失败，解锁提示保持原格式', error);
        return null;
    }
    if (!rows || !rows.length) return null;
    if (rows === stageLookupRows) return stageLookup;

    const byLevel = new Map<number, LevelStagePos>();
    for (const row of rows) {
        const levelId = Number(row?.levelId);
        const chapter = Number(row?.levelChapter);
        const stage = Number(row?.chapterStage);
        if (!Number.isFinite(levelId) || !Number.isFinite(chapter) || !Number.isFinite(stage)) continue;
        if (!(chapter > 0) || !(stage > 0)) continue;
        byLevel.set(levelId - TERRITORY_LEVEL_ID_BASE, { chapter, stage });
    }
    stageLookupRows = rows;
    stageLookup = (level) => byLevel.get(level) ?? null;
    return stageLookup;
}

export function queryFeatureLockSync(url: string): FeatureLockState {
    const rows = cachedRows();
    if (!rows) return { locked: false, tip: '' };
    return resolveFeatureLock(
        findOpenRowByUrl(rows, url), indexOpenRowsByRefId(rows), featurePlayerState(), featureLevelStageLookup());
}

export function isArtifactFeatureUnlocked(): boolean {
    return !queryFeatureLockSync(FEATURE_URL.Artifact).locked;
}

export function queryChapterEntryVisibleSync(): boolean | null {
    const rows = cachedRows();
    if (!rows) return null;
    return isChapterEntryVisible(rows, featurePlayerState());
}

export function queryFundEntryVisibleSync(): boolean | null {
    const rows = cachedRows();
    if (!rows) return null;
    return isFundEntryVisible(rows, featurePlayerState());
}

export const FEATURE_OPEN_TABLE = OPEN_TABLE;

export function queryFeatureLocksSync(urls: Readonly<Record<string, string>>): Map<string, FeatureLockState> | null {
    const rows = cachedRows();
    if (!rows) return null;
    const state = featurePlayerState();
    const byRefId = indexOpenRowsByRefId(rows);
    const levelStage = featureLevelStageLookup();
    const out = new Map<string, FeatureLockState>();
    for (const key of Object.keys(urls)) {
        out.set(key, resolveFeatureLock(findOpenRowByUrl(rows, urls[key]), byRefId, state, levelStage));
    }
    return out;
}

export function queryFeatureUnlockPopupsSync(
    locksByUrl: ReadonlyMap<string, FeatureLockState>,
    announced: ReadonlySet<number>,
): FeatureUnlockPopupContent[] | null {
    const rows = cachedRows();
    if (!rows) return null;
    return planFeatureUnlockPopups(rows as readonly FeatureUnlockPopupRow[], locksByUrl, announced);
}

export function watchBattleLevel(owner: object, callback: () => void): () => void {
    CacheMgr.instance.setEventUpdate('CmdBattleLevel', owner, callback);
    return () => CacheMgr.instance.removeEventUpdate('CmdBattleLevel', owner, callback);
}
