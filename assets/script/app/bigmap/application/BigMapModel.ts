/**
 *大世界 Model —— 把「配置 + 世界 + 存档 + 冒险进度」粘起来，只吐视图数据与动作结果。
 *
 *分层口径（见 `AGENTS.md`）：
 *- `model/` 里全是纯规则，不知道 lodash/引擎/UI 存在；
 *- 这里负责时序（tick）、会话内状态快照（经 `IBigMapStorage` 内存端口）、把规则结果翻译成界面能直接画的结构；
 *- Controller 处理意图与外部事件；View 只接收 Controller 投影的展示快照。
 */
import { ResourceScope } from '../../../core/asset/ResourceScope';
import { ZC_BATTLE_TYPE_SLG_CAMP, ZC_BATTLE_TYPE_SLG_MONSTER, type IZCSlgBattleType } from '../../battle/BattleStartModel';
import {
    bigMapBuildingCountWithQueue,
    bigMapCanAfford,
    bigMapCanMove,
    bigMapCanPlace,
    bigMapCanUpgrade,
    bigMapCancelQueue,
    bigMapHarvest,
    bigMapHarvestAll,
    bigMapMainBuilding,
    bigMapMainLevel,
    bigMapMissingResList,
    bigMapMove,
    bigMapPendingHarvest,
    bigMapPlotFootprints,
    bigMapProducePerHour,
    bigMapQueueUnlockCheck,
    bigMapResCap,
    bigMapStartBuild,
    bigMapStartUpgrade,
    bigMapTick,
    bigMapUnlockQueue,
    bigMapUnlockedPlotHexIds,
    type IBigMapPlotFootprint,
} from '../model/BigMapBase';
import {
    BIGMAP_BATTLE_TEXT,
    bigMapAttackCity,
    bigMapAttackMonster,
    bigMapAttackPower,
    bigMapCityAttackPreview,
    bigMapCityHpRatio,
    bigMapMonsterHpRatio,
    bigMapUnlockContextOf,
    type IBigMapBattleProgress,
} from '../model/BigMapBattle';
import { BIGMAP_CAMP_QUERY_TEXT, type IBigMapCampInfo } from '../model/BigMapCampInfo';
import { BigMapCampMoveStatus, type IBigMapCampMoveResult } from '../model/BigMapCampMove';
import { BigMapCampRoleStatus, type IBigMapCampRoleInfo, type IBigMapRoleEvent } from '../model/BigMapCampRoleInfo';
import {
    bigMapCityAttackGate,
    bigMapCityTimeline,
    type BigMapCityPhase,
    type IBigMapCityTimeline,
} from '../model/BigMapCitySchedule';
import { buildBigMapWorldFromLayout, type IBigMapLayout } from '../model/BigMapLayout';
import {
    buildBigMapCityRankBoard,
    buildSoloRankBoard,
    type IBigMapCityRankBoard,
    type IBigMapCityRankEntry,
    type IBigMapRankProvider,
} from '../model/BigMapRank';
import { parseBigMapSave, serializeBigMapSave, type IBigMapSaveData } from '../model/BigMapSaveData';
import { projectBigMapServerBase } from '../model/BigMapServerState';
import {
    bigMapSnapshotDue,
    buildBigMapDaySnapshot,
    type IBigMapDaySnapshot,
} from '../model/BigMapSnapshot';
import { bigMapTerritoryOwnerOf, type BigMapTerritoryOwner, type ITerritoryColorRegion } from '../model/BigMapTerritoryColor';
import {
    BIGMAP_RES_ORDER,
    BigMapCityState,
    BigMapQueueState,
    BigMapResType,
    type IBigMapBaseState,
    type IBigMapBuildingConfig,
    type IBigMapCampConfig,
    type IBigMapConfig,
    type IBigMapMissingRes,
    type IBigMapMonsterBattleConfig,
    type IBigMapWorld,
} from '../model/BigMapTypes';
import {
    bigMapBuildingUnlock,
    bigMapCityState,
    bigMapCityUnlock,
    bigMapMonsterUnlock,
    bigMapUpgradeUnlock,
    type IBigMapUnlockContext,
} from '../model/BigMapUnlock';
import { bigMapHexDistance, buildBigMapWorld } from '../model/BigMapWorld';
import { BIGMAP_ACTION_TEXT, bigMapRejectDetail, bigMapRejectText } from './BigMapActionText';
import type { BigMapCampRepository } from './BigMapCampRepository';
import type { BigMapSlgActionKind, BigMapSlgRepository, BigMapSlgResultStatus, IBigMapSlgReward } from './BigMapSlgRepository';

/**
 *运行时状态端口。联机形态下服务端是唯一真源，入口只注入内存实现；
 *保留端口是为了单测 / 编辑器预览能复用同一套模型，不再接 `sys.localStorage`。
 */
export interface IBigMapStorage {
    read(key: string): string | null;
    write(key: string, value: string): void;
}

export interface IBigMapModelDeps {
    readonly config: IBigMapConfig;
    /** 会话内状态端口：正式链路只注入内存实现，不落盘。 */
    readonly storage: IBigMapStorage;
    /** 内存槽键：同一模型实例内读写用。 */
    readonly saveKey: string;
    /** 冒险已通关章节数（`ChapterInfo.chapters` 的最大章）。 */
    readonly adventureChapter: () => number;
    /**
     *背包快照（道具 id → 数量）。由入口注入，不在这里 import `ItemBag` ——
     *那条链经 `CacheMgr` 一路拖进 `cc`，会把本来能裸跑单测的 Presenter 绑死引擎。
     *不注入（离线 / 预览态）时顶栏继续用内存状态 `base.res`。
     */
    readonly itemCounts?: () => ReadonlyMap<string, number>;
    readonly now: () => number;
    /** 世界种子，缺省用默认值；改它等于换一张地图。 */
    readonly seed?: number;
    /**
     *开服天数（1 起，开服当天 = 1）。
     *
     *不传 = 服务器还没下发，不做开服控制（2026-10-30 山猫口径：「先打开待服务器有，再做控制」）。
     *协议 `SlgGameInfo` 目前没有这个字段；等后端补上后，`BigMapEntry` 在这里传值即自动生效。
     */
    readonly openDay?: number;
    /**
     *策划布局（`BigMapLayoutLoader` 产出）。缺省 / `null` = 按种子生成世界。
     *传了就布局优先：城池/野怪/基地的落位全部以它为准。
     */
    readonly layout?: IBigMapLayout | null;
    /** 城池榜单来源（联机 = 服务器；缺省 = 本地 NPC 模拟）。 */
    readonly rankProvider?: IBigMapRankProvider;
    readonly campRepository?: BigMapCampRepository;
    readonly slgRepository?: BigMapSlgRepository;
    readonly selfRoleId?: string;
    readonly canRequestBattle?: boolean;
    readonly scope?: ResourceScope;
}

/**
 *世界实例：布局优先，种子兜底。
 *
 *`resolveBigMapLayout` 已经做过解析与尺寸校验，这里再 try/catch 一次是给「绕过 loader
 *直接塞进来」的调用方（单测、调试台）兜底 —— 建世界失败不该让大世界白屏。
 */
/**
 *建造目录的组名：`粮食田-1` → `粮食田`、`装饰雕像1` → `装饰雕像`。
 *
 *策划表 `baseBuilding` 每座田一个 id、名字带序号；建造目录按类合并展示，
 *这里只剥尾部序号，不改表里的真实名字（详情面板仍显示「粮食田-1」）。
 */
function groupName(name: string): string {
    const trimmed = name.replace(/[-_\s]*\d+$/, '').trim();
    return trimmed || name;
}

function createBigMapWorldInstance(
    config: IBigMapConfig,
    seed: number | undefined,
    layout: IBigMapLayout | null | undefined,
): IBigMapWorld {
    if (layout) {
        try {
            return buildBigMapWorldFromLayout(config, layout);
        } catch (error) {
            console.warn('[BigMapModel] 用布局建世界失败，回退种子生成', error);
        }
    }
    return buildBigMapWorld(config, seed);
}

//------------------------------------------------------------------ 视图数据

export interface IBigMapResourceView {
    readonly amountKnown?: boolean;
    readonly type: BigMapResType;
    readonly name: string;
    readonly amount: number;
    readonly cap: number;
    readonly pending: number;
    readonly perHour: number;
}

export interface IBigMapPlotCellView {
    readonly hexId: number;
    readonly row: number;
    readonly column: number;
    /** 该格所属建筑实例（覆盖格与锚点格同一实例，点击覆盖格也能选中那栋）；空格为 0。 */
    readonly instanceId: number;
    /** 该格所属建筑实例的锚点格；空格为 -1（覆盖格也指向同一锚点）。 */
    readonly anchorHexId: number;
    /** 这栋建筑占的全部格（覆盖格与锚点格拿到的都是同一份）；空格为空数组。 */
    readonly footprintHexIds: readonly number[];
    readonly buildingId: number;
    readonly name: string;
    /**
     *这块地产什么（`baseBuildingLevel.resType` 反查出来的资源类型）；非资源田为 null。
     *
     *以前 view 里硬编码 `{71002:grain,71003:wood,71004:iron,71005:coin}` ——
     *策划表里 71002~71006 全是粮食田，硬编码会把粮食田-2 画成木材图标。
     */
    readonly resType: BigMapResType | null;
    readonly level: number;
    readonly stored: number;
    /** 站位预览色：空闲 / 已占 / 正在建造。 */
    readonly slot: 'empty' | 'building' | 'constructing';
    readonly remainSeconds: number;
    /** 建造/升级进度 `0~1`；不在施工时为 0（进度环直接读它，不用再去 `plotDetails` 里翻）。 */
    readonly progress: number;
}

