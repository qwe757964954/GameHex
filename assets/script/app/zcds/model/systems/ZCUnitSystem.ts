import type { IZCModelServices } from './ZCModelServices';
import { findCatalogCard, type ZCDeckCard, type ZCUnitDefinition } from '../ZCCombatCatalog';
import type { IZCPendingSummon, ZCCombatTarget, ZCSnapshot, ZCUnitState } from '../ZCGameTypes';
import { ZCCombatSystem } from './ZCCombatSystem';
import { ZC_PORTAL_FLIGHT_SECONDS } from '../ZCBattlePresentationQueue';
import type { IZCDashStep } from './ZCMovementSystem';
import type { IZCDashHit } from './ZCUnitTargeting';
import {
    HEX_GRID_LOGICAL_COLUMN_STEP,
    HEX_GRID_LOGICAL_ROW_STEP,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../../../../core/hex/HexGridLayout';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { ZC_EFFECT_PATHS } from '../ZCEffectCatalog';
import { ZC_EFFECT_SCALE } from '../ZCEffectTuning';
import type { ZCOwner } from '../ZCMapConfig';
import type { ZCSkillRuntimeDefinition } from '../ZCSkillRuntime';
import { skillCastLog, zcSkillCastWatched } from '../../ZCSkillCastDiagnostics';

export interface IZCUnitTargeting {
    acquire(unit: ZCUnitState): void;
    acquireCaptainTarget?(unit: ZCUnitState, radius: number, allowHatred: boolean): void;
    refreshPriorityTarget?(unit: ZCUnitState): boolean;
    current(unit: ZCUnitState, out?: ZCCombatTarget): ZCCombatTarget | null;
    isInAttackRange(unit: ZCUnitState): boolean;
    isOutOfAttackRange(unit: ZCUnitState): boolean;
    /** 普攻射程内是否已有可打目标；缺省视为不设闸门。*/
    hasTargetInAttackRange?(unit: ZCUnitState): boolean;
    /** 当前普攻射程，给技能搜索半径封顶用；缺省不封顶。*/
    attackReachOf?(unit: ZCUnitState): number;
    findStepToward(unit: ZCUnitState): number | null;
    face(unit: ZCUnitState): void;
    reportTargetChange?(unit: ZCUnitState): void;
    /** 本帧冲刺倍率（`>= 1`）；缺省按 1 处理，等价于没配冲刺。*/
    chargeSpeedScale?(unit: ZCUnitState): number;
    /** 冲刺路径上第一个撞到的敌人；缺省时冲刺只会跑到终点、不发生碰撞。*/
    dashFirstHit?(unit: ZCUnitState, fromX: number, fromY: number, toX: number, toY: number): IZCDashHit | null;
    /** 检测近身是否有敌方单位正在攻击我方建筑/城墙。*/
    findNearbyStructureBreaker?(unit: ZCUnitState, maxDistance?: number): ZCUnitState | null;
}

export interface IZCUnitMovement {
    /** `speedScale` = 冲刺倍率（缺省 1 ⇒ 与旧签名逐字一致）。*/
    advanceTowardUnit(unit: ZCUnitState, target: ZCUnitState, dt: number, speedScale?: number): void;
    /** 朝任意点直线走一步（不寻路）。可选：缺省 ⇒ 召唤物不追击，只在射程内出手。*/
    advanceTowardPoint?(unit: ZCUnitState, x: number, y: number, dt: number, speedScale?: number): void;
    advanceUnitMovement(unit: ZCUnitState, dt: number, speedScale?: number): void;
    startMarch(unit: ZCUnitState): void;
    advanceMarch(unit: ZCUnitState, dt: number): void;
    /** 冲刺一步的预测落点（不落盘）。可选：缺省 ⇒ 冲刺整段不启用，退回旧追击。*/
    dashStep?(unit: ZCUnitState, dt: number, speedScale: number): IZCDashStep;
    /** 把单位摆到连续坐标（冲刺落位）。可选：与 `dashStep` 成对出现。*/
    placeAt?(unit: ZCUnitState, x: number, y: number, keepFacing?: boolean): void;
}

export interface IZCUnitContext extends Pick<IZCModelServices, 'effectiveDefinition' | 'random'> {
    now(): number;
    readonly rules?: Readonly<ZCRuntimeRules>;
    /** 当前硬控（无则 null）；受控单位由状态机闸门冻结一切行动。*/
    controlOf(unit: ZCUnitState): { kind: string; defId: string } | null;
    /** 软控：禁普攻，移动与技能照常；缺省不禁。*/
    attackBlockedOf?(unit: ZCUnitState): boolean;
    readonly unitById: ReadonlyMap<number, ZCUnitState>;
    readonly targeting: IZCUnitTargeting;
    readonly movement: IZCUnitMovement;
    refreshCaptainAnchor?(unit: ZCUnitState): void;
    patrolCaptain?(unit: ZCUnitState, dt: number): 'move' | 'idle';
    sendAttack(unit: ZCUnitState): void;
}

const BORN_SECONDS = 0.2;
const SOLDIER_WAIT_MIN = 0.15;
const SOLDIER_WAIT_RANDOM = 0.15;
/** 冲刺超时的兜底余量：正常按「到点 / 撞到」收场，这里只防终点不可达。*/
const DASH_TIMEOUT_MARGIN = 2;
const DASH_MIN_SECONDS = 0.15;
const CHASE_MAX_SECONDS = 5;
const CHASE_MAX_DISTANCE = 3 * HEX_GRID_LOGICAL_ROW_STEP;

/** 单位战斗状态机；由编排层提供索敌、命中和移动操作。*/
export class ZCUnitSystem {
    static update(units: readonly ZCUnitState[], dt: number, context: IZCUnitContext): void {
        for (const unit of units) {
            this.updateUnit(unit, dt, context);
            context.targeting.reportTargetChange?.(unit);
        }
    }

    private static switchWaitAttack(unit: ZCUnitState, context: IZCUnitContext): void {
        ZCCombatSystem.switchState(unit, 'waitAttack');
        unit.waitUntil = context.now() + SOLDIER_WAIT_MIN + context.random() * SOLDIER_WAIT_RANDOM;
    }

    private static startAttack(unit: ZCUnitState, context: IZCUnitContext): void {
        // 软控只禁普攻、不冻移动；直接返回，解控后下一帧到点就能补拳。
        if (context.attackBlockedOf?.(unit)) return;
        // 出手前重新确认目标与射程，避免在等待期间攻击已经移动的单位。
        if (!context.targeting.current(unit) || !context.targeting.isInAttackRange(unit)) {
            ZCCombatSystem.switchState(unit, 'target');
            return;
        }
        context.targeting.face(unit);
        ZCCombatSystem.switchState(unit, 'attack');
        unit.attackHitDone = false;
        unit.nextAttackAt = context.now() + context.effectiveDefinition(unit).attackInterval;
    }

    private static endDash(unit: ZCUnitState): void {
        unit.dashUntil = undefined;
        unit.dashX = undefined;
        unit.dashY = undefined;
    }

    /**
     * 起冲：把目标当时的坐标拍成快照，之后直线跑过去。
     * 冷却不在这里扣，从撞上/冲空那一刻才开始计时（冲刺整段就是这一拳的动作）。
    */
    private static startDash(unit: ZCUnitState, target: ZCCombatTarget, speedScale: number, context: IZCUnitContext): void {
        const definition = context.effectiveDefinition(unit);
        unit.dashX = target.x;
        unit.dashY = target.y;
        const span = Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY)
            ? Math.hypot(target.x - unit.freeX, target.y - unit.freeY)
            : 0;
        //  超时只是兜底（终点被挡 / 坐标异常时别让冲刺永远挂着），正常靠「到点」结束。
        unit.dashUntil = context.now() + Math.max(DASH_MIN_SECONDS,
            span / Math.max(1e-6, definition.moveSpeed * speedScale) * DASH_TIMEOUT_MARGIN);
        unit.charging = true;
    }

    /**
     * 冲刺的一帧：直线推进 → 判路径第一个碰撞 → 结算普攻；没人就跑到终点、不结算伤害。
     * 这条分支抢在所有状态之前，起手后不再被索敌改写朝向。
    */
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
            //  停在接触点再结算：让「撞上」「伤害数字」「气浪」落在同一个地方，而不是穿过去才掉血。
            movement.placeAt(unit, hit.x, hit.y);
            if (hit.kind === 'unit') {
                unit.targetUnitId = hit.id;
                unit.targetWallHexId = null;
                unit.targetBuildingHexId = null;
            } else {
                //  撞的是城墙 / 建筑：目标就是那个地块，`sendAttack` 会根据 kind 走 `damageWall / damageBuilding`。
                unit.targetUnitId = null;
                unit.targetWallHexId = hit.kind === 'wall' ? hit.id : null;
                unit.targetBuildingHexId = hit.kind === 'building' ? hit.id : null;
            }
            context.sendAttack(unit);
            this.endDash(unit);
            this.startDashCooldown(unit, context);
            return;
        }
        movement.placeAt(unit, step.x, step.y);
        if (step.landed) {
            //  冲空：一分伤害都不打，但这次普攻一样要进冷却（用户口径「冲空也吃冷却」）。
            this.endDash(unit);
            this.startDashCooldown(unit, context);
            return;
        }
        //  表现层靠 `charging` 把移动动作换成循环的攻击动作（设计案「开始冲刺时播放循环的攻击动作」）。
        unit.charging = true;
    }

    /**
     * 冲刺收场后进冷却：原地待机，不索敌、不挪窝。
     * `nextAttackAt` 管再出手时机，`dashRecoverUntil` 管这 0.7s 站住别动。
    */
    private static startDashCooldown(unit: ZCUnitState, context: IZCUnitContext): void {
        unit.nextAttackAt = context.now() + context.effectiveDefinition(unit).attackInterval;
        unit.dashRecoverUntil = unit.nextAttackAt;
        //  冷却期间是待机姿势，不是出拳姿势 —— `charging` 已经被推进逻辑清过一遍，
        //  这里再显式落一次，免得末帧的 `charging = true` 把待机动作盖出去。
        unit.charging = false;
        ZCCombatSystem.switchState(unit, 'idle');
    }

    /**
     * 能冲就冲，抢在 `waitAttack / idle / move` 之前统一判一次。
     * 四条门槛缺一不可：有目标、在冲刺距离内、冷却就绪、上下文提供冲刺能力。
    */
    private static tryStartDash(unit: ZCUnitState, dt: number, context: IZCUnitContext): boolean {
        //  冲刺就是这套普攻本身 ⇒ 软控期间一样不许起冲（否则「禁攻击」形同虚设）。
        if (context.attackBlockedOf?.(unit)) return false;
        if (unit.battleState === 'attack' || unit.battleState === 'born'
            || unit.battleState === 'moveForward' || unit.battleState === 'dead') return false;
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
        if (unit.battleState === 'attack') {
            if (target && !unit.attackHitDone && unit.stateTime >= definition.attackHitTime) context.sendAttack(unit);
            if (unit.stateTime >= definition.attackDuration) ZCCombatSystem.switchState(unit, 'idle');
            return;
        }
        if (!target) {
            unit.targetUnitId = null;
            context.targeting.acquireCaptainTarget?.(unit, context.rules.captainSearchRadius,
                unit.captainPhase === 'patrol' || unit.captainPhase === 'return');
            target = context.targeting.current(unit);
        }
        if (!target) {
            const state = context.patrolCaptain?.(unit, dt) ?? 'idle';
            if (unit.battleState !== state) ZCCombatSystem.switchState(unit, state);
            return;
        }
        if (unit.captainPhase !== 'combat') {
            unit.captainPhase = 'combat';
            delete unit.captainPatrolX;
            delete unit.captainPatrolY;
            delete unit.captainPatrolWaitUntil;
        }
        if (context.targeting.isInAttackRange(unit)) {
            context.targeting.face(unit);
            if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
            if (context.now() >= unit.nextAttackAt) this.startAttack(unit, context);
            return;
        }
        context.movement.advanceTowardPoint?.(unit, target.x, target.y, dt);
        if (unit.battleState !== 'move') ZCCombatSystem.switchState(unit, 'move');
    }

    private static updateUnit(unit: ZCUnitState, dt: number, context: IZCUnitContext): void {
        if (unit.battleState === 'dead' || unit.hp <= 0) {
            this.endDash(unit);   // 冲刺中被打死：别把 dead 状态的终点快照留在快照里
            return;
        }
        // 冲刺标记每帧先清：它是本帧派生量，残留会让表现层停在出拳姿势。
        unit.charging = false;
        // 仇恨惰性 GC：过期或目标已死/失效时主动置空，避免陈旧或僵尸 ID 残留
        if (unit.hatredUnitId !== null) {
            if (context.now() > unit.hatredUntil) {
                unit.hatredUnitId = null;
                unit.hatredUntil = 0;
            } else {
                const hater = context.unitById.get(unit.hatredUnitId);
                if (!hater || hater.battleState === 'dead' || hater.hp <= 0 || hater.owner === unit.owner) {
                    unit.hatredUnitId = null;
                    unit.hatredUntil = 0;
                }
            }
        }
        // 硬控优先：冻结 stateTime、索敌、移动与攻击；仇恨时间窗口随硬控等量顺延；冲刺中挨控则作废并按冲空进冷却。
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
        // 冲刺起手后抢在所有状态之前推进，中途不再索敌改道；目标死亡也不刹车。
        if (unit.dashUntil !== undefined) {
            if (context.now() < unit.dashUntil) {
                this.updateDash(unit, dt, context);
                return;
            }
            this.endDash(unit);   // 超时兜底：按冲空收场，同样要进冷却
            this.startDashCooldown(unit, context);
        }
        //  腾云驾雾（仙桃行者 68009，2026-11-24 第 44 批）：四段突进连击期间，位移与出手
        //  全归 `ZCSkillTriggerSystem.applyDashChain`（它每帧 `blinkTo` + 到位 `strike`）。
        //  这里必须整段跳过：不索敌（否则中途锁到新目标）、不出手（会多打一发普攻）、
        //  不自己挪窝（会和 `blinkTo` 每帧抢坐标，画面抖成一团）。
        //  `dashChainIndex` 有值 = 序列在跑；`undefined` = 空闲，存量单位逐字不变。
        if (unit.dashChainIndex !== undefined) return;
        unit.stateTime = Math.round((unit.stateTime + dt) * 1e9) / 1e9;
        const definition = context.effectiveDefinition(unit);

        if (unit.battleState === 'born') {
            if (unit.stateTime >= BORN_SECONDS && (!unit.portalFlight
                || context.now() >= unit.portalFlight.startedAt + ZC_PORTAL_FLIGHT_SECONDS)) {
                ZCCombatSystem.switchState(unit, 'target');
            }
            return;
        }
        // 冲刺冷却期间原地待机，不索敌也不挪窝。
        if (unit.dashRecoverUntil !== undefined) {
            if (context.now() < unit.dashRecoverUntil) {
                if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
                return;
            }
            unit.dashRecoverUntil = undefined;
        }
        if (unit.captain) {
            this.updateCaptain(unit, dt, context, definition);
            return;
        }
        if (context.targeting.refreshPriorityTarget?.(unit)) {
            ZCCombatSystem.switchState(unit, 'target');
        }
        if (unit.chase && context.targeting.isInAttackRange(unit)) delete unit.chase;
        if (unit.battleState === 'attack') {
            if (!unit.attackHitDone && unit.stateTime >= definition.attackHitTime) context.sendAttack(unit);
            if (unit.stateTime >= definition.attackDuration) ZCCombatSystem.switchState(unit, 'idle');
            return;
        }
        // buff 施法原地锁：停移动但保留攻击，射程内有目标且冷却到点照常出手。
        if (unit.castHoldUntil !== undefined) {
            if (context.now() < unit.castHoldUntil) {
                if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
                if (context.targeting.current(unit) && context.targeting.isInAttackRange(unit)
                    && context.now() >= unit.nextAttackAt) {
                    this.startAttack(unit, context);
                }
                return;
            }
            unit.castHoldUntil = undefined;
        }
        // ── 跟随型召唤物（`summonMasterId` 有值、且不是独立分身）──
        //  位置由 `ZCGameModel.syncSummons` 看着（不是无脑钉死）：配了拴绳 `summonLeashRadius`
        //  就只在出圈时拉回边界，圈里随便走 ⇒ 这里**不许走正常寻路**（`advanceUnitMovement`
        //  那套会按格推进 `progress`，和拴绳的自由坐标打架），只允许「朝目标直线挪一步」。
        //  召唤物要做的事按优先级：射程内 ⇒ 出手；射程外 ⇒ 圈内追一步；
        //  没目标 / 没拴绳 ⇒ 站住（设计口径「跟随本体移动，并主动攻击离自己最近的敌人」）。
        //
        //  放在 `attack` 分支**之后**：攻击动作要照常走完 `attackDuration` 才回 idle，
        //  提前 return 会让它们一直卡在第一帧的挥拳姿势。
        //
        //  🔴 `summonIndependent`（2026-11-19 第 26 批 101404 分裂菇分身）**不进这个短路**：
        //  设计口径「移动、攻击速度、攻击范围属性与本体一致，也会去寻找敌人攻击」，
        //  它就是个普通战斗单位，必须走下面完整的 target / move / 追人分支。
        if (unit.summonMasterId !== undefined && unit.summonIndependent !== true) {
            if (context.attackBlockedOf?.(unit)) return;   // 软控禁普攻：原地站着不动
            context.targeting.acquire(unit);
            const target = context.targeting.current(unit);
            if (!target) {
                if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
                return;
            }
            if (context.targeting.isInAttackRange(unit) && context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
                return;
            }
            //  ── 圈内追击（2026-11-21 第 36 批）──
            //  🔴 不追就是「四个舞伴站着发呆」：它们被钉在阵位上，而普攻射程只有
            //  `(attackRange + 目标半身) × combatDistanceScale` ≈ 17 世界 px，
            //  阵位半径却有 36 —— 敌人贴到本体脸上也够不到（用户实测「现在不会攻击了」）。
            //  只有在配了 `summonLeashRadius` 时才追（没配就还是老行为：只打射程内的）。
            //  追是直线走、不寻路：拴绳半径就一两格，直线足够；出圈的位移由 `syncSummons` 拉回。
            if (unit.summonLeashRadius !== undefined && context.movement.advanceTowardPoint
                && !context.targeting.isInAttackRange(unit)) {
                //  目标坐标就在 `ZCCombatTarget` 上（城墙 / 建筑给的是格心）⇒ 结构目标同样能追。
                const master = unit.summonMasterId !== undefined ? context.unitById.get(unit.summonMasterId) : undefined;
                const masterPos = master ? { x: master.freeX, y: master.freeY } : null;
                const reach = context.targeting.attackReachOf?.(unit) ?? 0;
                const leashLimit = (unit.summonLeashRadius + reach) * 1.5;
                const withinLeash = !masterPos || Math.hypot(target.x - masterPos.x, target.y - masterPos.y) <= leashLimit;
                if (withinLeash) {
                    context.movement.advanceTowardPoint(unit, target.x, target.y, dt);
                    if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
                    return;
                }
            }
            if (unit.battleState !== 'idle') ZCCombatSystem.switchState(unit, 'idle');
            return;
        }
        //  冲刺是这套普攻本身 ⇒ 能冲就冲，抢在「贴身挥拳 / 站定等冷却 / 追人」之前。
        if (this.tryStartDash(unit, dt, context)) return;
        if (unit.battleState === 'waitAttack') {
            if (!context.targeting.current(unit) || context.targeting.isOutOfAttackRange(unit)) {
                ZCCombatSystem.switchState(unit, 'target');
            } else if (context.now() >= unit.waitUntil && context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
            }
            return;
        }

        if (unit.battleState === 'target') {
            context.targeting.acquire(unit);
            if (!context.targeting.current(unit)) {
                ZCCombatSystem.switchState(unit, 'moveForward');
            } else if (context.targeting.isInAttackRange(unit)) {
                ZCCombatSystem.switchState(unit, 'idle');
            } else {
                ZCCombatSystem.switchState(unit, 'move');
            }
            return;
        }

        // 正在射程内锁定目标时保持当前目标（RTS 式仇恨锁）：
        // 目标死亡或移出射程（isTargetOutOfAttackRange 滞回判定）后才重新索敌，切到最近的。
        // 若受击产生了活跃仇恨且当前处于非单位目标（打墙/打建筑）或追击未进射程，允许打破锁定重索敌。
        // 若当前目标不在普攻射程内（追人/走位），且近身有敌方正在攻击我方建筑/城墙，允许打破锁定重索敌守家。
        const target = context.targeting.current(unit);
        const hasActiveHatred = unit.hatredUnitId !== null && context.now() <= unit.hatredUntil;
        const notInAttackRange = !target || !context.targeting.isInAttackRange(unit);
        let canBreakLock = hasActiveHatred && target && (target.kind !== 'unit' || notInAttackRange);
        if (!canBreakLock && notInAttackRange && context.targeting.findNearbyStructureBreaker) {
            const breaker = context.targeting.findNearbyStructureBreaker(unit);
            if (breaker) {
                unit.hatredUnitId = breaker.id;
                unit.hatredUntil = context.now() + 5;
                canBreakLock = true;
            }
        }
        const lockedAndFighting = (unit.battleState === 'idle' || unit.battleState === 'move')
            && !!target && !canBreakLock;
        if (!lockedAndFighting) {
            context.targeting.acquire(unit);
            if (context.targeting.current(unit)) ZCCombatSystem.switchState(unit, context.targeting.isInAttackRange(unit) ? 'idle' : 'move');
            else if (unit.battleState !== 'moveForward') ZCCombatSystem.switchState(unit, 'moveForward');
        }

        if (unit.battleState === 'idle') {
            if (!context.targeting.current(unit)) {
                ZCCombatSystem.switchState(unit, 'target');
            } else if (context.targeting.isOutOfAttackRange(unit)) {
                ZCCombatSystem.switchState(unit, 'move');
            } else if (context.now() >= unit.nextAttackAt) {
                this.startAttack(unit, context);
            }
            return;
        }

        if (unit.battleState === 'move') {
            const target = context.targeting.current(unit);
            if (!target) {
                ZCCombatSystem.switchState(unit, 'target');
                return;
            }
            if (context.targeting.isInAttackRange(unit)) {
                delete unit.chase;
                if (context.now() >= unit.nextAttackAt) this.switchWaitAttack(unit, context);
                else ZCCombatSystem.switchState(unit, 'idle');
                return;
            }
            if (target.kind === 'unit') {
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
                    ZCCombatSystem.switchState(unit, 'moveForward');
                    return;
                }
            } else delete unit.chase;
            // 冲刺已在 tryStartDash 统一处理，走到这里说明没配冲刺或不在冲刺距离内。
            if (target.kind === 'unit') {
                const targetUnit = context.unitById.get(target.id);
                if (targetUnit && targetUnit.sourceHexId === unit.sourceHexId) {
                    context.movement.advanceTowardUnit(unit, targetUnit, dt);
                    return;
                }
            }
            if (unit.targetHexId === null) unit.targetHexId = context.targeting.findStepToward(unit);
            if (unit.targetHexId === null) {
                if (target.kind === 'unit') {
                    if (!unit.disengagedUnitIds?.includes(target.id)) {
                        unit.disengagedUnitIds = [...(unit.disengagedUnitIds ?? []), target.id];
                    }
                    unit.targetUnitId = null;
                    delete unit.chase;
                    ZCCombatSystem.switchState(unit, 'target');
                    return;
                }
                ZCCombatSystem.switchState(unit, 'idle');
                return;
            }
            context.movement.advanceUnitMovement(unit, dt);
            return;
        }

        if (unit.battleState === 'moveForward') {
            if (unit.marchAngle === null) context.movement.startMarch(unit);
            context.movement.advanceMarch(unit, dt);
            return;
        }
    }
}

