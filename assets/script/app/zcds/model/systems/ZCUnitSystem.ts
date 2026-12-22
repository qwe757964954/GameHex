import { ZCCombatAudioCue, ZCUnitBattleState, ZCCombatTargetKind, type IZCPendingSummon, type ZCCombatTarget, type ZCSnapshot, type ZCUnitState } from '../ZCGameTypes';
import {
    HEX_GRID_LOGICAL_COLUMN_STEP,
    HEX_GRID_LOGICAL_ROW_STEP,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../../../../core/hex/HexGridLayout';
import { skillCastLog, zcSkillCastWatched } from '../../ZCSkillCastDiagnostics';
import { ZC_PORTAL_FLIGHT_SECONDS } from '../ZCBattlePresentationQueue';
import { findCatalogCard, ZCCombatEventType, type ZCDeckCard, type ZCUnitDefinition } from '../ZCCombatCatalog';
import type { ZCControlKind } from '../ZCStatusEffect';
import { ZC_EFFECT_PATHS } from '../ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from '../ZCEffectTuning';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { sameSide, type IZCCombatSides, type ZCOwner } from '../ZCMapConfig';
import type { ZCSkillRuntimeDefinition } from '../ZCSkillRuntime';
import { ZCCombatSystem } from './ZCCombatSystem';
import type { IZCModelServices } from './ZCModelServices';
import type { IZCDashStep } from './ZCMovementSystem';
import { type IZCDashHit, ZCDashHit } from './ZCUnitTargeting';

export interface IZCUnitTargeting {
    acquire(unit: ZCUnitState): void;
    acquireCaptainTarget?(unit: ZCUnitState, radius: number, allowHatred: boolean): void;
    refreshPriorityTarget?(unit: ZCUnitState): boolean;
    current(unit: ZCUnitState, out?: ZCCombatTarget): ZCCombatTarget | null;

    isInAttackRange(unit: ZCUnitState, target?: ZCCombatTarget): boolean;
    isOutOfAttackRange(unit: ZCUnitState, target?: ZCCombatTarget): boolean;

    hasTargetInAttackRange?(unit: ZCUnitState): boolean;

    attackReachOf?(unit: ZCUnitState): number;
    findStepToward(unit: ZCUnitState): number | null;

    invalidateStep?(unitId: number): void;
    face(unit: ZCUnitState): void;
    reportTargetChange?(unit: ZCUnitState): void;

    chargeSpeedScale?(unit: ZCUnitState): number;

    dashFirstHit?(unit: ZCUnitState, fromX: number, fromY: number, toX: number, toY: number): IZCDashHit | null;

    findNearbyStructureBreaker?(unit: ZCUnitState, maxDistance?: number): ZCUnitState | null;
}

export interface IZCUnitMovement {

    advanceTowardUnit(unit: ZCUnitState, target: ZCUnitState, dt: number, speedScale?: number): void;

    advanceTowardPoint?(unit: ZCUnitState, x: number, y: number, dt: number, speedScale?: number): void;
    advanceUnitMovement(unit: ZCUnitState, dt: number, speedScale?: number): void;
    startMarch(unit: ZCUnitState): void;
    advanceMarch(unit: ZCUnitState, dt: number): void;

    speedOf?(unit: ZCUnitState, speedScale?: number): number;

    dashStep?(unit: ZCUnitState, dt: number, speedScale: number): IZCDashStep;

    placeAt?(unit: ZCUnitState, x: number, y: number, keepFacing?: boolean): void;
}

export interface IZCUnitContext extends IZCCombatSides, Pick<IZCModelServices, 'effectiveDefinition' | 'random'> {
    now(): number;
    readonly rules?: Readonly<ZCRuntimeRules>;

    controlOf(unit: ZCUnitState): { kind: ZCControlKind; defId: string } | null;

    attackBlockedOf?(unit: ZCUnitState): boolean;
    readonly unitById: ReadonlyMap<number, ZCUnitState>;
    readonly targeting: IZCUnitTargeting;
    readonly movement: IZCUnitMovement;
    refreshCaptainAnchor?(unit: ZCUnitState): void;
    patrolCaptain?(unit: ZCUnitState, dt: number): ZCUnitBattleState;
    sendAttack(unit: ZCUnitState): void;
}

const BORN_SECONDS = 0.2;
const SOLDIER_WAIT_MIN = 0.15;
const SOLDIER_WAIT_RANDOM = 0.15;

const DASH_TIMEOUT_MARGIN = 2;
const DASH_MIN_SECONDS = 0.15;
const CHASE_MAX_SECONDS = 5;
const CHASE_MAX_DISTANCE = 3 * HEX_GRID_LOGICAL_ROW_STEP;

const MOVE_STALL_SECONDS = 1;
const MOVE_STALL_MIN_DISTANCE = HEX_GRID_LOGICAL_ROW_STEP / 2;

const MOVE_STALL_PROGRESS_RATIO = 0.5;

const UNREACHABLE_HEX_SECONDS = 3;

export class ZCUnitSystem {
    static update(units: readonly ZCUnitState[], dt: number, context: IZCUnitContext): void {
        for (const unit of units) {
            this.updateUnit(unit, dt, context);
            context.targeting.reportTargetChange?.(unit);
        }
    }

    private static switchWaitAttack(unit: ZCUnitState, context: IZCUnitContext): void {
        ZCCombatSystem.switchState(unit, ZCUnitBattleState.WaitAttack);
        unit.waitUntil = context.now() + SOLDIER_WAIT_MIN + context.random() * SOLDIER_WAIT_RANDOM;
    }

    private static startAttack(unit: ZCUnitState, context: IZCUnitContext): void {

        if (context.attackBlockedOf?.(unit)) return;

        const target = context.targeting.current(unit);
        if (!target || !context.targeting.isInAttackRange(unit, target)) {
            ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
            return;
        }
        context.targeting.face(unit);
        ZCCombatSystem.switchState(unit, ZCUnitBattleState.Attack);
        unit.attackHitDone = false;
        unit.nextAttackAt = context.now() + context.effectiveDefinition(unit).attackInterval;
    }

    private static endDash(unit: ZCUnitState): void {
        unit.dashUntil = undefined;
        unit.dashX = undefined;
        unit.dashY = undefined;
    }

    private static startDash(unit: ZCUnitState, target: ZCCombatTarget, speedScale: number, context: IZCUnitContext): void {
        const definition = context.effectiveDefinition(unit);
        unit.dashX = target.x;
        unit.dashY = target.y;
        const span = Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY)
            ? Math.hypot(target.x - unit.freeX, target.y - unit.freeY)
            : 0;

        unit.dashUntil = context.now() + Math.max(DASH_MIN_SECONDS,
            span / Math.max(1e-6, definition.moveSpeed * speedScale) * DASH_TIMEOUT_MARGIN);
        unit.charging = true;
    }

    private static updateDash(unit: ZCUnitState, dt: number, context: IZCUnitContext): void {
        const movement = context.movement;
        if (!movement.dashStep || !movement.placeAt) {
            this.endDash(unit);
            return;
        }
        const speedScale = context.effectiveDefinition(unit).attackProfile.chargeSpeedScale ?? 1;
        const step = movement.dashStep(unit, dt, speedScale);
        const hit = context.targeting.dashFirstHit?.(unit, step.fromX, step.fromY, step.x, step.y) ?? null;
        if (hit) {

            movement.placeAt(unit, hit.x, hit.y);
            if (hit.kind === ZCDashHit.Unit) {
                unit.targetUnitId = hit.id;
                unit.targetWallHexId = null;
                unit.targetBuildingHexId = null;
            } else {

                unit.targetUnitId = null;
                unit.targetWallHexId = hit.kind === ZCDashHit.Wall ? hit.id : null;
                unit.targetBuildingHexId = hit.kind === ZCDashHit.Building ? hit.id : null;
            }
            context.sendAttack(unit);
            this.endDash(unit);
            this.startDashCooldown(unit, context);
            return;
        }
        movement.placeAt(unit, step.x, step.y);
        if (step.landed) {

            this.endDash(unit);
            this.startDashCooldown(unit, context);
            return;
        }

        unit.charging = true;
    }

    private static startDashCooldown(unit: ZCUnitState, context: IZCUnitContext): void {
        unit.nextAttackAt = context.now() + context.effectiveDefinition(unit).attackInterval;
        unit.dashRecoverUntil = unit.nextAttackAt;

        unit.charging = false;
        ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
    }

    private static tryStartDash(unit: ZCUnitState, dt: number, context: IZCUnitContext): boolean {

        if (context.attackBlockedOf?.(unit)) return false;
        if (unit.battleState === ZCUnitBattleState.Attack || unit.battleState === ZCUnitBattleState.Born
            || unit.battleState === ZCUnitBattleState.MoveForward || unit.battleState === ZCUnitBattleState.Dead) return false;
        if (context.now() < unit.nextAttackAt) return false;
        const movement = context.movement;
        if (!movement.dashStep || !movement.placeAt) return false;
        const target = context.targeting.current(unit);
        if (!target) return false;
        const speedScale = context.targeting.chargeSpeedScale?.(unit) ?? 1;
        if (!(speedScale > 1)) return false;
        this.startDash(unit, target, speedScale, context);
        this.updateDash(unit, dt, context);
        return true;
    }

    private static updateCaptain(unit: ZCUnitState, dt: number, context: IZCUnitContext, definition: ZCUnitDefinition): void {
        context.refreshCaptainAnchor?.(unit);
        unit.targetWallHexId = null;
        unit.targetBuildingHexId = null;
        if (unit.targetUnitId !== null && unit.disengagedUnitIds?.includes(unit.targetUnitId)) unit.targetUnitId = null;
        let target = unit.targetUnitId === null ? null : context.targeting.current(unit);
        if (unit.battleState === ZCUnitBattleState.Attack) {
            if (target && !unit.attackHitDone && unit.stateTime >= definition.attackHitTime) context.sendAttack(unit);
            if (unit.stateTime >= definition.attackDuration) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
            return;
        }
        if (!target) {
            unit.targetUnitId = null;
            context.targeting.acquireCaptainTarget?.(unit, context.rules.captainSearchRadius,
                unit.captainPhase === 'patrol' || unit.captainPhase === 'return');
            target = context.targeting.current(unit);
        }
        if (!target) {
            const state = context.patrolCaptain?.(unit, dt) ?? ZCUnitBattleState.Idle;
            if (unit.battleState !== state) ZCCombatSystem.switchState(unit, state);
            return;
        }
        if (unit.captainPhase !== 'combat') {
            unit.captainPhase = 'combat';
            delete unit.captainPatrolX;
            delete unit.captainPatrolY;
            delete unit.captainPatrolWaitUntil;
        }
        if (context.targeting.isInAttackRange(unit, target)) {
            context.targeting.face(unit);
            if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
            if (context.now() >= unit.nextAttackAt) this.startAttack(unit, context);
            return;
        }
        context.movement.advanceTowardPoint?.(unit, target.x, target.y, dt);
        if (unit.battleState !== ZCUnitBattleState.Move) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Move);
    }

    private static tickMoveStall(unit: ZCUnitState, context: IZCUnitContext): boolean {
        const now = context.now();
        const stall = unit.moveStall;
        if (!stall) {
            unit.moveStall = { x: unit.freeX, y: unit.freeY, since: now, retries: 0 };
            return false;
        }
        const elapsed = now - stall.since;
        if (elapsed < MOVE_STALL_SECONDS) return false;
        const speed = context.movement.speedOf?.(unit) ?? context.effectiveDefinition(unit).moveSpeed;

        if (!Number.isFinite(speed) || speed <= 0) {
            unit.moveStall = { x: unit.freeX, y: unit.freeY, since: now, retries: 0 };
            return false;
        }
        const travelled = Math.hypot(unit.freeX - stall.x, unit.freeY - stall.y);
        if (travelled >= MOVE_STALL_MIN_DISTANCE || travelled >= speed * elapsed * MOVE_STALL_PROGRESS_RATIO) {
            unit.moveStall = { x: unit.freeX, y: unit.freeY, since: now, retries: 0 };
            return false;
        }
        if (stall.retries === 0) {
            unit.moveStall = { x: unit.freeX, y: unit.freeY, since: now, retries: 1 };
            unit.targetHexId = null;
            context.targeting.invalidateStep?.(unit.id);
            return false;
        }
        const target = context.targeting.current(unit);
        if (target) {
            if (target.kind === ZCCombatTargetKind.Unit) {
                if (!unit.disengagedUnitIds?.includes(target.id)) {
                    unit.disengagedUnitIds = [...(unit.disengagedUnitIds ?? []), target.id];
                }
            } else {
                unit.unreachableHex = { id: target.id, until: now + UNREACHABLE_HEX_SECONDS };
            }
        }
        unit.targetUnitId = null;
        unit.targetWallHexId = null;
        unit.targetBuildingHexId = null;
        unit.targetHexId = null;
        unit.progress = 0;
        delete unit.chase;
        ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
        return true;
    }

    private static giveUpStructure(unit: ZCUnitState, hexId: number, context: IZCUnitContext): void {
        unit.unreachableHex = { id: hexId, until: context.now() + UNREACHABLE_HEX_SECONDS };
        unit.targetUnitId = null;
        unit.targetWallHexId = null;
        unit.targetBuildingHexId = null;
        unit.targetHexId = null;
        unit.progress = 0;
    }

    private static updateUnit(unit: ZCUnitState, dt: number, context: IZCUnitContext): void {
        if (unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) {
            this.endDash(unit);
            return;
        }

        unit.charging = false;

        if (unit.hatredUnitId !== null) {
            if (context.now() > unit.hatredUntil) {
                unit.hatredUnitId = null;
                unit.hatredUntil = 0;
            } else {
                const hater = context.unitById.get(unit.hatredUnitId);
                if (!hater || hater.battleState === ZCUnitBattleState.Dead || hater.hp <= 0 || sameSide(context, hater.owner, unit.owner)) {
                    unit.hatredUnitId = null;
                    unit.hatredUntil = 0;
                }
            }
        }

        if (context.controlOf(unit)) {
            if (unit.hatredUnitId !== null && unit.hatredUntil > context.now()) {
                unit.hatredUntil = Math.round((unit.hatredUntil + dt) * 1e9) / 1e9;
            }
            if (unit.dashUntil !== undefined) {
                this.endDash(unit);
                this.startDashCooldown(unit, context);
            }
            return;
        }

        if (unit.dashUntil !== undefined) {
            if (context.now() < unit.dashUntil) {
                this.updateDash(unit, dt, context);
                return;
            }
            this.endDash(unit);
            this.startDashCooldown(unit, context);
        }

        if (unit.dashChainIndex !== undefined) return;
        unit.stateTime = Math.round((unit.stateTime + dt) * 1e9) / 1e9;
        const definition = context.effectiveDefinition(unit);

        if (unit.battleState === ZCUnitBattleState.Born) {
            if (unit.stateTime >= BORN_SECONDS && (!unit.portalFlight
                || context.now() >= unit.portalFlight.startedAt + ZC_PORTAL_FLIGHT_SECONDS)) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
            }
            return;
        }

        if (unit.dashRecoverUntil !== undefined) {
            if (context.now() < unit.dashRecoverUntil) {
                if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
                return;
            }
            unit.dashRecoverUntil = undefined;
        }
        if (unit.captain) {
            this.updateCaptain(unit, dt, context, definition);
            return;
        }
        if (context.targeting.refreshPriorityTarget?.(unit)) {
            ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
        }
        if (unit.chase && context.targeting.isInAttackRange(unit)) delete unit.chase;
        if (unit.battleState === ZCUnitBattleState.Attack) {
            if (!unit.attackHitDone && unit.stateTime >= definition.attackHitTime) context.sendAttack(unit);
            if (unit.stateTime >= definition.attackDuration) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
            return;
        }

        if (unit.castHoldUntil !== undefined) {
            if (context.now() < unit.castHoldUntil) {
                if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
                const target = context.targeting.current(unit);
                if (target && context.targeting.isInAttackRange(unit, target)
                    && context.now() >= unit.nextAttackAt) {
                    this.startAttack(unit, context);
                }
                return;
            }
            unit.castHoldUntil = undefined;
        }

        if (unit.summonMasterId !== undefined && unit.summonIndependent !== true) {
            if (context.attackBlockedOf?.(unit)) return;
            context.targeting.acquire(unit);
            const target = context.targeting.current(unit);
            if (!target) {
                if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
                return;
            }
            const inRange = context.targeting.isInAttackRange(unit, target);
            if (inRange && context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
                return;
            }

            if (unit.summonLeashRadius !== undefined && context.movement.advanceTowardPoint && !inRange) {

                const master = unit.summonMasterId !== undefined ? context.unitById.get(unit.summonMasterId) : undefined;
                const masterPos = master ? { x: master.freeX, y: master.freeY } : null;
                const reach = context.targeting.attackReachOf?.(unit) ?? 0;
                const leashLimit = (unit.summonLeashRadius + reach) * 1.5;
                const withinLeash = !masterPos || Math.hypot(target.x - masterPos.x, target.y - masterPos.y) <= leashLimit;
                if (withinLeash) {
                    context.movement.advanceTowardPoint(unit, target.x, target.y, dt);
                    if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
                    return;
                }
            }
            if (unit.battleState !== ZCUnitBattleState.Idle) ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
            return;
        }

        if (this.tryStartDash(unit, dt, context)) return;
        if (unit.battleState === ZCUnitBattleState.WaitAttack) {
            const target = context.targeting.current(unit);
            if (!target || context.targeting.isOutOfAttackRange(unit, target)) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
            } else if (context.now() >= unit.waitUntil && context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
            }
            return;
        }

        if (unit.battleState === ZCUnitBattleState.Target) {
            context.targeting.acquire(unit);
            const target = context.targeting.current(unit);
            if (!target) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.MoveForward);
            } else if (context.targeting.isInAttackRange(unit, target)) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
            } else {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Move);
            }
            return;
        }

        let target = context.targeting.current(unit);
        const hasActiveHatred = unit.hatredUnitId !== null && context.now() <= unit.hatredUntil;
        let inRange = !!target && context.targeting.isInAttackRange(unit, target);
        let canBreakLock = hasActiveHatred && target && (target.kind !== ZCCombatTargetKind.Unit || !inRange);
        if (!canBreakLock && !inRange && context.targeting.findNearbyStructureBreaker) {
            const breaker = context.targeting.findNearbyStructureBreaker(unit);
            if (breaker) {
                unit.hatredUnitId = breaker.id;
                unit.hatredUntil = context.now() + 5;
                canBreakLock = true;
            }
        }
        const lockedAndFighting = (unit.battleState === ZCUnitBattleState.Idle || unit.battleState === ZCUnitBattleState.Move)
            && !!target && !canBreakLock;
        if (!lockedAndFighting) {
            context.targeting.acquire(unit);
            target = context.targeting.current(unit);
            inRange = !!target && context.targeting.isInAttackRange(unit, target);
            if (target) ZCCombatSystem.switchState(unit, inRange ? ZCUnitBattleState.Idle : ZCUnitBattleState.Move);
            else if (unit.battleState !== ZCUnitBattleState.MoveForward) ZCCombatSystem.switchState(unit, ZCUnitBattleState.MoveForward);
        }

        if (unit.battleState === ZCUnitBattleState.Idle) {
            if (!target) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
            } else if (context.targeting.isOutOfAttackRange(unit, target)) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Move);
            } else if (context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
            }
            return;
        }

        if (unit.battleState === ZCUnitBattleState.Move) {
            if (!target) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
                return;
            }
            if (inRange) {
                delete unit.chase;
                if (context.now() >= unit.nextAttackAt) this.switchWaitAttack(unit, context);
                else ZCCombatSystem.switchState(unit, ZCUnitBattleState.Idle);
                return;
            }
            if (target.kind === ZCCombatTargetKind.Unit) {
                unit.chase ??= { x: unit.freeX, y: unit.freeY, startedAt: context.now() };
                const maxChaseSeconds = context.rules?.chaseMaxSeconds ?? CHASE_MAX_SECONDS;
                if (context.now() - unit.chase.startedAt >= maxChaseSeconds
                    || Math.hypot(unit.freeX - unit.chase.x, unit.freeY - unit.chase.y) >= CHASE_MAX_DISTANCE) {
                    if (!unit.disengagedUnitIds?.includes(target.id)) {
                        unit.disengagedUnitIds = [...(unit.disengagedUnitIds ?? []), target.id];
                    }
                    unit.targetUnitId = unit.targetWallHexId = unit.targetBuildingHexId = null;
                    unit.targetHexId = null;
                    unit.progress = 0;
                    delete unit.chase;
                    ZCCombatSystem.switchState(unit, ZCUnitBattleState.MoveForward);
                    return;
                }
            } else delete unit.chase;

            if (this.tickMoveStall(unit, context)) return;
            if (target.kind === ZCCombatTargetKind.Unit) {
                const targetUnit = context.unitById.get(target.id);
                if (targetUnit && targetUnit.sourceHexId === unit.sourceHexId) {
                    context.movement.advanceTowardUnit(unit, targetUnit, dt);
                    return;
                }
            }
            if (unit.targetHexId === null) unit.targetHexId = context.targeting.findStepToward(unit);
            if (unit.targetHexId === null) {
                if (target.kind === ZCCombatTargetKind.Unit) {
                    if (!unit.disengagedUnitIds?.includes(target.id)) {
                        unit.disengagedUnitIds = [...(unit.disengagedUnitIds ?? []), target.id];
                    }
                    unit.targetUnitId = null;
                    delete unit.chase;
                    ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
                    return;
                }

                this.giveUpStructure(unit, target.id, context);
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
                return;
            }
            context.movement.advanceUnitMovement(unit, dt);
            return;
        }

        if (unit.battleState === ZCUnitBattleState.MoveForward) {
            if (unit.marchAngle === null) context.movement.startMarch(unit);
            context.movement.advanceMarch(unit, dt);
            return;
        }
    }
}

