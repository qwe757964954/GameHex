import { ZCCombatTargetKind, ZCBuildingType, ZCUnitBattleState, type ZCCombatTarget, type ZCUnitState } from '../ZCGameTypes';
import { ZCDC_LOG_TARGET_SWITCH } from '../../ZCDCLogSwitch';
import type { ZCUnitDefinition } from '../ZCCombatCatalog';
import type { ZCMatchMap } from '../ZCMatchConfig';
import type { IZCModelServices } from './ZCModelServices';
import { isZCAwakeMonster } from '../ZCNeutralResourceGroup';
import { zcMonsterPosition } from './ZCNeutralFeatureSystem';
import { sweptCircleHitScalars } from './ZCProjectileSystem';
import { ZCPathWorkspace, ZCTargetingSystem, type ZCTargetingContext, type ZCTargetSelectionSink } from './ZCTargetingSystem';
import type { IZCUnitTargeting } from './ZCUnitSystem';

const STRUCTURE_TARGET_BODY_RADIUS = 80;

/** 脱战拉黑的过期时长：拉黑的本意是「换个目标打」，超过此时长强制解禁重新索敌，
 *  防止「拉黑 → 远离目标 → 永远回不到射程内」的死锁（塔防 boss 基地被毁后的贴边卡死）。 */
const DISENGAGE_EXPIRE_SECONDS = 6;

function iterableUnits(units: ReadonlyMap<number, ZCUnitState> | readonly ZCUnitState[]): Iterable<ZCUnitState> {
    return Array.isArray(units) ? units : (units as ReadonlyMap<number, ZCUnitState>).values();
}

export function zcTargetSwitchWatched(): boolean {
    return ZCDC_LOG_TARGET_SWITCH;
}

export enum ZCDashHit {
    Unit = 'unit',
    Wall = 'wall',
    Building = 'building',
}

export interface IZCDashHit {

    readonly kind: ZCDashHit.Unit | ZCDashHit.Wall | ZCDashHit.Building;
    readonly id: number;
    readonly x: number;
    readonly y: number;
}

interface IZCMutableDashHit {
    kind: ZCDashHit.Unit | ZCDashHit.Wall | ZCDashHit.Building;
    id: number;
    x: number;
    y: number;
}

export interface IZCUnitTargetingContext extends Pick<IZCModelServices, 'geometry' | 'effectiveDefinition' | 'unitPosition' | 'hex' | 'hasExposedWall'> {
    readonly map: ZCMatchMap;
    readonly units: ReadonlyMap<number, ZCUnitState>;
    readonly targeting: ZCTargetingContext;
    readonly combatDistanceScale: number;
    priorityMonster?(unit: ZCUnitState): number | null;
    hasFocusableMonster?(): boolean;
    baseDefinition(id: string): ZCUnitDefinition;
}

export class ZCUnitTargeting implements IZCUnitTargeting {
    private readonly pathWorkspace: ZCPathWorkspace;
    private readonly targetingContext: ZCTargetingContext;
    private readonly rankedNeighbors = new Map<number, readonly (readonly number[])[]>();
    private readonly stepCache = new Map<number, {
        atHex: number; goalHex: number; targetX: number; targetY: number; bodyRadius: number; step: number | null;
    }>();

    private readonly targetScratch = new Map<number, ZCCombatTarget>();
    private readonly selectionScratch: ZCTargetSelectionSink = { kind: ZCCombatTargetKind.Unit, id: 0 };
    private readonly selfPosition = { x: 0, y: 0 };
    private readonly targetPosition = { x: 0, y: 0 };
    private readonly candidatePosition = { x: 0, y: 0 };
    private readonly dashHitScratch: IZCMutableDashHit = { kind: ZCDashHit.Unit, id: 0, x: 0, y: 0 };
    private dashNearest = Infinity;
    private dashBestId = Infinity;
    private dashHit = false;
    private readonly observedTargets = new WeakMap<ZCUnitState, { kind: ZCCombatTarget['kind']; id: number } | null>();
    private readonly prioritySwitches = new WeakSet<ZCUnitState>();
    /** 拉黑时间戳（按单位记，首次在 acquire 里见到该条目时补记）：超时过期用。 */
    private readonly disengageStamps = new WeakMap<ZCUnitState, Map<number, number>>();

