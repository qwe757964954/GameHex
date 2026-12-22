import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCHexState, type ZCSnapshot, type ZCUnitState, ZCBuildingType, ZCTileState, ZCUnitBattleState } from '../ZCGameTypes';
import { sameSide, ZC_OWNER_ORDER, ZCOwner } from '../ZCMapConfig';
import type { ZCMapGeometry } from '../ZCMapGeometry';
import type { ZCMatchMap } from '../ZCMatchConfig';
import { neutralResourceItemOf, ZCNeutralResourceType } from '../ZCNeutralResourceGroup';

type Occupants = Partial<Record<ZCOwner, number>>;

const FOOTPRINT_SAMPLE_STEP = 2;

export class ZCCaptureSystem {
    private readonly occupants = new Map<number, Occupants>();

    private readonly occupantsPool: Occupants[] = [];

    private readonly previousFootX = new Map<number, number>();
    private readonly previousFootY = new Map<number, number>();

    private readonly supplied = new Map<ZCOwner, Set<number>>();
    private readonly supplyPool: Set<number>[] = [];
    private readonly supplyQueue: number[] = [];

    constructor(
        private readonly geometry: ZCMapGeometry,
        private readonly map: ZCMatchMap,
        private readonly rules: Readonly<ZCRuntimeRules>,
    ) {}

    beginStep(units: readonly ZCUnitState[]): void {
        this.previousFootX.clear();
        this.previousFootY.clear();
        for (const unit of units) {
            if (!isActive(unit)) continue;
            this.previousFootX.set(unit.id, unit.freeX);
            this.previousFootY.set(unit.id, unit.freeY);
        }
    }

    update(state: ZCSnapshot, dt: number, capture: (hex: ZCHexState, owner: ZCOwner) => void,
        monsterTerritory?: ReadonlySet<number>): void {
        this.collectFootprints(state.units);

        for (const set of this.supplied.values()) {
            set.clear();
            this.supplyPool.push(set);
        }
        this.supplied.clear();

        for (const hex of state.hexes) {
            const isMonsterTerritory = monsterTerritory?.has(hex.id) ?? false;
            if (!this.canBeCaptured(hex, isMonsterTerritory)) {
                this.clearProgress(hex);
                continue;
            }
            const occupants = this.occupants.get(hex.id);

            let presentCount = 0;
            let firstOwner: ZCOwner = ZC_OWNER_ORDER[0];
            let firstCount = 0;
            for (let oi = 0; oi < ZC_OWNER_ORDER.length; oi += 1) {
                const owner = ZC_OWNER_ORDER[oi];
                const count = occupants?.[owner] ?? 0;

                if (!(count > 0)) continue;
                if (presentCount === 0) { firstOwner = owner; firstCount = count; }
                else if (sameSide(this.map, firstOwner, owner)) {
                    firstCount += count;
                    continue;
                }
                presentCount += 1;
            }

            if (hex.state === ZCTileState.Ruins || isMonsterTerritory) {
                if (presentCount === 1) {
                    if (!sameSide(this.map, hex.owner, firstOwner)) capture(hex, firstOwner);
                    else if (hex.state === ZCTileState.Ruins && hex.owner !== 'neutral') capture(hex, hex.owner);
                    this.clearProgress(hex);
                }
                continue;
            }

            if (presentCount > 1) continue;
            if (presentCount === 0) {
                this.reduceProgress(hex, dt * this.rules.captureDecayMultiplier);
                continue;
            }

            const owner = firstOwner;
            const speed = this.speedMultiplier(firstCount);

            if (sameSide(this.map, hex.owner, owner)) {
                this.reduceProgress(hex, dt * speed * this.rules.captureDefendMultiplier);
                continue;
            }

            if (this.rules.captureRequireSupply && !this.supplied.has(owner)) {
                this.supplied.set(owner, this.suppliedHexes(state, owner));
            }
            const hasSupply = !this.rules.captureRequireSupply || this.hasSuppliedNeighbor(hex.id, owner);
            if (!hasSupply) {
                this.reduceProgress(hex, dt * this.rules.captureDecayMultiplier);
                continue;
            }

            if (hex.captureOwner && hex.captureOwner !== owner) {
                this.reduceProgress(hex, dt * speed * this.rules.captureDefendMultiplier);
                continue;
            }
            hex.captureOwner = owner;
            hex.captureSeconds = rounded(Math.min(
                this.rules.captureSeconds,
                hex.captureSeconds + dt * speed,
            ));
            if (hex.captureSeconds + 1e-9 < this.rules.captureSeconds) continue;
            capture(hex, owner);
            this.clearProgress(hex);
        }
    }

    reset(): void {
        this.occupants.clear();
        this.previousFootX.clear();
        this.previousFootY.clear();
        this.supplied.clear();
        this.supplyQueue.length = 0;
    }