const SUMMON_SLOT_DEGREES = [135, 45, 225, 315] as const;

const SUMMON_SCATTER_RADIUS = 20;

const SUMMON_STAGGER_SECONDS = 0.1;

const SUMMON_APPEAR_DELAY_SECONDS = 0.32;

const ZC_SUMMON_SPAWN_FX_SECONDS = 26 / 24;

const SUMMON_INDEPENDENT_ALPHA = 0.65;

const SUMMON_AURA_FALLBACK_SECONDS = 6;

export const ZC_SUMMON_AURA_COVER_SCALE = ZC_EFFECT_SCALE.summonAuraCoverScale;

const SUMMON_AURA_MAP_SCALE_X = HEX_GRID_VIEW_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP;
const SUMMON_AURA_MAP_SCALE_Y = HEX_GRID_VIEW_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP;
const SUMMON_AURA_RING_HALF_SCREEN_X = ZC_EFFECT_SCALE.summonAuraRingHalfScreenX;
const SUMMON_AURA_RING_HALF_SCREEN_Y = ZC_EFFECT_SCALE.summonAuraRingHalfScreenY;

export function zcSummonAuraLeashHalfWorld(
    effectScale: number = ZC_SUMMON_AURA_COVER_SCALE,
): { readonly x: number; readonly y: number } {
    return {
        x: SUMMON_AURA_RING_HALF_SCREEN_X * effectScale / SUMMON_AURA_MAP_SCALE_X,
        y: SUMMON_AURA_RING_HALF_SCREEN_Y * effectScale / SUMMON_AURA_MAP_SCALE_Y,
    };
}

