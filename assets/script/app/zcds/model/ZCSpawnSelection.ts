import { hexGridDistance } from '../../../core/hex/HexGridLayout';
import type { ZCMatchConfig, ZCMatchMap } from './ZCMatchConfig';
import { drawZCNeutralResourceItem, isZCTowerResourceGroup, previewZCNeutralResourceItem, ZCNeutralResourceType } from './ZCNeutralResourceGroup';
import {
    defaultZCSectionAt,
    ownersForPlayerCount,
    type ZCDepth,
    type ZCMapResolvedResource,
    type ZCMapResourcePoint,
    ZCOwner,
    type ZCPlayerCount,
    type ZCSection, ZCCityMode,
} from './ZCMapConfig';

const ZC_SPAWN_SELECTION_SECONDS = 10;
const ZC_SPAWN_COMPRESSED_SECONDS = 3;
const ZC_SPAWN_AI_MIN_DELAY_SECONDS = 4;
const ZC_SPAWN_AI_MAX_DELAY_SECONDS = 6;
const ZC_SPAWN_AI_FOLLOW_DELAY_SECONDS = 1;

export interface ZCSpawnOwnerSelection {
    selectedHexId: number | null;
    confirmedHexId: number | null;
    invalidReason: string | null;
}

export interface ZCSpawnSelectionSnapshot {
    readonly elapsedSeconds: number;
    readonly remainingSeconds: number;
    readonly finished: boolean;
    readonly selections: Readonly<Record<ZCOwner, Readonly<ZCSpawnOwnerSelection>>>;
}

export interface ZCSpawnSelectionResult {
    readonly homes: Readonly<Record<ZCOwner, number>>;
    readonly resolvedResources: readonly ZCMapResolvedResource[];
}

export interface ZCSpawnActionResult {
    ok: boolean;
    message: string;
}

export class ZCSpawnSelection {
    private readonly owners: readonly ZCOwner[];
    private readonly resourceByHex = new Map<number, ZCMapResourcePoint>();
    private readonly states: Record<ZCOwner, ZCSpawnOwnerSelection>;
    private readonly aiConfirmAt = new Map<ZCOwner, number>();
    private readonly homeRegionCells = new Map<number, Set<number>>();
    private readonly usesDepthRegionsForHomeSelection: boolean;

    private readonly hasPaintedSections: boolean;
    private elapsed = 0;
    private remaining = ZC_SPAWN_SELECTION_SECONDS;
    private completed = false;
    private finalResult: ZCSpawnSelectionResult | null = null;

    private revisionValue = 0;

    constructor(
        readonly map: ZCMatchMap,
        private readonly random: () => number = Math.random,
        private readonly ownerDefenceTowers?: ZCMatchConfig['ownerDefenceTowers'],
    ) {
        if ((map.cityMode ?? ZCCityMode.Fixed) !== 'select') throw new Error('只有自选主城地图才能进入选点阶段');
        this.owners = ownersForPlayerCount(map.playerCount ?? 2);
        this.hasPaintedSections = (map.sections ?? []).some((section) => section > 0);
        this.usesDepthRegionsForHomeSelection = !!map.regions?.length;
        for (const region of map.regions ?? []) {
            const cells = this.homeRegionCells.get(region.section);
            if (cells) {
                region.cells.forEach((cell) => cells.add(cell));
            } else {
                this.homeRegionCells.set(region.section, new Set(region.cells));
            }
        }
        this.states = Object.fromEntries(this.owners.map((owner) => [owner, {
            selectedHexId: null,
            confirmedHexId: null,
            invalidReason: null,
        }])) as Record<ZCOwner, ZCSpawnOwnerSelection>;
        for (const point of map.resourcePoints ?? []) {
            this.resourceByHex.set(point.row * map.columns + point.column, point);
        }
        const ownerWithoutSpawnCells = this.owners.find((owner) => this.legalHexes(owner, false).length === 0);
        if (ownerWithoutSpawnCells) throw new Error(`${ownerWithoutSpawnCells} 未配置可选主城区域`);
        for (const owner of this.owners.slice(1)) {
            const delay = ZC_SPAWN_AI_MIN_DELAY_SECONDS
                + this.clampedRandom() * (ZC_SPAWN_AI_MAX_DELAY_SECONDS - ZC_SPAWN_AI_MIN_DELAY_SECONDS);
            this.aiConfirmAt.set(owner, delay);
        }
        for (const owner of this.owners) {
            if (!this.legalHexes(owner, false).length) throw new Error(`${owner} 所属分区没有合法出生格`);
        }

        this.states.player.selectedHexId = this.defaultHexFor(ZCOwner.Player);
    }

