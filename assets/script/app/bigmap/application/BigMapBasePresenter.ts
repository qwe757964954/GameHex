import {
    bigMapBuildingCountWithQueue,
    bigMapCanAfford,
    bigMapCanMove,
    bigMapCanPlace,
    bigMapCanUpgrade,
    bigMapMissingResList,
    buildBigMapBaseIndex,
    type IBigMapBaseIndex,
    type IBigMapPlotFootprint,
} from '../model/BigMapBase';
import { bigMapBuildingUnlock, bigMapUpgradeUnlock, type IBigMapUnlockContext } from '../model/BigMapUnlock';
import { BigMapQueueState, type IBigMapBaseState, type IBigMapBuildingConfig, type IBigMapConfig } from '../model/BigMapTypes';
import { BIGMAP_ACTION_TEXT, bigMapRejectText } from './BigMapActionText';
import type {
    IBigMapBuildEntryView,
    IBigMapPlotCellView,
    IBigMapPlotDetailView,
    IBigMapQueueView,
} from './BigMapModel';

export interface IBigMapBasePresenterDeps {
    readonly config: IBigMapConfig;
    readonly now: () => number;
    readonly base: () => IBigMapBaseState;
    readonly isServerBase: () => boolean;
    readonly unlockContext: () => IBigMapUnlockContext;
}

export class BigMapBasePresenter {
    private baseIndexCache: { base: IBigMapBaseState; index: IBigMapBaseIndex } | null = null;
    private buildMenuCache: {
        base: IBigMapBaseState;
        context: IBigMapUnlockContext;
        server: boolean;
        rows: readonly IBigMapBuildEntryView[];
    } | null = null;

    constructor(private readonly deps: IBigMapBasePresenterDeps) {}

    dispose(): void {
        this.baseIndexCache = null;
        this.buildMenuCache = null;
    }