    constructor(private readonly context: IZCUnitTargetingContext) {
        this.pathWorkspace = new ZCPathWorkspace(context.map.hexes.length);

        this.targetingContext = Object.create(context.targeting) as ZCTargetingContext;
        Object.assign(this.targetingContext, {
            baseDefinition: context.targeting.baseDefinition ?? context.baseDefinition,
            canTargetUnit: (unit: ZCUnitState, candidate: ZCUnitState) =>
                !unit.disengagedUnitIds || !unit.disengagedUnitIds.includes(candidate.id)
                || (candidate.id === unit.hatredUnitId && this.context.targeting.now <= unit.hatredUntil),
        });
    }

    invalidateTerrain(): void {
        this.stepCache.clear();
    }

    invalidateStep(unitId: number): void {
        this.stepCache.delete(unitId);
    }

    removeUnit(id: number): void {
        this.stepCache.delete(id);
        this.targetScratch.delete(id);
        const units = this.context.units;
        if (units) {
            for (const u of iterableUnits(units)) {
                if (u && u.hatredUnitId === id) {
                    u.hatredUnitId = null;
                    u.hatredUntil = 0;
                }
            }
        }
    }

    reportTargetChange(unit: ZCUnitState): void {
        if (!ZCDC_LOG_TARGET_SWITCH) return;
        const previous = this.observedTargets.get(unit);
        const target = this.current(unit);
        const isPriority = this.prioritySwitches.delete(unit);
        if ((!previous && !target) || previous && target && previous.kind === target.kind && previous.id === target.id) return;
        let reason = previous ? 'score' : 'init';
        if (isPriority) reason = 'priority';
        else if (previous) {
            if (previous.kind === ZCCombatTargetKind.Unit) {
                const victim = this.context.units.get(previous.id);
                if (!victim || victim.hp <= 0) {
                    reason = 'dead';
                } else if (victim.owner === unit.owner
                    || (!this.context.effectiveDefinition(unit).canAttackAir
                        && this.context.baseDefinition(victim.unitId).flying)) {
                    reason = 'invalid';
                } else if (unit.disengagedUnitIds && unit.disengagedUnitIds.includes(previous.id)) {
                    reason = 'outOfRange';
                } else if (!target) {
                    reason = 'invalid';
                } else {
                    const oldPosition = this.context.unitPosition(victim, this.targetPosition);
                    const oldRadius = this.context.baseDefinition(victim.unitId).bodyRadius;
                    if (ZCTargetingSystem.isOutOfRange(
                        this.context.unitPosition(unit, this.selfPosition),
                        oldPosition,
                        this.attackReach(this.context.effectiveDefinition(unit), oldRadius),
                    )) {
                        reason = 'outOfRange';
                    }
                }
            } else {
                const hex = this.context.hex(previous.id);
                if (!hex || hex.hp <= 0) {
                    reason = 'dead';
                } else if (!target) {
                    reason = 'invalid';
                } else {
                    const oldPosition = this.context.targeting.hexPosition(previous.id);
                    if (ZCTargetingSystem.isOutOfRange(
                        this.context.unitPosition(unit, this.selfPosition),
                        oldPosition,
                        this.attackReach(this.context.effectiveDefinition(unit), STRUCTURE_TARGET_BODY_RADIUS),
                    )) {
                        reason = 'outOfRange';
                    }
                }
            }
        }
        this.observedTargets.set(unit, target ? { kind: target.kind, id: target.id } : null);
        console.info(`[索敌诊断] ${unit.owner}/${unit.unitId}#${unit.id} ${this.context.targeting.now.toFixed(2)}s`
            + ` ${previous ? `${previous.kind}:${previous.id}` : 'none'} → ${target ? `${target.kind}:${target.id}` : 'none'} ${reason}`);
    }

