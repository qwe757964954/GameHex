import { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IRallyConfig } from '../../rally/model/RallyTypes';
import { ZC_BATTLE_TYPE_SLG_CAMP, ZC_BATTLE_TYPE_SLG_MONSTER, ZC_BATTLE_TYPE_SLG_PLAYER, type IZCSlgBattleType } from '../../battle/BattleStartModel';
import {
    bigMapCanMove,
    bigMapCanPlace,
    bigMapCanUpgrade,
    bigMapCancelQueue,
    bigMapHarvest,
    bigMapHarvestAll,
    bigMapMainBuilding,
    bigMapMainLevel,
    bigMapMove,
    bigMapPendingHarvest,
    bigMapProducePerHour,
    bigMapQueueUnlockCheck,
    bigMapResCap,
    bigMapStartBuild,
    bigMapStartUpgrade,
    bigMapTick,
    bigMapUnlockQueue,
} from '../model/BigMapBase';
import {
    BIGMAP_BATTLE_TEXT,
    bigMapAttackCity,
    bigMapAttackMonster,
    bigMapAttackPower,
    bigMapUnlockContextOf,
    type IBigMapBattleProgress,
} from '../model/BigMapBattle';
import { BIGMAP_CAMP_QUERY_TEXT, type IBigMapCampInfo } from '../model/BigMapCampInfo';
import { BigMapCampMoveStatus, type IBigMapCampMoveResult } from '../model/BigMapCampMove';
import { BigMapCampRoleStatus, type IBigMapCampRoleInfo, type IBigMapRoleEvent } from '../model/BigMapCampRoleInfo';
import {
    type BigMapCityPhase,
    type IBigMapCityTimeline,
} from '../model/BigMapCitySchedule';
import { buildBigMapWorldFromLayout, type IBigMapLayout } from '../model/BigMapLayout';
import {
    buildBigMapCityRankBoard,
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
import {
    assignTerritoryColorSlots,
    assignTerritoryColorSlotsFromAdjacency,
    type BigMapTerritoryOwner,
    type ITerritoryColorRegion,
} from '../model/BigMapTerritoryColor';
import {
    BIGMAP_RES_ORDER,
    BigMapCityState,
    BigMapResType,
    type IBigMapBaseState,
    type IBigMapBuildingConfig,
    type IBigMapCampConfig,
    type IBigMapConfig,
    type IBigMapMissingRes,
    type IBigMapMonsterBattleConfig,
    type IBigMapWorld,
} from '../model/BigMapTypes';
import { type IBigMapUnlockContext } from '../model/BigMapUnlock';
import { bigMapHexDistance, buildBigMapWorld } from '../model/BigMapWorld';
import { bigMapRejectDetail, bigMapRejectText } from './BigMapActionText';
import type { BigMapCampRepository } from './BigMapCampRepository';
import type { BigMapSlgActionKind, BigMapSlgRepository, BigMapSlgResultStatus, IBigMapSlgReward } from './BigMapSlgRepository';
import { BigMapBasePresenter } from './BigMapBasePresenter';
import { BigMapCampPresenter, BigMapCampDetailStatus } from './BigMapCampPresenter';
export { BigMapCampDetailStatus };

export interface IBigMapStorage {
    read(key: string): string | null;
    write(key: string, value: string): void;
}

export interface IBigMapModelDeps {
    readonly config: IBigMapConfig;

    readonly storage: IBigMapStorage;

    readonly saveKey: string;

    readonly adventureChapter: () => number;

    readonly itemCounts?: () => ReadonlyMap<string, number>;
    readonly now: () => number;

    readonly seed?: number;

    readonly openDay?: number;

    readonly layout?: IBigMapLayout | null;

    readonly rankProvider?: IBigMapRankProvider;
    readonly campRepository?: BigMapCampRepository;
    readonly slgRepository?: BigMapSlgRepository;
    readonly selfRoleId?: string;
    readonly canRequestBattle?: boolean;
    readonly rallyConfig?: IRallyConfig;
    readonly scope?: ResourceScope;
}

const EMPTY_BUILDING_IDS: ReadonlySet<number> = new Set<number>();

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

    readonly instanceId: number;

    readonly anchorHexId: number;

    readonly footprintHexIds: readonly number[];
    readonly buildingId: number;
    readonly name: string;

    readonly resType: BigMapResType | null;
    readonly level: number;
    readonly stored: number;

    readonly slot: 'empty' | 'building' | 'constructing';
    readonly remainSeconds: number;

    readonly progress: number;
}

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

    readonly produceNow: number;
    readonly produceNext: number;
    readonly produceCap: number;

    readonly resType: BigMapResType | '';

    readonly storedRatio: number;

    readonly attrBonus: number;

    readonly instantCost: number;
    readonly preBuild: readonly IBigMapPlotPreBuildView[];

    readonly missing: readonly IBigMapMissingRes[];
}

