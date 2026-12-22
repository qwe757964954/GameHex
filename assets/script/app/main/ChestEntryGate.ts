import { evaluateEntranceCondition, indexOpenRowsByRefId, isEntranceRowVisible, type EntrancePlayerState, type EntranceVisibleRow } from './MainEntranceVisible';
import { ZCEntranceConditionType } from '../generated/refGen/ZCConfigEnums';
import { easing } from 'cc';
import { clamp01Finite } from '../../core/math/Scalar';

export const CHEST_ENTRY_OPEN_REF_ID = 701;

export const CHEST_ENTRY_POP_SECONDS = 0.34;

export const CHEST_ENTRY_POP_OVERSHOOT = 1.15;

const POP_RISE_PORTION = 0.65;

export const CHEST_ENTRY_IDLE_SHAKE_DEG = 5;

export interface EntranceRowGate {
    readonly unlocked: boolean;
    readonly rowMissing: boolean;
}

export type ChestEntryGate = EntranceRowGate;

export function findOpenRowByRefId(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    refId: number,
): EntranceVisibleRow | null {
    for (const row of openRows ?? []) {
        if (row && Number(row.refId) === refId) return row;
    }
    return null;
}

export function resolveOpenRowGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
    refId: number,
): EntranceRowGate {
    const row = findOpenRowByRefId(openRows, refId);
    if (!row) return { unlocked: false, rowMissing: true };
    return { unlocked: isEntranceRowVisible(row, indexOpenRowsByRefId(openRows ?? []), state), rowMissing: false };
}

export function findChestEntryRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, CHEST_ENTRY_OPEN_REF_ID);
}

export function resolveChestEntryGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): ChestEntryGate {
    const gate = resolveOpenRowGate(openRows, state, CHEST_ENTRY_OPEN_REF_ID);
    if (!gate.rowMissing) return gate;
    console.warn(
        `[ChestEntryGate] open 表里找不到 refId=${CHEST_ENTRY_OPEN_REF_ID} 的战斗宝箱行，入口先不显示`
        + '（运行时读 assets/remoteRef/refSmallAll.json 的 open 块，改同目录 open.json 无效；'
        + 'SVN 合并后常被冲回旧版，重跑 tmp/restore_open701_refsmallall.py 恢复）',
    );
    return gate;
}

export interface ChestEntryConditionReport {
    readonly type: string;
    readonly resId: number | null;
    readonly chapter: number | null;
    readonly cellId: number | null;
    readonly verdict: 'pass' | 'fail' | 'skip';
}

export function inspectChestEntryConditions(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): ChestEntryConditionReport[] {
    const row = findChestEntryRow(openRows);
    if (!row) return [];
    return (row.visibleCondition ?? []).map((condition) => ({
        type: String(condition?.type ?? ''),
        resId: typeof condition?.param?.resId === 'number' ? condition.param.resId : null,
        chapter: typeof condition?.param?.chapter === 'number' ? condition.param.chapter : null,
        cellId: typeof condition?.param?.cellId === 'number' ? condition.param.cellId : null,
        verdict: evaluateEntranceCondition(condition, state),
    }));
}

export function isChestEntryUnlocked(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    return resolveChestEntryGate(openRows, state).unlocked;
}

export function isChestEntryVerdictProvisional(
    reports: readonly ChestEntryConditionReport[],
    territorySnapshotReady: boolean,
    chapterCellReady?: (chapter: number) => boolean,
): boolean {
    return reports.some((report) => {
        if (report.type === ZCEntranceConditionType.TerritoryLevel
            || report.type === ZCEntranceConditionType.TerritoryLevelActivated) {
            return !territorySnapshotReady;
        }
        if (report.type === ZCEntranceConditionType.UnlockCell || report.type === ZCEntranceConditionType.PassCell) {
            return report.chapter != null && !(chapterCellReady ? chapterCellReady(report.chapter) : false);
        }
        return false;
    });
}

export interface TerritoryStageView {
    readonly stageByCell: ReadonlyMap<number, { readonly levelId: number }> | null;
}

export interface ChestEntryTerritoryView extends TerritoryStageView {
    readonly isAreaPassed: ((cellId: number) => boolean) | null;
}

export interface TerritoryActivationView extends TerritoryStageView {
    readonly isCellActivated: ((cellId: number) => boolean) | null;
}

export function territoryLevelCellsInChapter(
    view: TerritoryStageView,
    levelId: number,
): number[] {
    const stageByCell = view.stageByCell;
    if (!stageByCell) return [];
    const cells: number[] = [];
    for (const [cellId, stage] of stageByCell) {
        if (stage.levelId === levelId) cells.push(cellId);
    }
    return cells;
}

export function passedTerritoryLevelIds(view: ChestEntryTerritoryView): number[] {
    const stageByCell = view.stageByCell;
    const isAreaPassed = view.isAreaPassed;
    if (!stageByCell || !isAreaPassed) return [];
    const passed = new Set<number>();
    for (const [cellId, stage] of stageByCell) {
        if (!passed.has(stage.levelId) && isAreaPassed(cellId)) passed.add(stage.levelId);
    }
    return Array.from(passed);
}

export function isTerritoryLevelPassedInTerritory(
    levelId: number,
    view: ChestEntryTerritoryView,
    archived: { has(levelId: number): boolean } | null = null,
): boolean {
    if (archived?.has(levelId)) return true;
    const isAreaPassed = view.isAreaPassed;
    if (!isAreaPassed) return false;
    for (const cellId of territoryLevelCellsInChapter(view, levelId)) {
        if (isAreaPassed(cellId)) return true;
    }
    return false;
}

export function activatedTerritoryLevelIds(view: TerritoryActivationView): number[] {
    const stageByCell = view.stageByCell;
    const isCellActivated = view.isCellActivated;
    if (!stageByCell || !isCellActivated) return [];
    const activated = new Set<number>();
    for (const [cellId, stage] of stageByCell) {
        if (!activated.has(stage.levelId) && isCellActivated(cellId)) activated.add(stage.levelId);
    }
    return Array.from(activated);
}

export function isTerritoryLevelActivatedInTerritory(
    levelId: number,
    view: TerritoryActivationView,
    archived: { has(levelId: number): boolean } | null = null,
): boolean {
    if (archived?.has(levelId)) return true;
    const isCellActivated = view.isCellActivated;
    if (!isCellActivated) return false;
    for (const cellId of territoryLevelCellsInChapter(view, levelId)) {
        if (isCellActivated(cellId)) return true;
    }
    return false;
}

export function chestEntryPopScale(elapsedSeconds: number): number {
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0;
    if (elapsedSeconds >= CHEST_ENTRY_POP_SECONDS) return 1;
    const p = elapsedSeconds / CHEST_ENTRY_POP_SECONDS;
    if (p < POP_RISE_PORTION) return CHEST_ENTRY_POP_OVERSHOOT * easing.cubicOut(clamp01Finite(p / POP_RISE_PORTION));
    const fall = (p - POP_RISE_PORTION) / (1 - POP_RISE_PORTION);
    return CHEST_ENTRY_POP_OVERSHOOT + (1 - CHEST_ENTRY_POP_OVERSHOOT) * easing.cubicOut(clamp01Finite(fall));
}