    acquire(unit: ZCUnitState): void {
        if (unit.disengagedUnitIds) this.pruneDisengaged(unit, unit.disengagedUnitIds);
        const previous = unit.targetUnitId;
        const monsterId = this.context.priorityMonster ? (this.context.priorityMonster(unit) ?? null) : null;
        let target = monsterId === null
            ? ZCTargetingSystem.acquire(unit, this.targetingContext, false, this.selectionScratch)
            : { kind: ZCCombatTargetKind.Building, id: monsterId };
        // 最后目标豁免：拉黑是为了换目标，全场敌人都被拉黑时无目标可换，清名单重新索敌，
        // 否则 acquire 恒 null → 永久 MoveForward 朝远端行军、贴边卡死。
        if (!target && unit.disengagedUnitIds?.length && this.everyEnemyDisengaged(unit)) {
            this.clearDisengage(unit);
            target = ZCTargetingSystem.acquire(unit, this.targetingContext, false, this.selectionScratch);
        }
        unit.targetUnitId = null;
        unit.targetWallHexId = null;
        unit.targetBuildingHexId = null;
        if (target) {
            if (target.kind === ZCCombatTargetKind.Unit) unit.targetUnitId = target.id;
            else if (target.kind === ZCCombatTargetKind.Wall) unit.targetWallHexId = target.id;
            else if (target.kind === ZCCombatTargetKind.Building) unit.targetBuildingHexId = target.id;
        }
        if (previous !== unit.targetUnitId) delete unit.chase;
    }

    /** 拉黑条目维护：目标死亡/回到射程内照旧解禁；条目超时（DISENGAGE_EXPIRE_SECONDS）
     *  强制过期。时间戳按「首次在 acquire 里见到」补记，快照恢复后重新计时。 */
    private pruneDisengaged(unit: ZCUnitState, blacklist: readonly number[]): void {
        const definition = this.context.effectiveDefinition(unit);
        const from = this.context.unitPosition(unit, this.selfPosition);
        const now = this.context.targeting.now;
        const stamps = this.disengageStamps.get(unit) ?? new Map<number, number>();
        this.disengageStamps.set(unit, stamps);
        unit.disengagedUnitIds = blacklist.filter(id => {
            const stampedAt = stamps.get(id);
            if (stampedAt === undefined) stamps.set(id, now);
            else if (now - stampedAt >= DISENGAGE_EXPIRE_SECONDS) {
                stamps.delete(id);
                return false;
            }
            if (id === unit.hatredUnitId && now <= unit.hatredUntil) return false;
            const candidate = this.context.units.get(id);
            return candidate && candidate.hp > 0 && candidate.battleState !== ZCUnitBattleState.Dead && candidate.owner !== unit.owner
                && !ZCTargetingSystem.isInRange(from, this.context.unitPosition(candidate, this.candidatePosition),
                    this.attackReach(definition, this.context.baseDefinition(candidate.unitId).bodyRadius));
        });
        if (unit.disengagedUnitIds.length) {
            if (stamps.size > unit.disengagedUnitIds.length) {
                for (const id of stamps.keys()) {
                    if (!unit.disengagedUnitIds.includes(id)) stamps.delete(id);
                }
            }
        } else {
            this.clearDisengage(unit);
        }
    }

    /** 全场存活且可攻击的敌人是否都在拉黑名单里（无可换目标）。 */
    private everyEnemyDisengaged(unit: ZCUnitState): boolean {
        const units = this.context.units;
        const blacklist = unit.disengagedUnitIds;
        if (!units || !blacklist) return false;
        const canAttackAir = this.context.effectiveDefinition(unit).canAttackAir;
        for (const candidate of iterableUnits(units)) {
            if (!candidate || candidate.owner === unit.owner) continue;
            if (candidate.hp <= 0 || candidate.battleState === ZCUnitBattleState.Dead) continue;
            if (!canAttackAir && this.context.baseDefinition(candidate.unitId).flying) continue;
            if (!blacklist.includes(candidate.id)) return false;
        }
        return true;
    }

    private clearDisengage(unit: ZCUnitState): void {
        delete unit.disengagedUnitIds;
        this.disengageStamps.delete(unit);
    }

