import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import type { TerritorySite } from './TerritoryMapConfig';
import { TERRITORY_PREVIEW_TYPE, type ITerritoryPreviewRule } from './TerritoryPreviewConfig';

/**
 * 提前披露关卡：前置未满足也露出地块，建筑画成虚影。
 *
 * 两条通道，**配表优先**：
 *
 * 1. 传了 `rules`（`territoryPreview` 表，见 `TerritoryPreviewConfig`）⇒ 完全按表算：
 *    关卡类整关 footprint 全展示、地块类单格；`requirePreviewId` 决定等谁解锁。
 * 2. 没传 / 空表 ⇒ 回退上一版的自动推导：本章第 1 关 + 全部首领（按 stage 升序），
 *    前一项通过后才触发下一项。老章节没配表时行为不变。
 *
 * 本模块只负责格子集合，走独立通道并入揭示结果，不放宽前置判据。
 */

export interface ITerritoryPreviewQuery {
    /** 本章全部站点。 */
    readonly sites: readonly TerritorySite[];
    /** cellId 对应的关卡。 */
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    /** 这一格所属关卡是否已通过，按区域口径判定。 */
    readonly isAreaPassed: (cellId: number) => boolean;
    /**
     * `territoryPreview` 表的规则；空 / 缺省 ⇒ 回退旧推导（第 1 关 + 全部首领）。
     *
     * 配表存在但**本章一行都没有** ⇒ 本章不预告（表是唯一真源，不再自动补位）。
     */
    readonly rules?: readonly ITerritoryPreviewRule[];
    /**
     * 这一格是否「已解锁 / 已通关」。只给 `previewType = 地块` 的前置判据用；
     * 缺省退化成 {@link isAreaPassed}（老调用方不必改）。
     */
    readonly isCellActivated?: (cellId: number) => boolean;
}

export interface ITerritoryPreviewLevel {
    readonly levelId: number;
    /** 关序号，披露序列按它排。 */
    readonly order: number;
    /** 代表格，取该关 footprint 中最小的 cellId，避免依赖遍历顺序。 */
    readonly anchorCell: number;
    /** 触发它的那一关（`null` = 开局就披露）。 */
    readonly after: number | null;
    /** 整关 footprint 并集，升序。 */
    readonly cells: readonly number[];
}

/** 每一关的 footprint 并集 + 代表格。key = `levelId`。 */
function levelIndex(query: ITerritoryPreviewQuery): Map<number, { stage: TerritoryCampaignStage; anchorCell: number; cells: Set<number> }> {
    const byLevel = new Map<number, { stage: TerritoryCampaignStage; anchorCell: number; cells: Set<number> }>();
    for (const site of query.sites) {
        const stage = query.stageByCell.get(site.cellId);
        if (!stage) continue;
        let entry = byLevel.get(stage.levelId);
        if (!entry) {
            entry = { stage, anchorCell: site.cellId, cells: new Set<number>() };
            byLevel.set(stage.levelId, entry);
        } else if (site.cellId < entry.anchorCell) {
            entry.anchorCell = site.cellId;
        }
        // 统计整关 footprint，而不是单个 cellId。
        for (const cell of site.footprint) entry.cells.add(cell);
    }
    return byLevel;
}

/**
 * 当前应披露的关卡，链式触发：前一项未通过则后面的都不披露。
 *
 * 已触发项全部返回，重复并入揭示集合是幂等的。
 */
export function territoryPreviewLevels(query: ITerritoryPreviewQuery): ITerritoryPreviewLevel[] {
    const byLevel = levelIndex(query);
    if (byLevel.size === 0) return [];
    const ordered = Array.from(byLevel.values()).sort((a, b) =>
        a.stage.stage - b.stage.stage || a.stage.levelId - b.stage.levelId);
    const first = ordered[0];
    // 序列为第 1 关加全部首领；第 1 关本身是首领时不重复。
    const chain: (typeof ordered)[number][] = [first];
    for (let i = 0; i < ordered.length; i++) {
        const level = ordered[i];
        if (level !== first && level.stage.isBoss) {
            chain.push(level);
        }
    }

    const result: ITerritoryPreviewLevel[] = [];
    let previous: (typeof ordered)[number] | null = null;
    for (const level of chain) {
        if (previous && !query.isAreaPassed(previous.anchorCell)) break;
        result.push({
            levelId: level.stage.levelId,
            order: level.stage.stage,
            anchorCell: level.anchorCell,
            after: previous ? previous.stage.levelId : null,
            cells: Array.from(level.cells).sort((a, b) => a - b),
        });
        previous = level;
    }
    return result;
}

/** 已触发目标关卡的 footprint 并集，升序去重。 */
export function territoryPreviewCells(query: ITerritoryPreviewQuery): number[] {
    const rules = query.rules;
    if (rules && rules.length > 0) return territoryPreviewRuleCells(rules, query);
    const cells = new Set<number>();
    for (const level of territoryPreviewLevels(query)) {
        for (const cell of level.cells) cells.add(cell);
    }
    return Array.from(cells).sort((a, b) => a - b);
}

/** 地图上属于某个关卡的全部格子（同 `configId` 站点的 footprint 并集），升序。 */
function levelCellsOf(sites: readonly TerritorySite[], levelId: number): number[] {
    const cells = new Set<number>();
    for (const site of sites) {
        if (Number(site.configId) !== levelId) continue;
        for (const cell of site.footprint) cells.add(cell);
    }
    return Array.from(cells).sort((a, b) => a - b);
}

/**
 * 按 `territoryPreview` 表算当前该披露的格子（配置驱动通道）。
 *
 * 前置判据只看**被引用的那条预告的目标**，不再需要「前一项通过才轮到下一项」的链：
 * - 前置是**关卡类** ⇒ 该关任一格 `isAreaPassed`（通关才算）；
 * - 前置是**地块类** ⇒ `isCellActivated`（解锁或通关都算；缺省退化成 `isAreaPassed`）。
 *
 * 引用指向的行不存在（脏配置）⇒ 当作直接展示；由解析层保证出来的无非空 id。
 */
export function territoryPreviewRuleCells(
    rules: readonly ITerritoryPreviewRule[],
    query: ITerritoryPreviewQuery,
): number[] {
    if (rules.length === 0) return [];
    const byId = new Map<number, ITerritoryPreviewRule>();
    for (const rule of rules) byId.set(rule.id, rule);
    const isActivated = query.isCellActivated ?? query.isAreaPassed;
    const levelCache = new Map<number, number[]>();
    const cellsOf = (rule: ITerritoryPreviewRule): number[] => {
        if (rule.type !== TERRITORY_PREVIEW_TYPE.Level) return [rule.target];
        let cached = levelCache.get(rule.target);
        if (!cached) {
            cached = levelCellsOf(query.sites, rule.target);
            levelCache.set(rule.target, cached);
        }
        return cached;
    };
    const readyOf = (required: ITerritoryPreviewRule): boolean => required.type === TERRITORY_PREVIEW_TYPE.Level
        ? cellsOf(required).some((cell) => query.isAreaPassed(cell))
        : isActivated(required.target);

    const cells = new Set<number>();
    for (const rule of rules) {
        if (rule.requireId !== 0) {
            const required = byId.get(rule.requireId);
            if (required && !readyOf(required)) continue;
        }
        for (const cell of cellsOf(rule)) cells.add(cell);
    }
    return Array.from(cells).sort((a, b) => a - b);
}
