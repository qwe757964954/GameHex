import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import {
    isTerritoryBattleSite,
    isTerritoryChestSite,
    type TerritoryMapConfig,
    type TerritorySite,
    TERRITORY_SITE_TYPE,
} from './TerritoryMapConfig';
import { territoryNodeMutedCells } from './TerritoryNodeUI';

/**
 * 进入领地时镜头落点的档位（**数值越小越优先**）。
 *
 * 需求 （相机位置）：「进入领地默认展示最新未通过一关的地块，建筑地块 / 地块居中显示」，
 * 关卡未激活时按下面这个顺序往下找，全都没有才回初始建筑：
 *
 * ```
 * ⓪ 已解锁（前置满足）· 待激活的关卡（stage / boss，且是配了 buildingId 的承载格）
 * ① 已激活 · 未通过的关卡        （stage / boss）
 * ② 已激活 · 未打开的随机格      （randomSites 候选，已满足开格条件）
 * ③ 已激活 · 未打开的固定格宝箱  （fixedResource）
 * ④ 已激活 · 未通过的异步据点    （asyncPvp）
 * ⑤ 已激活 · 未通过的巡逻野怪    （patrolChest）
 * ⑥ 初始建筑                     （startCellId，纯保底）
 * ```
 *
 * 「待激活宝箱」（前置满足、还没花银币的宝箱格）**不进这张表** —— 它是第 154 批
 * 单独加的提示目标，判据与形态在 {@link isTerritoryActivatableChest}；混进来会改掉
 * 上面这张用户逐条定过的优先级（「待激活的关卡 → 未通过的关卡 → 随机格 → 固定宝箱 …」），
 * 连"进领地停在哪一格"都会跟着变。
 *
 * ⓪ 是第 117 批加的（用户原话：「引导点击动画的优先级里，加入 已解锁 待激活的关卡地块
 * （优先级最高），就只有带建筑id的那个地块播放抖动动画即可」）：
 * `前置满足 + 还没花银币` 的关卡格在界面上就是「地块上摆着银币 icon + 数字」那一族，
 * 它才是玩家此刻**真正能点的那一下** —— 排在「已激活未通过」前面，
 * 因为没付钱那一关根本进不去（点了只会弹价格确认）。
 *
 * 为什么必须绑 `buildingId`：一关（同 `configId`）横跨 2~11 格，但 UI 只长在承载格上
 * （`territoryNodeMutedCells` + `stationRenderOf` 的 muted 早退）—— 兄弟格是纯空地，
 * 镜头指过去、抖动挂上去，玩家看到的是"什么都没有在抖"。
 *
 * 为什么不复用 `findCurrentTerritoryLevel`：那个的准入是「**这一关能不能打**」
 * （`isAreaPassed || isUnlockable`，服务端格子状态没拉回来时一律放行），
 * 镜头要的是「**这一格玩家已经激活过**」（`isCellUnlocked || isAreaPassed`）。
 * 判据不同，弱网下两者会给出不同答案 —— 但**排序口径是同一套**
 * （关卡序号 → 带建筑 → cellId 升序），改排序时两处一起改。
 */