    acquireCaptainTarget(unit: ZCUnitState, radius: number, allowHatred: boolean): void {
        const canAttackAir = this.context.effectiveDefinition(unit).canAttackAir;
        const hatred = allowHatred && unit.hatredUnitId !== null && this.context.targeting.now <= unit.hatredUntil
            ? this.context.units.get(unit.hatredUnitId) : undefined;
        if (hatred && this.canCaptainTarget(unit, hatred, canAttackAir)) {
            unit.targetUnitId = hatred.id;
            return;
        }
        const position = this.context.unitPosition(unit, this.selfPosition);
        let bestDistance = radius * radius;
        let bestId = null;
        for (const candidate of this.context.targeting.units) {
            if (!this.canCaptainTarget(unit, candidate, canAttackAir)) continue;
            const target = this.context.unitPosition(candidate, this.candidatePosition);
            const distance = (target.x - position.x) ** 2 + (target.y - position.y) ** 2;
            if (distance < bestDistance || (distance === bestDistance && (bestId === null || candidate.id < bestId))) {
                bestDistance = distance;
                bestId = candidate.id;
            }
        }
        unit.targetUnitId = bestId;
    }

    private canCaptainTarget(unit: ZCUnitState, candidate: ZCUnitState, canAttackAir: boolean): boolean {
        return candidate.owner !== unit.owner && candidate.hp > 0 && candidate.battleState !== ZCUnitBattleState.Dead
            && !unit.disengagedUnitIds?.includes(candidate.id)
            && (canAttackAir || !this.context.baseDefinition(candidate.unitId).flying);
    }

    refreshPriorityTarget(unit: ZCUnitState): boolean {
        const preferUnits = this.context.targeting.preferUnitTargets ? this.context.targeting.preferUnitTargets(unit) : false;
        if (this.context.hasFocusableMonster && !this.context.hasFocusableMonster()
            && unit.targetBuildingHexId === null && unit.targetWallHexId === null
            && !preferUnits) return false;
        const monsterId = this.context.priorityMonster ? (this.context.priorityMonster(unit) ?? null) : null;
        if (monsterId !== null) {
            if (unit.targetBuildingHexId === monsterId) return false;
            unit.targetUnitId = unit.targetWallHexId = null;
            unit.targetBuildingHexId = monsterId;
            if (zcTargetSwitchWatched()) this.prioritySwitches.add(unit);
            return true;
        }
        const hex = unit.targetBuildingHexId === null ? null : this.context.hex(unit.targetBuildingHexId);
        if (hex && isZCAwakeMonster(hex)) {
            if (hex.neutralFeature?.focusOwners?.includes(unit.owner)) {
                const opponent = ZCTargetingSystem.acquire(unit, this.targetingContext, true, this.selectionScratch);
                if (opponent) {
                    unit.targetBuildingHexId = unit.targetWallHexId = null;
                    unit.targetUnitId = opponent.id;
                    if (zcTargetSwitchWatched()) this.prioritySwitches.add(unit);
                    return true;
                }
            }
            let attacker: ZCUnitState | null = null;
            let best = Infinity;
            const definition = this.context.effectiveDefinition(unit);
            for (const candidate of this.context.units.values()) {
                if (candidate.owner === unit.owner || candidate.hp <= 0 || candidate.battleState === ZCUnitBattleState.Dead
                    || candidate.targetUnitId !== unit.id || !['attack', 'waitAttack'].includes(candidate.battleState)
                    || (!definition.canAttackAir && this.context.baseDefinition(candidate.unitId).flying)) continue;
                const distance = Math.hypot(candidate.freeX - unit.freeX, candidate.freeY - unit.freeY);
                if (distance < best || (distance === best && attacker && candidate.id < attacker.id)) { attacker = candidate; best = distance; }
            }
            if (attacker) {
                unit.targetBuildingHexId = unit.targetWallHexId = null;
                unit.targetUnitId = attacker.id;
                if (zcTargetSwitchWatched()) this.prioritySwitches.add(unit);
                return true;
            }
        }
        if (!preferUnits || (unit.targetWallHexId === null && unit.targetBuildingHexId === null)) return false;
        const target = ZCTargetingSystem.acquire(unit, this.targetingContext, true, this.selectionScratch);
        if (!target) return false;
        unit.targetUnitId = target.id;
        unit.targetWallHexId = null;
        unit.targetBuildingHexId = null;
        if (zcTargetSwitchWatched()) this.prioritySwitches.add(unit);
        return true;
    }