    get snapshot(): ZCSpawnSelectionSnapshot {
        return {
            elapsedSeconds: this.elapsed,
            remainingSeconds: this.remaining,
            finished: this.completed,
            selections: this.states,
        };
    }

    get result(): ZCSpawnSelectionResult | null { return this.finalResult; }

    get revision(): number { return this.revisionValue; }

    isResourcePoint(hexId: number): boolean { return this.resourceByHex.has(hexId); }

    baseNeighborIds(owner: ZCOwner): readonly number[] {
        const hexId = this.states[owner]?.selectedHexId ?? null;
        if (hexId === null) return [];
        return this.map.hexes[hexId]?.neighbors ?? [];
    }

    isPlacing(owner: ZCOwner): boolean {
        const state = this.states[owner];
        return !this.completed && state !== undefined
            && state.confirmedHexId === null && state.selectedHexId !== null;
    }

    resourceItemIdAt(hexId: number): number | null {
        const point = this.resourceByHex.get(hexId);
        if (!point) return null;
        return previewZCNeutralResourceItem(point.groupId)?.id ?? null;
    }

    regionSectionOf(hexId: number): ZCSection {
        const painted = this.map.sections?.[hexId] ?? 0;
        if (painted > 0) return painted;
        if (this.hasPaintedSections) return 0;
        const hex = this.map.hexes[hexId];
        if (!hex) return 0;
        return defaultZCSectionAt(
            this.owners.length as ZCPlayerCount, this.map.rows, this.map.columns, hex.row, hex.column,
        );
    }

    regionOwnerOf(hexId: number): ZCOwner | null {
        const section = this.regionSectionOf(hexId);
        return section >= 1 && section <= this.owners.length ? this.owners[section - 1] : null;
    }

    private outsideOwnRegion(owner: ZCOwner, hexId: number): boolean {
        const section = this.regionSectionOf(hexId);
        return section !== 0 && section !== this.owners.indexOf(owner) + 1;
    }

    invalidReason(owner: ZCOwner, hexId: number): string | null {
        const hex = this.map.hexes[hexId];
        if (!hex?.playable) return '该位置不可通行';
        if (this.resourceByHex.has(hexId)) return '资源点位所在格不可放置主城';
        if (this.outsideOwnRegion(owner, hexId)) return '不能放置到对方的区域';
        const section = this.owners.indexOf(owner) + 1;
        const regionReason = this.homeRegionInvalidReason(section, hexId);
        if (regionReason) return regionReason;
        for (const other of this.owners) {
            if (other === owner) continue;
            const confirmed = this.states[other].confirmedHexId;
            if (confirmed === null) continue;

            if (this.hexDistance(hexId, confirmed) <= (this.map.spacing?.homeMinDistance ?? 2)) {
                return '与已确认主城距离过近';
            }
        }
        return null;
    }

    select(owner: ZCOwner, hexId: number): ZCSpawnActionResult {
        if (this.completed) return this.fail('选点阶段已经结束');
        const state = this.states[owner];
        if (!state) return this.fail('该席位不在本局中');
        if (state.confirmedHexId !== null) return this.fail('主城位置已经锁定');
        const reason = this.invalidReason(owner, hexId);
        if (reason) return this.fail(reason);
        if (state.selectedHexId !== hexId) {
            state.selectedHexId = hexId;
            this.revisionValue += 1;
        }
        state.invalidReason = null;
        return this.success('已选择主城位置');
    }

    confirm(owner: ZCOwner): ZCSpawnActionResult {
        if (this.completed) return this.fail('选点阶段已经结束');
        const state = this.states[owner];
        if (!state) return this.fail('该席位不在本局中');
        if (state.confirmedHexId !== null) return this.success('主城位置已经锁定');
        if (state.selectedHexId === null) return this.fail('请先在地图上选择落点');
        const reason = this.invalidReason(owner, state.selectedHexId);
        state.invalidReason = reason;
        if (reason) return this.fail(`${reason}，请重新选择`);

        const firstConfirmation = !this.owners.some((candidate) => this.states[candidate].confirmedHexId !== null);
        state.confirmedHexId = state.selectedHexId;
        state.invalidReason = null;
        this.revisionValue += 1;
        if (firstConfirmation) this.remaining = Math.min(this.remaining, ZC_SPAWN_COMPRESSED_SECONDS);
        if (owner === ZCOwner.Player) {
            for (const ai of this.owners.slice(1)) {
                if (this.states[ai].confirmedHexId === null) {
                    this.aiConfirmAt.set(ai, Math.min(
                        this.aiConfirmAt.get(ai) ?? Infinity,
                        this.elapsed + ZC_SPAWN_AI_FOLLOW_DELAY_SECONDS,
                    ));
                }
            }
        }
        this.refreshSelectedValidity();
        this.finishIfReady();
        return this.success('主城位置已确认');
    }

