import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';
import { TERRITORY_PREVIEW_TYPE, type ITerritoryPreviewRule } from './TerritoryPreviewConfig';


export interface ITerritoryPreviewQuery {
    readonly sites: readonly TerritorySite[];
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    readonly isAreaPassed: (cellId: number) => boolean;
    readonly rules?: readonly ITerritoryPreviewRule[];
    readonly isCellActivated?: (cellId: number) => boolean;
}

export interface ITerritoryPreviewLevel {
    readonly levelId: number;
    readonly order: number;
    readonly anchorCell: number;
    readonly after: number | null;
    readonly cells: readonly number[];
}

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
        for (const cell of site.footprint) entry.cells.add(cell);
    }
    return byLevel;
}

export function territoryPreviewLevels(query: ITerritoryPreviewQuery): ITerritoryPreviewLevel[] {
    const byLevel = levelIndex(query);
    if (byLevel.size === 0) return [];
    const ordered = Array.from(byLevel.values()).sort((a, b) =>
        a.stage.stage - b.stage.stage || a.stage.levelId - b.stage.levelId);
    const first = ordered[0];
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

export function territoryPreviewCells(query: ITerritoryPreviewQuery): number[] {
    const rules = query.rules;
    if (rules && rules.length > 0) return territoryPreviewRuleCells(rules, query);
    const cells = new Set<number>();
    for (const level of territoryPreviewLevels(query)) {
        for (const cell of level.cells) cells.add(cell);
    }
    return Array.from(cells).sort((a, b) => a - b);
}

function levelCellsOf(sites: readonly TerritorySite[], levelId: number): number[] {
    const cells = new Set<number>();
    for (const site of sites) {
        if (Number(site.configId) !== levelId) continue;
        for (const cell of site.footprint) cells.add(cell);
    }
    return Array.from(cells).sort((a, b) => a - b);
}

export const TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID = 1001;
const TERRITORY_PREVIEW_PATROL_GROUP_CELLS: readonly number[] = Object.freeze([226, 246, 247, 267, 287]);
export const TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS: readonly number[] = Object.freeze([247, 267]);
export const TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS: readonly number[] = TERRITORY_PREVIEW_PATROL_GROUP_CELLS
    .filter((cellId) => !TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS.includes(cellId));

function hiddenPatrolPreviewCells(sites: readonly TerritorySite[]): Set<number> {
    const hidden = new Set<number>();
    for (const site of sites) {
        if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        if (site.battleId !== TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID) continue;
        if (!TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS.includes(site.cellId)) continue;
        hidden.add(site.cellId);
    }
    return hidden;
}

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
    const readyCache = new Map<number, boolean>();
    const checking = new Set<number>();
    // 2026-12-18：前置允许「地块等另一地块」（249 水手菇要等 332 分裂菇解锁），而 332 自己又挂着
    // 关卡前置（10002）⇒ 必须沿 requireId 链逐级校验；只看一层会让 249 脱离关卡锚点在别的章串出来。
    // 环（脏表）按已就绪兜底，与读表时的「悬空/自引 ⇒ 直接展示」同口径，不让整条预告消失。
    const readyOfId = (id: number): boolean => {
        if (id === 0) return true;
        const cached = readyCache.get(id);
        if (cached !== undefined) return cached;
        const rule = byId.get(id);
        if (!rule || checking.has(id)) return true;
        checking.add(id);
        const selfReady = rule.type === TERRITORY_PREVIEW_TYPE.Level
            ? cellsOf(rule).some((cell) => query.isAreaPassed(cell))
            : isActivated(rule.target);
        const ready = selfReady && readyOfId(rule.requireId);
        checking.delete(id);
        readyCache.set(id, ready);
        return ready;
    };

    const chapterAnchored = !rules.some((rule) => rule.type === TERRITORY_PREVIEW_TYPE.Level)
        || rules.some((rule) => rule.type === TERRITORY_PREVIEW_TYPE.Level
            && levelCellsOf(query.sites, rule.target).length > 0);

    const hiddenPatrolCells = hiddenPatrolPreviewCells(query.sites);
    const cells = new Set<number>();
    for (const rule of rules) {
        if (rule.type === TERRITORY_PREVIEW_TYPE.Cell && rule.requireId === 0 && !chapterAnchored) continue;
        if (rule.requireId !== 0 && !readyOfId(rule.requireId)) continue;
        for (const cell of cellsOf(rule)) {
            if (hiddenPatrolCells.has(cell)) continue;
            cells.add(cell);
        }
    }
    return Array.from(cells).sort((a, b) => a - b);
}