    findNearbyStructureBreaker(unit: ZCUnitState, maxDistance = 150): ZCUnitState | null {
        const units = this.context.units;
        if (!units) return null;
        const maxDistSq = maxDistance * maxDistance;
        let bestBreaker: ZCUnitState | null = null;
        let bestDistSq = Infinity;
        for (const candidate of iterableUnits(units)) {
            if (!candidate) continue;
            const targetHexId = candidate.targetWallHexId ?? candidate.targetBuildingHexId;
            if (targetHexId === null || candidate.owner === unit.owner || candidate.hp <= 0
                || candidate.battleState === ZCUnitBattleState.Dead) continue;
            const distSq = (candidate.freeX - unit.freeX) ** 2 + (candidate.freeY - unit.freeY) ** 2;
            if (!(distSq <= maxDistSq && distSq < bestDistSq)) continue;
            const hex = this.context.hex(targetHexId);
            if (!hex || hex.owner !== unit.owner) continue;
            if (this.context.baseDefinition(candidate.unitId).flying && !this.context.effectiveDefinition(unit).canAttackAir) continue;
            bestDistSq = distSq;
            bestBreaker = candidate;
        }
        return bestBreaker;
    }

    current(unit: ZCUnitState, out?: ZCCombatTarget): ZCCombatTarget | null {
        if (unit.targetUnitId !== null) {
            const target = this.context.units.get(unit.targetUnitId);
            if (!target || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0 || target.owner === unit.owner) return null;
            const definition = this.context.baseDefinition(target.unitId);
            if (definition.flying && !this.context.effectiveDefinition(unit).canAttackAir) return null;
            const result = out ?? this.scratchFor(unit);
            const position = this.context.unitPosition(target, this.targetPosition);
            result.kind = ZCCombatTargetKind.Unit;
            result.id = target.id;
            result.x = position.x;
            result.y = position.y;
            result.bodyRadius = definition.bodyRadius;
            result.cardId = target.cardId;
            return result;
        }
        if (unit.targetWallHexId !== null) {
            const hex = this.context.hex(unit.targetWallHexId);
            if (!hex || hex.owner === unit.owner || !this.context.hasExposedWall(hex)) return null;
            const config = this.context.map.hexes[hex.id];
            const result = out ?? this.scratchFor(unit);
            result.kind = ZCCombatTargetKind.Wall;
            result.id = hex.id;
            result.x = config.x;
            result.y = config.y;
            result.bodyRadius = STRUCTURE_TARGET_BODY_RADIUS;
            result.cardId = null;
            return result;
        }
        if (unit.targetBuildingHexId !== null) {
            const hex = this.context.hex(unit.targetBuildingHexId);
            if (!hex || (!isZCAwakeMonster(hex) && (hex.owner === 'neutral' || hex.owner === unit.owner || hex.building === ZCBuildingType.None)) || hex.hp <= 0
                || hex.wallHp > 0) return null;
            const result = out ?? this.scratchFor(unit);
            const position = zcMonsterPosition(this.context.map, hex, this.context.targeting.now, this.targetPosition);
            result.kind = ZCCombatTargetKind.Building;
            result.id = hex.id;
            result.x = position.x;
            result.y = position.y;
            result.bodyRadius = STRUCTURE_TARGET_BODY_RADIUS;
            result.cardId = hex.cardId;
            return result;
        }
        return null;
    }

    private scratchFor(unit: ZCUnitState): ZCCombatTarget {
        let scratch = this.targetScratch.get(unit.id);
        if (!scratch) {
            scratch = { kind: ZCCombatTargetKind.Unit, id: 0, x: 0, y: 0, bodyRadius: 0, cardId: null };
            this.targetScratch.set(unit.id, scratch);
        }
        return scratch;
    }

    isInAttackRange(unit: ZCUnitState, target = this.current(unit)): boolean {
        if (!target) return false;
        const from = this.context.unitPosition(unit, this.selfPosition);
        const reach = this.attackReach(this.context.effectiveDefinition(unit), target.bodyRadius);
        return ZCTargetingSystem.isInRange(from, target, reach);
    }