/** 召唤物四向阵位角（度，0°=+x，90°=+y），叠加本体朝向 */
const SUMMON_SLOT_DEGREES = [135, 45, 225, 315] as const;
/** 独立分身散落半径（逻辑 px） */
const SUMMON_SCATTER_RADIUS = 20;
/** 分身依次出现间隔（秒） */
const SUMMON_STAGGER_SECONDS = 0.1;
/** 特效起播到生成实体的延迟（秒），避开隐形期提前受击 */
const SUMMON_APPEAR_DELAY_SECONDS = 0.32;
/** 分身生成特效时长（26 帧 @ 24fps） */
const ZC_SUMMON_SPAWN_FX_SECONDS = 26 / 24;
/** 独立分身默认透明度 */
const SUMMON_INDEPENDENT_ALPHA = 0.65;
/** 召唤光环兜底时长（秒） */
const SUMMON_AURA_FALLBACK_SECONDS = 6;
/** 召唤光环覆盖阵位随从的缩放倍率 */
export const ZC_SUMMON_AURA_COVER_SCALE = ZC_EFFECT_SCALE.summonAuraCoverScale;
/** 屏上 px / 世界 px（各向异性比例） */
const SUMMON_AURA_MAP_SCALE_X = HEX_GRID_VIEW_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP;
const SUMMON_AURA_MAP_SCALE_Y = HEX_GRID_VIEW_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP;
const SUMMON_AURA_RING_HALF_SCREEN_X = ZC_EFFECT_SCALE.summonAuraRingHalfScreenX;
const SUMMON_AURA_RING_HALF_SCREEN_Y = ZC_EFFECT_SCALE.summonAuraRingHalfScreenY;

