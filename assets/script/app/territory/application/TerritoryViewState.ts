import type { TerritoryProgress } from '../model/TerritoryProgress';
import {
    buildTerritoryMonsterPatrols,
    territoryPatrolPassedCells,
    type ITerritoryMonsterPatrol,
} from '../model/TerritoryMonsterPatrol';
import { buildTerritoryBossGuards, type ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import {
    buildTerritoryChestRescueHeroes,
    type ITerritoryChestRescueHero,
} from '../model/TerritoryChestRescueHero';
import {
    buildTerritoryChestRescueBubbles,
    type ITerritoryChestRescueBubble,
} from '../model/TerritoryChestRescueBubble';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import { isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_SITE_TYPE, type TerritorySite } from '../model/TerritoryMapConfig';
import { territoryUnlockShortfall } from '../model/TerritoryCostShortfall';
import { territoryMonsterBoxLvByCell } from '../model/TerritoryMonsterBox';
import {
    buildTerritoryConditionBubbles,
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    territoryBubbleAlternationOf,
    type ITerritoryBubbleAlternation,
    type ITerritoryConditionBubble,
} from '../model/TerritoryConditionBubble';
import type { ITerritoryChestRescueRule } from '../model/TerritoryChestRescueConfig';
import { buildTerritoryBonusCards, type ITerritoryBonusCard } from '../model/TerritoryBonusCard';
import { buildTerritoryOpenedProgress, type ITerritoryOpenedProgress } from '../model/TerritoryOpenedProgress';
import { territoryMainRoadCells } from '../model/TerritoryMainRoad';
import type { ITerritoryViewState } from './TerritoryModel';

/** 空关卡绑定表：`ITerritoryViewState.stageByCell` 缺省（沙箱 / 老夹具）时用，别每帧新建。 */
const EMPTY_STAGE_BY_CELL: ReadonlyMap<number, TerritoryCampaignStage> = new Map();

export type ITerritoryProgressView = Pick<TerritoryProgress,
    'isCellUnlocked' | 'isOwned' | 'isAreaPassed' | 'isDisabled' | 'explorationAt' | 'checkUnlock'
    // 引导焦点要判「这一格点不点得动」= 真前置满足（`guideMapFocusCells` 的关卡分支），
    // 与 `checkUnlock` 的拦截同源；只给 `isCellUnlocked` 会把「银币价已显示、还没付钱」的格漏掉。
    | 'prerequisiteBlockers'
    // 「有没有锁标」的唯一口径（前置关卡没打通 ∪ 前置宝箱解锁了没点开），关卡焦点只认没锁的格。
    | 'isPrerequisitePending'>;
export enum TERRITORY_STATION_STATE {
    Owned = 'owned',
    Exploring = 'exploring',
    Available = 'available',
    Locked = 'locked',
}

export interface ITerritoryStationState {
    readonly unlocked: boolean;
    readonly owned: boolean;
    readonly opened: boolean;
    readonly battle: boolean;
    readonly areaPassed: boolean;
    readonly openable: boolean;
    readonly pending: boolean;
    readonly phase: TERRITORY_STATION_STATE;
    readonly silverRed: boolean;
    readonly staminaShort: boolean;
    /**
     * 这一格的怪物宝箱等级；`0` = 这一格没有怪物宝箱（或还没拉到章节快照）。
     *
     * 真源是服务端 `monsterBoxInfos`（`ITerritoryViewState.monsterBoxes`），
     * 升级成功后由 Model 用回包的新等级覆盖 —— 视图只展示，不参与判定。
     */
    readonly monsterBoxLv: number;
}

/**
 * 「宝箱还没翻出来、点一下就翻」：宝箱格（`fixedResource` / `patrolChest`）且仍在 `siteOpenableCells` 里。
 *
 * 宝箱是**两步**（`TerritoryModel.selectSite` → `handleUnlockThenPass`）：
 * 第一下 `unlockCell`（翻出宝箱）→ 第二下 `passCell`（点开宝箱领奖）。
 * 这里是**第一步**的口径，`Map/Tile_*` 翻地步用它。
 */
function territoryUnlockableChestCells(state: Pick<ITerritoryRenderState, 'map' | 'siteOpenableCells'>): readonly number[] {
    const sites = state.map?.sites;
    if (!sites || sites.length === 0) return [];
    const openableSet = new Set(state.siteOpenableCells);
    const result: number[] = [];
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (isTerritoryChestSite(site) && openableSet.has(site.cellId)) {
            result.push(site.cellId);
        }
    }
    return result;
}