    hasTargetInAttackRange(unit: ZCUnitState): boolean {
        const locked = this.current(unit);
        if (locked && this.isInAttackRange(unit, locked)) return true;
        const definition = this.context.effectiveDefinition(unit);
        const from = this.context.unitPosition(unit, this.selfPosition);
        for (const other of this.context.units.values()) {
            if (other.id === unit.id || other.owner === unit.owner) continue;
            if (other.battleState === ZCUnitBattleState.Dead || other.hp <= 0) continue;
            const otherDefinition = this.context.baseDefinition(other.unitId);
            if (otherDefinition.flying && !definition.canAttackAir) continue;
            const reach = this.attackReach(definition, otherDefinition.bodyRadius);
            if (ZCTargetingSystem.isInRange(from, this.context.unitPosition(other, this.candidatePosition), reach)) return true;
        }
        return false;
    }

    attackReachOf(unit: ZCUnitState): number {
        const definition = this.context.effectiveDefinition(unit);
        return this.attackReach(definition, definition.bodyRadius);
    }

    nearestEnemyDistance(unit: ZCUnitState): number {
        const definition = this.context.effectiveDefinition(unit);
        const from = this.context.unitPosition(unit, this.selfPosition);
        let nearestSquared = Number.POSITIVE_INFINITY;
        for (const other of this.context.units.values()) {
            if (other.id === unit.id || other.owner === unit.owner) continue;
            if (other.battleState === ZCUnitBattleState.Dead || other.hp <= 0) continue;
            const otherDefinition = this.context.baseDefinition(other.unitId);
            if (otherDefinition.flying && !definition.canAttackAir) continue;
            const position = this.context.unitPosition(other, this.candidatePosition);
            const dx = position.x - from.x;
            const dy = position.y - from.y;
            const distanceSquared = dx * dx + dy * dy;
            if (distanceSquared < nearestSquared) nearestSquared = distanceSquared;
        }
        return Math.sqrt(nearestSquared);
    }

    isOutOfAttackRange(unit: ZCUnitState, target = this.current(unit)): boolean {
        if (!target) return true;
        const from = this.context.unitPosition(unit, this.selfPosition);
        const reach = this.attackReach(this.context.effectiveDefinition(unit), target.bodyRadius);
        return ZCTargetingSystem.isOutOfRange(from, target, reach);
    }

    chargeSpeedScale(unit: ZCUnitState): number {
        const profile = this.context.effectiveDefinition(unit).attackProfile;
        const distance = profile.chargeDistance;
        const scale = profile.chargeSpeedScale;
        if (!(distance && scale) || !(scale > 1)) return 1;
        const target = this.current(unit);
        if (!target) return 1;
        const reach = ZCTargetingSystem.chargeReach(distance, target.bodyRadius, this.context.combatDistanceScale);
        const from = this.context.unitPosition(unit, this.selfPosition);
        const dx = from.x - target.x;
        const dy = from.y - target.y;
        return Math.sqrt(dx * dx + dy * dy) <= reach ? scale : 1;
    }

    dashFirstHit(unit: ZCUnitState, fromX: number, fromY: number, toX: number, toY: number): IZCDashHit | null {
        const definition = this.context.effectiveDefinition(unit);
        const dx = toX - fromX;
        const dy = toY - fromY;
        this.dashNearest = Infinity;
        this.dashBestId = Infinity;
        this.dashHit = false;

        for (const other of this.context.units.values()) {
            if (other.id === unit.id || other.owner === unit.owner) continue;
            if (other.battleState === ZCUnitBattleState.Dead || other.hp <= 0) continue;
            const otherDefinition = this.context.baseDefinition(other.unitId);
            if (otherDefinition.flying && !definition.canAttackAir) continue;
            this.considerDashCandidate(definition, ZCDashHit.Unit, other.id, this.context.unitPosition(other, this.candidatePosition),
                otherDefinition.bodyRadius, fromX, fromY, dx, dy);
        }

        const structure = this.current(unit);
        if (structure && structure.kind !== ZCCombatTargetKind.Unit) {
            this.considerDashCandidate(definition,
                structure.kind === ZCCombatTargetKind.Wall ? ZCDashHit.Wall : ZCDashHit.Building,
                structure.id, structure, structure.bodyRadius, fromX, fromY, dx, dy);
        }
        return this.dashHit ? this.dashHitScratch : null;
    }

