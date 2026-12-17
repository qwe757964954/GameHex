import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import { readConfigInteger } from '../../../core/config/ConfigValue';

/** 章节领地静态地图协议；运行时进度不在这里。 */
export const TERRITORY_MAP_KIND = 'territoryChapter' as const;
export const TERRITORY_MAP_VERSION = 1 as const;

/**
 * 「银币宝箱」的 `rewardId`。
 *
 * `levelMapGrideReward.json` 中 `1023` 是唯一只发银币的格子奖励，其余固定资源格是
 * 卡牌碎片宝箱。`1023` 的格子配 `buildingId = 69020`（蓝银箱），其它回退黄铜箱。
 * 判据只能用稳定的 `rewardId`：卡牌碎片宝箱也发银币，且奖励组按概率抽取。
 */
export const TERRITORY_SILVER_CHEST_REWARD_ID = 1023;

/**
 * 固定资源宝箱默认图（`territory_fixed_resource_v1`，紫箱）的体量倍率。
 *
 * 2026-12-15 用户：「紫色宝箱按照红色宝箱大小调整」。
 * 红/橙箱 `coinBox`（`69020`）贴图 `rect` 宽 144 里含 33px 半透明外发光，实心箱体仅 111px 宽；
 * 按 `rect` 归一到 84 后实心箱体只有 `84 × 111/144 ≈ 64.75`。紫箱 `territory_fixed_resource_v1`
 * 无透明留白（130×115 即实心本体），按 1 归一实心 84 宽 ⇒ 画面上比红箱大 ~30%。
 * 取 `111 / 144 ≈ 0.77` 让紫箱实心宽对齐红箱（同时 `build.json` 的 `69005` 也是这一档）。
 * 空 `buildingId` 回退 `art.fixedResource` 的格由 `buildScaleOf` 补同一倍率（见 §233）。
 */
export const TERRITORY_FIXED_CHEST_ART_SCALE = 0.77;

/**
 * 站点类型枚举；业务判定与类型标注统一使用本枚举，不再散落字面量。
 */
export enum TERRITORY_SITE_TYPE {
    Stage = 'stage',
    Boss = 'boss',
    AsyncPvp = 'asyncPvp',
    FixedResource = 'fixedResource',
    Bonus = 'bonus',
    PatrolChest = 'patrolChest',
}

/** 所有可发起战斗的站点，交互、区域进度与渲染共用。 */
export function isTerritoryBattleSite(site: Pick<TerritorySite, 'type'>): boolean {
    return site.type === TERRITORY_SITE_TYPE.Stage
        || site.type === TERRITORY_SITE_TYPE.Boss
        || site.type === TERRITORY_SITE_TYPE.AsyncPvp;
}

/**
 * 所有「宝箱」站点：固定资源据点与**巡逻宝箱**。
 *
 * 巡逻宝箱的领奖走的是和固定资源据点同一条两步式（解锁 → 探索 → 占点领奖），
 * `battleId` 只决定巡逻野怪的生灭（见 `model/TerritoryMonsterPatrol`），**不发开战**。
 * ⇒ 交互、渲染、宝箱气泡、引导与「解锁即完成」的前置口径都必须走这一个判定；
 * 各处若各自写 `type === fixedResource`，巡逻宝箱就会表现成「点不动的格子」。
 */
export function isTerritoryChestSite(site: Pick<TerritorySite, 'type'>): boolean {
    return site.type === TERRITORY_SITE_TYPE.FixedResource
        || site.type === TERRITORY_SITE_TYPE.PatrolChest;
}

/**
 * 「只展示模型」的装饰建筑 id：**以 `3` 开头**（`3001` / `3002` …）。
 *
 * 用户口径（2026-12-14 第 198 批）：
 * > 「放置了角色模型的地块（3001 和 3002）不显示宝箱 icon，统一处理 —— 以后建筑 id 填写
 * >  3 开头（特殊处理一下）这一类的装饰，要展示模型的，就不显示宝箱 icon 了。」
 *
 * 🔴 为什么按前缀而不是白名单：这是**留给策划的号段** —— 以后每加一格装饰就填一个新 id，
 * 白名单等于每加一格都要改一次代码。现有建筑图的 id 段是 `690xx`（`build.json` 全 25 行），
 * 与 `3xxx` 完全不重叠，前缀判定不会误伤。
 *
 * 🔴 只决定**表现层画不画宝箱小图标**：交互 / 扣费 / 领奖链路完全照旧 ——
 * 这些格仍然是 `fixedResource` 宝箱据点，照样花银币解锁、照样发卡牌碎片。
 */
export function isTerritoryModelBuildingId(buildingId: string | null | undefined): boolean {
    if (typeof buildingId !== 'string') return false;
    return buildingId.trim().startsWith('3');
}

