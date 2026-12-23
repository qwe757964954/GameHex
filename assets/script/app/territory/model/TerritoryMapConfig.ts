import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import { readConfigInteger } from '../../../core/config/ConfigValue';

export const TERRITORY_MAP_KIND = 'territoryChapter' as const;
export const TERRITORY_MAP_VERSION = 1 as const;

export const TERRITORY_SILVER_CHEST_REWARD_ID = 1023;

export const TERRITORY_FIXED_CHEST_ART_SCALE = 0.77;

export enum TERRITORY_SITE_TYPE {
    Stage = 'stage',
    Boss = 'boss',
    AsyncPvp = 'asyncPvp',
    FixedResource = 'fixedResource',
    Bonus = 'bonus',
    PatrolChest = 'patrolChest',
}

export function isTerritoryBattleSite(site: Pick<TerritorySite, 'type'>): boolean {
    return site.type === TERRITORY_SITE_TYPE.Stage
        || site.type === TERRITORY_SITE_TYPE.Boss
        || site.type === TERRITORY_SITE_TYPE.AsyncPvp;
}

export function isTerritoryChestSite(site: Pick<TerritorySite, 'type'>): boolean {
    return site.type === TERRITORY_SITE_TYPE.FixedResource
        || site.type === TERRITORY_SITE_TYPE.PatrolChest;
}

export function isTerritoryModelBuildingId(buildingId: string | null | undefined): boolean {
    if (typeof buildingId !== 'string') return false;
    return buildingId.trim().startsWith('3');
}

export function isTerritoryModelRewardId(rewardId: number | null | undefined): boolean {
    if (typeof rewardId !== 'number' || !Number.isFinite(rewardId)) return false;
    return String(rewardId).startsWith('3');
}

const TERRITORY_SITE_TYPES: readonly TERRITORY_SITE_TYPE[] = Object.values(TERRITORY_SITE_TYPE);

export interface TerritoryUnlock {
    requiredCells: number[];
    readonly requiredOpenedCellCount?: number;
    combatPower: number;
    silverCost: number;
    exploreSeconds: number;
    staminaCost: number;
}

export interface TerritorySite {
    id: string;
    type: TERRITORY_SITE_TYPE;
    cellId: number;
    footprint: number[];
    configId?: string;
    battleId?: number;
    patrolLevelId?: number;
    patrolId?: number;
    buildingId?: string;
    rewardId?: number;
    unlock: TerritoryUnlock;
}

export interface TerritoryRandomSites {
    triggerSilver: number;
    rewardPoolId: string;
    candidateCells: number[];
    maxActive: number;
    buildingIds?: Readonly<Record<number, string>>;
}

export interface TerritoryDecoration {
    cellId: number;
    artId: string;
}

/** 起始格上的装饰模型（`decorations` 里指向起始格、`artId` 为 `pvpCard.id` 的那条）。 */
export interface ITerritoryStartModel {
    readonly cellId: number;
    readonly cardId: number;
}

/**
 * 起始格装饰模型：`decorations` 中 `cellId === startCellId` 且 `artId` 是正整数卡牌 id 的那条。
 *
 * 2026-12-21 第 281 批：第一章起始格（367）的装饰建筑换成「豌豆游侠」（68001）模型；
 * 2026-12-22 起改为「篮球少年」（篮球天才 68030），只在 `chapter_01.json` 配
 * `decorations: [{ cellId: 367, artId: "68030" }]` ⇒ 其他章节没有这条、继续画原来的基地帧。
 * 只认起始格：别处的装饰（编辑器占位 `artId`）不参与模型加载。
 */
export function territoryStartModelOf(
    map: Pick<TerritoryMapConfig, 'startCellId' | 'decorations'> | null | undefined,
): ITerritoryStartModel | null {
    if (!map) return null;
    const decorations = map.decorations;
    if (!decorations?.length) return null;
    const startCellId = Number(map.startCellId);
    if (!Number.isInteger(startCellId) || startCellId < 0) return null;
    for (let i = 0; i < decorations.length; i += 1) {
        const item = decorations[i];
        if (item.cellId !== startCellId) continue;
        const artId = typeof item.artId === 'string' ? item.artId.trim() : '';
        if (!/^\d+$/.test(artId)) return null;
        const cardId = Number(artId);
        return Number.isSafeInteger(cardId) && cardId > 0 ? { cellId: startCellId, cardId } : null;
    }
    return null;
}