    private collectFootprints(units: readonly ZCUnitState[]): void {
        for (const counts of this.occupants.values()) {

            for (let oi = 0; oi < ZC_OWNER_ORDER.length; oi += 1) counts[ZC_OWNER_ORDER[oi]] = undefined;
            this.occupantsPool.push(counts);
        }
        this.occupants.clear();
        for (const unit of units) {
            if (!isActive(unit)) continue;
            const fromX = this.previousFootX.get(unit.id) ?? unit.freeX;
            const fromY = this.previousFootY.get(unit.id) ?? unit.freeY;
            const dx = unit.freeX - fromX;
            const dy = unit.freeY - fromY;
            const samples = Math.max(1, Math.ceil(Math.hypot(dx, dy) / FOOTPRINT_SAMPLE_STEP));
            let previousHexId: number | null = null;
            for (let index = 0; index <= samples; index += 1) {
                const ratio = index / samples;
                const id = this.geometry.hexIdAt(fromX + dx * ratio, fromY + dy * ratio);
                if (id === null || id === previousHexId) continue;
                previousHexId = id;
                let counts = this.occupants.get(id);
                if (!counts) {
                    counts = this.occupantsPool.pop() ?? {};
                    this.occupants.set(id, counts);
                }
                counts[unit.owner] = (counts[unit.owner] ?? 0) + 1;
            }
        }
    }

    private hasSuppliedNeighbor(hexId: number, owner: ZCOwner): boolean {
        const supplied = this.supplied.get(owner);
        if (!supplied) return false;
        const neighbors = this.map.hexes[hexId].neighbors;
        for (let index = 0; index < neighbors.length; index += 1) {
            if (supplied.has(neighbors[index])) return true;
        }
        return false;
    }

    private suppliedHexes(state: ZCSnapshot, owner: ZCOwner): Set<number> {
        const ownerIndex = ZC_OWNER_ORDER.indexOf(owner);
        const homeId = this.map.homes?.[ownerIndex]
            ?? (owner === ZCOwner.Player ? this.map.playerHomeId : this.map.enemyHomeId);
        const supplied = this.supplyPool.pop() ?? new Set<number>();
        supplied.clear();
        if (state.hexes[homeId]?.owner !== owner) return supplied;
        supplied.add(homeId);
        const queue = this.supplyQueue;
        queue.length = 0;
        queue.push(homeId);
        for (let head = 0; head < queue.length; head += 1) {
            const neighbors = this.map.hexes[queue[head]].neighbors;
            for (let index = 0; index < neighbors.length; index += 1) {
                const neighborId = neighbors[index];
                if (supplied.has(neighborId)) continue;
                const neighbor = state.hexes[neighborId];

                if (neighbor.owner !== owner && (neighbor.owner !== 'neutral' || neighbor.building !== ZCBuildingType.None
                    || !(neighbor.wallHp <= 0)
                    || !this.allowsNeutralSupply(neighbor))) continue;
                supplied.add(neighborId);
                queue.push(neighborId);
            }
        }
        return supplied;
    }

    private allowsNeutralSupply(hex: ZCHexState): boolean {
        const type = neutralResourceItemOf(hex.neutralResourceId)?.resourceType;
        return type !== undefined && requiresResourceClaim(hex, type);
    }

    private speedMultiplier(count: number): number {
        return Math.min(
            this.rules.captureMaxSpeedMultiplier,
            1 + Math.max(0, count - 1) * this.rules.captureExtraUnitRate,
        );
    }

    private canBeCaptured(hex: ZCHexState, isMonsterTerritory: boolean): boolean {
        const type = neutralResourceItemOf(hex.neutralResourceId)?.resourceType;
        return hex.building === ZCBuildingType.None && hex.wallHp <= 0
            && (type !== ZCNeutralResourceType.Monster || isMonsterTerritory) && !requiresResourceClaim(hex, type);
    }

    private reduceProgress(hex: ZCHexState, amount: number): void {
        if (!hex.captureOwner || hex.captureSeconds <= 0) {
            this.clearProgress(hex);
            return;
        }
        hex.captureSeconds = rounded(Math.max(0, hex.captureSeconds - amount));
        if (hex.captureSeconds <= 1e-9) this.clearProgress(hex);
    }

    private clearProgress(hex: ZCHexState): void {
        hex.captureOwner = null;
        hex.captureSeconds = 0;
    }
}

function requiresResourceClaim(hex: ZCHexState, type: ZCNeutralResourceType | undefined): boolean {
    if (type === ZCNeutralResourceType.Horn) return true;
    if (type === ZCNeutralResourceType.Monster) return false;
    return hex.neutralResourceId != null && !hex.neutralFeature?.claimed;
}

function isActive(unit: ZCUnitState): boolean {
    return unit.hp > 0 && unit.battleState !== ZCUnitBattleState.Dead
        && Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY);
}

function rounded(value: number): number {
    return Math.round(value * 1e9) / 1e9;
}