/**
 * 固定资源点的奖励组 id 是否属于「**站模型**宝箱」号段（**以 `3` 开头**）。
 *
 * 用户口径（2026-12-15 第 232 批）：
 * > 「格子 id 332 和 249 的固定宝箱奖励特殊处理下，当奖励类型的 id 是 3 开头时，
 * >  不展示宝箱（避免模型和宝箱重叠），点击直接播放奖励。」
 *
 * 第 1 章 332 / 249 配的是 `rewardId = 3001 / 3002`（`levelMapGrideReward.json` 里的
 * 水手菇 / 分裂菇碎片奖励组）；其它章的 `rewardId` 是 `1018` / `1023` 等四位数，不在此号段。
 * 命中 ⇒ 表现层不再画固定资源宝箱（解锁态大箱、可激活小箱都不画），点击一次完成
 * 解锁 + 通关并直接播奖励（模型本来就在格上，不需要「先解锁看一眼箱子」这一拍）。
 */
export function isTerritoryModelRewardId(rewardId: number | null | undefined): boolean {
    if (typeof rewardId !== 'number' || !Number.isFinite(rewardId)) return false;
    return String(rewardId).startsWith('3');
}

/** 全量类型数组（配表解析校验用，顺序与常量表一致）。 */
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
    /**
     * 巡逻宝箱的战斗 ID（`levelInfo.levelId`）。
     *
     * **一片巡逻区 = 同一个 `site.id`**（与 `patrolId` 同组口径），整片共用这一个 `battleId`；
     * 同片任一格占点即整片通过，该场战斗的巡逻野怪随之停止。
     * 同片任一格命中（解锁 / 开战）都用**带 `patrolId` 的那一格**上报后端 ——
     * 怪物配置绑在那一格上（见 `TerritoryModel.patrolReportCell`）。
     * 巡逻区对应的战斗组 ID（单值）。
     */
    battleId?: number;
    /**
     * 巡逻区绑定的关卡 ID（levelInfo.levelId）。
     * 由 TerritoryCampaignRepository 从 monsterBox 表按 battleId 关联注入。
     */
    patrolLevelId?: number;
    /** 初始格的 monsterCard.id；同 `site.id` 的巡逻格全部解锁后生成，旧地图可省略。 */
    patrolId?: number;
    buildingId?: string;
    /** `PVP-关卡` 的关卡地图格子奖励表 ID，仅固定资源点使用。 */
    rewardId?: number;
    unlock: TerritoryUnlock;
}

export interface TerritoryRandomSites {
    triggerSilver: number;
    rewardPoolId: string;
    candidateCells: number[];
    maxActive: number;
    /**
     * 逐格建筑 ID：`cellId → 建筑 ID`。
     *
     * 与 `TerritorySite.buildingId` 同名同义（地图配置里指认「这一格最终长成哪栋建筑」），
     * 但**粒度是单个随机据点**而不是整张图 —— 一张图里的不同随机格可以指向不同建筑。
     * 键是 JSON 对象的字符串形态（`'69004'` 对应 `cellId=69004`）；未列出的候选格留空即
     * 完全交给 `rewardPoolId` 抽签。
     */
    buildingIds?: Readonly<Record<number, string>>;
}

export interface TerritoryDecoration {
    cellId: number;
    artId: string;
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

// ============================================================
// 归一化（configureTerritoryMap 的内部解析器）
// ============================================================

/** 地图行列数允许范围。 */
const TERRITORY_MAP_MIN_SIDE = 4;
const TERRITORY_MAP_MAX_SIDE = 60;
/** 站点未提供 unlock 时的默认报价（旧实现硬编码的 10/2/5）。 */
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

/** 解析站点时持续累积的上下文：站点 id / 占用格去重。 */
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

/**
 * 严格的整数数组：元素非整数直接 throw（带 label/index），避免坏配置静默漏到运行时。
 */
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

/** 单个格子，必须落在 [0, total)。 */
function cellInRange(value: unknown, total: number, label: string): number {
    const cell = asInt(value);
    assert(Number.isFinite(cell) && cell >= 0 && cell < total,
        `${label} must be a cell in [0, ${total})`);
    return cell;
}

/** 整数数组且每格落在 [0, total)。 */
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

/**
 * 章节默认报价。
 * requiredCells 恒为 []（旧实现不读 defaults.requiredCells）—— 默认报价的前置格没有意义，
 * 否则没写 unlock 的站点会被强制要求默认前置。
 */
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

/** 站点级 unlock：缺省字段回落到章节 defaults，requiredCells 去重。 */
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

    // footprint 缺省（非数组 / 空数组）= [cellId]。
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
    // 前置格包含自身 footprint ⇒ checkExplore 要求它已占领 ⇒ 站点永久不可开启。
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
        // 旧字段 `battleIds`（数组）已废弃：留着会让「同片数值写歪 ⇒ 拆成两片 ⇒ 野怪待机」
        // 重新回来，直接报错逼调用方改成单值。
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
    // 过滤起点与已被站点占用格属于有意的业务归一化（非整数/越界仍 throw）。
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
    // 可选字段：cellId → 建筑 ID。空串按「这一格没指定」处理（编辑器表单清空后会落成""）。
    // 键是 JSON 对象的字符串形态，只接受十进制非负整数；`Number('')` 是 0、`Number(' 12 ')` 是 12，
    // 所以必须先用正则卡住，再判越界与「不是候选格」（否则那一格永远不出现，这条配置等于静默失效）。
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

/** 把编辑器导出的地图 JSON 归一化成 {@link TerritoryMapConfig}，字段不合规时抛出错误。 */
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
        const queue = [cells.values().next().value];
        const visited = new Set(queue);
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