export type { TerritoryCampaignStage } from './TerritoryCampaignConfig';

export interface TerritoryMapConfig {
    version: typeof TERRITORY_MAP_VERSION;
    mapKind: typeof TERRITORY_MAP_KIND;
    id: string;
    name: string;
    chapterId: number;
    rows: number;
    columns: number;
    startCellId: number;
    background: string;
    defaults: TerritoryUnlock;
    sites: TerritorySite[];
    randomSites?: TerritoryRandomSites;
    decorations?: TerritoryDecoration[];
}

export function territoryCellId(
    row: number,
    column: number,
    config: Pick<TerritoryMapConfig, 'rows' | 'columns'>,
): number {
    if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || column < 0
        || row >= config.rows || column >= config.columns) return -1;
    return row * config.columns + column;
}

export function territoryCellCoords(cellId: number, columns: number): { row: number; column: number } {
    return { row: Math.floor(cellId / columns), column: cellId % columns };
}

export function territoryNeighbors(
    cellId: number,
    config: Pick<TerritoryMapConfig, 'rows' | 'columns'>,
): number[] {
    return hexGridNeighborIds(cellId, config.rows, config.columns);
}


const TERRITORY_MAP_MIN_SIDE = 4;
const TERRITORY_MAP_MAX_SIDE = 60;
const TERRITORY_DEFAULT_UNLOCK: Omit<TerritoryUnlock, 'requiredCells'> = {
    combatPower: 0,
    silverCost: 10,
    exploreSeconds: 2,
    staminaCost: 5,
};

interface TerritoryMapHeader {
    readonly id: string;
    readonly chapterId: number;
    readonly rows: number;
    readonly columns: number;
    readonly total: number;
    readonly startCellId: number;
}

interface TerritoryMapContext {
    readonly total: number;
    readonly startCellId: number;
    readonly occupied: Set<number>;
    readonly ids: Map<string, string>;
}