export interface IBigMapBuildEntryView {

    readonly buildingId: number;

    readonly kind: number;
    readonly name: string;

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

    readonly locked: boolean;
}

export interface IBigMapCityView {
    readonly campConfig: IBigMapCampConfig | null;
    readonly cityId: number;
    readonly name: string;
    readonly layer: number;
    readonly level: number;
    readonly state: BigMapCityState;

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

    readonly previewDamage: number;
    readonly previewWarScore: number;
    readonly inRange: boolean;
    readonly damageCutPct: number;

    readonly isPlayerCamp: boolean;

    readonly territoryOwner: BigMapTerritoryOwner;

    readonly phase: BigMapCityPhase;

    readonly canAttack: boolean;
    readonly attackReason: string;

    readonly playerRank: number;

    readonly attackerCount: number;
    readonly topWarScore: number;
    readonly rankEntries: readonly IBigMapCityRankEntry[];

    readonly isServerCamp: boolean;
    readonly campInfo: IBigMapCampInfo | null;
    readonly campDetailStatus: BigMapCampDetailStatus;

    readonly campRoles: readonly IBigMapCampRoleInfo[];
    readonly campRolesStatus: BigMapCampRoleStatus;
}

export interface IBigMapMonsterView {
    readonly instanceId: number;
    readonly monsterId: number;
    readonly name: string;
    readonly level: number;

    readonly clearedLevel: number;
    readonly hexId: number;
    readonly unlocked: boolean;
    readonly reason: string;
    readonly hpRatio: number | null;
    readonly staminaCost: number;
    readonly respawnInSeconds: number;
    readonly battle: IBigMapMonsterBattleConfig | null;
    readonly rallyOpen: boolean;
    readonly canAttack: boolean;
    readonly attackReason: string;
}

export interface IBigMapQueueUnlockInfo {
    readonly current: number;
    readonly max: number;

    readonly cost: number;
    readonly canUnlock: boolean;
    readonly reason: string;
}

export interface IBigMapActionFeedback {
    readonly ok: boolean;
    readonly status?: BigMapSlgResultStatus;
    readonly action?: BigMapSlgActionKind;
    readonly message?: string;
    readonly rewards?: readonly IBigMapSlgReward[];
}

export interface IBigMapAttackResult extends IBigMapActionFeedback {
    readonly battle?:
        | { readonly battleType: typeof ZC_BATTLE_TYPE_SLG_PLAYER; readonly roleId: string; readonly pos: number }
        | { readonly battleType: Exclude<IZCSlgBattleType, typeof ZC_BATTLE_TYPE_SLG_PLAYER>; readonly targetConfigId: number };
}

export class BigMapModel {
    readonly scope: ResourceScope;
    private config: IBigMapConfig;
    private worldInstance: IBigMapWorld;
    private data: IBigMapSaveData;
    private version = 0;
    private readonly listeners = new Set<() => void>();

    private readonly rankBoards = new Map<number, IBigMapCityRankBoard>();
    private readonly deps: IBigMapModelDeps;
    private readonly territories: readonly ITerritoryColorRegion[];
    private territoryColorSlotsCache: ReadonlyMap<number, number> | null = null;
    private isStartingBattle = false;

    private unlockCache: {
        version: number;
        chapter: number;
        monsterLevel: number;
        context: IBigMapUnlockContext;
    } | null = null;

    private readonly resourceBuildingIds: ReadonlySet<number>;