/**
 * 救援主角那一格（`monsterBoxRescue` 配了的那格，第 1 章是 267）。
 *
 * `6-1 前往救援` 的焦点：只指这一格，且**还没拿下**时才算候选 —— 拿下之后这一步早该过了，
 * 再指过去会把光圈留在已经开过的箱子上。能不能点（银币够不够 / 前置满足没）由业务判，
 * 视图只负责把光圈画对地方。
 */
function territoryRescueChestCells(state: Pick<ITerritoryRenderState, 'chestRescueRules' | 'progress'>): readonly number[] {
    const rules = state.chestRescueRules;
    const progress = state.progress;
    if (!rules || !progress) return [];
    const cells: number[] = [];
    for (const cellId of rules.keys()) {
        if (!progress.isOwned(cellId)) cells.push(cellId);
    }
    return cells.sort((a, b) => a - b);
}

/**
 * 救援格的焦点是否因前置关卡未通关而改指前置关卡格（`Map/Chest_Rescue` 的候选回退）。
 *
 * 🔴 与 {@link guideMapFocusCells} 的救援分支**同一个判据**：候选从救援宝箱退回关卡格时，
 * 气泡文案也得跟着说「点击关卡」（否则手指已经按在 1-1 上，气泡还写「点击打开宝箱」）。
 */
export function isGuideRescueLevelFallback(focusNode: string, state: Pick<ITerritoryRenderState,
    'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>): boolean {
    if (focusNode !== 'Map/Chest_Rescue') return false;
    const cells = territoryRescueChestCells(state);
    if (cells.length === 0) return false;
    const blocked = cells.filter((cellId) => (state.progress?.prerequisiteBlockers?.(cellId)?.length ?? 0) > 0);
    return blocked.length === cells.length;
}

/**
 * 救援格的前置关卡还没通关时，手指该指哪 —— 前置格（`unlock.requiredCells`）所属关卡的那一格。
 *
 * 前置格本身是关卡（`stageByCell` 有记录）⇒ 复用 `Map/Level_<levelId>` 的候选口径
 * （同关多格时优先带建筑的主格，与引导 4-1 / 4-2 同一套；1-1 的三格 327/328/347 里落 328）。
 * 前置不是关卡（表里改成别的类型）或关卡解析不出来 ⇒ 返回 `[]`：宁可不指，也不指一颗点不动的格。
 */
function rescuePrerequisiteLevelCells(
    cellId: number,
    state: Pick<ITerritoryRenderState,
        'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>,
): readonly number[] {
    const blockers = state.progress?.prerequisiteBlockers?.(cellId) ?? [];
    for (const cell of blockers) {
        const stage = state.stageByCell.get(cell);
        if (stage) return guideMapFocusCells(`Map/Level_${stage.levelId}`, state);
    }
    return [];
}

/**
 * 已翻出但尚未领取的固定宝箱（fixedResource 且已解锁未通关）。
 * 此时地块已脱离 siteOpenableCells，需单独由 Chest_N 引导捕获。
 */
function territoryChestPendingCells(state: Pick<ITerritoryRenderState, 'map' | 'progress'>): readonly number[] {
    const progress = state.progress;
    const sites = state.map?.sites;
    if (!progress || !sites || sites.length === 0) return [];
    const result: number[] = [];
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.type === TERRITORY_SITE_TYPE.FixedResource
            && progress.isCellUnlocked(site.cellId)
            && !progress.isOwned(site.cellId)) {
            result.push(site.cellId);
        }
    }
    return result;
}

/**
 * 引导「翻地 / 点宝箱」的**同源判据**：这一格点下去会不会推进 `tileFlipped`。
 *
 * `TerritoryController.onIntent('siteTap')`（上报）与 {@link guideMapFocusCells}（手指指哪）
 * 都必须走这一个函数 —— 两边各写一份，迟早出现「手指指向点不动的箱子」或反过来。
 *
 * 野怪宝箱只有**第一下**（翻地解锁）算：已解锁之后再点是开战，不该上报 `tileFlipped`。
 */