function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(`[TerritoryMapConfig] ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asInt(value: unknown): number {
    return typeof value === 'number' && Number.isInteger(value) ? value : NaN;
}

function nonNegative(value: unknown, label: string): number {
    const num = asInt(value);
    assert(Number.isFinite(num) && num >= 0, `${label} must be a non-negative integer`);
    return num;
}

function cellList(value: unknown, label: string): number[] {
    assert(Array.isArray(value), `${label} must be an array`);
    const arr = value as unknown[];
    const result: number[] = [];
    for (let index = 0; index < arr.length; index++) {
        const cell = asInt(arr[index]);
        assert(Number.isFinite(cell), `${label}[${index}] must be an integer`);
        result.push(cell);
    }
    return result;
}

function cellInRange(value: unknown, total: number, label: string): number {
    const cell = asInt(value);
    assert(Number.isFinite(cell) && cell >= 0 && cell < total,
        `${label} must be a cell in [0, ${total})`);
    return cell;
}

function cellsInRange(value: unknown, total: number, label: string): number[] {
    const list = cellList(value, label);
    for (let index = 0; index < list.length; index++) {
        assert(list[index] >= 0 && list[index] < total, `${label}[${index}] is out of bounds`);
    }
    return list;
}

function parseHeader(data: Record<string, unknown>): TerritoryMapHeader {
    assert(data.version === TERRITORY_MAP_VERSION, `version must be ${TERRITORY_MAP_VERSION}`);
    assert(data.mapKind === TERRITORY_MAP_KIND, `mapKind must be ${TERRITORY_MAP_KIND}`);
    assert(
        typeof data.id === 'string' && /^[A-Za-z0-9_-]+$/.test(data.id),
        'id is invalid',
    );
    const rows = nonNegative(data.rows, 'rows');
    const columns = nonNegative(data.columns, 'columns');
    assert(
        rows >= TERRITORY_MAP_MIN_SIDE && rows <= TERRITORY_MAP_MAX_SIDE,
        `rows must be in [${TERRITORY_MAP_MIN_SIDE}, ${TERRITORY_MAP_MAX_SIDE}]`,
    );
    assert(
        columns >= TERRITORY_MAP_MIN_SIDE && columns <= TERRITORY_MAP_MAX_SIDE,
        `columns must be in [${TERRITORY_MAP_MIN_SIDE}, ${TERRITORY_MAP_MAX_SIDE}]`,
    );
    const total = rows * columns;
    const startCellId = cellInRange(data.startCellId, total, 'startCellId');
    const chapterId = nonNegative(data.chapterId, 'chapterId');
    assert(chapterId >= 1, 'chapterId is invalid');
    return { id: data.id, chapterId, rows, columns, total, startCellId };
}

function parseDefaults(raw: unknown): TerritoryUnlock {
    const d = isRecord(raw) ? raw : {};
    return {
        requiredCells: [],
        combatPower: nonNegative(d.combatPower ?? TERRITORY_DEFAULT_UNLOCK.combatPower,
            'defaults.combatPower'),
        silverCost: nonNegative(d.silverCost ?? TERRITORY_DEFAULT_UNLOCK.silverCost,
            'defaults.silverCost'),
        exploreSeconds: nonNegative(d.exploreSeconds ?? TERRITORY_DEFAULT_UNLOCK.exploreSeconds,
            'defaults.exploreSeconds'),
        staminaCost: nonNegative(d.staminaCost ?? TERRITORY_DEFAULT_UNLOCK.staminaCost,
            'defaults.staminaCost'),
    };
}

function parseSiteUnlock(
    raw: unknown,
    fallback: TerritoryUnlock,
    total: number,
    label: string,
): TerritoryUnlock {
    const unlock = isRecord(raw) ? raw : {};
    const requiredOpenedCellCount = unlock.requiredOpenedCellCount === undefined ? undefined
        : readConfigInteger(unlock.requiredOpenedCellCount, `${label}.requiredOpenedCellCount`, 1, total - 1);
    return {
        requiredCells: Array.from(new Set(cellsInRange(unlock.requiredCells ?? [], total,
            `${label}.requiredCells`))),
        ...(requiredOpenedCellCount === undefined ? {} : { requiredOpenedCellCount }),
        combatPower: nonNegative(unlock.combatPower ?? fallback.combatPower,
            `${label}.combatPower`),
        silverCost: nonNegative(unlock.silverCost ?? fallback.silverCost,
            `${label}.silverCost`),
        exploreSeconds: nonNegative(unlock.exploreSeconds ?? fallback.exploreSeconds,
            `${label}.exploreSeconds`),
        staminaCost: nonNegative(unlock.staminaCost ?? fallback.staminaCost,
            `${label}.staminaCost`),
    };
}

function parseSite(
    raw: unknown,
    ctx: TerritoryMapContext,
    index: number,
    fallback: TerritoryUnlock,
): TerritorySite {
    assert(isRecord(raw), `sites[${index}] must be an object`);
    assert(typeof raw.id === 'string' && raw.id.length > 0, `sites[${index}].id is invalid`);
    assert(!ctx.ids.has(raw.id) || raw.type === TERRITORY_SITE_TYPE.PatrolChest
        && ctx.ids.get(raw.id) === TERRITORY_SITE_TYPE.PatrolChest, `duplicate site id ${raw.id}`);
    ctx.ids.set(raw.id, String(raw.type));
    assert(
        TERRITORY_SITE_TYPES.includes(raw.type as TERRITORY_SITE_TYPE),
        `sites[${index}].type is invalid`,
    );
    const id = raw.id;
    const cellId = cellInRange(raw.cellId, ctx.total, `sites[${index}].cellId`);

    const rawFootprint = Array.isArray(raw.footprint)
        ? cellList(raw.footprint, `sites[${index}].footprint`)
        : [];
    const footprintCells = rawFootprint.length ? rawFootprint : [cellId];
    for (let i = 0; i < footprintCells.length; i++) {
        const cell = footprintCells[i];
        assert(cell >= 0 && cell < ctx.total, `sites[${index}].footprint is invalid`);
    }
    const footprint = Array.from(new Set(footprintCells));
    assert(footprint.length === footprintCells.length,
        `sites[${index}].footprint has duplicate cells`);
    assert(footprint.includes(cellId), `sites[${index}].footprint must include cellId`);
    for (const cell of footprint) {
        assert(cell !== ctx.startCellId, `site ${id} cannot occupy startCellId`);
        assert(!ctx.occupied.has(cell), `site ${id} overlaps another site`);
        ctx.occupied.add(cell);
    }

    const unlock = parseSiteUnlock(raw.unlock, fallback, ctx.total, id);
    for (const cell of unlock.requiredCells) {
        assert(!footprint.includes(cell),
            `site ${id}.requiredCells cannot include its own footprint`);
    }

    const site: TerritorySite = {
        id,
        type: raw.type as TERRITORY_SITE_TYPE,
        cellId,
        footprint,
        unlock,
    };
    if (typeof raw.configId === 'string' && raw.configId) site.configId = raw.configId;
    if (typeof raw.buildingId === 'string' && raw.buildingId) site.buildingId = raw.buildingId;
    if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
        assert(Number.isSafeInteger(raw.battleId) && Number(raw.battleId) > 0,
            `sites[${index}].battleId must be a positive integer`);
        assert(raw.battleIds === undefined,
            `sites[${index}].battleIds is deprecated, use battleId`);
        site.battleId = Number(raw.battleId);
    } else {
        assert(raw.battleId === undefined,
            `sites[${index}].battleId is only valid for patrolChest sites`);
        assert(raw.battleIds === undefined,
            `sites[${index}].battleIds is only valid for patrolChest sites`);
    }
    if (raw.patrolId !== undefined) {
        assert(site.type === TERRITORY_SITE_TYPE.PatrolChest,
            `sites[${index}].patrolId is only valid for patrolChest sites`);
        assert(Number.isSafeInteger(raw.patrolId) && Number(raw.patrolId) > 0,
            `sites[${index}].patrolId must be a positive integer`);
        site.patrolId = Number(raw.patrolId);
    }
    if (raw.rewardId !== undefined) {
        assert(site.type === TERRITORY_SITE_TYPE.FixedResource,
            `sites[${index}].rewardId is only valid for fixedResource sites`);
        const rewardId = nonNegative(raw.rewardId, `sites[${index}].rewardId`);
        assert(rewardId > 0, `sites[${index}].rewardId must be a positive integer`);
        site.rewardId = rewardId;
    }
    return site;
}

function parseRandomSites(raw: unknown, ctx: TerritoryMapContext): TerritoryRandomSites | undefined {
    if (!isRecord(raw)) return undefined;
    assert(Array.isArray(raw.candidateCells), 'randomSites.candidateCells must be an array');
    assert(
        typeof raw.rewardPoolId === 'string' && raw.rewardPoolId.length > 0,
        'randomSites.rewardPoolId is invalid',
    );
    const allCandidates = cellsInRange(raw.candidateCells, ctx.total, 'randomSites.candidateCells');
    const candidates: number[] = [];
    for (let i = 0; i < allCandidates.length; i++) {
        const cell = allCandidates[i];
        if (cell !== ctx.startCellId && !ctx.occupied.has(cell)) {
            candidates.push(cell);
        }
    }
    const maxActive = nonNegative(raw.maxActive ?? 1, 'randomSites.maxActive');
    assert(maxActive >= 1, 'randomSites.maxActive must be at least 1');
    const randomSites: TerritoryRandomSites = {
        triggerSilver: nonNegative(raw.triggerSilver ?? 0, 'randomSites.triggerSilver'),
        rewardPoolId: raw.rewardPoolId,
        candidateCells: Array.from(new Set(candidates)),
        maxActive,
    };
    if (raw.buildingIds !== undefined) {
        assert(isRecord(raw.buildingIds), 'randomSites.buildingIds must be an object');
        const known = new Set(randomSites.candidateCells);
        const buildingIds: Record<number, string> = {};
        for (const key of Object.keys(raw.buildingIds)) {
            assert(/^\d+$/.test(key), `randomSites.buildingIds.${key} must be a cell in [0, ${ctx.total - 1}]`);
            const cell = Number(key);
            assert(cell < ctx.total, `randomSites.buildingIds.${key} must be a cell in [0, ${ctx.total - 1}]`);
            assert(known.has(cell), `randomSites.buildingIds.${key} is not a candidate cell`);
            const value = raw.buildingIds[key];
            assert(typeof value === 'string', `randomSites.buildingIds.${key} must be a string`);
            if (value.trim() !== '') buildingIds[cell] = value.trim();
        }
        if (Object.keys(buildingIds).length) randomSites.buildingIds = buildingIds;
    }
    return randomSites;
}

function parseDecorations(raw: unknown, total: number): TerritoryDecoration[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const seen = new Set<number>();
    const decorations: TerritoryDecoration[] = [];
    for (let index = 0; index < raw.length; index++) {
        const item = raw[index];
        assert(isRecord(item), `decorations[${index}] must be an object`);
        const cellId = cellInRange(item.cellId, total, `decorations[${index}].cellId`);
        assert(!seen.has(cellId), `decorations[${index}] repeats cell ${cellId}`);
        seen.add(cellId);
        assert(typeof item.artId === 'string' && item.artId.length > 0,
            `decorations[${index}].artId is invalid`);
        decorations.push({ cellId, artId: item.artId });
    }
    return decorations;
}

function validateOpenedCellCounts(sites: readonly TerritorySite[], playableCount: number): void {
    const groups = new Map<string | number, TerritorySite[]>();
    for (const [index, site] of sites.entries()) {
        const key = site.type === TERRITORY_SITE_TYPE.PatrolChest ? `patrol:${site.id}`
            : isTerritoryBattleSite(site) && /^\d+$/.test(site.configId ?? '') ? `battle:${site.configId}` : index;
        const members = groups.get(key);
        if (members) members.push(site);
        else groups.set(key, [site]);
    }
    for (const members of groups.values()) {
        const gated = members.find(site => site.unlock.requiredOpenedCellCount !== undefined);
        if (!gated) continue;
        const { requiredCells, requiredOpenedCellCount } = gated.unlock;
        const groupCells = members.reduce((count, site) => count + site.footprint.length, 0);
        assert(requiredOpenedCellCount !== undefined && requiredOpenedCellCount <= playableCount - groupCells,
            `site ${gated.id}.unlock.requiredOpenedCellCount exceeds the chapter's other playable cells`);
        for (const { id, unlock } of members) {
            assert(unlock.requiredOpenedCellCount === requiredOpenedCellCount
                && unlock.requiredCells.length === requiredCells.length
                && requiredCells.every(cell => unlock.requiredCells.includes(cell)),
            `site ${id}.unlock.requiredOpenedCellCount: sites unlocked together must share both unlock conditions`);
        }
    }
}