    plotCells(): readonly IBigMapPlotCellView[] {
        const config = this.deps.config;
        const base = this.deps.base();
        const rows = config.queue.plotRows;
        const cols = config.queue.plotCols;
        const index = this.baseIndex();
        const footprints = index.footprints;
        const buildingsByInstance = new Map<number, IBigMapBaseState['buildings'][number]>();
        for (const item of base.buildings) buildingsByInstance.set(item.instanceId, item);
        const queueByInstance = new Map<number, IBigMapBaseState['queues'][number]>();
        const queueByAnchor = new Map<number, IBigMapBaseState['queues'][number]>();
        for (const slot of base.queues) {
            if (slot.state !== BigMapQueueState.Building) continue;
            if (!queueByInstance.has(slot.instanceId)) queueByInstance.set(slot.instanceId, slot);
            if (slot.instanceId === 0 && slot.anchorHexId !== undefined && !queueByAnchor.has(slot.anchorHexId)) {
                queueByAnchor.set(slot.anchorHexId, slot);
            }
        }
        const views: IBigMapPlotCellView[] = [];
        const now = this.deps.now();
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < cols; column += 1) {
                const hexId = row * cols + column;
                const footprint = footprints.get(hexId);
                const anchorHexId = footprint?.anchorHexId ?? -1;
                const instance = footprint && footprint.instanceId !== 0
                    ? buildingsByInstance.get(footprint.instanceId)
                    : undefined;
                const queue = footprint && hexId === anchorHexId
                    ? (instance ? queueByInstance.get(instance.instanceId) : queueByAnchor.get(anchorHexId))
                    : undefined;
                const buildingId = footprint?.buildingId ?? 0;
                views.push({
                    hexId,
                    row,
                    column,
                    instanceId: instance?.instanceId ?? 0,
                    anchorHexId,
                    footprintHexIds: footprint ? index.footprintCells.get(anchorHexId) ?? [] : [],
                    buildingId,
                    name: config.buildings.get(buildingId)?.name ?? '',
                    resType: instance
                        ? config.produce.get(instance.buildingId)?.get(instance.level)?.resType ?? null
                        : null,
                    level: instance?.level ?? 0,
                    stored: Math.floor(instance?.stored ?? 0),
                    slot: queue && !instance ? 'constructing' : footprint ? 'building' : 'empty',
                    remainSeconds: queue ? Math.max(0, Math.ceil(queue.finishAt - now)) : 0,
                    progress: queue
                        ? Math.max(0, Math.min(1, 1 - Math.max(0, queue.finishAt - now)
                            / Math.max(1, queue.finishAt - queue.startAt)))
                        : 0,
                });
            }
        }
        return views;
    }

    plotAnchorHexId(hexId: number): number {
        return this.plotFootprints().get(hexId)?.anchorHexId ?? hexId;
    }

    unlockedPlotHexIds(): readonly number[] {
        return this.baseIndex().unlockedHexIds;
    }

    needsMainPlacement(): boolean {
        const base = this.deps.base();
        const main = this.deps.config.mainBuildingId;
        if (base.buildings.some((item) => item.buildingId === main)) return false;
        return !base.queues.some((slot) => (
            slot.state === BigMapQueueState.Building && slot.buildingId === main
        ));
    }

    placeableHexIds(buildingId: number): readonly number[] {
        if (buildingId === 0) return [];
        const config = this.deps.config;
        const base = this.deps.base();
        const unlock = this.deps.unlockContext();
        const checkResources = !this.deps.isServerBase();
        const index = this.baseIndex();
        const ids: number[] = [];
        const total = config.queue.plotRows * config.queue.plotCols;
        for (let hexId = 0; hexId < total; hexId += 1) {
            if (index.footprints.has(hexId)) continue;
            if (bigMapCanPlace(config, base, unlock, buildingId, hexId, checkResources, index).ok) {
                ids.push(hexId);
            }
        }
        return ids;
    }

    moveableHexIds(instanceId: number): readonly number[] {
        if (instanceId === 0) return [];
        const config = this.deps.config;
        const base = this.deps.base();
        const index = this.baseIndex();
        const ids: number[] = [];
        const total = config.queue.plotRows * config.queue.plotCols;
        for (let hexId = 0; hexId < total; hexId += 1) {
            if (index.footprints.has(hexId)) continue;
            if (bigMapCanMove(config, base, instanceId, hexId, index).ok) ids.push(hexId);
        }
        return ids;
    }

    plotDetail(hexId: number): IBigMapPlotDetailView | null {
        const config = this.deps.config;
        const base = this.deps.base();
        const anchor = this.plotAnchorHexId(hexId);
        const instance = base.buildings.find((building) => building.hexId === anchor);
        const queue = base.queues.find((slot) => slot.state === BigMapQueueState.Building
            && (instance ? slot.instanceId === instance.instanceId : slot.anchorHexId === anchor));
        const buildingId = instance?.buildingId ?? queue?.buildingId;
        if (buildingId === undefined) return null;
        const level = instance?.level ?? 0;
        const targetLevel = queue?.targetLevel ?? level + 1;
        const cost = config.levels.get(buildingId)?.get(targetLevel);
        const now = this.deps.now();
        const preview = instance
            ? bigMapCanUpgrade(config, base, this.deps.unlockContext(), instance.instanceId, !this.deps.isServerBase())
            : null;
        const previewReject = preview === null ? null : preview.reject;
        const remainSeconds = queue ? Math.max(0, Math.ceil(queue.finishAt - now)) : 0;
        const produceNow = config.produce.get(buildingId)?.get(level);
        const produceNext = config.produce.get(buildingId)?.get(targetLevel);
        const produceCap = produceNow?.produceCap ?? produceNext?.produceCap ?? 0;
        const stored = Math.floor(instance?.stored ?? 0);
        const preBuild = (cost?.preBuild ?? []).map((pre) => {
            const built = base.buildings.find((item) => item.buildingId === pre.id);
            return {
                buildingId: pre.id,
                name: config.buildings.get(pre.id)?.name ?? '前置建筑',
                level: pre.level,
                done: (built?.level ?? 0) >= pre.level,
            };
        });
        return {
            name: config.buildings.get(buildingId)?.name ?? '', buildingId,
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
            missing: cost ? bigMapMissingResList(config, base, cost) : [],
        };
    }

    buildMenu(): readonly IBigMapBuildEntryView[] {
        const base = this.deps.base();
        const context = this.deps.unlockContext();
        const server = this.deps.isServerBase();
        const cached = this.buildMenuCache;
        if (cached && cached.base === base && cached.context === context && cached.server === server) {
            return cached.rows;
        }
        const config = this.deps.config;
        const groups = new Map<number, IBigMapBuildingConfig[]>();
        for (const building of Array.from(config.buildings.values()).sort((a, b) => a.sort - b.sort || a.id - b.id)) {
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
            let candidate: IBigMapBuildingConfig | null = null;
            for (const member of members) {
                const built = bigMapBuildingCountWithQueue(base, member.id);
                count += built;
                maxOwnNum += member.maxOwnNum;
                for (const instance of base.buildings) {
                    if (instance.buildingId === member.id) level = Math.max(level, instance.level);
                }
                // 同类建筑按配置顺序推进：先取「下一座未满上限」的建筑，再判它是否解锁；
                // 不能跳过被锁的前置建筑去拿后面已解锁的 id（否则列表显示可建、提交却被服务端拒绝）。
                if (!candidate && built < member.maxOwnNum) candidate = member;
            }
            if (candidate) {
                const unlock = bigMapBuildingUnlock(candidate, context);
                if (unlock.unlocked) nextId = candidate.id;
                else lockedReason = unlock.reason;
            }
            const cost = config.levels.get(nextId || head.id)?.get(1);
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
                affordable: cost ? server || bigMapCanAfford(base, cost) : false,
            });
        }
        this.buildMenuCache = { base, context, server, rows };
        return rows;
    }

    upgradeUnlocked(): boolean {
        return bigMapUpgradeUnlock(this.deps.config, this.deps.unlockContext()).unlocked;
    }

    queues(): readonly IBigMapQueueView[] {
        const config = this.deps.config;
        const base = this.deps.base();
        const now = this.deps.now();
        const max = config.queue.maxBuildQueue;
        const unlocked = Math.min(Math.max(0, base.queueUnlocked), max);
        return base.queues.slice(0, max).map((slot) => {
            const locked = slot.slotIndex >= unlocked;
            const busy = !locked && slot.state === BigMapQueueState.Building;
            const total = Math.max(1, slot.finishAt - slot.startAt);
            const remain = Math.max(0, slot.finishAt - now);
            return {
                slotIndex: slot.slotIndex,
                busy,
                locked,
                name: busy ? (config.buildings.get(slot.buildingId)?.name ?? '') : '',
                targetLevel: slot.targetLevel,
                remainSeconds: Math.ceil(remain),
                totalSeconds: total,
                progress: busy ? Math.min(1, Math.max(0, 1 - remain / total)) : 0,
            };
        });
    }

    private baseIndex(): IBigMapBaseIndex {
        const base = this.deps.base();
        const cached = this.baseIndexCache;
        if (cached && cached.base === base) return cached.index;
        const index = buildBigMapBaseIndex(this.deps.config, base);
        this.baseIndexCache = { base, index };
        return index;
    }

    private plotFootprints(): ReadonlyMap<number, IBigMapPlotFootprint> {
        return this.baseIndex().footprints;
    }
}

function groupName(name: string): string {
    const trimmed = name.replace(/[-_\s]*\d+$/, '').trim();
    return trimmed || name;
}