    private readonly basePresenter: BigMapBasePresenter;

    private readonly campPresenter: BigMapCampPresenter;
    private readonly campDetailStatuses = new Map<number, BigMapCampDetailStatus>();
    private readonly campDetailRevisions = new Map<number, number>();

    private readonly campRoleStatuses = new Map<number, BigMapCampRoleStatus>();

    private readonly campIdByHex = new Map<number, number>();

    constructor(deps: IBigMapModelDeps) {
        this.deps = deps;
        this.scope = deps.scope ?? new ResourceScope('bigmap-model');
        this.scope.defer(() => {
            this.listeners.clear();
            this.campDetailStatuses.clear();
            this.campDetailRevisions.clear();
            this.campRoleStatuses.clear();
            this.deps.campRepository?.dispose();
            this.campIdByHex.clear();
            this.deps.slgRepository?.dispose();
            this.deps.rankProvider?.dispose?.();
            this.basePresenter.dispose();
            this.territoryColorSlotsCache = null;
        });
        this.config = deps.config;
        this.resourceBuildingIds = new Set(
            Array.from(this.config.produce.keys()).filter((id) => !!this.config.produce.get(id)?.size),
        );
        this.basePresenter = new BigMapBasePresenter({
            config: this.config,
            now: this.deps.now,
            base: () => this.data.base,
            isServerBase: () => this.isServerBase,
            unlockContext: () => this.unlockContext,
        });
        this.worldInstance = createBigMapWorldInstance(deps.config, deps.seed, deps.layout);
        this.territories = Array.from(this.worldInstance.cities.values()).map((site) => {

            const hexIds = Array.from(new Set([...site.hexIds, ...(site.rangeHex ?? [])]))
                .filter((hexId) => this.worldInstance.tileById.has(hexId));
            return { id: site.cityId, hexIds };
        });
        for (const territory of this.territories) {
            for (const hexId of territory.hexIds) {
                if (!this.campIdByHex.has(hexId)) this.campIdByHex.set(hexId, territory.id);
            }
        }
        this.campPresenter = new BigMapCampPresenter({
            config: this.config,
            world: this.worldInstance,
            rallyConfig: this.deps.rallyConfig,
            battle: () => this.data.battle,
            base: () => this.data.base,
            now: this.deps.now,
            campRepository: () => this.deps.campRepository,
            canRequestBattle: this.deps.canRequestBattle,
            selfRoleId: () => this.selfRoleId,
            playerCampId: () => this.playerCampId,
            playerBaseHexId: () => this.playerBaseHexId,
            unlockContext: () => this.unlockContext,
            rankBoards: this.rankBoards,
            campDetailStatuses: this.campDetailStatuses,
            campRoleStatuses: this.campRoleStatuses,
            isStartingBattle: () => this.isStartingBattle,
            disposed: () => this.scope.disposed,
        });
        this.data = parseBigMapSave(deps.slgRepository ? null : deps.storage.read(deps.saveKey), deps.config, deps.now()).save;
        if (deps.slgRepository) {
            const empty = projectBigMapServerBase({ builds: [], queues: [], unlockQueue: deps.config.queue.initBuildQueue },
                deps.config, deps.now());
            if (!empty) throw new Error('[SLG] 基地配置不可用');
            this.applyBase(empty);
            return;
        }

        this.tick(false);
        this.persist();
    }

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

    get world(): IBigMapWorld {
        return this.worldInstance;
    }

    territoryRegions(): readonly ITerritoryColorRegion[] {
        return this.territories;
    }

    territoryColorSlots(): ReadonlyMap<number, number> {
        if (this.territoryColorSlotsCache) return this.territoryColorSlotsCache;
        const cities = this.worldInstance.cities;
        const hasAdjacency = Array.from(cities.values()).some((city) => (city.adjacentCityIds?.length ?? 0) > 0);
        const slots = hasAdjacency
            ? assignTerritoryColorSlotsFromAdjacency(
                this.territories, (id) => cities.get(id)?.adjacentCityIds ?? [], 8,
            )
            : assignTerritoryColorSlots(
                this.territories,
                (a, b) => bigMapHexDistance(this.worldInstance.rows, this.worldInstance.cols, a, b),
                8, 10,
            );
        this.territoryColorSlotsCache = slots;
        return slots;
    }