export interface IZCSummonContext {
    readonly state: ZCSnapshot;
    readonly rules: Readonly<ZCRuntimeRules>;
    readonly cards: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCDeckCard>>>;
    readonly unitsById: ReadonlyMap<number, ZCUnitState>;
    random(): number;
    unitPosition(unit: ZCUnitState): { readonly x: number; readonly y: number };
    effectiveDefinition(unit: ZCUnitState): ZCUnitDefinition;
    effectiveDefinitionFor(owner: ZCOwner, unitId: string): ZCUnitDefinition;
    spawnUnit(
        owner: ZCOwner,
        card: Pick<ZCDeckCard, 'id' | 'unitId'>,
        tier: number,
        hexId: number,
        ignoreUnitCap?: boolean,
    ): ZCUnitState | null;
    markSummon(unit: ZCUnitState): void;
    placeAt(unit: ZCUnitState, x: number, y: number, keepFacing?: boolean): void;
    cloneUnitStatuses(sourceKey: string, targetKey: string): void;
}

export class ZCSummonSystem {

    static summonUnits(master: ZCUnitState, context: IZCSummonContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const state = context.state;
        const definition = context.effectiveDefinition(master);
        const params = runtime?.parameters;
        const count = Math.max(0, Math.round(params?.summonCount ?? 0));
        const hpInherit = Math.max(0, params?.summonHpInherit ?? 0);
        const attackInherit = Math.max(0, params?.summonAttackInherit ?? 0);

        if (!(count >= 1) || !(hpInherit > 0) || !(attackInherit > 0)) return false;

        const maxAlive = Math.max(0, Math.round(params?.summonMaxAlive ?? 0));
        if (maxAlive > 0) {
            const alive = this.summonAliveCount(state, master);
            const pendingCount = this.pendingSummonCount(state, master);
            if (alive + pendingCount + count > maxAlive) {
                if (zcSkillCastWatched(master.unitId)) {
                    skillCastLog('召唤', `${master.unitId}#${master.id} 场上已有 ${alive}/${maxAlive} 只`
                        + `${pendingCount > 0 ? `（另有 ${pendingCount} 只正在生成）` : ''}`
                        + ` ⇒ 再召 ${count} 只会超限，本次不释放（不消费累计次数）`);
                }
                return false;
            }
        }
        const card = context.cards[master.owner].get(master.cardId) ?? findCatalogCard(master.cardId);
        if (!card) return false;
        const seconds = Math.max(0, params?.summonSeconds ?? 0);
        const follow = (params?.summonFollow ?? 0) > 0;
        const independent = (params?.summonIndependent ?? 0) > 0;
        const slotRadius = Math.max(0, params?.summonSlotRadius ?? 0) * context.rules.combatDistanceScale;
        const auraRadiusTable = Math.max(0, params?.summonAuraRadius ?? 0);
        const auraRadiusWorld = auraRadiusTable * context.rules.combatDistanceScale;
        const auraCoverScale = slotRadius > 0 ? (params?.summonAuraCoverScale ?? ZC_SUMMON_AURA_COVER_SCALE) : 1;
        const alpha = Math.max(0, Math.min(1,
            params?.summonAlpha ?? (independent ? SUMMON_INDEPENDENT_ALPHA : 1)));
        const base = master.inheritedStats ?? definition;
        const inherited = {
            attack: Math.max(1, base.attack * attackInherit),
            moveSpeed: base.moveSpeed,
            attackInterval: base.attackInterval,
            attackRange: base.attackRange,
            bodyRadius: base.bodyRadius,
        };
        const maxHp = Math.max(1, Math.round(master.maxHp * hpInherit));
        const spawned: ZCUnitState[] = [];
        let queued = 0;
        const origin = context.unitPosition(master);
        const rawParams = params as { summonSpawnFx?: string; summonSlotAngles?: readonly number[] } | undefined;
        for (let slot = 0; slot < count; slot += 1) {
            if (independent) {
                const spread = Math.PI * 2 / Math.max(1, count);
                const angle = slot * spread + (context.random() - 0.5) * spread * 0.6;
                const scatterRadius = Math.max(0, params?.summonScatterRadius ?? SUMMON_SCATTER_RADIUS);
                const staggerSeconds = Math.max(0, params?.summonStaggerSeconds ?? SUMMON_STAGGER_SECONDS);
                const appearDelaySeconds = Math.max(0, params?.summonAppearDelaySeconds ?? SUMMON_APPEAR_DELAY_SECONDS);
                const radius = Math.sqrt(context.random()) * scatterRadius;
                const fxAt = state.elapsedSeconds + slot * staggerSeconds;
                (state.pendingSummons ??= []).push({
                    fxAtSeconds: Math.round(fxAt * 1e9) / 1e9,
                    spawnAtSeconds: Math.round((fxAt + appearDelaySeconds) * 1e9) / 1e9,
                    owner: master.owner,
                    cardId: master.cardId,
                    tier: master.tier,
                    sourceHexId: master.sourceHexId,
                    masterId: master.id,
                    skillId: definition.attackProfile.skillId,
                    skillName: definition.attackProfile.name,
                    effectPrefabPath: rawParams?.summonSpawnFx ?? ZC_EFFECT_PATHS.fissionSpawn,
                    x: origin.x + Math.cos(angle) * radius,
                    y: origin.y + Math.sin(angle) * radius,
                    maxHp,
                    attack: inherited.attack,
                    moveSpeed: inherited.moveSpeed,
                    attackInterval: inherited.attackInterval,
                    attackRange: inherited.attackRange,
                    bodyRadius: inherited.bodyRadius,
                    summonUntil: seconds > 0 ? state.elapsedSeconds + seconds : undefined,
                    summonAlpha: alpha < 1 ? alpha : undefined,
                    summonIndependent: true,
                });
                queued += 1;
                continue;
            }
            const clone = context.spawnUnit(master.owner, card, master.tier, master.sourceHexId, true);
            if (!clone) continue;
            clone.maxHp = clone.hp = maxHp;
            clone.inheritedStats = { ...inherited, maxHp };
            clone.summonMasterId = master.id;
            context.markSummon(clone);
            if (follow) {
                clone.summonSlot = slot;
                clone.summonSlotRadius = slotRadius > 0 ? slotRadius : undefined;
                if (auraRadiusWorld > 0) {
                    const half = zcSummonAuraLeashHalfWorld(auraCoverScale);
                    clone.summonLeashRadius = half.x;
                    clone.summonLeashRadiusY = half.y;
                }
            }
            if (seconds > 0) clone.summonUntil = state.elapsedSeconds + seconds;
            if (alpha < 1) clone.summonAlpha = alpha;
            if (rawParams?.summonSlotAngles) clone.summonSlotAngles = rawParams.summonSlotAngles;
            this.placeSummon(clone, master, slot, slotRadius, follow, context);
            spawned.push(clone);
        }
        if (auraRadiusTable > 0 && spawned.length + queued > 0) {
            this.pushSummonAuraZone(master, auraRadiusTable, seconds, auraCoverScale,
                definition.attackProfile.skillId, definition.attackProfile.name, context);
        }
        if (zcSkillCastWatched(master.unitId)) {
            skillCastLog('召唤', `${master.unitId}#${master.id} 召出 ${spawned.length + queued}/${count} 个`
                + `（生命 ${Math.round(hpInherit * 100)}% / 攻击 ${Math.round(attackInherit * 100)}%`
                + `，持续 ${seconds > 0 ? `${seconds}s` : '到战死'}`
                + `${independent ? `，散落半径 ${SUMMON_SCATTER_RADIUS}、间隔 ${SUMMON_STAGGER_SECONDS}s、`
                    + `透明度 ${Math.round(alpha * 100)}%` : ''}`
                + `${follow ? `，阵位半径 ${slotRadius.toFixed(1)}` : '，自由行动'}）`);
        }
        return spawned.length + queued > 0;
    }