export function isTerritoryChestActionable(
    state: Pick<ITerritoryRenderState, 'map' | 'progress' | 'siteOpenableCells'>,
    cellId: number,
): boolean {
    const sites = state.map?.sites;
    if (!sites) return false;
    let site: TerritorySite | null = null;
    for (let i = 0; i < sites.length; i++) {
        if (sites[i].cellId === cellId) {
            site = sites[i];
            break;
        }
    }
    if (!site || !isTerritoryChestSite(site)) return false;
    if (state.siteOpenableCells.includes(cellId)) return true;
    if (site.type === TERRITORY_SITE_TYPE.PatrolChest) return false;
    const progress = state.progress;
    return !!progress && progress.isCellUnlocked(cellId) && !progress.isOwned(cellId);
}

/**
 * 可翻开地块候选池：包含可开启随机地块及待解锁固定资源宝箱。
 * 已翻出未领取的宝箱归属于 Chest_N，不纳入翻地候选池。
 */
function territoryFlipPool(state: Pick<ITerritoryRenderState, 'map' | 'siteOpenableCells' | 'randomResourceOpenableCells'>): readonly number[] {
    const fixed = territoryUnlockableChestCells(state);
    return fixed.length ? [...state.randomResourceOpenableCells, ...fixed] : state.randomResourceOpenableCells;
}

/** 引导只消费模型发布的可操作集合，不把「未拥有」误当作「可以翻开」。 */
export function guideMapFocusCells(focusNode: string, state: Pick<ITerritoryRenderState,
    'map' | 'randomResourceOpenableCells' | 'siteOpenableCells' | 'stageByCell' | 'progress' | 'chestRescueRules'>): readonly number[] {
    // `Map/Chest_N`：网箱已翻出来、等玩家点开（`2-2 打开宝箱`），只要箱子，别把随机格混进来。
    if (/^Map\/Chest_\d+$/.test(focusNode)) return territoryChestPendingCells(state);
    const tile = /^Map\/Tile_([123])$/.exec(focusNode);
    if (tile) {
        // Map/Tile_N 中的 N 代表第 N 块待翻开地块，通过将对应地块排在首位确保引导定位唯一稳定。
        const pool = territoryFlipPool(state);
        if (!pool.length) return [];
        const index = Math.min(Number(tile[1]) - 1, pool.length - 1);
        return [...pool.slice(index), ...pool.slice(0, index)];
    }
    // `Map/Chest_Rescue`（2026-12-14）：救援主角那一格，线索只认 `monsterBoxRescue`。
    if (focusNode === 'Map/Chest_Rescue') {
        const cells = territoryRescueChestCells(state);
        // 🔴 2026-12-14 第 223 批：救援格的**前置关卡还没通关**（如 1-1）⇒ 这颗格子现在点不动
        // （`unlock.requiredCells` 未满足、点它会弹前置提示），手指改指它的前置关卡格 ——
        // 玩家点那颗去打、失败了继续打，直到前置关卡胜利通过，`prerequisiteBlockers` 清空 ⇒
        // 手指自动回到救援格（用户：「没胜利通过点击后可以继续去打 1-1，直到 1-1 胜利通过
        // 才重新触发巡逻宝箱 1001 的强制引导」）。判据走 `prerequisiteBlockers`，不硬编码格子。
        if (isGuideRescueLevelFallback(focusNode, state)) {
            return rescuePrerequisiteLevelCells(cells[0], state);
        }
        return cells;
    }
    // `Map/TileNew_1`（解锁新地块）只有一个目标，保持原来的「随机格优先」口径。
    if (focusNode === 'Map/TileNew_1') return territoryFlipPool(state);
    const level = /^Map\/Level_(\d+)$/.exec(focusNode);
    if (!level || !state.progress) return [];
    const levelId = Number(level[1]);
    const progress = state.progress;
    /**
     * 关卡聚焦点筛选：优先定位带有实心建筑的主地块，兄弟格作为视口外兜底。
     * 仅当格子未被前置条件锁定时（!isPrerequisitePending）才可作为可点击引导目标。
     */
    const building: number[] = [];
    const shared: number[] = [];
    let buildingLocked = false;
    for (const site of state.map?.sites ?? []) {
        const stage = state.stageByCell.get(site.cellId);
        if (!stage || stage.levelId !== levelId) continue;
        if (!isTerritoryBattleSite(site)) continue;
        if (progress.isDisabled(site.cellId)) continue;
        // 「可花银币解锁（前置满足）」= 已解锁，或者没有锁标（!isPrerequisitePending）。
        const unlocked = progress.isCellUnlocked(site.cellId);
        const locked = !unlocked && (progress.isPrerequisitePending?.(site.cellId) ?? false);
        if (locked) {
            if (site.buildingId) buildingLocked = true;
            continue;
        }
        (site.buildingId ? building : shared).push(site.cellId);
    }
    // 若主建筑格仍处于锁定状态，则整步暂不展示引导，避免将光标引向不带建筑标志的兄弟格。
    if (buildingLocked && !building.length) return [];
    return building.length ? [...building, ...shared] : shared;
}