/** 升级前置的一行（界面直接渲染「木材田 Lv.1 ✓/✗」）。 */
export interface IBigMapPlotPreBuildView {
    readonly buildingId: number;
    readonly name: string;
    readonly level: number;
    readonly done: boolean;
}

export interface IBigMapPlotDetailView {
    readonly name: string;
    readonly buildingId: number;
    readonly instanceId: number;
    readonly level: number;
    readonly targetLevel: number;
    readonly stored: number;
    readonly costGrain: number;
    readonly costWood: number;
    readonly costIron: number;
    readonly buildTime: number;
    readonly canUpgrade: boolean;
    readonly reason: string;
    readonly queueSlotIndex: number;
    readonly remainSeconds: number;
    readonly progress: number;
    /**
     *产量对比 —— 「升级到底换来什么」的唯一数据来源。
     *
     * 2026-11-11 之前这组字段根本没 expose：`bigmapProduce` 表（`producePerHour` /
     *`produceCap` / `resType`）早就加载进 `config.produce`，但 `plotDetail` 只吐三种成本
     *+ 建造时长，界面只能写一句「提升建筑等级与发展能力」。补上之后建筑卡与升级详情
     *不用再动配表，直接就能画「1.2K/h → 1.5K/h　+0.3K/h」。
     *
     *`level = 0`（建造中的格子）时 `produceNow` 为 0。
     */
    readonly produceNow: number;
    readonly produceNext: number;
    readonly produceCap: number;
    /** 该建筑产出的资源类型；非产出建筑为空串。 */
    readonly resType: BigMapResType | '';
    /** 已存 / 上限，`0~1`；上限为 0 时固定 0。 */
    readonly storedRatio: number;
    /** 升级后给的属性加成（千分比，50 = +5%）；无该字段时为 0。 */
    readonly attrBonus: number;
    /** 「立即完成」消耗的大地图货币；0 = 该等级不支持秒完成。 */
    readonly instantCost: number;
    readonly preBuild: readonly IBigMapPlotPreBuildView[];
    /** 还差哪些资源（结构化，逐项标红用）；够付时为空数组。 */
    readonly missing: readonly IBigMapMissingRes[];
}

export interface IBigMapBuildEntryView {
    /**
     *下一次要建的建筑 id（不是"这一行是哪栋"）。
     *
     *策划表 `baseBuilding` 里每座田各占一个 id（粮食田 71002~71006 五座），
     *建造目录按 `kind` 合并成一行（「粮食田 1/5」），点一次就把这一组里
     *下一座没建满的 id 发出去。`0` = 这一组已经建满。
     */
    readonly buildingId: number;
    /** 分组键（= `baseBuildType`）；行点击按它回查菜单，避免用建过的旧 id。 */
    readonly kind: number;
    readonly name: string;
    /** 这类建筑当前已有的最高等级；全没建时按目标 1 级展示。 */
    readonly level?: number;
    readonly unlocked: boolean;
    readonly reason: string;
    readonly count: number;
    readonly maxOwnNum: number;
    readonly unlockChapter: number;
    readonly costGrain: number;
    readonly costWood: number;
    readonly costIron: number;
    readonly buildTime: number;
    readonly affordable: boolean;
}

export interface IBigMapQueueView {
    readonly slotIndex: number;
    readonly busy: boolean;
    readonly name: string;
    readonly targetLevel: number;
    readonly remainSeconds: number;
    readonly totalSeconds: number;
    readonly progress: number;
    /**
     *还没解锁的槽位（`slotIndex >= queueUnlocked`）：只用于显示「上限是几条、还能解锁几条」，
     *不能排任务。`bigmapQueue.maxBuildQueue` 就是靠这里在界面上体现出来的。
     */
    readonly locked: boolean;
}

/** 据点详情查询状态（与角色列表状态相互独立）。 */
export enum BigMapCampDetailStatus {
    Idle = 'idle',
    Loading = 'loading',
    Ready = 'ready',
    Failed = 'failed',
}

export interface IBigMapCityView {
    readonly campConfig: IBigMapCampConfig | null;
    readonly cityId: number;
    readonly name: string;
    readonly layer: number;
    readonly level: number;
    readonly state: BigMapCityState;
    /**
     *配置层「这块地打不了」：本期未开放（`available=false`，如军团 / 战盟层）或未解锁
     *（章节 / 开服天数 / 前置城池）—— 判据就是 `bigMapCityUnlock` 有没有给出理由。
     *
     * 🔴 **必须与 `state` 分开**（2026-11-26 用户 bug：*「拖动地图以后叠加的灰色会消失，
     * 又变回了原本的颜色」*）。联机档只要收到服务器快照，`state` 就会被改写成 `open` / `occupied`
     *（本函数的口径「服务器能下发就说明已开放」）⇒ 势力范围若按 `state` 铺灰，
     * 地图一拖、新据点进视野、`CmdSlgCampSimpleInfoRspMsg` 一回包，那片灰当场变回色板色。
     * `unplayable` 只看配置，跨快照恒定，才是「这块地打不了」的真源。
     */
    readonly unplayable: boolean;
    readonly reason: string;
    readonly hpRatio: number;
    readonly warScore: number;
    readonly minWarScore: number;
    readonly staminaCost: number;
    readonly rewardCoin: number;
    readonly desc: string;
    readonly hexId: number;
    readonly distance: number;
    /** 本次攻打的预览值（未开放/已占领时为 0）。 */
    readonly previewDamage: number;
    readonly previewWarScore: number;
    readonly inRange: boolean;
    readonly damageCutPct: number;
    /**
     *这座城就是我所处的城（服务器 `SlgGameInfo.toCampId`）。
     *
     *与 `isServerCamp`（这座城有没有接服务器据点协议）不是一回事，别混。
     */
    readonly isPlayerCamp: boolean;
    /**
     *这座城的势力范围该刷哪一类颜色（2026-10-28 用户口径）：
     *`self` = 我的城（绿）/ `other` = 其他玩家的城（红）/ `neutral` = 无主（按色板上色）。
     *
     *视图只管「拿颜色填满这片地」，归属判定留在模型层（`bigMapTerritoryOwnerOf`）：
     *联机档「被占」与「我占的」是两件事，不能靠 `state` 一句话判掉。
     */
    readonly territoryOwner: BigMapTerritoryOwner;
    /** 当前攻城日程阶段（顶栏/详情面板显示「可攻打 / 已锁榜 / 休战」）。 */
    readonly phase: BigMapCityPhase;
    /** 现在能不能打（= 已开放 + 日程放行）；`attackReason` 是打不了的具体原因。 */
    readonly canAttack: boolean;
    readonly attackReason: string;
    /** 玩家在这座城的当前名次（喂名次系数；没刷新过榜单时按「独自一人」算 = 1）。 */
    readonly playerRank: number;
    /** 同时在打的人数（喂拥挤系数）。 */
    readonly attackerCount: number;
    readonly topWarScore: number;
    readonly rankEntries: readonly IBigMapCityRankEntry[];
    /** 只有联机入口注入 Repository；预览与旧离线测试保留原有数据链路。 */
    readonly isServerCamp: boolean;
    readonly campInfo: IBigMapCampInfo | null;
    readonly campDetailStatus: BigMapCampDetailStatus;
    /**
     *据点内角色（`CmdSlgCampRoleInfosRspMsg`，r879）。空数组 = 查过、确实没人。
     *
     *与 `campDetailStatus` 各自独立：据点状态和角色列表是两条协议，
     *一条失败不该把另一条也标成失败（`campRolesStatus` 单独记）。
     */
    readonly campRoles: readonly IBigMapCampRoleInfo[];
    readonly campRolesStatus: BigMapCampRoleStatus;
}

export interface IBigMapMonsterView {
    readonly instanceId: number;
    readonly monsterId: number;
    readonly name: string;
    readonly level: number;
    /**
     *已通关的最高野怪等级（联机取服务器 `SlgGameInfo.maxMonsterLevel` 与本地进度的较大者）。
     *逐级解锁早就吃它，但界面一直没显示 —— 玩家看不到「打到第几级了」。
     */
    readonly clearedLevel: number;
    readonly hexId: number;
    readonly unlocked: boolean;
    readonly reason: string;
    readonly hpRatio: number | null;
    readonly staminaCost: number;
    readonly respawnInSeconds: number;
    readonly battle: IBigMapMonsterBattleConfig | null;
    readonly canAttack: boolean;
    readonly attackReason: string;
}

/** 建造队列解锁状态（给 UI 显示「解锁第 2 条 · 货币 120」）。 */
export interface IBigMapQueueUnlockInfo {
    readonly current: number;
    readonly max: number;
    /** 下一条的价格（已满时为 0）。 */
    readonly cost: number;
    readonly canUnlock: boolean;
    readonly reason: string;
}

/** 动作结果：本地规则可直接给出 `message`，服务端写操作透传 `status/action` 由 Controller 查文案表。 */
export interface IBigMapActionFeedback {
    readonly ok: boolean;
    readonly status?: BigMapSlgResultStatus;
    readonly action?: BigMapSlgActionKind;
    readonly message?: string;
    readonly rewards?: readonly IBigMapSlgReward[];
}

export interface IBigMapAttackResult extends IBigMapActionFeedback {
    readonly battle?: { readonly battleType: IZCSlgBattleType; readonly targetConfigId: number };
}