export function configureTerritoryMap(input: unknown): TerritoryMapConfig {
    assert(isRecord(input), 'map must be an object');
    const header = parseHeader(input);
    const defaults = parseDefaults(input.defaults);
    assert(Array.isArray(input.sites), 'sites must be an array');
    const ctx: TerritoryMapContext = {
        total: header.total,
        startCellId: header.startCellId,
        occupied: new Set(),
        ids: new Map(),
    };
    const rawSites = input.sites as unknown[];
    const sites: TerritorySite[] = [];
    for (let index = 0; index < rawSites.length; index++) {
        sites.push(parseSite(rawSites[index], ctx, index, defaults));
    }
    for (const [id, type] of ctx.ids) {
        if (type !== TERRITORY_SITE_TYPE.PatrolChest) continue;
        const cells = new Set<number>();
        for (let i = 0; i < sites.length; i++) {
            const site = sites[i];
            if (site.type === TERRITORY_SITE_TYPE.PatrolChest && site.id === id) {
                for (let j = 0; j < site.footprint.length; j++) {
                    cells.add(site.footprint[j]);
                }
            }
        }
        const firstCell = cells.values().next().value;
        if (firstCell === undefined) continue;
        const queue: number[] = [firstCell];
        const visited = new Set<number>(queue);
        for (let index = 0; index < queue.length; index += 1) {
            for (const neighbor of territoryNeighbors(queue[index], header)) {
                if (!cells.has(neighbor) || visited.has(neighbor)) continue;
                visited.add(neighbor);
                queue.push(neighbor);
            }
        }
        assert(visited.size === cells.size, `patrol site ${id} must be contiguous`);
    }
    const randomSites = parseRandomSites(input.randomSites, ctx);
    validateOpenedCellCounts(sites, ctx.occupied.size + (randomSites?.candidateCells.length ?? 0));
    return {
        version: TERRITORY_MAP_VERSION,
        mapKind: TERRITORY_MAP_KIND,
        id: header.id,
        name: typeof input.name === 'string' && input.name ? input.name : header.id,
        chapterId: header.chapterId,
        rows: header.rows,
        columns: header.columns,
        startCellId: header.startCellId,
        background: typeof input.background === 'string' ? input.background : '',
        defaults,
        sites,
        randomSites,
        decorations: parseDecorations(input.decorations, header.total),
    };
}