    static flushPendingSummons(context: IZCSummonContext): void {
        const pending = context.state.pendingSummons;
        if (!pending || !pending.length) return;
        const now = context.state.elapsedSeconds;
        let write = 0;
        for (let read = 0; read < pending.length; read += 1) {
            const entry = pending[read];
            if (entry.fxPlayed !== true && now + 1e-9 >= entry.fxAtSeconds) {
                entry.fxPlayed = true;
                this.pushSummonSpawnFx(context.state, entry);
            }
            if (now + 1e-9 < entry.spawnAtSeconds) {
                if (write !== read) pending[write] = entry;
                write += 1;
                continue;
            }
            this.materializeSummon(entry, context);
        }
        pending.length = write;
    }

    static syncSummons(context: IZCSummonContext): void {
        const state = context.state;
        if (!state.units.length) return;
        const now = state.elapsedSeconds;
        for (const unit of state.units) {
            if (unit.summonMasterId === undefined) continue;
            if (unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) continue;
            const expired = unit.summonUntil !== undefined && now >= unit.summonUntil - 1e-9;
            if (expired) {
                unit.battleState = ZCUnitBattleState.Dead;
                unit.hp = 0;
                unit.deathRemoveAt = now;
                continue;
            }
            if (unit.summonIndependent === true) continue;
            const master = context.unitsById.get(unit.summonMasterId);
            if (!master || master.battleState === ZCUnitBattleState.Dead || master.hp <= 0) {
                unit.battleState = ZCUnitBattleState.Dead;
                unit.hp = 0;
                unit.deathRemoveAt = now;
                continue;
            }
            if (unit.summonSlot === undefined) continue;
            const leash = unit.summonLeashRadius;
            if (!(typeof leash === 'number' && leash > 0)) {
                this.placeSummon(unit, master, unit.summonSlot, unit.summonSlotRadius ?? 0, true, context);
                continue;
            }
            const leashY = unit.summonLeashRadiusY;
            this.leashSummon(unit, master, leash, typeof leashY === 'number' && leashY > 0 ? leashY : leash, context);
        }
    }