    tick(dt: number): void {
        if (this.completed || !(dt > 0)) return;
        const step = Math.min(dt, this.remaining);
        this.elapsed += step;
        this.remaining = Math.max(0, this.remaining - step);

        for (const owner of this.owners.slice(1)) {
            if (this.states[owner].confirmedHexId !== null) continue;
            if (this.elapsed + 1e-9 < (this.aiConfirmAt.get(owner) ?? Infinity)) continue;
            this.autoConfirm(owner);
            if (this.completed) return;
        }
        if (this.remaining <= 0) {

            for (const owner of this.owners) {
                if (this.states[owner].confirmedHexId === null) this.autoConfirm(owner);
            }
            this.remaining = 0;
            this.finishIfReady();
        }
    }

    legalHexes(owner: ZCOwner, applyConfirmedSpacing = true): number[] {
        return this.map.hexes
            .filter((hex) => hex.playable)
            .map((hex) => hex.id)
            .filter((id) => applyConfirmedSpacing
                ? this.invalidReason(owner, id) === null
                : this.baseInvalidReason(owner, id) === null);
    }

    private defaultHexFor(owner: ZCOwner): number | null {
        const declared = this.map.homes?.[this.owners.indexOf(owner)];
        if (declared !== undefined && declared !== null && declared >= 0
            && this.invalidReason(owner, declared) === null) return declared;
        const legal = this.legalHexes(owner, false);
        return legal.length ? legal[0] : null;
    }

    private baseInvalidReason(owner: ZCOwner, hexId: number): string | null {
        const hex = this.map.hexes[hexId];
        if (!hex?.playable) return '该位置不可通行';
        if (this.resourceByHex.has(hexId)) return '资源点位不可选';
        if (this.outsideOwnRegion(owner, hexId)) return '不能放置到对方的区域';
        const section = this.owners.indexOf(owner) + 1;
        return this.homeRegionInvalidReason(section, hexId);
    }

    private homeRegionInvalidReason(section: number, hexId: number): string | null {
        if (this.usesDepthRegionsForHomeSelection) {
            const candidates = this.homeRegionCells.get(section);
            if (!candidates?.size) return '本区未配置前 / 中 / 后区域';
            return candidates.has(hexId) ? null : '该位置不在本方前 / 中 / 后区域内';
        }
        const legacyGroups = this.map.homeCandidates;
        const legacyCandidates = legacyGroups?.find((entry) => entry.section === section)?.cells;
        if (legacyGroups?.length && !legacyCandidates) return '本区未配置主城候选范围';
        if (!legacyCandidates) return '本区未配置前 / 中 / 后区域';
        return !legacyCandidates.includes(hexId) ? '该位置不在主城候选范围内' : null;
    }

    private autoConfirm(owner: ZCOwner): void {
        const state = this.states[owner];
        const selected = state.selectedHexId;
        if (selected === null || this.invalidReason(owner, selected) !== null) {

            const fallback = this.map.homes?.[this.owners.indexOf(owner)];
            if (fallback !== undefined && fallback !== null && fallback >= 0 && this.invalidReason(owner, fallback) === null) {
                state.selectedHexId = fallback;
            } else {
                const legal = this.legalHexes(owner);
                if (!legal.length) throw new Error(`${owner} 没有满足主城间距约束的合法出生格`);
                state.selectedHexId = legal[Math.min(legal.length - 1, Math.floor(this.clampedRandom() * legal.length))];
            }
            this.revisionValue += 1;
        }
        this.confirm(owner);
    }

    private refreshSelectedValidity(): void {
        for (const owner of this.owners) {
            const state = this.states[owner];
            if (state.confirmedHexId !== null || state.selectedHexId === null) continue;
            state.invalidReason = this.invalidReason(owner, state.selectedHexId);
        }
    }

    private finishIfReady(): void {
        if (this.completed || this.owners.some((owner) => this.states[owner].confirmedHexId === null)) return;
        const homes = Object.fromEntries(this.owners.map((owner) => [owner, this.states[owner].confirmedHexId])) as Record<ZCOwner, number>;
        const map = { ...this.map, homes: this.owners.map(owner => homes[owner]) };
        this.finalResult = { homes, resolvedResources: resolveZCMapResources(map, this.random, this.ownerDefenceTowers) };
        this.completed = true;

        this.revisionValue += 1;
    }

