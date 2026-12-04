import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import type { TerritoryMapConfig, TerritorySite } from './TerritoryMapConfig';
import { TERRITORY_SITE_TYPE } from './TerritoryMapConfig';

/**
 * 进入领地时镜头落点的档位（**数值越小越优先**）。
 *
 * 需求 （相机位置）：「进入领地默认展示最新未通过一关的地块，建筑地块 / 地块居中显示」，
 * 关卡未激活时按下面这个顺序往下找，全都没有才回初始建筑：
 *
 * ```
 * ① 已激活 · 未通过的关卡        （stage / boss）
 * ② 已激活 · 未打开的随机格      （randomSites 候选，已满足开格条件）
 * ③ 已激活 · 未打开的固定格宝箱  （fixedResource）
 * ④ 已激活 · 未通过的异步据点    （asyncPvp）
 * ⑤ 已激活 · 未通过的巡逻野怪    （patrolChest）
 * ⑥ 初始建筑                     （startCellId，纯保底）
 * ```
 *
 * 为什么不复用 `findCurrentTerritoryLevel`：那个的准入是「**这一关能不能打**」
 * （`isAreaPassed || isUnlockable`，服务端格子状态没拉回来时一律放行），
 * 镜头要的是「**这一格玩家已经激活过**」（`isCellUnlocked || isAreaPassed`）。
 * 判据不同，弱网下两者会给出不同答案 —— 但**排序口径是同一套**
 * （关卡序号 → 带建筑 → cellId 升序），改排序时两处一起改。
 */
export enum TERRITORY_HOME_FOCUS_TIER {
    Stage = 1,
    RandomCell = 2,
    FixedChest = 3,
    AsyncPvp = 4,
    Patrol = 5,
    StartCell = 6,
}

/**
 * 落点判据用的进度子集（结构子集，不绑定 `TerritoryProgress` 类 ——
 * 地图侧拿到的是 `ITerritoryProgressView`，它不是类实例，传不进类签名）。
 *
 * 与 `TerritoryStageBinding.ITerritoryStagePassQuery` 同一处置。
 */
export interface ITerritoryHomeFocusQuery {
    /** 「花银币激活过」= 服务端 `unlockCells` 里这一格。 */
    isCellUnlocked(cellId: number): boolean;
    /** 「这一片已经通过」（同 `configId` 的任一格占领即整片通过）。 */
    isAreaPassed(cellId: number): boolean;
    /** 玩家手动关掉的格子不参与选点。 */
    isDisabled(cellId: number): boolean;
}

export interface ITerritoryHomeFocusInput {
    readonly map: Pick<TerritoryMapConfig, 'sites' | 'startCellId'>;
    /** 进度还没就绪（存档没读到 / 章节未加载）时给 `null` ⇒ 直接回初始建筑。 */
    readonly progress: ITerritoryHomeFocusQuery | null;
    /** 站点 → 关卡；关卡档的「最新未通过一关」靠它排序。 */
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    /**
     * 已激活且现在就能开的随机格（模型发布的 `randomResourceOpenableCells`）。
     *
     * 随机格**不在 `map.sites` 里**（它们在 `randomSites.candidateCells`），
     * 所以不能靠遍历站点拿到，只能吃模型已经算好的这一份。
     */
    readonly randomResourceOpenableCells?: readonly number[];
}

export interface ITerritoryHomeFocus {
    readonly cellId: number;
    readonly tier: TERRITORY_HOME_FOCUS_TIER;
}

/**
 * 站点类型 → 档位；`null` = 这一格不参与选点（`bonus` 之类的纯装饰 / 不在此需求内）。
 *
 * `stage` 与 `boss` 同档：需求里「关卡」既含普通关也含首领关，排序键仍在同一档内
 * 按关卡序号区分，所以不会出现「首领挤掉第 1 关」。
 */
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

/**
 * 老快照 / 沙盒夹具里章节可能整片没带（`sites` / `stageByCell` 是 `undefined`）。
 * 按「一格都没有」处理 ⇒ 退回初始建筑，**不许把整页带崩** —— 与
 * `MainTerritoryMap.emitChestDropFlight` 对老快照的处置同一口径。
 */
const EMPTY_SITES: readonly TerritorySite[] = Object.freeze([]);
const EMPTY_STAGES: ReadonlyMap<number, TerritoryCampaignStage> = new Map();

interface Candidate {
    readonly cellId: number;
    readonly tier: TERRITORY_HOME_FOCUS_TIER;
    /** 关卡序号（仅关卡档有意义；非关卡档恒 0）。 */
    readonly stageOrder: number;
    /** `levelId`（同一 stage 序号下兜底；非关卡档恒 0）。 */
    readonly levelOrder: number;
    /** `1` = 这一格配了 `buildingId`（有建筑）。 */
    readonly hasBuilding: number;
}

/**
 * 选点排序（**与 `findCurrentTerritoryLevel` 同一套口径**）：
 * 档位 → 关卡序号 → levelId → 有建筑优先 → cellId 升序。
 *
 * 「同类有多个选择有建筑id再到cell id小的」：中间那两个键只在关卡档生效，
 * 其余档没有关卡序号可比，直接落到「有建筑 → cellId」。
 */