export class BigMapModel {
    readonly scope: ResourceScope;
    private config: IBigMapConfig;
    private worldInstance: IBigMapWorld;
    private data: IBigMapSaveData;
    private version = 0;
    private readonly listeners = new Set<() => void>();
    /** 城池榜单缓存：`cityId → board`。只在 `refreshCityRank` 里写，视图同步读。 */
    private readonly rankBoards = new Map<number, IBigMapCityRankBoard>();
    private readonly deps: IBigMapModelDeps;
    private readonly territories: readonly ITerritoryColorRegion[];
    private isStartingBattle = false;
    /**
     * `unlockContext` 的输入缓存：视图热路径按城 / 按野怪重复取，不能每次重建集合。
     * 键必须带上「外部输入」——冒险章节与服务端击杀进度不经过 `emit`，只靠 `version` 会读到旧值。
     */
    private unlockCache: {
        version: number;
        chapter: number;
        monsterLevel: number;
        context: IBigMapUnlockContext;
    } | null = null;
    private readonly campDetailStatuses = new Map<number, BigMapCampDetailStatus>();
    /** 角色列表的查询状态（与据点状态分开记，见 `IBigMapCityView.campRoles`）。 */
    private readonly campRoleStatuses = new Map<number, BigMapCampRoleStatus>();
    /**
     *格 id → 据点 id 的预建反查表（角色广播只带 `pos`，不带 campId）。
     *
     *用 Map 而不是每次遍历 `territories`：攻击事件可能一秒来好几条，
     *每条都跑一遍「几十座城 × 每城几十格」的 includes 就是白烧 CPU。
     *同格被多座城声明时以先声明者为准（`set` 不覆盖已有键）。
     */
    private readonly campIdByHex = new Map<number, number>();

    constructor(deps: IBigMapModelDeps) {
        this.deps = deps;
        this.scope = deps.scope ?? new ResourceScope('bigmap-model');
        this.scope.defer(() => {
            this.listeners.clear();
            this.campDetailStatuses.clear();
            this.campRoleStatuses.clear();
            this.deps.campRepository?.dispose();
            this.campIdByHex.clear();
            this.deps.slgRepository?.dispose();
            this.deps.rankProvider?.dispose?.();
        });
        this.config = deps.config;
        this.worldInstance = createBigMapWorldInstance(deps.config, deps.seed, deps.layout);
        this.territories = Array.from(this.worldInstance.cities.values()).map((site) => {
            //布局建的城池已带 `rangeHex`，种子世界没有这份数据时退回占格。
            const hexIds = Array.from(new Set([...site.hexIds, ...(site.rangeHex ?? [])]))
                .filter((hexId) => this.worldInstance.tileById.has(hexId));
            return { id: site.cityId, hexIds };
        });
        for (const territory of this.territories) {
            for (const hexId of territory.hexIds) {
                if (!this.campIdByHex.has(hexId)) this.campIdByHex.set(hexId, territory.id);
            }
        }
        this.data = parseBigMapSave(deps.slgRepository ? null : deps.storage.read(deps.saveKey), deps.config, deps.now()).save;
        if (deps.slgRepository) {
            const empty = projectBigMapServerBase({ builds: [], queues: [], unlockQueue: deps.config.queue.initBuildQueue },
                deps.config, deps.now());
            if (!empty) throw new Error('[SLG] 基地配置不可用');
            this.applyBase(empty);
            return;
        }
        //进页面先补一次离线结算，再落盘（否则「离线 8 小时」要等第一次操作才生效）。
        this.tick(false);
        this.persist();
    }

    /** Controller 在仓库变更后提交服务端事实；Model 不自行订阅外部事件。 */
    syncServerBase(): void {
        if (this.scope.disposed) return;
        const base = this.deps.slgRepository?.projectBase();
        if (base) this.applyBase(base);
        this.emit();
    }

    notifyCampChanged(): void { this.emit(); }

    applyRoleEvent(event: IBigMapRoleEvent): void {
        if (this.scope.disposed) return;
        const campId = this.campIdByHex.get(event.role.pos) ?? 0;
        const repository = this.deps.campRepository;
        repository?.applyRoleEvent(campId, event);
        if (campId > 0 && repository && repository.rolesOf(campId) === null) void this.refreshCampDetail(campId, true);
    }

    get selfRoleId(): string { return this.deps.selfRoleId ?? ''; }
    canMoveToCamp(campId: number): boolean { return !!this.deps.campRepository && this.worldInstance.cities.has(campId); }
    canMoveToCampPos(campId: number, pos: number): boolean {
        return this.canMoveToCamp(campId) && this.worldInstance.tileById.has(pos)
            && this.campIdByHex.get(pos) === campId
            && !(this.deps.campRepository?.rolesOf(campId) ?? []).some((role) => role.pos === pos);
    }

    //-------------------------------------------------------------- 基础访问

    get world(): IBigMapWorld {
        return this.worldInstance;
    }

    territoryRegions(): readonly ITerritoryColorRegion[] {
        return this.territories;
    }

    get battle(): IBigMapBattleProgress {
        return this.data.battle;
    }

    /** 主城建筑 id（视图给主城换特殊底色时用）。 */
    get mainBuildingId(): number {
        return this.config.mainBuildingId;
    }

    get base(): IBigMapBaseState {
        return this.data.base;
    }

    get isServerBase(): boolean { return !!this.deps.slgRepository; }
    get serverBaseReady(): boolean { return this.deps.slgRepository?.ready ?? true; }
    get actionRecoverSeconds(): number | null { return this.deps.slgRepository?.actionRemainingSeconds ?? null; }
    get canHarvest(): boolean {
        return this.isServerBase ? this.serverBaseReady && this.data.base.buildings.some((build) => this.isResourceBuilding(build.buildingId))
            : this.resourceBar().some((item) => item.pending > 0);
    }

    initializeSlg(): Promise<boolean> {
        return this.deps.slgRepository?.initialize() ?? Promise.resolve(true);
    }

    /** 视图订阅用：任何会改变显示结果的操作都会 +1。 */
    get refreshVersion(): number {
        return this.version;
    }

    onChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    get unlockContext(): IBigMapUnlockContext {
        //每次 `emit` 都会 +1；据点归属经 `emit` 生效，直接读 Model 的调用方也按版本失效。
        const chapter = this.deps.adventureChapter();
        const monsterLevel = this.deps.slgRepository?.maxClearedMonsterLevel ?? 0;
        const cached = this.unlockCache;
        if (cached && cached.version === this.version && cached.chapter === chapter
            && cached.monsterLevel === monsterLevel) return cached.context;
        const context = bigMapUnlockContextOf(this.data.battle, chapter, this.deps.openDay);
        //联机档的本地存档是空的，`occupiedCityIds` 恒为空集 ⇒ 城池链会断在第一个前置城上，
        //表现为「章节够了但所有城都未解锁」。用「客户端刷到过的已占据点」补一个下界
        //（服务器不下发全量归属，所以只能是下界，不是全服占领表）。
        const serverOccupied = this.deps.campRepository?.occupiedCampIds() ?? [];
        const merged = serverOccupied.length === 0 ? context : {
            ...context,
            occupiedCityIds: new Set([...context.occupiedCityIds, ...serverOccupied]),
        };
        const server = this.deps.slgRepository;
        //联机版只认服务器击杀进度，避免本地进度放行服务器尚未解锁的野怪。
        const resolved = server ? { ...merged, maxClearedMonsterLevel: monsterLevel } : merged;
        this.unlockCache = { version: this.version, chapter, monsterLevel, context: resolved };
        return resolved;
    }

    /**
     *我所处的城池 id（服务器 `SlgGameInfo.toCampId`，0 = 未知 / 未归属）。
     *
     *势力范围判定只认它（见 `bigMapWithinCityRange`）；离线档恒 0 ⇒ 仍走距离，行为不变。
     */
    get playerCampId(): number {
        return this.deps.slgRepository?.campId ?? 0;
    }

    /**
     *玩家基地在大地图上的格 —— 服务器 `toCampId` 那座城的锚点。
     *
     *口径（2026-10-23 山猫确认）：「玩家基地就固定在 `toCampId` 那座城的锚点上」。
     *所以位置也认服务器，不再用布局档里的 `bases[].isPlayer` 那格当唯一真源 ——
     *布局档只在「还没收到包 / 未归属 / 该城不在地图上」时兜底。
     *
     * 城锚点同时是城池的占格（`cityByHex`），基地钉上去后与城图标同格；
     *点击仍按 `bigMapOccupantOf` 的「城优先」返回城池详情，基地入口走模式木牌。
     */
    get playerBaseHexId(): number {
        const campId = this.playerCampId;
        const city = campId > 0 ? this.worldInstance.cities.get(campId) : undefined;
        return city ? city.anchorHexId : this.worldInstance.playerBase.hexId;
    }

    get adventureChapter(): number {
        return this.deps.adventureChapter();
    }

    /**
     *资源类型 → 背包道具图标路径（`item.icon`）。没配 itemId / 图标为空时是空表，
     *视图退回 `image/concept/top_*`（与顶栏同一套图）。
     */
    get resourceIcons(): ReadonlyMap<BigMapResType, string> {
        return this.config.resourceIcons;
    }

    get buildingConfigs(): ReadonlyMap<number, IBigMapBuildingConfig> {
        return this.config.buildings;
    }

    get campConfigs(): ReadonlyMap<number, IBigMapCampConfig> {
        return this.config.camps;
    }