    private hexDistance(fromId: number, toId: number): number {
        if (fromId === toId) return 0;
        const seen = new Set<number>([fromId]);
        const queue = [{ id: fromId, distance: 0 }];
        for (let head = 0; head < queue.length; head += 1) {
            const current = queue[head];
            for (const next of this.map.hexes[current.id]?.neighbors ?? []) {
                if (seen.has(next)) continue;
                if (next === toId) return current.distance + 1;
                seen.add(next);
                queue.push({ id: next, distance: current.distance + 1 });
            }
        }
        return Infinity;
    }

    private clampedRandom(): number {
        const value = this.random();
        return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999999, value)) : 0;
    }

    private success(message: string): ZCSpawnActionResult { return { ok: true, message }; }
    private fail(message: string): ZCSpawnActionResult { return { ok: false, message }; }
}

export function resolveZCMapResources(
    map: ZCMatchMap, random: () => number, ownerDefenceTowers?: ZCMatchConfig['ownerDefenceTowers'],
): ZCMapResolvedResource[] {
    const resolved = (map.resolvedResources ?? []).map(point => ({ ...point }));
    if (map.resolvedResources !== undefined && !map.clientTowerPointsPending) return resolved;
    const occupied = new Set(resolved.map(point => point.hexId));
    const monsters = new Map<number, number>();
    for (const point of map.resourcePoints ?? []) {
        const hexId = point.row * map.columns + point.column;
        const towerGroup = isZCTowerResourceGroup(point.groupId);
        if (occupied.has(hexId) || map.resolvedResources !== undefined && !towerGroup) continue;

        const towerIds = towerGroup && ownerDefenceTowers
            ? towerIdsAt(map, point, ownerDefenceTowers) : undefined;
        const item = drawZCNeutralResourceItem(point.groupId, random, towerIds);
        if (!item || item.resourceType === ZCNeutralResourceType.Portal && (map.playerCount ?? 2) !== 2) continue;
        if (item.resourceType === ZCNeutralResourceType.Tower && item.towerId === undefined) continue;
        const depth = point.depth ?? depthForZCResource(map, hexId);
        resolved.push({
            hexId,
            section: point.section ?? sectionForZCResource(map, hexId),
            ...(depth === undefined ? {} : { depth }),
            itemId: item.resourceType === ZCNeutralResourceType.Monster ? monsters.get(point.groupId) ?? item.id : item.id,
        });
        if (item.resourceType === ZCNeutralResourceType.Monster && !monsters.has(point.groupId)) monsters.set(point.groupId, item.id);
    }
    return resolved;
}

function towerIdsAt(
    map: ZCMatchMap, point: ZCMapResourcePoint, rosters: NonNullable<ZCMatchConfig['ownerDefenceTowers']>,
): ReadonlySet<number> {
    const homes = map.homes?.length ? map.homes : [map.playerHomeId, map.enemyHomeId];
    const owners = ownersForPlayerCount(map.playerCount ?? 2);
    let nearestHome = Number.POSITIVE_INFINITY;
    let nearestDistance = Number.POSITIVE_INFINITY;
    let owner: ZCOwner | undefined;
    for (const [index, homeId] of homes.entries()) {
        const home = map.hexes[homeId];
        if (!home) continue;
        const distance = hexGridDistance(point, home);

        if (distance > nearestDistance || distance === nearestDistance && homeId >= nearestHome) continue;
        nearestHome = homeId;
        nearestDistance = distance;
        owner = owners[index];
    }
    return new Set((owner === undefined ? [] : rosters[owner] ?? []).map(tower => tower.towerId));
}

function sectionForZCResource(map: ZCMatchMap, hexId: number): number {
    const explicit = map.sections?.[hexId];
    if (explicit !== undefined) return explicit;
    const owner = map.owners[hexId];
    const index = ownersForPlayerCount(map.playerCount ?? 2).indexOf(owner as ZCOwner);
    return index < 0 ? 0 : index + 1;
}

function depthForZCResource(map: ZCMatchMap, hexId: number): ZCDepth | undefined {
    return map.regions?.find((region) => region.cells.includes(hexId))?.depth;
}

export function resolveZCSpawnMatchConfig(
    source: ZCMatchConfig,
    result: ZCSpawnSelectionResult,
): ZCMatchConfig {
    const owners = ownersForPlayerCount(source.map.playerCount ?? 2);
    const homes = owners.map((owner) => result.homes[owner]);
    if (homes.some((id) => !Number.isInteger(id) || !source.map.hexes[id]?.playable)) {
        throw new Error('选点结果包含无效主城格');
    }
    const map: ZCMatchMap = {
        ...source.map,
        cityMode: ZCCityMode.Fixed,
        homes,
        playerHomeId: homes[0],
        enemyHomeId: homes[1],
        resolvedResources: result.resolvedResources,
        clientTowerPointsPending: undefined,
    };
    return { ...source, map };
}