    static cloneGateUnit(source: ZCUnitState, context: IZCSummonContext): ZCUnitState | void {
        const card = findCatalogCard(source.cardId);
        if (!card) return;
        const clone = context.spawnUnit(source.owner, card, source.tier, source.sourceHexId);
        if (!clone) return;
        const definition = source.inheritedStats ?? context.effectiveDefinitionFor(source.owner, source.unitId);
        clone.maxHp = clone.hp = source.maxHp;
        clone.attackMultiplier = source.attackMultiplier;
        clone.neutralReinforcement = source.neutralReinforcement;
        clone.freeX = source.freeX;
        clone.freeY = source.freeY;
        clone.facingRadians = source.facingRadians;
        clone.gateSize = source.gateSize;
        clone.gateScale = source.gateScale;
        clone.gateMoveMultiplier = source.gateMoveMultiplier;
        clone.gateAttackSpeedMultiplier = source.gateAttackSpeedMultiplier;
        clone.gateDamageMultiplier = source.gateDamageMultiplier;
        clone.gateHpFlat = source.gateHpFlat;
        clone.passiveStatusApplied = source.passiveStatusApplied;
        context.cloneUnitStatuses(String(source.id), String(clone.id));
        clone.inheritedStats = {
            attack: definition.attack,
            moveSpeed: definition.moveSpeed,
            attackInterval: definition.attackInterval,
            attackRange: definition.attackRange,
            bodyRadius: definition.bodyRadius,
            ...(source.inheritedStats?.maxHp !== undefined ? { maxHp: source.inheritedStats.maxHp } : {}),
        };
        return clone;
    }