type TerritoryStationSource = Pick<ITerritoryRenderState,
    'map' | 'progress' | 'wallet' | 'siteOpenableCells' | 'pendingFixedResourceCells' | 'monsterBoxes'>;

/** 站点业务事实按发布帧统一计算；渲染只选图、颜色和排版。 */
export function buildTerritoryStationStates(state: TerritoryStationSource): ReadonlyMap<number, ITerritoryStationState> {
    const states = new Map<number, ITerritoryStationState>();
    const progress = state.progress;
    if (!state.map || !progress) return states;
    const openableCells = new Set(state.siteOpenableCells);
    const pendingCells = new Set(state.pendingFixedResourceCells);
    // 逐格查询用表，不在循环里 `find` 数组（站点上百，别做 O(n × m)）。
    const boxLvByCell = territoryMonsterBoxLvByCell(state.monsterBoxes);
    for (const site of state.map.sites) {
        const unlocked = progress.isCellUnlocked(site.cellId);
        const owned = progress.isOwned(site.cellId);
        const openable = openableCells.has(site.cellId);
        const short = territoryUnlockShortfall(state.wallet, site.unlock);
        // 地图忽略战力门槛，详情中的开战按钮仍按真实战力判断。
        const phase = owned ? TERRITORY_STATION_STATE.Owned
            : progress.explorationAt(site.cellId) ? TERRITORY_STATION_STATE.Exploring
                : progress.checkUnlock(site.cellId, Number.MAX_SAFE_INTEGER).ok
                    ? TERRITORY_STATION_STATE.Available : TERRITORY_STATION_STATE.Locked;
        states.set(site.cellId, Object.freeze({
            unlocked, owned, opened: unlocked || owned,
            battle: isTerritoryBattleSite(site), areaPassed: progress.isAreaPassed(site.cellId),
            openable, pending: pendingCells.has(site.cellId), phase,
            silverRed: short.silver || (!openable && !short.stamina), staminaShort: short.stamina,
            monsterBoxLv: boxLvByCell.get(site.cellId) ?? 0,
        }));
    }
    return states;
}