    /**
     *叫一声「解锁依据可能变了」，让视图重算一遍。
     *
     *冒险章节集合是登录后并行拉的（`TerritoryChapterInfoRepository.refresh()`），
     *世界页开得比它早时，回包到达那一刻 Presenter 自己察觉不到 —— 建筑解锁会停在旧章节，
     *直到下次重进页面。入口那边在回包后调用本方法补一次刷新。
     */
    refreshUnlockContext(): void {
        this.emit();
    }

    private emit(): void {
        if (this.scope.disposed) return;
        this.version += 1;
        for (const listener of this.listeners) listener();
    }

    /** 会话内状态快照：正式联机态直接跳过，只有单测 / 编辑器预览会写内存。 */
    private persist(): void {
        if (this.isServerBase || this.scope.disposed) return;
        this.data = { ...this.data, savedAt: this.deps.now() };
        this.deps.storage.write(this.deps.saveKey, serializeBigMapSave(this.data));
    }

    private applyBase(base: IBigMapBaseState): void {
        this.data = { ...this.data, base };
    }

    private applyBattle(battle: IBigMapBattleProgress): void {
        this.data = { ...this.data, battle };
    }

    //-------------------------------------------------------------- 时间推进

    /** 结算时间差（产出 / 队列 / 行动力）并顺手补当日快照。 */
    tick(notify = true): void {
        if (this.isServerBase) {
            if (notify) this.emit();
            return;
        }
        const result = bigMapTick(this.config, this.data.base, this.deps.now());
        this.applyBase(result.state);
        const snapshotted = this.refreshDaySnapshot();
        if (result.completed.length > 0 || snapshotted) this.persist();
        //快照是「玩家没操作也会发生」的状态变化，必须自己触发重绘。
        if (notify || snapshotted) this.emit();
    }

    /**
     *过了 22:00（或次日开战前）就定格一份当日战绩快照；同一天只出一份。
     *
     *只用确定性的输入（战功 + 榜单名次 + 日程），所以离线补算与在线结算结果一致。
     */
    private refreshDaySnapshot(): boolean {
        const now = this.deps.now();
        if (!bigMapSnapshotDue(this.config.schedule, now, this.data.snapshot)) return false;
        const snapshot = buildBigMapDaySnapshot(
            this.config.schedule,
            now,
            this.data.battle,
            (cityId) => {
                //当刻现算，不依赖「玩家是否点开过这座城」——否则名次会随点没点过而变。
                try {
                    return buildBigMapCityRankBoard(this.config, cityId, this.data.battle.cityWarScore[cityId] ?? 0)
                        .playerRank;
                } catch {
                    return 1;
                }
            },
        );
        this.data = { ...this.data, snapshot };
        return true;
    }

    /** 最近一次当日战绩快照（没出过就是 `null`）。 */
    daySnapshot(): IBigMapDaySnapshot | null {
        return this.data.snapshot;
    }

    //-------------------------------------------------------------- 资源栏

    /**
     *顶栏资源。
     *
     * 联机态的数量来自背包（`CmdItem` 缓存，道具 18501~18505），不是 SLG 存档：
     *协议里 `SlgGameInfo` 只有 `maxMonsterLevel` / `toCampId`，没有任何资源余额字段 ——
     *资源在服务端就是背包道具（收取 `CmdSlgBuildCollectReqMsg` 也回 `tlCmdGoods`）。
     *以前这里一律 `amountKnown = false`，顶栏 5 个格子全显示 `—`（2026-10-26 用户反馈）。
     *
     *离线 / 预览态没有背包，继续读存档 `base.res`。
     */
    resourceBar(): readonly IBigMapResourceView[] {
        const pending = bigMapPendingHarvest(this.config, this.data.base);
        const perHour = bigMapProducePerHour(this.config, this.data.base);
        //背包快照只取一次（读一次遍历整个 `CmdItem` 缓存）。
        const bag = this.isServerBase ? this.deps.itemCounts?.() ?? null : null;
        return BIGMAP_RES_ORDER.map((type) => {
            const config = this.config.resources.get(type);
            const itemId = config?.itemId ?? 0;
            const fromBag = bag !== null && itemId > 0;
            const amount = fromBag
                ? Math.max(0, bag.get(String(itemId)) ?? 0)
                // 行动力走 `base.stamina`（会随攻打消耗、随时间恢复），不是资源包里的
                //`res.stamina`（那只是「初始值」的展示位）。两者同名字段，别串了。
                : type === BigMapResType.Stamina
                    ? Math.floor(this.data.base.stamina)
                    : Math.floor(this.data.base.res[type]);
            return {
                //联机态只有真从背包读到才算「已知」：没注入 / 没配 itemId 时仍显示 `—`，
                //不能拿存档里的 0 冒充真实余额。
                amountKnown: !this.isServerBase || (bag !== null && itemId > 0),
                type,
                name: config?.name ?? type,
                amount,
                //背包没有「仓库上限」概念（上限是 SLG 自己的 resCap）：给 NaN，
                //顶栏就不会拼 `/800` 这种对不上的数字。
                cap: fromBag ? Number.NaN : bigMapResCap(this.config, this.data.base, type),
                pending: Math.floor(pending[type]),
                perHour: perHour[type],
            };
        });
    }

    /**
     *建造队列的解锁状态。
     *
     * 文档口径（`docs/design/bigmap-系统落地方案.md` §2「建造 · 队列」）：3 队列、付费解锁 ——
     *所以队列数量只看存档 `queueUnlocked`，与建了哪些建筑无关。
     */
    queueUnlockInfo(): IBigMapQueueUnlockInfo {
        const check = bigMapQueueUnlockCheck(this.config, this.data.base, !this.isServerBase);
        return {
            current: check.current,
            max: check.max,
            cost: check.cost,
            canUnlock: check.reject === null,
            reason: bigMapRejectText(check.reject),
        };
    }