    private static pushSummonAuraZone(
        master: ZCUnitState,
        radiusTable: number,
        seconds: number,
        coverScale: number,
        skillId: number,
        skillName: string,
        context: IZCSummonContext,
    ): void {
        const state = context.state;
        const origin = context.unitPosition(master);
        const duration = seconds > 0 ? seconds : SUMMON_AURA_FALLBACK_SECONDS;
        state.groundZones.push({
            x: origin.x,
            y: origin.y,
            radius: radiusTable * context.rules.combatDistanceScale,
            owner: master.owner,
            sourceUnitId: master.id,
            skillId,
            skillName,
            effectPrefabPath: ZC_EFFECT_PATHS.sustainedAura,
            holdVisual: true,
            followUnitId: master.id,
            effectScale: coverScale,
            remainingSeconds: duration,
            wavesLeft: 0,
            nextWaveAt: state.elapsedSeconds + duration,
            waveInterval: duration,
            damage: 0,
            slowRatio: 0,
            expireDamage: 0,
        });
    }

    private static pendingSummonCount(state: ZCSnapshot, master: ZCUnitState): number {
        const pending = state.pendingSummons;
        if (!pending || !pending.length) return 0;
        let total = 0;
        for (const entry of pending) {
            if (entry.owner !== master.owner || entry.cardId !== master.cardId) continue;
            total += 1;
        }
        return total;
    }