export interface ITerritoryRenderState extends Omit<ITerritoryViewState, 'progress'> {
    readonly isInitialCellSync?: boolean;
    readonly monsterPatrols: readonly ITerritoryMonsterPatrol[];
    /**
     * BOSS 关承载格上「未通过前」要站的 BOSS 形象（每章 0~2 只）。
     *
     * 与 `stationStates` 同一拍：视图拿它 ① 在格心播 spine 待机 ② 把这一格原本的建筑摘掉
     * （`stationRenderOf` 的 `icon` 判据）。通过（片区口径）后这份集合自然变空 ⇒ 建筑长回来。
     * 见 `model/TerritoryBossGuard`。
     */
    readonly bossGuards: readonly ITerritoryBossGuard[];
    /**
     * 救援格上「通过后」常驻的主角形象（第 1 章只有 `cellId 267` 那一格）。
     *
     * 与 `stationStates` 同一拍快照：视图拿它在宝箱旁站一只 spine、播待机，**层级压在宝箱之上**。
     * 通过（片区口径）后这份集合才有内容 —— 箱盖还盖着时主角不出来。
     * 见 `model/TerritoryChestRescueHero`。
     */
    readonly rescueHeroes: readonly ITerritoryChestRescueHero[];
    /**
     * 救援格上「通过前」常驻的「救救我！」气泡（第 1 章只有 `cellId 267` 那一格）。
     *
     * 与 `rescueHeroes` **互为补集**：还没通过 ⇒ 箱子喊救命；通过了 ⇒ 气泡收、主角站出来。
     * 文案取 `monsterBoxRescue.bubbleText`（表是唯一真源）。
     * 见 `model/TerritoryChestRescueBubble`。
     */
    readonly rescueBubbles: readonly ITerritoryChestRescueBubble[];
    /**
     * 巡逻区「已挑战成功」的格子（含 footprint）。与 `monsterPatrols` 同一拍快照：
     * 视图拿它同时判「地皮绿 / 红框摘掉」和「野怪取消暗色红描边」，
     * 保证三者在同一帧一起恢复，不会出现「地块绿了、怪还灰着」。
     */
    readonly patrolPassedCells: ReadonlySet<number>;
    /**
     * 锁住地块头顶那颗「解锁条件」水滴气泡（`3/7` 那种长相，2026-12-11 第 186 批）。
     *
     * 真源仍是地图配置 `site.unlock.requiredOpenedCellCount` 与服务端确认过的翻开格数；
     * 只是「九宫格进度条」换成了「地块 icon + 数字 + 绿色水线」（用户口径「不要现在的进度条了」），
     * 条件达成时只画一个居中的对号。见 `model/TerritoryConditionBubble`。
     */
    readonly conditionBubbles: readonly ITerritoryConditionBubble[];
    /**
     * 「救救我」与条件气泡的交替节奏（巡逻宝箱 1-1 两颗都有 ⇒ 3 秒 / 12 秒轮播）。
     *
     * 秒数取 `monsterBoxRescue` 表的新列，缺表 / 缺列退回 3 / 12；其余格的条件气泡**常驻**。
     */
    readonly bubbleAlternation: ITerritoryBubbleAlternation;
    /**
     * 预告格上要站的**卡牌形象**（第 1 章：332 = 分裂菇 68014、249 = 水手菇 68011）。
     *
     * 数据来自预告表的 `previewCardId`（见 `model/TerritoryBonusCard`），激活后照旧站 ——
     * 这一格本身就是「给某张卡的碎片」，卡牌站在上面就是它的身份牌。
     */
    readonly bonusCards: readonly ITerritoryBonusCard[];
    /**
     * 本章累计开地进度（已开格 / 本章可开格）：主界面顶栏的经验条画它。
     *
     * 与 `stationStates` 同一份进度快照 —— 翻开一格这一拍就跟着涨，不等下一次整页刷新。
     */
    readonly openedProgress: ITerritoryOpenedProgress;
    readonly progress: ITerritoryProgressView | null;
    readonly stationStates: ReadonlyMap<number, ITerritoryStationState>;
}

/**
 * 两颗气泡的交替节奏：取**第一条带气泡文案**的救援规则（只有那种格才两颗都有）。
 *
 * 放在模块内部而不是 model：它只是「从表里挑一行」的胶水，真正的判据
 * （默认值、夹值、相位）都在 `model/TerritoryConditionBubble`。
 */
function bubbleAlternationOfRules(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
): ITerritoryBubbleAlternation {
    if (!rules || rules.size === 0) return TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
    for (const rule of rules.values()) {
        if (!rule.bubbleText) continue;
        return territoryBubbleAlternationOf(rule.bubbleSeconds, rule.conditionSeconds);
    }
    return TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
}

