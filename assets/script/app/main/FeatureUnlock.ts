import {
    EntranceConditionVerdict,
    evaluateEntranceCondition,
    indexOpenRowsByRefId,
    type EntranceCondition,
    type EntrancePlayerState,
    type EntranceVisibleRow,
} from './MainEntranceVisible';

export interface FeatureOpenRow extends EntranceVisibleRow {
    readonly url?: string;
    readonly condition?: readonly EntranceCondition[];
    readonly tipShow?: string;
}

export interface FeatureLockState {
    readonly locked: boolean;
    readonly tip: string;
    readonly blocking?: EntranceCondition;
}

export interface LevelStagePos {
    readonly chapter: number;
    readonly stage: number;
}

export type LevelStageLookup = (level: number) => LevelStagePos | null;

const LEVEL_TIP_PATTERN = /第\s*(\d+)\s*关/g;

export function formatStageLevelTip(tip: string, lookup: LevelStageLookup | null | undefined): string {
    if (!lookup || typeof tip !== 'string' || !tip) return tip;
    return tip.replace(LEVEL_TIP_PATTERN, (whole, digits: string) => {
        const level = Number(digits);
        const pos = Number.isFinite(level) ? lookup(level) : null;
        if (!pos || !(pos.chapter > 0) || !(pos.stage > 0)) return whole;
        return `第${pos.chapter}-${pos.stage}关`;
    });
}

const FEATURE_UNLOCKED: FeatureLockState = Object.freeze({ locked: false, tip: '' });

export function resolveFeatureLock(
    row: FeatureOpenRow | null | undefined,
    byRefId: ReadonlyMap<number, EntranceVisibleRow> | null | undefined,
    state: EntrancePlayerState,
    levelStage?: LevelStageLookup | null,
): FeatureLockState {
    if (!row) return FEATURE_UNLOCKED;

    const conditions = row.condition ?? [];
    if (!conditions.length) return FEATURE_UNLOCKED;

    for (const condition of conditions) {
        if (evaluateEntranceCondition(condition, state) !== EntranceConditionVerdict.Fail) continue;
        const tip = formatStageLevelTip(tipOf(row, condition, conditions), levelStage);
        return { locked: true, tip, blocking: condition };
    }
    return FEATURE_UNLOCKED;

}

function tipOf(
    row: FeatureOpenRow,
    blocking: EntranceCondition,
    conditions: readonly EntranceCondition[],
): string {
    const own = typeof blocking?.tip === 'string' ? blocking.tip.trim() : '';
    if (own) return own;
    const fallback = typeof row.tipShow === 'string' ? row.tipShow.trim() : '';
    if (fallback) return fallback;
    for (const condition of conditions) {
        const tip = typeof condition?.tip === 'string' ? condition.tip.trim() : '';
        if (tip) return tip;
    }
    return '';
}

export function findOpenRowByUrl(
    rows: readonly FeatureOpenRow[] | null | undefined,
    url: string,
): FeatureOpenRow | null {
    const key = typeof url === 'string' ? url.trim() : '';
    if (!key) return null;
    for (const row of rows ?? []) {
        if (!row) continue;
        if (typeof row.url === 'string' && row.url.trim() === key) return row;
    }
    return null;
}

export const TERRITORY_LEVEL_ID_BASE = 10000;

export function territoryLevelIdOf(level: number): number {
    return TERRITORY_LEVEL_ID_BASE + level;
}

export function isLevelPassedAnywhere(
    level: number,
    mainPassed: (level: number) => boolean,
    territoryPassed: (levelId: number) => boolean,
): boolean {
    if (!Number.isFinite(level) || level <= 0) return false;
    if (mainPassed(level)) return true;
    return territoryPassed(territoryLevelIdOf(level));
}

export function resolveFeatureLocks(
    rows: readonly FeatureOpenRow[] | null | undefined,
    urls: Readonly<Record<string, string>>,
    state: EntrancePlayerState,
    levelStage?: LevelStageLookup | null,
): Map<string, FeatureLockState> {
    const byRefId = indexOpenRowsByRefId(rows as readonly EntranceVisibleRow[] | null | undefined);
    const out = new Map<string, FeatureLockState>();
    for (const key of Object.keys(urls)) {
        out.set(key, resolveFeatureLock(findOpenRowByUrl(rows, urls[key]), byRefId, state, levelStage));
    }
    return out;
}