/** 光圈在世界坐标下的覆盖半轴（世界 px） */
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
    readonly skillRuntime: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>>;
    readonly neutralSkillRuntime: ReadonlyMap<string, ZCSkillRuntimeDefinition>;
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

/** 召唤分身、延迟队列、阵位拴绳与门复制单位系统。 */
export class ZCSummonSystem {
    /**
     * 召出 `master` 的随从：按主技能行读 `summonCount` / `summonHpInherit` / `summonAttackInherit` 等。
     * 返回 `true` = 至少召出一个（含排队中），调用方才消费 CD / 累计次数。
     */
    static summonUnits(master: ZCUnitState, context: IZCSummonContext): boolean {
        const state = context.state;
        const definition = context.effectiveDefinition(master);
        const runtime = (master.neutralReinforcement ? context.neutralSkillRuntime : context.skillRuntime[master.owner])
            .get(`${master.unitId}:${definition.attackProfile.skillId}`);
        const params = runtime?.parameters;
        const count = Math.max(0, Math.round(params?.summonCount ?? 0));
        const hpInherit = Math.max(0, params?.summonHpInherit ?? 0);
        const attackInherit = Math.max(0, params?.summonAttackInherit ?? 0);
        //  三项缺一不可：漏配任何一项都按「参数不全」拒放（不消费 CD），
        //  而不是召出一群「0 血 / 0 攻击」的摆设 —— 那种错在场上完全看不出来。
        if (!(count >= 1) || !(hpInherit > 0) || !(attackInherit > 0)) return false;
        //  场上同种召唤物的同时存在上限（2026-11-19 第 26 批 101404）：
        //  设计原话「场上最多同时存在 12 个技能召唤出来的分裂菇；超过这个个数限制时不释放该技能」。
        //  口径取「这一批 + 现有 ≤ 上限才放」—— 不是「放到 12 为止」的截断。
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

    /** 把到点的排队召唤物真正生出来。 */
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

    /** 每帧推进召唤物（在 `ZCUnitSystem.update` 之前跑，保证状态机看到这一帧的位置）。 */
    static syncSummons(context: IZCSummonContext): void {
        const state = context.state;
        if (!state.units.length) return;
        const now = state.elapsedSeconds;
        for (const unit of state.units) {
            if (unit.summonMasterId === undefined) continue;
            if (unit.battleState === 'dead' || unit.hp <= 0) continue;
            const expired = unit.summonUntil !== undefined && now >= unit.summonUntil - 1e-9;
            if (expired) {
                unit.battleState = 'dead';
                unit.hp = 0;
                unit.deathRemoveAt = now;
                continue;
            }
            if (unit.summonIndependent === true) continue;
            const master = context.unitsById.get(unit.summonMasterId);
            if (!master || master.battleState === 'dead' || master.hp <= 0) {
                unit.battleState = 'dead';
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
            type: 'area',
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
            if (unit.battleState === 'dead' || unit.hp <= 0) continue;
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