function isBetter(candidate: Candidate, best: Candidate): boolean {
    if (candidate.tier !== best.tier) return candidate.tier < best.tier;
    if (candidate.stageOrder !== best.stageOrder) return candidate.stageOrder < best.stageOrder;
    if (candidate.levelOrder !== best.levelOrder) return candidate.levelOrder < best.levelOrder;
    if (candidate.hasBuilding !== best.hasBuilding) return candidate.hasBuilding > best.hasBuilding;
    return candidate.cellId < best.cellId;
}

function hasBuildingId(site: TerritorySite): number {
    return typeof site.buildingId === 'string' && site.buildingId.length > 0 ? 1 : 0;
}

/**
 * 单格档位判据（**唯一一处**）：站点在这份进度下属于哪一档；`null` = 不参与。
 *
 * 抽出来是为了让「镜头落点」与「居中格的引导抖动」（`model/TerritoryGuideShake`）
 * 用同一套判据 —— 两边各写一份，迟早出现「镜头停在第 1 关、抖的却是旁边的随机格」。
 */
function siteTierOf(
    progress: ITerritoryHomeFocusQuery,
    site: TerritorySite,
): TERRITORY_HOME_FOCUS_TIER | null {
    const tier = tierOfSiteType(site.type);
    if (tier === null) return null;
    if (progress.isDisabled(site.cellId)) return null;
    // 已激活 = 花银币解锁过（服务端 `unlockCells`）。
    // 不写成 `isCellActivated`（`isCellUnlocked || isAreaPassed`）：那一套的 `||` 在下面
    // 「未通过」这条判据上正好被抵消掉（整片通过了就不要它了），留着只会让读代码的人
    // 以为「区域已通过但本格没单独解锁」还能进候选。
    if (!progress.isCellUnlocked(site.cellId)) return null;
    // 未通过 = 这一片还没打穿；固定宝箱 / 巡逻野怪没有别的「通过」口径，同一条判据通吃。
    if (progress.isAreaPassed(site.cellId)) return null;
    return tier;
}

/** 这一格在随机格候选里（且模型判定"现在就能开"）。 */
function isOpenableRandomCell(input: ITerritoryHomeFocusInput, cellId: number): boolean {
    const cells = input.randomResourceOpenableCells;
    if (!cells) return false;
    for (let i = 0; i < cells.length; i++) {
        if (cells[i] === cellId) return true;
    }
    return false;
}

/**
 * **指定一格**属于哪一档（不进六档比较，只看它自己）。
 *
 * 用途：镜头居中之后要给那一格挂引导抖动，先得知道它是「未通过的关卡 / 未打开的随机格 /
 * 未打开的固定宝箱」还是「不该抖」。
 *
 * 前三档之外的档（异步据点 / 巡逻野怪 / 初始建筑）由调用方自行决定要不要 ——
 * 本函数只回答"这一格是第几档"，不替调用方裁剪。
 */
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
        return siteTierOf(progress, site);
    }
    // 随机格不在 `map.sites` 里（它们在 `randomSites.candidateCells`）⇒ 只能查模型发布的那份集合。
    return isOpenableRandomCell(input, cellId) ? TERRITORY_HOME_FOCUS_TIER.RandomCell : null;
}

/**
 * 进入领地时的镜头目标格。
 *
 * 恒有返回值：任何一档都挑不出目标时落在 `startCellId`（初始建筑，保底作用），
 * 调用方不需要再写 `?? startCellId` 的兜底 —— 但**必须**容得下 `map` 为空的情况，
 * 所以入参只收 `Pick<TerritoryMapConfig, 'sites' | 'startCellId'>`。
 *
 * 纯函数：不读存档、不看钱包、不判「买不买得起」。买不起但已激活的格子仍然是
 * 「玩家接下来要做的事」，镜头就该停在它上面。
 */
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
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const tier = siteTierOf(progress, site);
        if (tier === null) continue;
        const stage = tier === TERRITORY_HOME_FOCUS_TIER.Stage
            ? stageByCell.get(site.cellId) ?? null
            : null;
        const candidate: Candidate = {
            cellId: site.cellId,
            tier,
            // 关卡格绑不到关卡行时排到关卡档末尾（而不是掉到下一档）：
            // 它仍然是「未通过的关卡」，只是顺序无从判断。
            stageOrder: stage ? stage.stage : Number.MAX_SAFE_INTEGER,
            levelOrder: stage ? stage.levelId : Number.MAX_SAFE_INTEGER,
            hasBuilding: hasBuildingId(site),
        };
        if (best === null || isBetter(candidate, best)) best = candidate;
    }

    const randomCells = input.randomResourceOpenableCells;
    if (randomCells) {
        for (let i = 0; i < randomCells.length; i++) {
            const cellId = randomCells[i];
            if (!Number.isInteger(cellId) || cellId < 0) continue;
            // 随机格没有站点 ⇒ 没有 `buildingId` 可比，只按 cellId 升序。
            const candidate: Candidate = {
                cellId,
                tier: TERRITORY_HOME_FOCUS_TIER.RandomCell,
                stageOrder: 0,
                levelOrder: 0,
                hasBuilding: 0,
            };
            if (best === null || isBetter(candidate, best)) best = candidate;
        }
    }

    return best === null ? fallback : { cellId: best.cellId, tier: best.tier };
}
