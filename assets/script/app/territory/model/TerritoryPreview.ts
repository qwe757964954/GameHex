import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';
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
 * 「1001 巡逻宝箱」预告只展示两格的特例（2026-12-15 第 229 批）。
 *
 * 用户口径：*「关卡预告 1001 巡逻宝箱特殊处理，触发关卡预告只展示格子 id 247、267 两格的内容，
 * 其他格子还是等到解锁才做云雾消散（为了消散的视觉效果做的更好）」*。
 *
 * 表里 1001 组 5 格（226/246/247/267/287）仍各有一条 `previewId 8/9/10/11/14` 的地块预告行
 * （守卫 `territory-preview-config` 钉着「一格都不能少」—— 缺一行等于那格没有预告身份）；
 * 这里只在**披露集合**上收口：
 *
 * · 保留 2 格：**承载格 `267`**（立真模型 + 喊「救救我」）与它的兄弟格 `247`；
 * · 其余 3 格（`226 / 246 / 287`）继续留在云里，等 1-1 通过 / 解锁时再由 `territoryRevealedCells` 的
 *   正常揭示（`requiredCells: [327]`）带出「云散 + 地块生成」那一拍 —— 云提前散掉就看不到消散了。
 *
 * 🔴 承载格固定为 `267`（2026-12-15 晚间用户裁决：全部从 `246` 迁回 `267`，与
 * `monsterBoxRescue.cellId` / 6-1 手指引导对齐）。特例白名单必须与承载格一致：
 * 写错的话开局披露的是空格子，真正带模型的格子和「救救我」气泡反而压在云里。
 *
 * 白名单 + 黑名单都写死**组内格号**，而不是「battleId 1001 的非白名单格一律吞掉」：
 * 测试夹具 / 别的图也会随手用 `battleId: 1001` 的巡逻宝箱（如合成格 1），只按 battleId 过滤
 * 会把它们误判成第 1 章这组（`territory-presenter-battle` 的「已提前披露形象的巡逻宝箱」当场红）。
 */
export const TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID = 1001;
/** 1001 巡逻宝箱组（第 1 章地图里 `battleId = 1001` 的 5 格）。 */
export const TERRITORY_PREVIEW_PATROL_GROUP_CELLS: readonly number[] = [226, 246, 247, 267, 287];
/** 触发预告只展示这两格：`247`（承载格上方的兄弟格）与 `267`（承载格：立真模型 + 喊「救救我」）。 */
export const TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS: readonly number[] = [247, 267];
/** 组内其余三格（226 / 246 / 287）：继续留云里，等解锁 / 前置通过那一拍再正常散云。 */
export const TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS: readonly number[] = TERRITORY_PREVIEW_PATROL_GROUP_CELLS
    .filter((cellId) => !TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS.includes(cellId));

/** 1001 巡逻宝箱组里被本批特例压回云里的格（226 / 246 / 287）。 */
function hiddenPatrolPreviewCells(sites: readonly TerritorySite[]): Set<number> {
    const hidden = new Set<number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        if (site.battleId !== TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID) continue;
        // 只收 1001 组里被点名的 3 格：同 battleId 的别的格（夹具 / 别的图）照常披露。
        if (!TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS.includes(site.cellId)) continue;
        hidden.add(site.cellId);
    }
    return hidden;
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

    // 章闸（2026-12-14 第 212 批）：`requireId = 0` 的**地块型**规则不走上面的前置判据，而格子号
    // 跨章复用（第 2~7 章都有 226/246/247/267/287，站点类型还各不相同）⇒ 不设闸就会在别的章里
    // 把同名格凭空披露出来（`territory-bonus-card`「格子号跨章复用」那条用例就是钉这个）。
    // 判据：表里带了关卡型预告时，本章至少要有其中一条目标关卡（第 1 章是 10001/10002/10005/10010，
    // 其它章是 10011..）——「本章存在这张表对应的关卡」就是最直接的章锚；只有地块规则的夹具
    // （没有关卡型目标可锚）不做这道闸。
    const chapterAnchored = !rules.some((rule) => rule.type === TERRITORY_PREVIEW_TYPE.Level)
        || rules.some((rule) => rule.type === TERRITORY_PREVIEW_TYPE.Level
            && levelCellsOf(query.sites, rule.target).length > 0);

    const hiddenPatrolCells = hiddenPatrolPreviewCells(query.sites);
    const cells = new Set<number>();
    for (const rule of rules) {
        if (rule.type === TERRITORY_PREVIEW_TYPE.Cell && rule.requireId === 0 && !chapterAnchored) continue;
        if (rule.requireId !== 0) {
            const required = byId.get(rule.requireId);
            if (required && !readyOf(required)) continue;
        }
        for (const cell of cellsOf(rule)) {
            // 1001 巡逻宝箱预告只展示 247 / 267 两格（其余等解锁那一拍再散云），见 `hiddenPatrolPreviewCells`。
            if (hiddenPatrolCells.has(cell)) continue;
            cells.add(cell);
        }
    }
    return Array.from(cells).sort((a, b) => a - b);
}