    private considerDashCandidate(definition: ZCUnitDefinition, kind: IZCDashHit['kind'], id: number, center: { x: number; y: number },
        bodyRadius: number, fromX: number, fromY: number, dx: number, dy: number): void {
        const t = sweptCircleHitScalars(dx, dy, fromX - center.x, fromY - center.y,
            ZCTargetingSystem.chargeReach(definition.attackRange, bodyRadius, this.context.combatDistanceScale));
        if (t === null) return;

        if (t > this.dashNearest || (t === this.dashNearest && id >= this.dashBestId)) return;
        this.dashNearest = t;
        this.dashBestId = id;
        this.dashHit = true;
        this.dashHitScratch.kind = kind;
        this.dashHitScratch.id = id;
        this.dashHitScratch.x = fromX + dx * t;
        this.dashHitScratch.y = fromY + dy * t;
    }

    face(unit: ZCUnitState): void {
        const target = this.current(unit);
        if (!target) return;
        const from = this.context.unitPosition(unit, this.selfPosition);
        const raw = Math.atan2(target.y - from.y, target.x - from.x);
        unit.facingRadians = Math.round(raw / (Math.PI / 4)) * (Math.PI / 4);
    }

    findStepToward(unit: ZCUnitState): number | null {
        const target = this.current(unit);
        if (!target) return null;
        let destinationId: number | undefined;
        if (target.kind === ZCCombatTargetKind.Unit) {
            const targetUnit = this.context.units.get(target.id);
            destinationId = targetUnit ? targetUnit.sourceHexId : undefined;
        } else {
            destinationId = target.id;
        }
        if (destinationId === undefined) return null;
        const cached = this.stepCache.get(unit.id);
        if (cached && cached.atHex === unit.sourceHexId && cached.goalHex === destinationId
            && cached.targetX === target.x && cached.targetY === target.y && cached.bodyRadius === target.bodyRadius) {
            return cached.step;
        }
        const reach = this.attackReach(this.context.effectiveDefinition(unit), target.bodyRadius);
        const step = this.findPathStep(unit, (id) => {
            const config = this.context.map.hexes[id];
            if (target.kind === ZCCombatTargetKind.Unit && id === destinationId) return true;
            const dx = config.x - target.x;
            const dy = config.y - target.y;
            return Math.sqrt(dx * dx + dy * dy) <= reach;
        }, destinationId);
        this.stepCache.set(unit.id, {
            atHex: unit.sourceHexId, goalHex: destinationId,
            targetX: target.x, targetY: target.y, bodyRadius: target.bodyRadius, step,
        });
        return step;
    }

    private attackReach(definition: ZCUnitDefinition, targetBodyRadius: number): number {
        return ZCTargetingSystem.attackReach(definition, targetBodyRadius, this.context.combatDistanceScale);
    }

    private findPathStep(unit: ZCUnitState, isGoal: (hexId: number) => boolean, preferredId: number): number | null {
        let ranked = this.rankedNeighbors.get(preferredId);
        if (!ranked) {
            const distances = this.context.map.hexes.map((hex) => this.context.geometry.distance(hex.id, preferredId));
            ranked = this.context.map.hexes.map((hex) => [...hex.neighbors].sort((a, b) => distances[a] - distances[b]));
            this.rankedNeighbors.set(preferredId, ranked);
        }
        const neighbors = ranked;
        return ZCTargetingSystem.findPathStep({
            start: unit.sourceHexId,
            isGoal,
            neighborsOf: (id) => neighbors[id],
            canEnter: (id) => {
                const neighbor = this.context.hex(id);
                if (!neighbor) throw new Error(`寻路地块不存在：${id}`);
                const blocked = neighbor.owner !== unit.owner
                    && (this.context.hasExposedWall(neighbor) || neighbor.building !== ZCBuildingType.None);
                return !blocked || id === preferredId;
            },
            rank: (id) => this.context.geometry.distance(id, preferredId),
            workspace: this.pathWorkspace,
            neighborsAreRanked: true,
        });
    }
}