    /** 花货币解锁下一条建造队列。 */
    unlockBuildQueue(): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapUnlockQueue(this.config, this.data.base);
        if (!result.ok || !result.state) return { ok: false, message: bigMapRejectText(result.reject) };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        return { ok: true, message: `建造队列 +1（消耗货币 ${Math.round(result.cost)}）` };
    }

    mainLevel(): number {
        return bigMapMainLevel(this.config, this.data.base);
    }

    attackPower(): number {
        return bigMapAttackPower(this.config, this.data.base);
    }

    //-------------------------------------------------------------- 建造区

    plotCells(): readonly IBigMapPlotCellView[] {
        const rows = this.config.queue.plotRows;
        const cols = this.config.queue.plotCols;
        const footprints = this.plotFootprints();
        const views: IBigMapPlotCellView[] = [];
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < cols; column += 1) {
                const hexId = row * cols + column;
                const footprint = footprints.get(hexId);
                const anchorHexId = footprint?.anchorHexId ?? -1;
                //覆盖格也指向锚点那栋建筑：地皮要画、图标 / 名字牌 / 进度条只在锚点格出。
                const instance = footprint && footprint.instanceId !== 0
                    ? this.data.base.buildings.find((item) => item.instanceId === footprint.instanceId)
                    : undefined;
                const queue = footprint && hexId === anchorHexId
                    ? this.data.base.queues.find((slot) => slot.state === BigMapQueueState.Building
                        && (instance ? slot.instanceId === instance.instanceId : slot.anchorHexId === anchorHexId))
                    : undefined;
                //在建格也要带出建筑身份：否则视图层每格要再走一遍 `plotDetail` / 队列反查。
                const buildingId = footprint?.buildingId ?? 0;
                views.push({
                    hexId,
                    row,
                    column,
                    instanceId: instance?.instanceId ?? 0,
                    anchorHexId,
                    footprintHexIds: footprint ? this.footprintCellsOf(footprints, anchorHexId) : [],
                    buildingId,
                    name: this.config.buildings.get(buildingId)?.name ?? '',
                    resType: instance
                        ? this.config.produce.get(instance.buildingId)?.get(instance.level)?.resType ?? null
                        : null,
                    level: instance?.level ?? 0,
                    stored: Math.floor(instance?.stored ?? 0),
                    slot: queue && !instance ? 'constructing' : footprint ? 'building' : 'empty',
                    remainSeconds: queue ? Math.max(0, Math.ceil(queue.finishAt - this.deps.now())) : 0,
                    //进度环直接读格子（不读 `plotDetails`）：详情是"选中才有"，
                    //而进度环要在一屏所有在建格子上同时画。
                    progress: queue
                        ? Math.max(0, Math.min(1, 1 - Math.max(0, queue.finishAt - this.deps.now())
                            / Math.max(1, queue.finishAt - queue.startAt)))
                        : 0,
                });
            }
        }
        return views;
    }

    /** 某一锚点对应的完整足迹（覆盖格与锚点格共用同一份，避免每格重算 BFS）。 */
    private footprintCellsOf(
        footprints: ReadonlyMap<number, { readonly anchorHexId: number }>,
        anchorHexId: number,
    ): readonly number[] {
        const cells: number[] = [];
        for (const [hexId, footprint] of footprints) {
            if (footprint.anchorHexId === anchorHexId) cells.push(hexId);
        }
        return cells;
    }

    private plotFootprints(): ReadonlyMap<number, IBigMapPlotFootprint> {
        return bigMapPlotFootprints(this.config, this.data.base);
    }

    /** 点击覆盖格也归一到锚点：建筑卡、长按移动都按那一栋建筑算。 */
    plotAnchorHexId(hexId: number): number {
        return this.plotFootprints().get(hexId)?.anchorHexId ?? hexId;
    }

    /** 当前开放的建造格（建造区随已建建筑数量逐格开放）。 */
    unlockedPlotHexIds(): readonly number[] {
        return bigMapUnlockedPlotHexIds(this.config, this.data.base);
    }

    /** 建造区行列：视图按锚点展开多格足迹时用（不自己猜网格尺寸）。 */
    plotGrid(): { readonly rows: number; readonly cols: number } {
        return { rows: this.config.queue.plotRows, cols: this.config.queue.plotCols };
    }

    /** 还没有主城（也没有在造的主城）：第一次进基地要走「自选基地」放置流程。 */
    needsMainPlacement(): boolean {
        const main = this.config.mainBuildingId;
        if (this.data.base.buildings.some((item) => item.buildingId === main)) return false;
        return !this.data.base.queues.some((slot) => (
            slot.state === BigMapQueueState.Building && slot.buildingId === main
        ));
    }

    /**
     *摆放候选：现在有哪些空格能放下 `buildingId`（`0` = 不在摆放态，返回空）。
     *
     *原先摆建筑只有一个 Toast + 所有空格画同一道细边 —— 玩家不知道"到底能放哪"，
     *只能一格一格试错。这里把 `bigMapCanPlace` 逐个空格跑一遍，界面据此上绿 / 红。
     *
     * 只是预判：联机时真伪由服务端裁决（`isServerBase`），
     *所以界面文案不能说"一定可以"，点击之后仍要处理失败回包。
     */
    placeableHexIds(buildingId: number): readonly number[] {
        if (buildingId === 0) return [];
        const unlock = this.unlockContext;
        const checkResources = !this.isServerBase;
        const ids: number[] = [];
        for (const plot of this.plotCells()) {
            if (plot.slot !== 'empty') continue;
            if (bigMapCanPlace(this.config, this.data.base, unlock, buildingId, plot.hexId, checkResources).ok) {
                ids.push(plot.hexId);
            }
        }
        return ids;
    }

    /**
     *移建态逐格试错：把 `bigMapCanMove` 对每个空格跑一遍，界面据此上绿 / 红。
     *
     *与 {@link placeableHexIds} 不同，这里入参是 instanceId（移动的是已存在的建筑实例）。
     *原格被 `bigMapCanMove` 判 false，不会出现在结果里；只看空格，不重复资源校验。
     */
    moveableHexIds(instanceId: number): readonly number[] {
        if (instanceId === 0) return [];
        const ids: number[] = [];
        for (const plot of this.plotCells()) {
            if (plot.slot !== 'empty') continue;
            if (bigMapCanMove(this.config, this.data.base, instanceId, plot.hexId).ok) {
                ids.push(plot.hexId);
            }
        }
        return ids;
    }

    plotDetail(hexId: number): IBigMapPlotDetailView | null {
        //覆盖格也归一到锚点：点三格主城的任意一格都应拿到同一栋建筑。
        const anchor = this.plotAnchorHexId(hexId);
        const instance = this.data.base.buildings.find((building) => building.hexId === anchor);
        const queue = this.data.base.queues.find((slot) => slot.state === BigMapQueueState.Building
            && (instance ? slot.instanceId === instance.instanceId : slot.anchorHexId === anchor));
        const buildingId = instance?.buildingId ?? queue?.buildingId;
        if (buildingId === undefined) return null;
        const level = instance?.level ?? 0;
        const targetLevel = queue?.targetLevel ?? level + 1;
        const cost = this.config.levels.get(buildingId)?.get(targetLevel);
        const now = this.deps.now();
        const preview = instance
            ? bigMapCanUpgrade(this.config, this.data.base, this.unlockContext, instance.instanceId, !this.isServerBase)
            : null;
        const previewReject = preview === null ? null : preview.reject;
        const remainSeconds = queue ? Math.max(0, Math.ceil(queue.finishAt - now)) : 0;
        //产量：`level = 0`（建造中的格子）取不到本级，`produceNow` 落在 0 上，
        //界面据此显示「建成后 1.2K/h」而不是拿下一级冒充当前。
        const produceNow = this.config.produce.get(buildingId)?.get(level);
        const produceNext = this.config.produce.get(buildingId)?.get(targetLevel);
        const produceCap = produceNow?.produceCap ?? produceNext?.produceCap ?? 0;
        const stored = Math.floor(instance?.stored ?? 0);
        const preBuild = (cost?.preBuild ?? []).map((pre) => {
            const built = this.data.base.buildings.find((item) => item.buildingId === pre.id);
            return {
                buildingId: pre.id,
                name: this.config.buildings.get(pre.id)?.name ?? '前置建筑',
                level: pre.level,
                done: (built?.level ?? 0) >= pre.level,
            };
        });
        return {
            name: this.config.buildings.get(buildingId)?.name ?? '', buildingId,
            instanceId: instance?.instanceId ?? 0, level, targetLevel, stored,
            costGrain: cost?.costGrain ?? 0, costWood: cost?.costWood ?? 0, costIron: cost?.costIron ?? 0,
            buildTime: cost?.buildTime ?? 0, canUpgrade: !queue && preview !== null && preview.ok,
            reason: queue ? BIGMAP_ACTION_TEXT.underConstruction : bigMapRejectText(previewReject),
            queueSlotIndex: queue?.slotIndex ?? -1,
            remainSeconds, progress: queue ? Math.max(0, Math.min(1, 1 - remainSeconds / Math.max(1, queue.finishAt - queue.startAt))) : 0,
            produceNow: produceNow?.producePerHour ?? 0,
            produceNext: produceNext?.producePerHour ?? 0,
            produceCap,
            resType: produceNow?.resType ?? produceNext?.resType ?? '',
            storedRatio: produceCap > 0 ? Math.min(1, stored / produceCap) : 0,
            attrBonus: cost?.attrBonus ?? 0,
            instantCost: cost?.instantCost ?? 0,
            preBuild,
            missing: cost ? bigMapMissingResList(this.config, this.data.base, cost) : [],
        };
    }

    /**
     *建造目录：按 `baseBuildType`（kind）合并同名成一行。
     *
     *策划表每座田一个 id（粮食田 71002~71006、木材田 71007~71011…），
     *照 23 行铺出去面板放不下、玩家也分不清"粮食田-1/-2"。
     *所以一行代表一类：`count` = 这类已建总数，`maxOwnNum` = 这类可用 id 数之和，
     *`buildingId` = 下一座该建的 id（建满为 0）。
     *
     *解锁按「组里还有未建满且已解锁的成员」判：只要还有一座能建就算解锁；
     *全都锁着时把第一条锁的原因带出去（玩家看到的是"通关冒险第 N 章解锁"）。
     */
    buildMenu(): readonly IBigMapBuildEntryView[] {
        const context = this.unlockContext;
        const groups = new Map<number, IBigMapBuildingConfig[]>();
        for (const building of Array.from(this.config.buildings.values()).sort((a, b) => a.sort - b.sort || a.id - b.id)) {
            const members = groups.get(building.kind) ?? [];
            members.push(building);
            groups.set(building.kind, members);
        }

        const rows: IBigMapBuildEntryView[] = [];
        for (const members of groups.values()) {
            const head = members[0];
            let nextId = 0;
            let lockedReason = '';
            let count = 0;
            let maxOwnNum = 0;
            let level = 0;
            for (const member of members) {
                const built = bigMapBuildingCountWithQueue(this.data.base, member.id);
                count += built;
                maxOwnNum += member.maxOwnNum;
                for (const instance of this.data.base.buildings) {
                    if (instance.buildingId === member.id) level = Math.max(level, instance.level);
                }
                if (nextId !== 0 || built >= member.maxOwnNum) continue;
                const unlock = bigMapBuildingUnlock(member, context);
                if (!unlock.unlocked) {
                    if (!lockedReason) lockedReason = unlock.reason;
                    continue;
                }
                //这一组里第一座「还没建满且已解锁」的 id 就是要建的那座。
                nextId = member.id;
            }
            const cost = this.config.levels.get(nextId || head.id)?.get(1);
            rows.push({
                buildingId: nextId,
                kind: head.kind,
                name: groupName(head.name),
                level: level || 1,
                unlocked: nextId !== 0,
                reason: nextId !== 0 ? '' : (lockedReason || '已达数量上限'),
                count,
                maxOwnNum: Math.max(1, maxOwnNum),
                unlockChapter: head.unlockChapter,
                costGrain: cost?.costGrain ?? 0,
                costWood: cost?.costWood ?? 0,
                costIron: cost?.costIron ?? 0,
                buildTime: cost?.buildTime ?? 0,
                affordable: cost ? this.isServerBase || bigMapCanAfford(this.data.base, cost) : false,
            });
        }
        return rows;
    }

    /** 建筑升级入口是否已解锁（第 3 章），界面据此给「升级」按钮置灰。 */
    upgradeUnlocked(): boolean {
        return bigMapUpgradeUnlock(this.config, this.unlockContext).unlocked;
    }

    /**
     *队列槽位：按 `bigmapQueue.maxBuildQueue` 全部返回，未解锁的标 `locked`。
     *
     *以前是 `slice(0, queueUnlocked)` —— 界面只看得见已解锁的那几条，玩家根本不知道
     *「上限是 3 条、还能解锁 2 条」，等于 `maxBuildQueue` 这列只在建造目录那一行生效。
     */
    queues(): readonly IBigMapQueueView[] {
        const now = this.deps.now();
        const max = this.config.queue.maxBuildQueue;
        const unlocked = Math.min(Math.max(0, this.data.base.queueUnlocked), max);
        return this.data.base.queues.slice(0, max).map((slot) => {
            const locked = slot.slotIndex >= unlocked;
            const busy = !locked && slot.state === BigMapQueueState.Building;
            const total = Math.max(1, slot.finishAt - slot.startAt);
            const remain = Math.max(0, slot.finishAt - now);
            return {
                slotIndex: slot.slotIndex,
                busy,
                locked,
                name: busy ? (this.config.buildings.get(slot.buildingId)?.name ?? '') : '',
                targetLevel: slot.targetLevel,
                remainSeconds: Math.ceil(remain),
                totalSeconds: total,
                progress: busy ? Math.min(1, Math.max(0, 1 - remain / total)) : 0,
            };
        });
    }

    //-------------------------------------------------------------- 动作：建造

    startBuild(hexId: number, buildingId: number): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapStartBuild(this.config, this.data.base, this.unlockContext, buildingId, hexId, this.deps.now());
        if (!result.ok || !result.state) return { ok: false, message: bigMapRejectText(result.reject) };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        return { ok: true, message: `开始建造${this.config.buildings.get(buildingId)?.name ?? ''}` };
    }

    startUpgrade(instanceId: number): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapStartUpgrade(this.config, this.data.base, this.unlockContext, instanceId, this.deps.now());
        if (!result.ok || !result.state) return { ok: false, message: bigMapRejectText(result.reject) };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        return { ok: true, message: '开始升级' };
    }

    cancelQueue(slotIndex: number): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapCancelQueue(this.config, this.data.base, slotIndex);
        if (!result.ok || !result.state) return { ok: false, message: bigMapRejectText(result.reject) };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        return { ok: true, message: '已取消，资源已返还' };
    }

    harvest(instanceId: number): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapHarvest(this.config, this.data.base, instanceId);
        if (!result.resType) return { ok: false, message: '暂无可收取资源' };
        if (result.amount <= 0) return { ok: false, message: '仓库已满，先花掉一些资源' };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        const name = this.config.resources.get(result.resType)?.name ?? result.resType;
        return { ok: true, message: `${name} +${result.amount}${result.capped ? '（仓库已满）' : ''}` };
    }

    harvestAll(): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '请通过服务端提交操作' };
        const result = bigMapHarvestAll(this.config, this.data.base);
        const parts = BIGMAP_RES_ORDER
            .filter((type) => result.gained[type] > 0)
            .map((type) => `${this.config.resources.get(type)?.name ?? type} +${Math.floor(result.gained[type])}`);
        if (parts.length === 0) return { ok: false, message: '暂无可收取资源' };
        this.applyBase(result.state);
        this.persist();
        this.emit();
        return { ok: true, message: parts.join('，') };
    }

    async requestBuild(hexId: number, buildingId: number): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        if (!repository) return this.startBuild(hexId, buildingId);
        const check = bigMapCanPlace(this.config, this.base, this.unlockContext, buildingId, hexId, false);
        if (!check.ok) {
            //预检拦在这里的话，`CmdSlgBuildReqMsg` 一样不会发 —— 而且界面上只闪一句提示。
            //留下日志才能区分「规则不让建」和「服务端没同步上来」；配表错误只在这里落原文。
            console.warn(`[BigMap] 建造预检未通过（${buildingId}@${hexId}）：${bigMapRejectDetail(check.reject)}`);
            return { ok: false, message: bigMapRejectText(check.reject) };
        }
        return repository.build(buildingId, hexId);
    }

    async requestUpgrade(instanceId: number): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        if (!repository) return this.startUpgrade(instanceId);
        const check = bigMapCanUpgrade(this.config, this.base, this.unlockContext, instanceId, false);
        if (!check.ok) return { ok: false, message: bigMapRejectText(check.reject) };
        const id = repository.serverInstanceId(instanceId);
        return id ? repository.upgrade(id) : { ok: false, message: '建筑尚未同步' };
    }

    async requestCancelQueue(slotIndex: number): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        if (!repository) return this.cancelQueue(slotIndex);
        const id = repository.queueInstanceId(slotIndex);
        return id ? repository.cancel(id) : { ok: false, message: '队列尚未同步' };
    }

    async requestMove(instanceId: number, hexId: number): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        if (!repository) {
            const result = bigMapMove(this.config, this.data.base, instanceId, hexId);
            if (!result.ok || !result.state) return { ok: false, message: bigMapRejectText(result.reject) };
            this.applyBase(result.state);
            this.persist();
            this.emit();
            return { ok: true, message: '建筑已移动' };
        }
        //服务端只管「实例 + 目标格」，本地先把这一层的合法位置拦掉，避免白发一次请求。
        const check = bigMapCanMove(this.config, this.data.base, instanceId, hexId);
        if (!check.ok) return { ok: false, message: bigMapRejectText(check.reject) };
        const id = repository.serverInstanceId(instanceId);
        return id ? repository.move(id, hexId) : { ok: false, message: '建筑尚未同步' };
    }

    async requestHarvest(instanceId: number): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        if (!repository) return this.harvest(instanceId);
        const id = repository.serverInstanceId(instanceId);
        if (!id) return { ok: false, message: '建筑尚未同步' };
        return repository.collect([id]);
    }

    async requestHarvestAll(): Promise<IBigMapActionFeedback> {
        if (!this.isServerBase) return this.harvestAll();
        const repository = this.deps.slgRepository;
        if (!repository) return { ok: false, message: '建筑尚未同步' };
        const ids = this.base.buildings.filter((build) => this.isResourceBuilding(build.buildingId)).map((build) => build.instanceId);
        if (ids.length === 0) return { ok: false, message: '暂无可收取建筑' };
        //协议已支持批量领取，一次结算，避免逐栋串行写请求。
        return repository.collect(ids);
    }

    async requestUnlockBuildQueue(): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        return repository ? repository.unlockQueue(this.base.queueUnlocked + 1) : this.unlockBuildQueue();
    }

    canCollectBuilding(buildingId: number): boolean { return this.isServerBase && this.serverBaseReady && this.isResourceBuilding(buildingId); }
    private isResourceBuilding(buildingId: number): boolean { return !!this.config.produce.get(buildingId)?.size; }

    //-------------------------------------------------------------- 动作：战斗

    async refreshVisibleCamps(campIds: readonly number[]): Promise<void> {
        if (this.scope.disposed || !this.deps.campRepository) return;
        const ids = campIds.filter((id) => this.worldInstance.cities.has(id));
        const repository = this.deps.campRepository;
        //口径（2026-11-11 山猫）：「据点名单要跟据点信息一样，滑动的时候请求，然后把玩家摆放在
        //对应的 `pos`」 —— 地图上每个角色都落在自己那一格，没有名单就没有标记，所以阵容/状态
        //两条协议在同一次视野刷新里一起发。
        //
        //流量由 `refreshRolesFor` 的两把闸门压住，不需要在这里再拆包：
        //① 每城走 `BIGMAP_CAMP_REFRESH_SECONDS` 新鲜窗口，窗口内不重发；
        //② 在途复用详情路径的 `roles:<id>` 锁，「拖到某城 + 同时点开它」只有一条请求。
        //长拖一次因此收敛成「新进视野的城各一条 RoleInfos」，与 Simple 的整批凑一起。
        await Promise.all([
            ...ids.filter((id) => this.deps.rankProvider && !this.rankBoards.has(id))
                .map((id) => this.refreshCityRank(id)),
            repository.refreshSimple(ids, true).then((loaded) => {
                if (!this.scope.disposed && loaded) this.emit();
            }),
            repository.refreshRolesFor(ids).then((loaded) => {
                if (this.scope.disposed || !loaded) return;
                //预取到名单就把状态推到 ready：否则「滑动进来过的城」打开驻守面板，
                //空名单会一直显示「加载中」（没人 ≠ 没查过）。
                for (const id of ids) {
                    if (repository.rolesOf(id) !== null) this.campRoleStatuses.set(id, BigMapCampRoleStatus.Ready);
                }
                this.emit();
            }),
        ]);
    }

    async refreshCampDetail(campId: number, force = false): Promise<void> {
        const repository = this.deps.campRepository;
        if (this.scope.disposed || !repository) return;
        //早退必须逐条留痕：这里以前是一行 `if (...) return`，点据点没反应时完全看不出
        //卡在哪一条（2026-10-30 排查「没看到发 CmdSlgCampInfoReqMsg」时踩的）。
        if (!this.worldInstance.cities.has(campId)) {
            console.warn(`[BigMap] 据点 ${campId} 不在这张地图的城池里，跳过详情查询`,
                `已知城池数=${this.worldInstance.cities.size}`);
            return;
        }
        if (!force && this.campDetailStatuses.get(campId) === BigMapCampDetailStatus.Loading) return;
        const rolesCached = !force && repository.rolesOf(campId) !== null;
        this.campDetailStatuses.set(campId, BigMapCampDetailStatus.Loading);
        this.campRoleStatuses.set(campId, rolesCached ? BigMapCampRoleStatus.Ready : BigMapCampRoleStatus.Loading);
        this.emit();
        //两条协议并行：据点状态（占领/开放）与角色列表互不依赖，
        //串行会把详情面板的等待时间翻倍，且任一条失败不该拖住另一条。
        const [detailLoaded, rolesLoaded] = await Promise.all([
            repository.refreshDetail([campId], force),
            rolesCached ? Promise.resolve(true) : repository.refreshRoles(campId, force),
        ]);
        if (this.scope.disposed) return;
        this.campDetailStatuses.set(campId, detailLoaded ? BigMapCampDetailStatus.Ready : BigMapCampDetailStatus.Failed);
        this.campRoleStatuses.set(campId, rolesLoaded ? BigMapCampRoleStatus.Ready : BigMapCampRoleStatus.Failed);
        this.emit();
    }

    /**
     *迁城：把 `campId` 这个据点挪到 `pos`（`CmdSlgCampMoveReqMsg`，r882）。
     *
     *成功后必须三处一起重拉，缺一处就是"迁了但界面还停在上一个城"：
     *  ① `SlgGameInfo.toCampId` —— 「我在哪座城」的唯一真源，它变了基地锚点/势力范围/距离全跟着变；
     *  ② 据点状态（占领/开放）—— 迁出/迁入会改两边的 opType/state；
     *  ③ 据点内角色列表 —— 自己这一条会从旧城消失、出现在新城。
     *
     *离线（无 `campRepository`）直接拒：迁城没有本地兜底 —— 本地挪一个"城"对服务端毫无意义，
     *下次拉 GameInfo 就会被打回原形。
     *
     *@param campId 据点 id
     *@param pos 目标位置（协议"下标"；客户端不做换算，谁选的格谁负责）
     */
    async requestMoveCamp(campId: number, pos: number): Promise<IBigMapCampMoveResult> {
        if (this.scope.disposed) {
            return { ok: false, status: BigMapCampMoveStatus.Disposed };
        }
        const repository = this.deps.campRepository;
        if (!repository) {
            return { ok: false, status: BigMapCampMoveStatus.Offline };
        }
        const oldCampId = this.playerCampId;
        const result = await repository.moveCamp(campId, pos);
        if (this.scope.disposed) {
            return { ok: false, status: BigMapCampMoveStatus.Disposed };
        }
        if (result.status !== BigMapCampMoveStatus.Rejected && result.status !== BigMapCampMoveStatus.Offline) {
            //未确认也重拉：超时并不代表服务端没有迁城，写请求不能靠重发恢复。
            void this.deps.slgRepository?.refreshGame(true);
            if (oldCampId > 0 && oldCampId !== campId) void this.refreshCampDetail(oldCampId, true);
            void this.refreshCampDetail(campId, true);
        }
        return result;
    }

    dispose(): void {
        this.scope.dispose();
    }

    /**
     *当前攻城日程 —— 视图每帧直接读它（幂等），不自己算时间。
     *
     *日程来自 `bigmapSchedule` 表（`config.schedule`），代码里不写 `21:00` 这种字面量；
     *时钟走 `deps.now()` 端口（联机版换服务器校准秒即可），所以这里不出现 `Date.now()`。
     */
    cityTimeline(): IBigMapCityTimeline {
        return bigMapCityTimeline(this.config.schedule, this.deps.now());
    }

    /** 某座城当前的榜单（未刷新过就是「只有你」的兜底榜，绝不返回 null）。 */
    cityRankBoard(cityId: number): IBigMapCityRankBoard {
        const cached = this.rankBoards.get(cityId);
        if (cached) return cached;
        if (this.deps.campRepository) return { cityId, entries: [], playerRank: 0,
            playerWarScore: 0, attackerCount: 0, topWarScore: 0 };
        return buildSoloRankBoard(cityId, this.data.battle.cityWarScore[cityId] ?? 0);
    }

    /**
     *刷新某座城的榜单 —— 进入视野/详情/排行页时调，缓存并通知重绘。
     *
     *联机失败保留旧榜；离线样本仍回退到 NPC 榜。退出后不应用异步结果。
     */
    async refreshCityRank(cityId: number): Promise<void> {
        if (this.scope.disposed || !this.config.cities.has(cityId)) return;
        if (this.deps.campRepository && !this.deps.rankProvider) return;
        const warScore = this.data.battle.cityWarScore[cityId] ?? 0;
        let board: IBigMapCityRankBoard;
        try {
            board = this.deps.rankProvider
                ? await this.deps.rankProvider.fetchCityRank(cityId, warScore)
                : buildBigMapCityRankBoard(this.config, cityId, warScore);
        } catch {
            if (this.deps.campRepository) return;
            board = buildBigMapCityRankBoard(this.config, cityId, warScore);
        }
        if (this.scope.disposed || !board) return;
        this.rankBoards.set(cityId, board);
        this.emit();
    }

    /**
     *联机据点「能不能打」。
     *
     *协议（2026-10-30）只给 `opType`，没有 `开放 / 攻城中 / 结算中` ——
     *所以判据拆成两段：服务器定「有没有人占」，日程定「现在能不能打」。
     *两段都必须过，缺一段就会出现「按钮亮着但服务端拒绝」或「到了开放时间还是灰的」。
     */
    private resolveCampAttackReason(
        campId: number,
        info: IBigMapCampInfo | null,
        timeline: IBigMapCityTimeline,
    ): string {
        if (this.scope.disposed) return BIGMAP_BATTLE_TEXT.closed;
        if (this.isStartingBattle) return BIGMAP_BATTLE_TEXT.pending;
        if (!this.config.camps.has(campId)) return BIGMAP_BATTLE_TEXT.campMissing;
        if (!this.deps.canRequestBattle) return BIGMAP_CAMP_QUERY_TEXT.attackUnavailable;
        if (!info) {
            //详情查询与开战是独立协议；查询失败不能让开战入口永久不可用，资格以开战回包为准。
            return this.campDetailStatuses.get(campId) === BigMapCampDetailStatus.Failed ? '' : BIGMAP_CAMP_QUERY_TEXT.pending;
        }
        if (info.opType === 1) return BIGMAP_BATTLE_TEXT.campOccupied;
        return bigMapCityAttackGate(BigMapCityState.Open, timeline).reason;
    }

    cityView(cityId: number): IBigMapCityView | null {
        const city = this.config.cities.get(cityId);
        const site = this.worldInstance.cities.get(cityId);
        if (!city || !site) return null;
        const context = this.unlockContext;
        const playerCampId = this.playerCampId;
        const campInfo = this.deps.campRepository?.get(cityId) ?? null;
        const camp = this.config.camps.get(cityId);
        //一次快照只认一个时刻：日程在这里取一次，往下（能不能打 / 阶段文案 / gate）全部复用同一份。
        //分两次取 `now()` 时，跨过秒边界会让同一座城的「能不能打」和「阶段文案」来自两个时刻
        //（详见 `cityTimeline`）。
        const timeline = this.cityTimeline();
        const campAttackReason = this.resolveCampAttackReason(cityId, campInfo, timeline);
        //联机档（有 `campInfo`）只认 `opType`：服务器能把这座据点下发出来，就说明它已开放，
        //未占领即可打；「现在能不能打」由 `resolveCampAttackReason` 再叠日程判。
        // 这里不能先判 `city.available`：那是「本期开放哪一层」的配置开关，
        //`withBigMapCampCities` 只把 `occupyType = 1`（个人层）标成可用，而 `bigMapCamp` 表里
        //81 座据点有 58 座是军团层（`occupyType = 2`）—— 先判它会把服务器明确下发的据点
        //全打成「未开放」（2026-10-30 反馈「点所有玩家据点都是未开放」），图标灰、点进去没内容。
        //早期协议的 `state`（0=未开放/1=开放/2=攻城中/3=结算中）已于 2026-10-30 移除，
        //不要为它留兼容分支：两套真源同时存在时必然打架。
        const state = campInfo
            ? (campInfo.opType === 1 ? BigMapCityState.Occupied : BigMapCityState.Open)
            : bigMapCityState(city, context);
        const reason = bigMapCityUnlock(city, context).reason;
        //配置层「打不了」与「此刻什么状态」是两件事：前者跨服务器快照稳定（见字段注释）。
        const unplayable = reason !== '' || state === BigMapCityState.Unavailable || state === BigMapCityState.Locked;
        const gate = bigMapCityAttackGate(state, timeline);
        const board = this.cityRankBoard(cityId);
        const distance = bigMapHexDistance(
            this.worldInstance.rows, this.worldInstance.cols,
            this.playerBaseHexId, site.anchorHexId,
        );
        const preview = !this.deps.campRepository && state === BigMapCityState.Open
            ? bigMapCityAttackPreview(
                this.config, this.data.base, city, distance,
                board.attackerCount, board.playerRank, playerCampId,
            )
            : null;
        const isPlayerCamp = playerCampId > 0 && cityId === playerCampId;
        //归属（2026-10-28）：联机档「已占领」只是「有人占了」，是不是我还要看 `toCampId`；
        //离线档没有 `toCampId`，本地进度里的「已占领」就是我打的，直接算己方 ——
        //不这么分，单机档一占城就会把整片地刷成「别人的红」。
        const territoryOwner = bigMapTerritoryOwnerOf(
            isPlayerCamp || (!this.deps.campRepository && state === BigMapCityState.Occupied),
            state === BigMapCityState.Occupied,
        );
        return {
            cityId: city.cityId,
            campConfig: camp ?? null,
            name: camp ? camp.name : city.name,
            layer: camp ? camp.occupyType : city.layer,
            level: city.cityLevel,
            state,
            unplayable,
            reason,
            hpRatio: bigMapCityHpRatio(this.data.battle, city),
            warScore: this.deps.campRepository ? board.playerWarScore ?? 0
                : Math.round(this.data.battle.cityWarScore[city.cityId] ?? 0),
            minWarScore: this.deps.campRepository && camp ? camp.minOccupyScore
                : this.config.cityLevels.get(city.cityLevel)?.minOccupyWarScore ?? 0,
            staminaCost: this.deps.campRepository && camp ? camp.staminaCost : city.staminaCost,
            rewardCoin: city.rewardCoin,
            desc: camp ? camp.desc : city.desc,
            hexId: site.anchorHexId,
            distance,
            previewDamage: preview?.damage ?? 0,
            previewWarScore: preview?.warScore ?? 0,
            inRange: preview?.inRange ?? false,
            damageCutPct: preview?.damageCutPct ?? 0,
            isPlayerCamp,
            territoryOwner,
            phase: timeline.phase,
            canAttack: this.deps.campRepository ? campAttackReason === '' : gate.canAttack,
            attackReason: this.deps.campRepository ? campAttackReason : gate.reason,
            playerRank: board.playerRank,
            attackerCount: board.attackerCount,
            topWarScore: board.topWarScore,
            rankEntries: board.entries,
            isServerCamp: !!this.deps.campRepository,
            campInfo,
            campDetailStatus: this.campDetailStatuses.get(cityId) ?? BigMapCampDetailStatus.Idle,
            campRoles: this.deps.campRepository?.rolesOf(cityId) ?? [],
            campRolesStatus: this.campRoleStatuses.get(cityId) ?? BigMapCampRoleStatus.Idle,
        };
    }

    allCityViews(): readonly IBigMapCityView[] {
        return Array.from(this.config.cities.values())
            .map((city) => this.cityView(city.cityId))
            .filter((view): view is IBigMapCityView => view !== null);
    }

    monsterView(instanceId: number): IBigMapMonsterView | null {
        const site = this.worldInstance.monsters.find((item) => item.instanceId === instanceId);
        if (!site) return null;
        const monster = this.config.monsters.get(site.monsterId);
        if (!monster) return null;
        const unlock = bigMapMonsterUnlock(monster, this.unlockContext);
        const respawnAt = monster.offlineBattle ? this.data.battle.monsterRespawnAt[instanceId] ?? 0 : 0;
        const respawnInSeconds = Math.max(0, Math.ceil(respawnAt - this.deps.now()));
        return {
            instanceId,
            monsterId: site.monsterId,
            name: monster.name,
            level: monster.level,
            clearedLevel: this.unlockContext.maxClearedMonsterLevel,
            hexId: site.anchorHexId,
            unlocked: unlock.unlocked,
            reason: unlock.reason,
            hpRatio: bigMapMonsterHpRatio(this.config, this.data.battle, site),
            staminaCost: monster.staminaCost,
            respawnInSeconds,
            battle: monster.battle,
            canAttack: (!!monster.offlineBattle || !!this.deps.canRequestBattle && !!monster.battle)
                && unlock.unlocked && respawnInSeconds === 0 && !this.isStartingBattle && !this.scope.disposed,
            attackReason: !unlock.unlocked ? unlock.reason : this.isStartingBattle ? BIGMAP_BATTLE_TEXT.pending
                : monster.battle && !this.deps.canRequestBattle ? BIGMAP_BATTLE_TEXT.monsterBattleUnavailable : '',
        };
    }

    /**
     *「探索」：挑当前可挑战、距离玩家基地最近的野怪。
     *
     *「打得了」直接复用 `monsterView().canAttack`（那一处已经把「是否解锁 / 是否在刷新 /
     *是否正在开战 / 依赖是否就绪」四层判定都收进去了）—— 这里不另写一套口径，
     *否则两处判定迟早漂移，出现「探索能定位、点进去却打不了」。
     *
     *同距离取 `instanceId` 最小的，保证同一份数据每次挑到同一只。
     *返回 `null` = 一只都打不了（全锁 / 全在刷新 / 正在开战）。
     */
    bestMonsterToFarm(): IBigMapMonsterView | null {
        if (this.isStartingBattle || this.scope.disposed) return null;
        let best: IBigMapMonsterView | null = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const site of this.worldInstance.monsters) {
            const view = this.monsterView(site.instanceId);
            if (!view || !view.canAttack) continue;
            const distance = this.distanceFromBase(view.hexId);
            if (!best || distance < bestDistance
                || (distance === bestDistance && view.instanceId < best.instanceId)) {
                best = view;
                bestDistance = distance;
            }
        }
        return best;
    }

    requestAttackCity(cityId: number): IBigMapAttackResult {
        if (this.scope.disposed) return { ok: false, message: BIGMAP_BATTLE_TEXT.closed };
        if (!this.deps.campRepository) return this.attackCity(cityId);
        const view = this.cityView(cityId);
        const camp = this.config.camps.get(cityId);
        if (!view || !camp) return { ok: false, message: BIGMAP_BATTLE_TEXT.campMissing };
        if (!view.canAttack) return { ok: false, message: view.attackReason };
        return this.requestServerBattle(ZC_BATTLE_TYPE_SLG_CAMP, camp.campId);
    }

    requestAttackMonster(instanceId: number): IBigMapAttackResult {
        if (this.scope.disposed) return { ok: false, message: BIGMAP_BATTLE_TEXT.closed };
        const site = this.worldInstance.monsters.find((item) => item.instanceId === instanceId);
        const monster = site ? this.config.monsters.get(site.monsterId) : null;
        if (!monster) return { ok: false, message: BIGMAP_BATTLE_TEXT.monsterMissing };
        if (!monster.battle) return this.attackMonster(instanceId);
        const view = this.monsterView(instanceId);
        if (!view) return { ok: false, message: BIGMAP_BATTLE_TEXT.monsterUnavailable };
        if (!view.canAttack) return { ok: false, message: view.attackReason || BIGMAP_BATTLE_TEXT.monsterUnavailable };
        return this.requestServerBattle(ZC_BATTLE_TYPE_SLG_MONSTER, monster.id);
    }

    private requestServerBattle(battleType: IZCSlgBattleType, targetConfigId: number): IBigMapAttackResult {
        if (!this.deps.canRequestBattle) return { ok: false, message: BIGMAP_BATTLE_TEXT.unavailable };
        this.isStartingBattle = true;
        this.emit();
        return { ok: true, message: '', battle: { battleType, targetConfigId } };
    }

    finishBattleRequest(): void {
        this.isStartingBattle = false;
        this.emit();
    }

    attackCity(cityId: number): IBigMapActionFeedback {
        //当前协议只有查询，不能用本地结算冒充服务器攻城成功。
        if (this.deps.campRepository) return { ok: false, message: BIGMAP_CAMP_QUERY_TEXT.attackUnavailable };
        const city = this.config.cities.get(cityId);
        const view = this.cityView(cityId);
        if (!city || !view) return { ok: false, message: '城池不存在' };
        //日程是唯一入口：休战/结算期即使城池开放也不许打，否则「锁榜后还能刷战功」。
        if (!view.canAttack) return { ok: false, message: view.attackReason || '当前无法攻城' };
        const outcome = bigMapAttackCity(
            this.config, this.data.base, this.data.battle, city, view.distance,
            {
                adventureChapter: this.deps.adventureChapter(),
                openDay: this.deps.openDay,
                //名次 / 拥挤系数用当前榜单的真值，不再恒等于 1。
                attackers: view.attackerCount,
                rank: view.playerRank,
                //势力范围只认服务器下发的「所处城池」，与预览用同一判据。
                playerCampId: this.playerCampId,
            },
        );
        if (!outcome.ok || !outcome.base || !outcome.progress) {
            return { ok: false, message: outcome.reason };
        }
        this.applyBase(outcome.base);
        this.applyBattle(outcome.progress);
        this.persist();
        //战功变了名次就变：同步重算一次本地榜（联机时再让 provider 覆盖成服务器真值）。
        this.rankBoards.set(
            cityId,
            buildBigMapCityRankBoard(this.config, cityId, this.data.battle.cityWarScore[cityId] ?? 0),
        );
        if (this.deps.rankProvider) void this.refreshCityRank(cityId);
        this.emit();
        if (outcome.occupied) return { ok: true, message: `占领 ${city.name}！货币 +${city.rewardCoin}` };
        if (outcome.breached) return { ok: true, message: `${city.name} 城防已破，继续积累战功` };
        return { ok: true, message: `造成 ${outcome.preview?.damage ?? 0} 伤害，战功 +${outcome.preview?.warScore ?? 0}` };
    }

    attackMonster(instanceId: number): IBigMapActionFeedback {
        const site = this.worldInstance.monsters.find((item) => item.instanceId === instanceId);
        if (!site) return { ok: false, message: '野怪不存在' };
        const outcome = bigMapAttackMonster(
            this.config, this.data.base, this.data.battle, site, this.deps.now(),
        );
        if (!outcome.ok || !outcome.base || !outcome.progress) {
            return { ok: false, message: outcome.reason };
        }
        this.applyBase(outcome.base);
        this.applyBattle(outcome.progress);
        this.persist();
        this.emit();
        if (outcome.breached) return { ok: true, message: '击杀成功，资源已入账' };
        return { ok: true, message: `造成 ${outcome.preview?.damage ?? 0} 伤害` };
    }

    //-------------------------------------------------------------- 便捷查询

    /** 玩家基地到某格的距离（界面显示「距离 x 格」）。基地位置见 `playerBaseHexId`。 */
    distanceFromBase(hexId: number): number {
        return bigMapHexDistance(
            this.worldInstance.rows, this.worldInstance.cols,
            this.playerBaseHexId, hexId,
        );
    }

    /** 主城建筑实例（建造区中心那座），给「主城」按钮用。 */
    mainInstanceId(): number {
        return bigMapMainBuilding(this.config, this.data.base)?.instanceId ?? 0;
    }

    /** 重置会话内状态（调试面板用；正式版不给玩家入口）。 */
    resetSave(): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '联机基地不能重置运行时状态' };
        const fresh = parseBigMapSave(null, this.config, this.deps.now()).save;
        this.data = fresh;
        this.persist();
        this.emit();
        return { ok: true, message: '基地已重置' };
    }
}