/** Capture progress so an already published frame cannot change under a delayed renderer. */
export function buildTerritoryViewState(state: ITerritoryViewState, isInitialCellSync = false): ITerritoryRenderState {
    const source = state.progress;
    let progress: ITerritoryProgressView | null = null;
    if (source && state.map) {
        const snapshot = source.snapshot();
        progress = Object.freeze({
            isCellUnlocked: (id: number) => snapshot.isCellUnlocked(id),
            isOwned: (id: number) => snapshot.isOwned(id),
            isAreaPassed: (id: number) => snapshot.isAreaPassed(id),
            isDisabled: (id: number) => snapshot.isDisabled(id),
            explorationAt: (id: number) => snapshot.explorationAt(id),
            checkUnlock: (id: number, power: number) => snapshot.checkUnlock(id, power),
            prerequisiteBlockers: (id: number) => snapshot.prerequisiteBlockers(id),
            isPrerequisitePending: (id: number) => snapshot.isPrerequisitePending(id),
        });
    }
    return Object.freeze({
        ...state,
        isInitialCellSync,
        // 钱包同 `progress` 一样要**拍快照**：延迟一帧的渲染若读到已经扣过费的实时钱包，
        // 银币数字会在同一帧里从红变白（玩家看到"闪一下"），红/白也就不再对应付款前的事实。
        wallet: Object.freeze({ silver: state.wallet.silver, stamina: state.wallet.stamina }),
        progress,
        monsterPatrols: state.map && progress ? buildTerritoryMonsterPatrols(state.map, progress) : [],
        // BOSS 守护形象与 `stationStates` 同一份 `progress` 快照：通关那一拍两处一起翻，
        // 不会出现「编号气泡已蓝、BOSS 还站着」或反过来的中间帧。
        // `stageByCell` 在老夹具里可能不传 ⇒ 空表兜底（没有绑定就没有 BOSS 形象），
        // 用模块级常量，别每帧 `new Map()`。
        bossGuards: state.map && progress
            ? buildTerritoryBossGuards(
                state.map.sites,
                state.stageByCell ?? EMPTY_STAGE_BY_CELL,
                progress,
                // 未解锁的格也站 BOSS（2026-12-08），但要跟着「披露」这道闸：还没散云的格不站，
                // 与 `syncStations` 的 `revealed.has` 同源。
                state.revealedCells,
            ) : [],
        // 救援主角与 `stationStates` 同一份进度快照：通关那一拍「箱盖翻开 + 主角现身」不会拆到两帧。
        rescueHeroes: progress
            ? buildTerritoryChestRescueHeroes(state.chestRescueRules, progress) : [],
        // 与主角同一份进度快照、同一条判据：通过那一拍「气泡收 + 人出现」不会拆到两帧。
        // 另加一道揭示闸（`revealedCells`）：还压在云底下的格不喊「救救我」——
        // 否则前置关卡（如 1-1）都没通，那句气泡就飘在云上（用户 12-08）。
        // 第四参是**预告披露**（`previewCells`）：披露期（还没花银币）就喊 ——
        // 2026-12-14 第 207 批用户口径「提前披露出宝箱 icon 和救救我的对话气泡」。
        rescueBubbles: progress
            ? buildTerritoryChestRescueBubbles(
                state.chestRescueRules, progress, state.revealedCells, state.previewCells,
            ) : [],
        patrolPassedCells: state.map && progress
            ? territoryPatrolPassedCells(state.map.sites, progress) : new Set<number>(),
        // 主线连接路（初始点 + 已通过主线关卡 10001 起 + 连接路）：与 `stationStates`
        // 同一份进度快照，通关那一拍橙色路网跟着延长；巡逻宝箱 / PVP 据点 / 未通过红格不入网。
        mainRoadCells: state.map && progress
            ? territoryMainRoadCells(
                state.map,
                state.stageByCell ?? EMPTY_STAGE_BY_CELL,
                progress,
                new Set(state.lockBlockedCells ?? []),
            )
            : new Set<number>(),
        // 与 `stationStates` 同一份进度快照：翻开数变了这一拍就重算，别等下一次整页刷新。
        // 揭示闸读 `revealedCells`：还压在云底下的格不提前透进度（与「救救我」同一道闸）。
        conditionBubbles: buildTerritoryConditionBubbles(
            state.map, source, source?.confirmedOpenedCellCount ?? 0, state.revealedCells,
        ),
        // 两颗气泡的交替节奏只跟救援表走（只有那一格两颗都有）；表缺 / 缺列 ⇒ 3 / 12。
        bubbleAlternation: bubbleAlternationOfRules(state.chestRescueRules),
        // 与 `stationStates` 同一拍；这道闸读的是 **`previewCells`**（= 预告规则在**本章**算出来的披露结果），
        // 不是 `revealedCells`：格子号在各章之间是复用的（第 4 / 6 章也有 332、第 7 章也有 249），
        // 拿 `revealedCells` 一判，玩家在那几章把同名格开出来，水手菇/分裂菇就会凭空站到别的据点上。
        // 规则的关卡前置本来就在第 1 章，别的章算不出这几格 ⇒ 用 `previewCells` 天然按章收口；
        // 「云外面的格不站人」这条也还成立（`previewCells ⊆ revealedCells`）。
        bonusCards: buildTerritoryBonusCards(state.previewRules, state.previewCells),
        openedProgress: buildTerritoryOpenedProgress(state.map, progress),
        stationStates: buildTerritoryStationStates({ ...state, progress }),
    });
}