    get battle(): IBigMapBattleProgress {
        return this.data.battle;
    }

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

    get refreshVersion(): number {
        return this.version;
    }

    onChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    get unlockContext(): IBigMapUnlockContext {

        const chapter = this.deps.adventureChapter();
        const monsterLevel = this.deps.slgRepository?.maxClearedMonsterLevel ?? 0;
        const cached = this.unlockCache;
        if (cached && cached.version === this.version && cached.chapter === chapter
            && cached.monsterLevel === monsterLevel) return cached.context;
        const context = bigMapUnlockContextOf(this.data.battle, chapter, this.deps.openDay);

        const serverOccupied = this.deps.campRepository?.occupiedCampIds() ?? [];
        const merged = serverOccupied.length === 0 ? context : {
            ...context,
            occupiedCityIds: new Set([...context.occupiedCityIds, ...serverOccupied]),
        };
        const server = this.deps.slgRepository;

        const resolved = server ? { ...merged, maxClearedMonsterLevel: monsterLevel } : merged;
        this.unlockCache = { version: this.version, chapter, monsterLevel, context: resolved };
        return resolved;
    }

    get playerCampId(): number {
        return this.deps.slgRepository?.campId ?? 0;
    }

    get playerBaseHexId(): number {
        const campId = this.playerCampId;
        const city = campId > 0 ? this.worldInstance.cities.get(campId) : undefined;
        return city ? city.anchorHexId : this.worldInstance.playerBase.hexId;
    }

    get adventureChapter(): number {
        return this.deps.adventureChapter();
    }

    get resourceIcons(): ReadonlyMap<BigMapResType, string> {
        return this.config.resourceIcons;
    }

    get buildingConfigs(): ReadonlyMap<number, IBigMapBuildingConfig> {
        return this.config.buildings;
    }

    get campConfigs(): ReadonlyMap<number, IBigMapCampConfig> {
        return this.config.camps;
    }

    refreshUnlockContext(): void {
        this.emit();
    }

    private emit(): void {
        if (this.scope.disposed) return;
        this.version += 1;
        for (const listener of this.listeners) listener();
    }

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

    tick(notify = true): void {
        if (this.isServerBase) {
            if (notify) this.emit();
            return;
        }
        const result = bigMapTick(this.config, this.data.base, this.deps.now());
        this.applyBase(result.state);
        const snapshotted = this.refreshDaySnapshot();
        if (result.completed.length > 0 || snapshotted) this.persist();

        if (notify || snapshotted) this.emit();
    }