export enum TERRITORY_HOME_FOCUS_TIER {
    /** 前置已满足、还没花银币的关卡承载格（界面上摆着银币价）。 */
    ActivatableStage = 0,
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
    /**
     * 「这一格被前置卡住」—— **显示侧的唯一口径**（`TerritoryProgress.isPrerequisitePending`：
     * 前置关卡没打通 ∪ 前置宝箱解锁了没点开）。
     *
     * 只有它能把「待激活」与「还锁着」分开：卡住的那一格画的是锁标、**不摆银币价**，
     * 指过去等于让玩家去点一块点了只会弹「先打通 XX」的地。
     */
    isPrerequisitePending(cellId: number): boolean;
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
 * 「这一片战斗区域已经在进行中」的 configId 集合（同 `configId` 里**有任何一格**花过银币）。
 *
 * 用途只有一个：挡住 ⓪ 档指着一片**已经买过一格**的关口再喊你付一次钱。
 * 一关（同 `configId`）横跨 2~11 格且各格单独计价，但打到的是同一场仗 ——
 * 玩家买其中任意一格就够了，再指第二格是纯歧义（付了也不会多出什么）。
 * 正常情况下玩家只会点承载格（兄弟格 muted、连价都不显示），所以这条主要是兜住
 * 老存档 / 点过空地之后再进领地的那一帧：那时承载格还没买，不能让引导把它当成"下一步"。
 */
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

/**
 * 单格档位判据（**唯一一处**）：站点在这份进度下属于哪一档；`null` = 不参与。
 *
 * 抽出来是为了让「镜头落点」与「居中格的引导抖动」（`model/TerritoryGuideShake`）
 * 用同一套判据 —— 两边各写一份，迟早出现「镜头停在第 1 关、抖的却是旁边的随机格」。
 *
 * @param activatedAreas 已经买过一格的区域（{@link activatedAreaConfigIds}）；只有 ⓪ 档用得到。
 */
function siteTierOf(
    progress: ITerritoryHomeFocusQuery,
    site: TerritorySite,
    activatedAreas: ReadonlySet<string>,
): TERRITORY_HOME_FOCUS_TIER | null {
    const tier = tierOfSiteType(site.type);
    if (tier === null) return null;
    if (progress.isDisabled(site.cellId)) return null;
    // 未通过 = 这一片还没打穿；固定宝箱 / 巡逻野怪没有别的「通过」口径，同一条判据通吃。
    // 先判它：整片通过之后，就算这一格没单独解锁过也没什么可做的了（也不用再摆价格）。
    if (progress.isAreaPassed(site.cellId)) return null;
    if (!progress.isCellUnlocked(site.cellId)) {
        // 走到这里 = 「界面上摆着银币价」的那一族。只有关卡承载格进 ⓪ 档：
        // · 非关卡格（随机格 / 宝箱 / 据点）各自还有专属档位与专属形态，不抢这个位置
        //   （宝箱那一族「待激活」的提示走 {@link isTerritoryActivatableChest}，不进这张表）；
        // · 没配 `buildingId` 的兄弟格是纯空地（`territoryNodeMutedCells`），指过去什么都没有。
        if (tier !== TERRITORY_HOME_FOCUS_TIER.Stage) return null;
        if (hasBuildingId(site) !== 1) return null;
        // 被前置卡住的那一格画的是锁、不是价 ⇒ 不算「已解锁待激活」。
        if (progress.isPrerequisitePending(site.cellId)) return null;
        // 同一关已经买过别的格 ⇒ 这一场仗已经在手上了，别指着第二格再收一次钱。
        const configId = site.configId;
        if (typeof configId === 'string' && activatedAreas.has(configId)) return null;
        return TERRITORY_HOME_FOCUS_TIER.ActivatableStage;
    }
    return tier;
}

/**
 * 「待激活宝箱」：前置满足、界面上摆着「宝箱图 + 银币价」、**还没花银币**（第 154 批）。
 *
 * 用户原话：「前置宝箱可激活时 UI 也跳动提示（伴随镜头移动）」。
 *
 * 这一格在界面上的样子与「待激活的关卡承载格」是同一族（金底 + 银币 icon + 数字，
 * 固定宝箱还多一颗宝箱图压在上面），但它**不进七档**：那张优先级的每一档都是用户逐条定的，
 * 插一档进去会连「进领地停在哪一格」「打赢之后镜头去哪」一起改（见 `TERRITORY_HOME_FOCUS_TIER`
 * 上面那段）。所以它只回答「这一格现在是不是该跳一下」，镜头由页面在
 * **状态刚变**的那一拍带过去（`MainTerritoryMap.syncActivatableChests`）。
 *
 * 判据与 `siteTierOf` 的未解锁分支逐条同源（宝箱 + 非静默格 + 未解锁未领取 + 非前置卡住），
 * 唯一多出来的一条是「非静默格」——兄弟格（同 `site.id` 的非锚点巡逻格）界面上没有宝箱图，
 * 对它跳等于对空气跳。
 */
export function isTerritoryActivatableChest(
    progress: ITerritoryHomeFocusQuery | null | undefined,
    site: TerritorySite,
    mutedCells: ReadonlySet<number>,
): boolean {
    if (!progress) return false;
    if (!isTerritoryChestSite(site)) return false;
    const cellId = site.cellId;
    // `?.`：裸对象夹具 / 沙盒里 `TerritoryNodeUI` 可能整个没桩（退成 `{}`）⇒ 按"没有静默格"处理，
    // 不许把整页渲染带崩（与本文件其它入口对老快照的处置同一口径）。
    if (mutedCells?.has(cellId)) return false;
    if (progress.isDisabled(cellId)) return false;
    // 已通过（宝箱 = 已领取）之后没什么可做的了；已解锁的走「未打开的宝箱」那几条原有通道。
    if (progress.isAreaPassed(cellId)) return false;
    if (progress.isCellUnlocked(cellId)) return false;
    return !progress.isPrerequisitePending(cellId);
}

/** 按 `cellId` 问「这一格是不是待激活宝箱」（镜头刚停过去时用一次，O(站点数)）。 */
export function isTerritoryActivatableChestCell(input: ITerritoryHomeFocusInput, cellId: number): boolean {
    if (!Number.isInteger(cellId) || cellId < 0) return false;
    const progress = input.progress;
    if (!progress) return false;
    const sites = input.map.sites ?? EMPTY_SITES;
    // 静默集合建一次就够（下面只查一格）；`sites` 为空时上面那条早退已经兜住。
    for (let i = 0; i < sites.length; i++) {
        if (sites[i].cellId !== cellId) continue;
        return isTerritoryActivatableChest(progress, sites[i], territoryNodeMutedCells(sites));
    }
    return false;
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
 * **指定一格**属于哪一档（不进七档比较，只看它自己）。
 *
 * 用途：镜头居中之后要给那一格挂引导抖动，先得知道它是「待激活的关卡 / 未通过的关卡 /
 * 未打开的随机格 / 未打开的固定宝箱」还是「不该抖」。
 *
 * 前四档之外的档（异步据点 / 巡逻野怪 / 初始建筑）由调用方自行决定要不要 ——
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
        // 落在站点上才建这份索引（随机格那条路用不上它）：每次 `scrollToCell` 一次 O(站点数)，
        // 换来的是"买过一格就不再指第二格"这条判据不必散落到调用方。
        return siteTierOf(progress, site, activatedAreaConfigIds(progress, sites));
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
 * 纯函数：不读存档、不看钱包、不判「买不买得起」。买不起但已激活 / 已解锁待激活的格子
 * 仍然是「玩家接下来要做的事」，镜头就该停在它上面（价格数字自己会染红）。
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
    // ⓪ 档要判「这片区域是不是已经买过一格」⇒ 进循环前建一次索引（O(站点数)，不是 O(格²)）。
    const activatedAreas = activatedAreaConfigIds(progress, sites);
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const tier = siteTierOf(progress, site, activatedAreas);
        if (tier === null) continue;
        const stage = tier === TERRITORY_HOME_FOCUS_TIER.Stage
            || tier === TERRITORY_HOME_FOCUS_TIER.ActivatableStage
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