    static pushSummonSpawnFx(
        state: ZCSnapshot,
        entry: Pick<IZCPendingSummon, 'owner' | 'masterId' | 'skillId' | 'skillName' | 'x' | 'y'> & {
            effectPrefabPath?: string;
        },
    ): void {
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: entry.owner,
            sourceUnitId: entry.masterId,
            targetUnitId: null,
            skillId: entry.skillId,
            skillName: entry.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: entry.effectPrefabPath ?? ZC_EFFECT_PATHS.fissionSpawn,
            fromX: entry.x,
            fromY: entry.y,
            toX: entry.x,
            toY: entry.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: ZC_SUMMON_SPAWN_FX_SECONDS,
        });
    }

    private static materializeSummon(entry: IZCPendingSummon, context: IZCSummonContext): void {
        const card = context.cards[entry.owner].get(entry.cardId) ?? findCatalogCard(entry.cardId);
        if (!card) return;
        const clone = context.spawnUnit(entry.owner, card, entry.tier, entry.sourceHexId, true);
        if (!clone) return;
        clone.maxHp = clone.hp = entry.maxHp;
        clone.inheritedStats = {
            attack: entry.attack,
            moveSpeed: entry.moveSpeed,
            attackInterval: entry.attackInterval,
            attackRange: entry.attackRange,
            bodyRadius: entry.bodyRadius,
            maxHp: entry.maxHp,
        };
        clone.summonMasterId = entry.masterId;
        if (entry.summonIndependent === true) clone.summonIndependent = true;
        context.markSummon(clone);
        if (entry.summonUntil !== undefined) clone.summonUntil = entry.summonUntil;
        if (entry.summonAlpha !== undefined) clone.summonAlpha = entry.summonAlpha;
        context.placeAt(clone, entry.x, entry.y, true);
    }

    private static summonAliveCount(state: ZCSnapshot, master: ZCUnitState): number {
        let total = 0;
        for (const unit of state.units) {
            if (unit.summonMasterId === undefined) continue;
            if (unit.owner !== master.owner || unit.unitId !== master.unitId) continue;
            if (unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) continue;
            total += 1;
        }
        return total;
    }

    private static placeSummon(
        unit: ZCUnitState,
        master: ZCUnitState,
        slot: number,
        radius: number,
        follow: boolean,
        context: IZCSummonContext,
    ): void {
        const origin = context.unitPosition(master);
        if (!follow || !(radius > 0)) {
            context.placeAt(unit, origin.x, origin.y, true);
            return;
        }
        const degreesList = unit.summonSlotAngles && unit.summonSlotAngles.length > 0
            ? unit.summonSlotAngles : SUMMON_SLOT_DEGREES;
        const degrees = degreesList[slot % degreesList.length];
        const angle = master.facingRadians + degrees * Math.PI / 180;
        context.placeAt(unit,
            origin.x + Math.cos(angle) * radius, origin.y + Math.sin(angle) * radius, true);
    }

    private static leashSummon(
        unit: ZCUnitState,
        master: ZCUnitState,
        leashX: number,
        leashY: number,
        context: IZCSummonContext,
    ): void {
        const origin = context.unitPosition(master);
        const current = context.unitPosition(unit);
        const dx = current.x - origin.x;
        const dy = current.y - origin.y;
        const nx = dx / leashX;
        const ny = dy / leashY;
        const norm = Math.sqrt(nx * nx + ny * ny);
        if (norm <= 1 + 1e-6) return;
        context.placeAt(unit, origin.x + dx / norm, origin.y + dy / norm, true);
    }
}