    private refreshDaySnapshot(): boolean {
        const now = this.deps.now();
        if (!bigMapSnapshotDue(this.config.schedule, now, this.data.snapshot)) return false;
        const snapshot = buildBigMapDaySnapshot(
            this.config.schedule,
            now,
            this.data.battle,
            (cityId) => {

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

    daySnapshot(): IBigMapDaySnapshot | null {
        return this.data.snapshot;
    }

    staminaAmount(): number {
        return this.resourceBar().find((item) => item.type === BigMapResType.Stamina)?.amount ?? 0;
    }

    resourceBar(): readonly IBigMapResourceView[] {
        const pending = bigMapPendingHarvest(this.config, this.data.base);
        const perHour = bigMapProducePerHour(this.config, this.data.base);

        const bag = this.isServerBase ? this.deps.itemCounts?.() ?? null : null;
        return BIGMAP_RES_ORDER.map((type) => {
            const config = this.config.resources.get(type);
            const itemId = config?.itemId ?? 0;
            const fromBag = bag !== null && itemId > 0;
            const amount = fromBag
                ? Math.max(0, bag.get(String(itemId)) ?? 0)

                : type === BigMapResType.Stamina
                    ? Math.floor(this.data.base.stamina)
                    : Math.floor(this.data.base.res[type]);
            return {

                amountKnown: !this.isServerBase || (bag !== null && itemId > 0),
                type,
                name: config?.name ?? type,
                amount,

                cap: fromBag ? Number.NaN : bigMapResCap(this.config, this.data.base, type),
                pending: Math.floor(pending[type]),
                perHour: perHour[type],
            };
        });
    }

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

    plotCells(): readonly IBigMapPlotCellView[] {
        return this.basePresenter.plotCells();
    }

    plotAnchorHexId(hexId: number): number {
        return this.basePresenter.plotAnchorHexId(hexId);
    }

    unlockedPlotHexIds(): readonly number[] {
        return this.basePresenter.unlockedPlotHexIds();
    }

    plotGrid(): { readonly rows: number; readonly cols: number } {
        return { rows: this.config.queue.plotRows, cols: this.config.queue.plotCols };
    }

    needsMainPlacement(): boolean {
        return this.basePresenter.needsMainPlacement();
    }

    placeableHexIds(buildingId: number): readonly number[] {
        return this.basePresenter.placeableHexIds(buildingId);
    }

    moveableHexIds(instanceId: number): readonly number[] {
        return this.basePresenter.moveableHexIds(instanceId);
    }

    plotDetail(hexId: number): IBigMapPlotDetailView | null {
        return this.basePresenter.plotDetail(hexId);
    }

    buildMenu(): readonly IBigMapBuildEntryView[] {
        return this.basePresenter.buildMenu();
    }

    upgradeUnlocked(): boolean {
        return this.basePresenter.upgradeUnlocked();
    }

    queues(): readonly IBigMapQueueView[] {
        return this.basePresenter.queues();
    }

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

        return repository.collect(ids);
    }

    async requestUnlockBuildQueue(): Promise<IBigMapActionFeedback> {
        const repository = this.deps.slgRepository;
        return repository ? repository.unlockQueue(this.base.queueUnlocked + 1) : this.unlockBuildQueue();
    }

    canCollectBuilding(buildingId: number): boolean { return this.isServerBase && this.serverBaseReady && this.resourceBuildingIds.has(buildingId); }
    collectableBuildingIds(): ReadonlySet<number> {
        return this.isServerBase && this.serverBaseReady ? this.resourceBuildingIds : EMPTY_BUILDING_IDS;
    }
    private isResourceBuilding(buildingId: number): boolean { return this.resourceBuildingIds.has(buildingId); }

    async refreshVisibleCamps(campIds: readonly number[]): Promise<void> {
        if (this.scope.disposed || !this.deps.campRepository) return;
        const ids = campIds.filter((id) => this.worldInstance.cities.has(id));
        const repository = this.deps.campRepository;

        await Promise.all([
            ...ids.filter((id) => this.deps.rankProvider && !this.rankBoards.has(id))
                .map((id) => this.refreshCityRank(id)),
            repository.refreshSimple(ids, true).then((loaded) => {
                if (!this.scope.disposed && loaded) this.emit();
            }),
            repository.refreshRolesFor(ids).then((loaded) => {
                if (this.scope.disposed || !loaded) return;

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

        if (!this.worldInstance.cities.has(campId)) {
            console.warn(`[BigMap] 据点 ${campId} 不在这张地图的城池里，跳过详情查询`,
                `已知城池数=${this.worldInstance.cities.size}`);
            return;
        }
        if (!force && this.campDetailStatuses.get(campId) === BigMapCampDetailStatus.Loading) return;
        const revision = (this.campDetailRevisions.get(campId) ?? 0) + 1;
        this.campDetailRevisions.set(campId, revision);
        const rolesCached = !force && repository.rolesOf(campId) !== null;
        this.campDetailStatuses.set(campId, BigMapCampDetailStatus.Loading);
        this.campRoleStatuses.set(campId, rolesCached ? BigMapCampRoleStatus.Ready : BigMapCampRoleStatus.Loading);
        this.emit();

        const [detailLoaded, rolesLoaded] = await Promise.all([
            repository.refreshDetail([campId], force),
            rolesCached ? Promise.resolve(true) : repository.refreshRoles(campId, force),
        ]);
        if (this.scope.disposed || this.campDetailRevisions.get(campId) !== revision) return;
        this.campDetailStatuses.set(campId, detailLoaded ? BigMapCampDetailStatus.Ready : BigMapCampDetailStatus.Failed);
        this.campRoleStatuses.set(campId, rolesLoaded ? BigMapCampRoleStatus.Ready : BigMapCampRoleStatus.Failed);
        this.emit();
    }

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

            void this.deps.slgRepository?.refreshGame(true);
            if (oldCampId > 0 && oldCampId !== campId) void this.refreshCampDetail(oldCampId, true);
            void this.refreshCampDetail(campId, true);
        }
        return result;
    }

    dispose(): void {
        this.scope.dispose();
    }

    cityTimeline(): IBigMapCityTimeline {
        return this.campPresenter.cityTimeline();
    }

    cityRankBoard(cityId: number): IBigMapCityRankBoard {
        return this.campPresenter.cityRankBoard(cityId);
    }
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

    cityView(cityId: number): IBigMapCityView | null {
        return this.campPresenter.cityView(cityId);
    }

    allCityViews(): readonly IBigMapCityView[] {
        return this.campPresenter.allCityViews();
    }

    monsterView(instanceId: number): IBigMapMonsterView | null {
        return this.campPresenter.monsterView(instanceId);
    }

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
        return this.requestServerBattle({ battleType: ZC_BATTLE_TYPE_SLG_CAMP, targetConfigId: camp.campId });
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
        return this.requestServerBattle({ battleType: ZC_BATTLE_TYPE_SLG_MONSTER, targetConfigId: monster.id });
    }

    playerAttackReason(role: IBigMapCampRoleInfo | undefined): string {
        return this.campPresenter.playerAttackReason(role);
    }
    requestAttackPlayer(cityId: number, roleId: string): IBigMapAttackResult {
        const role = this.deps.campRepository?.rolesOf(cityId)?.find(item => item.roleId === roleId);
        const reason = this.playerAttackReason(role);
        if (!role || reason) return { ok: false, message: reason };
        return this.requestServerBattle({ battleType: ZC_BATTLE_TYPE_SLG_PLAYER, roleId, pos: role.pos });
    }

    private requestServerBattle(battle: NonNullable<IBigMapAttackResult['battle']>): IBigMapAttackResult {
        if (!this.deps.canRequestBattle) return { ok: false, message: BIGMAP_BATTLE_TEXT.unavailable };
        this.isStartingBattle = true;
        this.emit();
        return { ok: true, message: '', battle };
    }

    finishBattleRequest(): void {
        this.isStartingBattle = false;
        this.emit();
    }

    attackCity(cityId: number): IBigMapActionFeedback {

        if (this.deps.campRepository) return { ok: false, message: BIGMAP_CAMP_QUERY_TEXT.attackUnavailable };
        const city = this.config.cities.get(cityId);
        const view = this.cityView(cityId);
        if (!city || !view) return { ok: false, message: '城池不存在' };

        if (!view.canAttack) return { ok: false, message: view.attackReason || '当前无法攻城' };
        const outcome = bigMapAttackCity(
            this.config, this.data.base, this.data.battle, city, view.distance,
            {
                adventureChapter: this.deps.adventureChapter(),
                openDay: this.deps.openDay,

                attackers: view.attackerCount,
                rank: view.playerRank,

                playerCampId: this.playerCampId,
            },
        );
        if (!outcome.ok || !outcome.base || !outcome.progress) {
            return { ok: false, message: outcome.reason };
        }
        this.applyBase(outcome.base);
        this.applyBattle(outcome.progress);
        this.persist();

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

    distanceFromBase(hexId: number): number {
        return bigMapHexDistance(
            this.worldInstance.rows, this.worldInstance.cols,
            this.playerBaseHexId, hexId,
        );
    }

    mainInstanceId(): number {
        return bigMapMainBuilding(this.config, this.data.base)?.instanceId ?? 0;
    }

    resetSave(): IBigMapActionFeedback {
        if (this.isServerBase) return { ok: false, message: '联机基地不能重置运行时状态' };
        const fresh = parseBigMapSave(null, this.config, this.deps.now()).save;
        this.data = fresh;
        this.persist();
        this.emit();
        return { ok: true, message: '基地已重置' };
    }
}
