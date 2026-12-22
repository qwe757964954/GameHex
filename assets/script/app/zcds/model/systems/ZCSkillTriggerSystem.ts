import { sameSide, type IZCCombatSides } from '../ZCMapConfig';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../../core/hex/HexGridLayout';
import { missileLog, missileLogChanging, missileLogOnce } from '../../ZCMissileSkillDiagnostics';
import { skillCastLogChanging, skillCastLogOnce, zcSkillCastWatched } from '../../ZCSkillCastDiagnostics';
import { ZCControlKind, ZCStatusRefreshPolicy } from '../../../generated/refGen/ZCConfigEnums';
import { ZC_BLINK_CAST_EFFECT_PREFAB_PATH, ZC_BLINK_CAST_EFFECT_SECONDS } from '../ZCBlinkCastFx';
import { burstGuardStatusId } from '../ZCBurstFx';
import { ZCCombatEventType } from '../ZCCombatCatalog';
import { zcMissileFxOf } from '../ZCCombatEffectFlight';
import {
    ZC_DASH_EFFECT_LIFT_PX,
    ZC_DASH_EFFECT_PREFAB_PATH, ZC_DASH_EFFECT_SECONDS, ZC_DASH_EFFECT_TOTAL_SECONDS,
    dashGuardStatusId, dashVulnerableStatusId, pushDashGuardVisualEvent,
} from '../ZCDashFx';
import { ZC_EFFECT_BEHAVIOR_KEYS } from '../ZCEffectCatalog';
import { ZC_EFFECT_STATUS_PREFIX } from '../ZCEffectTuning';
import { fanSweepSlowStatusId } from '../ZCFanSweepFx';
import { ZCCombatAudioCue, type ZCSnapshot, type ZCUnitState, ZCUnitBattleState } from '../ZCGameTypes';
import type { ZCUnitStatPatch } from '../ZCModifierRuntime';
import { ZC_QUAKE_STRIKE_PREFAB_PATH, ZC_QUAKE_STRIKE_SECONDS } from '../ZCQuakeFx';
import {
    ZC_SINGLE_STRIKE_EFFECT_PREFAB_PATH, ZC_SINGLE_STRIKE_EFFECT_SECONDS,
    singleStrikeHasteStatusId, singleStrikeStunStatusId,
} from '../ZCSingleStrikeFx';
import { pushSkillRangeRingEvent, zcRangeRingEnabledForUnit } from '../ZCSkillRangeRingFx';
import type { ZCSkillRuntimeDefinition } from '../ZCSkillRuntime';
import { rayBeamVulnerabilityStatusId } from '../ZCRayBeamFx';
import { splashShotSlowStatusId } from '../ZCSplashShotFx';
import { ZCStatusBehaviorKind, type ZCStatusStatMods, type ZCStatusSystem } from '../ZCStatusEffect';
import { ZC_SELF_CAST_HOLD_SECONDS, ZC_SKILL_CAST_ACTION_SECONDS } from '../ZCUnitCastAction';
import { teamAuraStatusId } from '../ZCTeamAuraFx';
import { lowHpGuardStatusId } from '../ZCLowHpGuardFx';
import { selfCastStatusId } from '../ZCSelfCastFx';
import { ZC_BARRAGE_DEFAULT_INTERVAL } from '../ZCWindBarrageFx';
import { zcGroundZoneReaches } from './ZCGroundZoneSystem';
import { ZCSkillResolutionSystem } from './ZCSkillResolutionSystem';
import { ZCTargetingSystem, type ZCAuraShape } from './ZCTargetingSystem';
import type { IZCChargeDashOptions, IZCStrikeOptions } from './ZCAttackResolutionSystem';

export enum ZCSkillCastKey {
    SecondaryFan = 'secondary_fan',
    SelfAura = 'self_aura',
    BoltStrike = 'bolt_strike',
    ChainDamage = 'chain_damage',
    SummonUnit = 'summon_unit',
    Roar = 'roar',
    StormZone = 'storm_zone',
    RayBeam = 'ray_beam',
    FireZone = 'fire_zone',
    TrapPlace = 'trap_place',
    SplashShot = 'splash_shot',
    WindBolt = 'wind_bolt',
    MissileBarrage = 'missile_barrage',
    SporeBurst = 'spore_burst',
    FanSlow = 'fan_slow',
    ChargeShield = 'charge_shield',
    BurstAura = 'burst_aura',
}

type ZCSkillRelease = () => boolean | ZCUnitState;

export interface IZCSkillCastArgs {
    readonly target?: ZCUnitState;
    readonly statusId?: string;
    readonly dash?: IZCChargeDashOptions;
}

export interface IZCSkillTriggerContext extends IZCCombatSides {
    readonly statusSystem: ZCStatusSystem;

    selectSkillTarget?(source: ZCUnitState, radius: number, mode?: number, canHit?: (x: number, y: number) => boolean): ZCUnitState | null;

    runtimeOf(unit: ZCUnitState): ZCSkillRuntimeDefinition | undefined;
    fireBurst(unit: ZCUnitState): void;

    cast(key: ZCSkillCastKey, unit: ZCUnitState, runtime: ZCSkillRuntimeDefinition | undefined,
        args?: IZCSkillCastArgs): boolean;

    hexIdAt?(x: number, y: number): number | null;
    currentTarget?(unit: ZCUnitState): { readonly x: number; readonly y: number } | null;
    readonly distanceScale?: number;
    healUnit?(unit: ZCUnitState, amount: number): void;
    strike?(unit: ZCUnitState, options: IZCStrikeOptions): number;

    blinkTo?(unit: ZCUnitState, x: number, y: number, behaviorKey?: string): void;

    announceCast?(unit: ZCUnitState, behaviorKey: string): void;

    emitSkillAudio?(unit: ZCUnitState): void;

    unitPosition?(unit: ZCUnitState): { readonly x: number; readonly y: number };

    inAttackRange?(unit: ZCUnitState): boolean;

    attackReachOf?(unit: ZCUnitState): number;

    nearestEnemyDistance?(unit: ZCUnitState): number;

    statPatchOf?(unit: ZCUnitState): ZCUnitStatPatch | undefined;
}

const TEAM_AURA_SECONDS = 0.6;

const TEAM_BUFF_REFRESH_SECONDS = 0.6;

const TEAM_AURA_SLOTS = 3;

const STRIKE_RETRY_SECONDS = 0.2;
const ZC_STRIKE_NUMB_STATUS_ID = ZC_EFFECT_STATUS_PREFIX.boltNumb;
const STRIKE_RETRY_JITTER = 0.3;
const STRIKE_RETRY_SLOTS = 4;

const BLINK_CLONE_MAX_TARGETS = 6;

const STRIKE_PHASE_STRIDE = 0.3;
const STRIKE_PHASE_SLOTS = 8;

const SKILL_LANE = {
    None: 0,
    TeamBuff: 1 << 0,
    SelfCast: 1 << 1,
    CounterBuff: 1 << 2,
    SelfAura: 1 << 3,
    Bolt: 1 << 4,
    Chain: 1 << 5,
    Summon: 1 << 6,
    Roar: 1 << 7,
    Storm: 1 << 8,
    RayBeam: 1 << 9,
    FireZone: 1 << 10,
    DashChain: 1 << 11,
    Trap: 1 << 12,
    SplashShot: 1 << 13,
    WindShot: 1 << 14,
    MissileBarrage: 1 << 15,
    Burst: 1 << 16,
    Venom: 1 << 17,
    FanSweep: 1 << 18,
    ChargeShield: 1 << 19,
    RandomStrike: 1 << 20,
    BlinkStrike: 1 << 21,
    SingleStrike: 1 << 22,
    LegacyDash: 1 << 23,
    Secondary: 1 << 24,
    LowHpGuard: 1 << 25,
} as const;

export enum ZCSkillTriggerKind {
    Cd = 'cd',
    PerAttack = 'perAttack',
    Always = 'always',
}

export type ZCSkillLaneAdvance = (
    state: ZCSnapshot,
    unit: ZCUnitState,
    params: Readonly<Record<string, number>> | undefined,
    now: number,
    dt: number,
    context: IZCSkillTriggerContext,
    runtime: ZCSkillRuntimeDefinition | undefined,
    release: ZCSkillRelease,
    burstLane?: 'burst' | 'venom',
) => boolean | void;

export interface ZCSkillLaneSpec {
    readonly lane: number;

    readonly behaviorKeys: readonly string[];
    readonly trigger: ZCSkillTriggerKind;

    readonly signatureKeys: readonly string[];

    readonly gate: 'none' | 'release' | 'skill';
    readonly radiusKeys?: readonly string[];
    readonly radiusFallback?: number;

    readonly radiusZeroish?: boolean;
    readonly modeKeys?: readonly string[];
    readonly advance: ZCSkillLaneAdvance;

    readonly burstLane?: 'burst' | 'venom';
}

function buildBehaviorLaneBits(lanes: readonly ZCSkillLaneSpec[]): ReadonlyMap<string, number> {
    const bits = new Map<string, number>();
    for (const spec of lanes) {
        for (const key of spec.behaviorKeys) {
            bits.set(key, (bits.get(key) ?? SKILL_LANE.None) | spec.lane);
        }
    }
    return bits;
}

const SKILL_GATE_FROM = { x: 0, y: 0 };
const SKILL_GATE_TARGET = { x: 0, y: 0 };
const SKILL_GATE_SHAPE: ZCAuraShape = {
    x: 0, y: 0, radius: 0, rectHalfLength: 0, rectHalfHeight: 0, angleDegrees: undefined,
};

function writeSkillGateOrigin(unit: ZCUnitState, context: IZCSkillTriggerContext): void {
    const position = context.unitPosition?.(unit);
    SKILL_GATE_FROM.x = position ? position.x : unit.freeX;
    SKILL_GATE_FROM.y = position ? position.y : unit.freeY;
}

interface ISkillGateRuntime {
    context: IZCSkillTriggerContext | null;
    unit: ZCUnitState | null;
    spec: ZCSkillLaneSpec | null;
    params: Readonly<Record<string, number>> | undefined;
    auraScale: number;
    auraTriggerRange: number;
    secondaryRadius: number;
    checkedRelease: boolean;
    releaseValue: boolean;
}

const SKILL_GATE_RUNTIME: ISkillGateRuntime = {
    context: null,
    unit: null,
    spec: null,
    params: undefined,
    auraScale: 1,
    auraTriggerRange: 0,
    secondaryRadius: 0,
    checkedRelease: false,
    releaseValue: true,
};

function resetSkillGateRuntime(): void {
    SKILL_GATE_RUNTIME.context = null;
    SKILL_GATE_RUNTIME.unit = null;
    SKILL_GATE_RUNTIME.spec = null;
    SKILL_GATE_RUNTIME.params = undefined;
    SKILL_GATE_RUNTIME.auraScale = 1;
    SKILL_GATE_RUNTIME.auraTriggerRange = 0;
    SKILL_GATE_RUNTIME.secondaryRadius = 0;
    SKILL_GATE_RUNTIME.checkedRelease = false;
    SKILL_GATE_RUNTIME.releaseValue = true;
}

function skillGateRelease(): boolean {
    const state = SKILL_GATE_RUNTIME;
    if (!state.checkedRelease) {
        state.checkedRelease = true;
        const context = state.context;
        const unit = state.unit;
        state.releaseValue = context && unit && context.inAttackRange ? context.inAttackRange(unit) : true;
    }
    return state.releaseValue;
}

function canHitSkillGateSelfAura(x: number, y: number): boolean {
    const state = SKILL_GATE_RUNTIME;
    const unit = state.unit;
    const params = state.params;
    if (!unit || !params) return false;
    if (state.auraTriggerRange > 0 && Math.hypot(x - SKILL_GATE_FROM.x, y - SKILL_GATE_FROM.y) > state.auraTriggerRange) {
        return false;
    }
    SKILL_GATE_TARGET.x = x;
    SKILL_GATE_TARGET.y = y;
    return zcGroundZoneReaches(
        ZCTargetingSystem.auraShape(
            SKILL_GATE_FROM,
            unit.facingRadians,
            params,
            state.auraScale,
            SKILL_GATE_TARGET,
            SKILL_GATE_SHAPE,
        ),
        x,
        y,
    );
}

function canHitSkillGateSecondary(x: number, y: number): boolean {
    return Math.hypot(x - SKILL_GATE_FROM.x, y - SKILL_GATE_FROM.y) <= SKILL_GATE_RUNTIME.secondaryRadius;
}

function skillGateCast(): boolean | ZCUnitState {
    const state = SKILL_GATE_RUNTIME;
    const context = state.context;
    const unit = state.unit;
    const spec = state.spec;
    if (!context || !unit || !spec) return false;
    if (context.selectSkillTarget) {
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const mode = laneGateMode(state.params, spec);
        const radius = laneGateRadius(state.params, spec) * scale;
        if (spec.lane === SKILL_LANE.SelfAura && state.params) {
            writeSkillGateOrigin(unit, context);
            state.auraScale = scale;
            state.auraTriggerRange = Math.max(0, state.params.auraTriggerRange ?? 0) * scale;
            const search = ZCTargetingSystem.auraSearchRadius(state.params, scale) || radius;
            return context.selectSkillTarget(unit, search, mode, canHitSkillGateSelfAura) ?? false;
        }
        if (spec.lane === SKILL_LANE.Secondary && context.attackReachOf && context.unitPosition) {
            writeSkillGateOrigin(unit, context);
            state.secondaryRadius = Math.max(1, context.attackReachOf(unit)
                * Math.max(0.1, state.params?.secondaryRadiusScale ?? 1.4));
            const configured = state.params?.secondaryRadius ?? state.params?.fanRadius;
            const search = configured === undefined ? state.secondaryRadius : Math.min(radius, state.secondaryRadius);
            return context.selectSkillTarget(unit, search, mode, canHitSkillGateSecondary) ?? false;
        }
        return context.selectSkillTarget(unit, radius, mode) ?? false;
    }
    return skillGateRelease();
}

function laneGateRadius(params: Readonly<Record<string, number>> | undefined, spec: ZCSkillLaneSpec): number {
    const fallback = spec.radiusFallback ?? 150;
    const keys = spec.radiusKeys;
    if (!params || !keys) return fallback;
    for (const key of keys) {
        const value = params[key];
        if (spec.radiusZeroish ? value : value !== undefined) return value;
    }
    return fallback;
}

function laneGateMode(params: Readonly<Record<string, number>> | undefined, spec: ZCSkillLaneSpec): number | undefined {
    const keys = spec.modeKeys;
    if (!params || !keys) return undefined;
    for (const key of keys) {
        const value = params[key];
        if (value !== undefined) return value;
    }
    return undefined;
}

interface IDashChainPick {
    id: number;
    gap: number;
}

const DASH_CHAIN_POSITION = { x: 0, y: 0 };
const DASH_CHAIN_PICK_POOL: IDashChainPick[] = [];
const DASH_CHAIN_PICKS: IDashChainPick[] = [];

function isDashChainAlive(target: ZCUnitState | undefined): target is ZCUnitState {
    return !!target && target.battleState !== ZCUnitBattleState.Dead && target.hp > 0;
}

function dashChainUnitById(units: readonly ZCUnitState[], id: number): ZCUnitState | undefined {
    for (let index = 0; index < units.length; index += 1) {
        if (units[index].id === id) return units[index];
    }
    return undefined;
}

function writeDashChainPosition(context: IZCSkillTriggerContext, target: ZCUnitState): number {
    const position = context.unitPosition ? context.unitPosition(target) : null;
    DASH_CHAIN_POSITION.x = position ? position.x : target.freeX;
    DASH_CHAIN_POSITION.y = position ? position.y : target.freeY;
    return DASH_CHAIN_POSITION.x;
}

function dashChainPickCompare(a: IDashChainPick, b: IDashChainPick): number {
    return a.gap - b.gap || a.id - b.id;
}

export class ZCSkillTriggerSystem {
    static tick(state: ZCSnapshot, dt: number, context: IZCSkillTriggerContext): void {
        if (!state.units.length) return;
        const now = state.elapsedSeconds;
        let statusChanged = false;
        resetSkillGateRuntime();
        SKILL_GATE_RUNTIME.context = context;
        try {
            for (const unit of state.units) {
                if (unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) continue;
                const runtime = context.runtimeOf(unit);
                const params = runtime?.parameters;
                SKILL_GATE_RUNTIME.unit = unit;
                SKILL_GATE_RUNTIME.checkedRelease = false;
                SKILL_GATE_RUNTIME.releaseValue = true;

                if (this.applyPassiveStatus(state, unit, runtime, context)) statusChanged = true;
                this.applyHpRegen(unit, dt, now, context);
                if (this.applyTeamAura(state, unit, runtime, context)) statusChanged = true;

                const laneMask = this.computeSkillLaneMask(runtime);
                for (const spec of ZCSkillTriggerSystem.LANES) {
                    if ((laneMask & spec.lane) === 0) continue;
                    SKILL_GATE_RUNTIME.spec = spec;
                    SKILL_GATE_RUNTIME.params = params;
                    const gate = spec.gate === 'skill' ? skillGateCast : skillGateRelease;
                    if (spec.advance.call(this, state, unit, params, now, dt, context, runtime, gate, spec.burstLane) === true) {
                        statusChanged = true;
                    }
                }

                if (unit.shieldExpireAt != null) {
                    this.expireShield(unit, now);
                }
                if ((unit.burstShotsLeft ?? 0) > 0) {
                    this.advanceBurst(state, unit, now, context);
                }
            }
        } finally {
            resetSkillGateRuntime();
        }
        if (statusChanged) state.statusEffects = context.statusSystem.exportSnapshot();
    }

    private static markCastAction(unit: ZCUnitState, now: number, hold: boolean): void {
        unit.castActionUntil = now + ZC_SKILL_CAST_ACTION_SECONDS;
        if (hold) unit.castHoldUntil = now + ZC_SELF_CAST_HOLD_SECONDS;
    }

    private static applyHpRegen(
        unit: ZCUnitState,
        dt: number,
        now: number,
        context: IZCSkillTriggerContext,
    ): void {
        const patch = context.statPatchOf ? context.statPatchOf(unit) : undefined;
        const rate = Math.max(0, (patch && patch.hpRegenPct) || 0);
        if (!(rate > 0)) return;
        const ticks = Math.floor(now + 1e-9) - Math.floor(now - dt + 1e-9);
        if (ticks <= 0) return;
        const amount = unit.maxHp * rate / 100 * ticks;
        if (amount > 0 && context.healUnit) context.healUnit(unit, amount);
    }

    private static applyPassiveStatus(
        state: ZCSnapshot,
        unit: ZCUnitState,
        runtime: ZCSkillRuntimeDefinition | undefined,
        context: IZCSkillTriggerContext,
    ): boolean {
        const statusId = runtime?.passiveStatusId;
        if (!statusId || unit.passiveStatusApplied) return false;
        unit.passiveStatusApplied = true;
        if (!context.statusSystem.hasDef(statusId)) return false;
        const result = context.statusSystem.apply(String(unit.id), statusId, { at: state.elapsedSeconds });
        return result.applied;
    }

    private static applyTeamAura(
        state: ZCSnapshot,
        unit: ZCUnitState,
        runtime: ZCSkillRuntimeDefinition | undefined,
        context: IZCSkillTriggerContext,
    ): boolean {
        const params = runtime?.parameters;
        if (!params) return false;
        let applied = false;
        for (let slot = 0; slot < TEAM_AURA_SLOTS; slot += 1) {
            if (this.applyTeamAuraSlot(state, unit, params, slot, context)) applied = true;
        }
        return applied;
    }

    private static applyTeamAuraSlot(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>>,
        slot: number,
        context: IZCSkillTriggerContext,
    ): boolean {
        const radius = Math.max(0, params[`teamAura${slot}Radius`] ?? 0);
        if (!(radius > 0)) return false;
        const mods: ZCStatusStatMods = {};
        const attackPct = params[`teamAura${slot}AttackPct`] ?? 0;
        const maxHpPct = params[`teamAura${slot}MaxHpPct`] ?? 0;
        const attackSpeedPct = params[`teamAura${slot}AttackSpeedPct`] ?? 0;
        const moveSpeedPct = params[`teamAura${slot}MoveSpeedPct`] ?? 0;
        if (attackPct) mods.attackPct = attackPct;
        if (maxHpPct) mods.maxHpPct = maxHpPct;
        if (attackSpeedPct) mods.attackIntervalPct = attackSpeedPct;
        if (moveSpeedPct) mods.moveSpeedPct = moveSpeedPct;
        if (!Object.keys(mods).length) return false;
        const statusId = teamAuraStatusId(mods);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: TEAM_AURA_SECONDS,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: mods,
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        const reach = radius * Math.max(1e-6, context.distanceScale ?? 1);
        let applied = false;
        for (const ally of state.units) {
            if (ally.owner !== unit.owner || ally.battleState === ZCUnitBattleState.Dead || ally.hp <= 0) continue;
            if (Math.hypot(ally.freeX - unit.freeX, ally.freeY - unit.freeY) > reach) continue;
            const result = context.statusSystem.apply(String(ally.id), statusId, {
                at: state.elapsedSeconds,
                durationSeconds: TEAM_AURA_SECONDS,
                sourceUnitId: String(unit.id),
            });
            if (result.applied) applied = true;
        }
        return applied;
    }

    private static applyTeamBuff(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): boolean {
        if (!params) return false;
        const cooldown = Math.max(0, params.teamBuffCooldown ?? 0);
        const seconds = Math.max(0, params.teamBuffSeconds ?? 0);
        const radiusTable = Math.max(0, params.teamBuffRadius ?? 0);
        if (!(cooldown > 0) || !(seconds > 0) || !(radiusTable > 0)) return false;
        const mods: ZCStatusStatMods = {};
        const damagePct = params.teamBuffDamagePct ?? 0;
        const attackSpeedPct = params.teamBuffAttackSpeedPct ?? 0;
        if (damagePct) mods.damageRatePct = damagePct;
        if (attackSpeedPct) mods.attackIntervalPct = attackSpeedPct;
        if (!Object.keys(mods).length) return false;

        if (unit.teamBuffReadyAt === undefined) {
            unit.teamBuffReadyAt = now + cooldown;
            return false;
        }
        if (!((unit.teamBuffWindowEnd ?? 0) > now) && now >= unit.teamBuffReadyAt) {
            unit.teamBuffWindowEnd = now + seconds;
            unit.teamBuffReadyAt = now + cooldown;

            this.markCastAction(unit, now, true);
            context.emitSkillAudio?.(unit);
        }
        const windowEnd = unit.teamBuffWindowEnd ?? 0;
        if (!(windowEnd > now)) return false;

        const statusId = teamAuraStatusId(mods);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: TEAM_BUFF_REFRESH_SECONDS,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: mods,
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        const reach = radiusTable * Math.max(1e-6, context.distanceScale ?? 1);
        const extendSeconds = Math.max(0, params.teamBuffKillExtendSeconds ?? 0);
        const extendMax = Math.max(0, params.teamBuffKillExtendMaxSeconds ?? 0);
        let applied = false;
        for (const ally of state.units) {
            if (ally.owner !== unit.owner || ally.battleState === ZCUnitBattleState.Dead || ally.hp <= 0) continue;
            if (Math.hypot(ally.freeX - unit.freeX, ally.freeY - unit.freeY) > reach) continue;
            if (!((ally.teamBuffUntil ?? 0) > now)) {
                ally.teamBuffUntil = windowEnd;
                ally.teamBuffKillBase = ally.killCount ?? 0;
                ally.teamBuffExtendUsed = 0;
            } else if (extendSeconds > 0) {
                const kills = (ally.killCount ?? 0) - (ally.teamBuffKillBase ?? 0);
                if (kills > 0) {
                    const used = ally.teamBuffExtendUsed ?? 0;
                    const grant = Math.min(kills * extendSeconds, Math.max(0, extendMax - used));
                    if (grant > 0) {
                        ally.teamBuffUntil += grant;
                        ally.teamBuffExtendUsed = used + grant;
                    }

                    ally.teamBuffKillBase = ally.killCount ?? 0;
                }
            }
            const remaining = ally.teamBuffUntil - now;
            if (!(remaining > 0)) continue;

            const result = context.statusSystem.apply(String(ally.id), statusId, {
                at: state.elapsedSeconds,
                durationSeconds: Math.min(TEAM_BUFF_REFRESH_SECONDS, remaining),
                sourceUnitId: String(unit.id),
            });
            if (result.applied) applied = true;
        }
        return applied;
    }

    private static expireShield(unit: ZCUnitState, now: number): void {
        const expireAt = unit.shieldExpireAt;
        if (expireAt == null || now < expireAt) return;
        unit.shield = 0;
        delete unit.shieldExpireAt;
    }

    private static advanceBurst(
        state: ZCSnapshot,
        unit: ZCUnitState,
        now: number,
        context: IZCSkillTriggerContext,
    ): void {
        const left = unit.burstShotsLeft ?? 0;
        if (left <= 0) return;
        const interval = Math.max(0.01, unit.burstInterval ?? 0.2);
        if (now < (unit.burstNextAt ?? 0)) return;
        context.fireBurst(unit);
        unit.burstShotsLeft = left - 1;

        unit.burstNextAt = now + interval;
        if (unit.burstShotsLeft <= 0) {
            delete unit.burstShotsLeft;
            delete unit.burstNextAt;
            delete unit.burstInterval;
            delete unit.burstDamageRate;
        }
    }

    private static advanceSecondary(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        const cooldown = Math.max(0, params?.secondaryCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.secondaryReadyAt;
        if (readyAt === undefined) { unit.secondaryReadyAt = now + cooldown; return; }
        if (now < readyAt) return;
        const selection = typeof release === 'function' ? release() : release;
        if (!selection) return;
        if (!context.cast(ZCSkillCastKey.SecondaryFan, unit, runtime,
            typeof selection === 'object' ? { target: selection } : undefined)) return;
        unit.secondaryReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyLowHpGuard(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): boolean {
        if (!params) return false;
        const rawThreshold = params.lowHpThreshold ?? 0;
        if (!(rawThreshold > 0)) return false;
        const threshold = Math.max(0, Math.min(1, rawThreshold));
        if (unit.maxHp > 0 && unit.hp / unit.maxHp > threshold) return false;
        const cooldown = Math.max(0, params.lowHpCooldown ?? 0);
        const firedAt = unit.lowHpGuardFiredAt;
        if (firedAt != null) {
            if (cooldown <= 0 || now < firedAt + cooldown) return false;
        }
        const reducePct = Math.max(0, Math.min(95, params.lowHpReducePct ?? 0));
        const seconds = Math.max(0, params.lowHpSeconds ?? 0);
        if (reducePct <= 0) return false;
        const statusId = lowHpGuardStatusId(reducePct, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { damageTakenPct: -reducePct },
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        unit.lowHpGuardFiredAt = now;

        const retaliate = Math.max(0, Math.min(95, params.lowHpRetaliatePct ?? 0));
        if (retaliate > 0) {
            unit.retaliateSlowPct = retaliate;
            unit.retaliateUntil = now + seconds;
        }
        const result = context.statusSystem.apply(String(unit.id), statusId, {
            at: state.elapsedSeconds, durationSeconds: seconds,
        });
        return result.applied;
    }

    private static applySelfCast(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): boolean {
        if (!params) return false;
        const cooldown = Math.max(0, params.selfCastCooldown ?? 0);
        if (!(cooldown > 0)) return false;
        const readyAt = unit.selfCastReadyAt;
        if (readyAt === undefined) { unit.selfCastReadyAt = now + cooldown; return false; }
        if (now < readyAt) return false;
        unit.selfCastReadyAt = now + cooldown;
        this.markCastAction(unit, now, true);
        context.emitSkillAudio?.(unit);

        context.announceCast?.(unit, ZC_EFFECT_BEHAVIOR_KEYS.selfCast);

        const seconds = Math.max(0, params.selfCastSeconds ?? 0);
        const mods: ZCStatusStatMods = {};
        const damagePct = params.selfCastDamagePct ?? 0;
        const attackSpeedPct = params.selfCastAttackSpeedPct ?? 0;
        const lifestealPct = params.selfCastLifestealPct ?? 0;
        const dodgePct = params.selfCastDodgePct ?? 0;
        if (damagePct) mods.damageRatePct = damagePct;
        if (attackSpeedPct) mods.attackIntervalPct = attackSpeedPct;
        if (lifestealPct) mods.lifestealRate = Math.min(1, lifestealPct / 100);
        if (dodgePct) mods.dodgePct = Math.min(1, dodgePct / 100);

        let changed = false;
        if (seconds > 0 && Object.keys(mods).length) {
            const statusId = selfCastStatusId(mods, seconds);
            if (!context.statusSystem.hasDef(statusId)) {
                context.statusSystem.registerRuntime({
                    id: statusId,
                    name: statusId,
                    durationSeconds: seconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: mods,
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
            const result = context.statusSystem.apply(String(unit.id), statusId, {
                at: state.elapsedSeconds, durationSeconds: seconds,
            });
            if (result.applied) changed = true;
        }

        const selfHealPct = params.selfCastHealPct ?? 0;
        if (selfHealPct > 0 && context.healUnit) {
            context.healUnit(unit, unit.maxHp * selfHealPct / 100);
        }

        const allyRadius = params.selfCastAllyRadius ?? 0;
        const allyHealPct = params.selfCastAllyHealPct ?? 0;
        const allyReach = allyRadius > 0 ? allyRadius * Math.max(1e-6, context.distanceScale ?? 1) : 0;
        if (allyReach > 0 && allyHealPct > 0 && context.healUnit) {
            for (const ally of state.units) {
                if (ally === unit) continue;
                if (ally.owner !== unit.owner || ally.battleState === ZCUnitBattleState.Dead || ally.hp <= 0) continue;
                if (Math.hypot(ally.freeX - unit.freeX, ally.freeY - unit.freeY) > allyReach) continue;
                context.healUnit(ally, ally.maxHp * allyHealPct / 100);
            }
        }

        if (allyReach > 0) {
            for (const target of state.units) {
                if (target !== unit) {
                    if (target.owner !== unit.owner || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
                    if (Math.hypot(target.freeX - unit.freeX, target.freeY - unit.freeY) > allyReach) continue;
                }
                if (!Number.isFinite(target.freeX) || !Number.isFinite(target.freeY)) continue;
                pushDashGuardVisualEvent(state, target, target.freeX, target.freeY, now);
            }
        }

        const cleanse = Math.max(0, params.selfCastCleanse ?? 0);
        if (cleanse > 0) {
            const reachSquared = allyReach * allyReach;
            for (const target of state.units) {
                if (target === unit) {

                    if (allyReach > 0) continue;
                } else {
                    if (allyReach <= 0) continue;
                    if (target.owner !== unit.owner || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
                    const dx = target.freeX - unit.freeX;
                    const dy = target.freeY - unit.freeY;
                    if (dx * dx + dy * dy > reachSquared) continue;
                }
                const debuffs = context.statusSystem.instancesOf(String(target.id))
                    .filter((instance) => isDebuffStatus(context.statusSystem, instance.defId))
                    .sort((a, b) => (b.remainingSeconds ?? Number.POSITIVE_INFINITY)
                        - (a.remainingSeconds ?? Number.POSITIVE_INFINITY));
                for (const instance of debuffs.slice(0, Math.round(cleanse))) {
                    if (context.statusSystem.remove(String(target.id), instance.defId)) changed = true;
                }
            }
        }
        return changed;
    }

    private static applySelfAura(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): boolean {
        if (!params) return false;
        const cooldown = Math.max(0, params.auraCooldown ?? 0);
        const every = Math.max(0, params.auraEvery ?? 0);
        if (!(cooldown > 0) && !(every > 0)) {

            const declared = params.auraCooldown !== undefined || params.auraEvery !== undefined
                || params.auraSeconds !== undefined || params.auraInterval !== undefined
                || params.auraRadius !== undefined || params.auraDamageRate !== undefined
                || params.auraTriggerRange !== undefined || params.auraSelfDamagePct !== undefined;
            if (declared && zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`aura-params:${unit.unitId}`, '触发',
                    `${unit.unitId}#${unit.id} 自身光环参数不全：auraCooldown=${params.auraCooldown ?? 'undefined'}`
                    + ` / auraEvery=${params.auraEvery ?? 'undefined'} ⇒ 这条车道整段不执行`);
            }
            return false;
        }
        if (cooldown > 0) {
            const readyAt = unit.auraReadyAt;
            if (readyAt === undefined) {
                unit.auraReadyAt = now + cooldown;
                if (zcSkillCastWatched(unit.unitId)) {
                    skillCastLogOnce(`aura-arm:${unit.id}`, '触发',
                        `${unit.unitId}#${unit.id} 自身光环冷却挂上：${now.toFixed(1)}s → `
                        + `${(now + cooldown).toFixed(1)}s 首次可施放（cooldown=${cooldown}s）`);
                }
                return false;
            }
            if (now < readyAt) return false;
        } else {
            const done = unit.completedAttackCount ?? 0;
            const fired = unit.auraFiredCount;
            if (fired === undefined) { unit.auraFiredCount = done; return false; }
            if (done - fired < Math.round(every)) return false;
        }
        const selection = typeof release === 'function' ? release() : release;
        if (!selection) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`aura-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 触发条件已满足但普攻范围内没有目标 ⇒ 待触发`);
            }
            return false;
        }

        const triggerRange = Math.max(0, params.auraTriggerRange ?? 0);
        if (typeof selection !== 'object' && triggerRange > 0 && context.nearestEnemyDistance) {
            const limit = triggerRange * Math.max(1e-6, context.distanceScale ?? 1);
            const nearest = context.nearestEnemyDistance(unit);
            if (nearest > limit) {
                if (zcSkillCastWatched(unit.unitId)) {
                    skillCastLogChanging(`aura-far:${unit.id}`, '触发',
                        `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 最近目标 ${(nearest / limit * triggerRange).toFixed(1)}`
                        + ` 表值 px > 触发距离 ${triggerRange} ⇒ 待触发（不消费 CD）`);
                }
                return false;
            }
        }
        const cast = context.cast(ZCSkillCastKey.SelfAura, unit, runtime,
            typeof selection === 'object' ? { target: selection } : undefined);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`aura-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 施放成功，`
                    + (cooldown > 0 ? `CD 推到 ${(now + cooldown).toFixed(1)}s` : `次数记到 ${unit.completedAttackCount ?? 0}`)
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 施放被拒（参数不全）⇒ 不消费条件，下帧重试`);
        }
        if (!cast) return false;
        if (cooldown > 0) unit.auraReadyAt = now + cooldown;
        else unit.auraFiredCount = Math.max(0, Math.round(unit.completedAttackCount ?? 0));
        this.markCastAction(unit, now, false);

        const selfDamagePct = Math.max(0, params.auraSelfDamagePct ?? 0);
        const bodySizePct = Math.max(0, params.auraBodySizePct ?? 0);
        const reflectPct = Math.max(0, params.auraReflectPct ?? 0);
        const seconds = Math.max(0, params.auraSeconds ?? 0);
        const mods: ZCStatusStatMods = {};
        if (selfDamagePct > 0) mods.damageRatePct = selfDamagePct;
        if (bodySizePct > 0) mods.bodySizePct = bodySizePct;
        if (reflectPct > 0) mods.reflectRate = reflectPct;
        if (!Object.keys(mods).length || !(seconds > 0)) return false;
        const statusId = selfCastStatusId(mods, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: mods,
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        const result = context.statusSystem.apply(String(unit.id), statusId, {
            at: state.elapsedSeconds, durationSeconds: seconds,
        });
        return result.applied;
    }

    private static applyCounterBuff(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): boolean {
        if (!params) return false;
        const every = Math.max(0, Math.round(params.counterEvery ?? 0));
        if (!(every > 0)) return false;
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.counterFiredCount;

        if (fired === undefined) { unit.counterFiredCount = done; return false; }
        if (done - fired < every) return false;

        const seconds = Math.max(0, params.counterSeconds ?? 0);
        const mods: ZCStatusStatMods = {};
        const moveSpeedPct = params.counterMoveSpeedPct ?? 0;
        const attackPct = params.counterAttackPct ?? 0;
        const maxHpPct = params.counterMaxHpPct ?? 0;
        const bodySizePct = params.counterBodySizePct ?? 0;
        if (moveSpeedPct) mods.moveSpeedPct = moveSpeedPct;
        if (attackPct) mods.attackPct = attackPct;
        if (maxHpPct) mods.maxHpPct = maxHpPct;
        if (bodySizePct) mods.bodySizePct = bodySizePct;
        if (!(seconds > 0) || !Object.keys(mods).length) return false;

        unit.counterFiredCount = done;
        this.markCastAction(unit, now, true);
        context.emitSkillAudio?.(unit);
        const statusId = selfCastStatusId(mods, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: mods,
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        const result = context.statusSystem.apply(String(unit.id), statusId, {
            at: state.elapsedSeconds, durationSeconds: seconds,
        });

        const healPct = Math.max(0, params.counterHealMaxHpPct ?? 0);
        if (healPct > 0 && context.healUnit) context.healUnit(unit, unit.maxHp * healPct / 100);
        return result.applied;
    }

    private static applyBoltStrike(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.boltCooldown ?? 0);
        if (!(cooldown > 0)) {

            const declared = params.boltCooldown !== undefined || params.boltCount !== undefined
                || params.boltDamageRate !== undefined || params.boltRadius !== undefined;
            if (declared && zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`bolt-params:${unit.unitId}`, '触发',
                    `${unit.unitId}#${unit.id} 五雷轰顶参数不全：boltCooldown=${params.boltCooldown ?? 'undefined'}`
                    + ' ⇒ 这条车道整段不执行');
            }
            return;
        }
        const readyAt = unit.boltReadyAt;
        if (readyAt === undefined) {
            unit.boltReadyAt = now + cooldown;
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`bolt-arm:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} 五雷轰顶冷却挂上：${now.toFixed(1)}s → `
                    + `${(now + cooldown).toFixed(1)}s 首次可施放（cooldown=${cooldown}s）`);
            }
            return;
        }
        if (now < readyAt) return;
        const selection = typeof release === 'function' ? release() : release;
        if (!selection) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`bolt-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 冷却已就绪但普攻范围内没有目标 ⇒ 待触发`);
            }
            return;
        }
        const cast = context.cast(this.BOLT_STRIKE.key, unit, runtime,
            typeof selection === 'object' ? { target: selection } : undefined);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`bolt-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 放雷成功，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 放雷被拒（参数不全 / 无锁定目标）⇒ 不消费 CD，下帧重试`);
        }
        if (!cast) return;
        unit.boltReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
        context.emitSkillAudio?.(unit);
        context.announceCast?.(unit, this.BOLT_STRIKE.key);
    }

    private static applyChainLightning(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.chainCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.chainReadyAt;
        if (readyAt === undefined) {
            unit.chainReadyAt = now + cooldown;
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`chain-arm:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} 闪电链冷却挂上：${now.toFixed(1)}s → `
                    + `${(now + cooldown).toFixed(1)}s 首次可施放（cooldown=${cooldown}s）`);
            }
            return;
        }
        if (now < readyAt) return;
        if (typeof release === 'function' ? !release() : !release) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`chain-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 冷却已就绪但普攻范围内没有目标 ⇒ 待触发`);
            }
            return;
        }
        const cast = context.cast(ZCSkillCastKey.ChainDamage, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`chain-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 闪电链放出，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 闪电链被拒（参数不全 / 无存活单位目标）`
                    + ` ⇒ 不消费 CD，下帧重试`);
        }
        if (!cast) return;
        unit.chainReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyRoar(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.roarCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.roarReadyAt;
        if (readyAt === undefined) {
            unit.roarReadyAt = now + cooldown;
            return;
        }
        if (now < readyAt) return;
        const cast = context.cast(ZCSkillCastKey.Roar, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`roar-cd:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 怒吼放出，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 怒吼被拒（参数不全 / 半径内无敌人）`
                    + ' ⇒ 不消费 CD，下帧重试');
        }
        if (!cast) return;
        unit.roarReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyStorm(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.stormCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.stormReadyAt;
        if (readyAt === undefined) {
            unit.stormReadyAt = now + cooldown;
            return;
        }
        if (now < readyAt) return;
        if (typeof release === 'function' ? !release() : !release) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`storm-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 冷却已就绪但普攻范围内没有目标 ⇒ 待触发`);
            }
            return;
        }

        const reach = context.attackReachOf?.(unit);
        const nearest = context.nearestEnemyDistance?.(unit);
        if (reach !== undefined && nearest !== undefined && !(nearest <= reach)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`storm-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 冷却已就绪，但普攻射程 `
                    + `${reach.toFixed(1)} px 内没有活敌（最近 ${nearest.toFixed(1)} px，多半只在打墙）⇒ 待触发`);
            }
            return;
        }
        const cast = context.cast(ZCSkillCastKey.StormZone, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`storm-cd:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 放出飓风，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 飓风被拒（参数不全）⇒ 不消费 CD，下帧重试`);
        }
        if (!cast) return;
        unit.stormReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyRayBeam(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const every = Math.max(0, Math.round(params.rayEvery ?? 0));
        if (!(every > 0)) return;
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.rayFiredCount;
        if (fired === undefined) { unit.rayFiredCount = done; return; }
        if (done - fired < every) return;
        if (typeof release === 'function' ? !release() : !release) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`ray-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 累计普攻已满 ${every} 次但射程内没有目标 ⇒ 待触发`);
            }
            return;
        }
        const vulnPct = Math.max(0, params.rayVulnPct ?? 0);
        let vulnStatusId: string | undefined;
        if (vulnPct > 0) {
            const seconds = Math.max(0.05, params.rayVulnSeconds ?? 0.3);
            vulnStatusId = rayBeamVulnerabilityStatusId(vulnPct, seconds);
            if (!context.statusSystem.hasDef(vulnStatusId)) {
                context.statusSystem.registerRuntime({
                    id: vulnStatusId,
                    name: vulnStatusId,
                    durationSeconds: seconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: { damageTakenPct: vulnPct },
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
        }
        const cast = context.cast(ZCSkillCastKey.RayBeam, unit, runtime, { statusId: vulnStatusId });
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`ray-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 射出射线，次数记到 ${done}`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 射线被拒（参数不全）⇒ 不消费次数，下帧重试`);
        }
        if (!cast) return;
        unit.rayFiredCount = done;
        this.markCastAction(unit, now, false);
    }

    private static applyFireZone(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const every = Math.max(0, Math.round(params.fireEvery ?? 0));
        if (!(every > 0)) return;
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.fireFiredCount;
        if (fired === undefined) { unit.fireFiredCount = done; return; }
        if (done - fired < every) return;
        if (typeof release === 'function' ? !release() : !release) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`fire-pending:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 累计普攻已满 ${every} 次但射程内没有目标 ⇒ 待触发`);
            }
            return;
        }
        const cast = context.cast(ZCSkillCastKey.FireZone, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`fire-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 撒下火焰区域，次数记到 ${done}`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 文明之火被拒（参数不全）⇒ 不消费次数，下帧重试`);
        }
        if (!cast) return;
        unit.fireFiredCount = done;
        this.markCastAction(unit, now, false);
    }

    private static applyDashChain(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!context.blinkTo || !context.strike || !params) return;
        const speedTable = Math.max(0, params.dashChainSpeed ?? 0);
        if (!(speedTable > 0)) return;
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const speed = speedTable * scale;
        if (!(speed > 0)) return;
        if (unit.dashChainPendingAt !== undefined) {
            const targetId = unit.dashChainTargetId;
            delete unit.dashChainPendingAt;
            delete unit.dashChainTargetId;
            const first = targetId === undefined
                ? undefined
                : dashChainUnitById(state.units, targetId);
            if (!isDashChainAlive(first) || sameSide(context, first.owner, unit.owner)) {
                this.clearDashChain(unit);
                return;
            }
            writeDashChainPosition(context, first);
            const originX = DASH_CHAIN_POSITION.x;
            const originY = DASH_CHAIN_POSITION.y;
            const want = Math.max(1, Math.round(params.dashChainCount ?? 1));
            const spread = Math.max(0, params.dashChainSpreadRadius ?? 0) * scale;
            const ids = [first.id];
            if (want > 1 && spread > 0) {
                const picks = DASH_CHAIN_PICKS;
                picks.length = 0;
                for (const candidate of state.units) {
                    if (candidate.id === first.id || sameSide(context, candidate.owner, unit.owner)) continue;
                    if (!isDashChainAlive(candidate)) continue;
                    writeDashChainPosition(context, candidate);
                    const gapX = DASH_CHAIN_POSITION.x - originX;
                    const gapY = DASH_CHAIN_POSITION.y - originY;
                    const gap = Math.sqrt(gapX * gapX + gapY * gapY);
                    if (gap > spread) continue;
                    let pick = DASH_CHAIN_PICK_POOL[picks.length];
                    if (!pick) {
                        pick = { id: 0, gap: 0 };
                        DASH_CHAIN_PICK_POOL.push(pick);
                    }
                    pick.id = candidate.id;
                    pick.gap = gap;
                    picks.push(pick);
                }
                picks.sort(dashChainPickCompare);
                for (const pick of picks) {
                    if (ids.length >= want) break;
                    ids.push(pick.id);
                }
            }
            unit.dashChainIds = ids;
            unit.dashChainIndex = 0;
            unit.dashChainReturnX = originX;
            unit.dashChainReturnY = originY;
            context.emitSkillAudio?.(unit);
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`dash-begin:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 腾云驾雾起手：${ids.length} 段（${ids.join('→')}），`
                    + `回程落点 ${originX.toFixed(1)},${originY.toFixed(1)}`);
            }
        }

        const ids = unit.dashChainIds;
        const index = unit.dashChainIndex;
        if (!ids || index === undefined || index < 0) return;

        writeDashChainPosition(context, unit);
        const selfX = DASH_CHAIN_POSITION.x;
        const selfY = DASH_CHAIN_POSITION.y;
        const step = speed * dt;

        if (index >= ids.length) {
            const backX = unit.dashChainReturnX;
            const backY = unit.dashChainReturnY;
            if (backX === undefined || backY === undefined) { this.clearDashChain(unit); return; }
            if (this.advanceDashTo(unit, selfX, selfY, backX, backY, step, context, ZC_EFFECT_BEHAVIOR_KEYS.dashChain)) {
                this.clearDashChain(unit);
            }
            return;
        }

        const victim = dashChainUnitById(state.units, ids[index]);
        if (!isDashChainAlive(victim) || sameSide(context, victim.owner, unit.owner)) {
            unit.dashChainIndex = index + 1;
            return;
        }
        writeDashChainPosition(context, victim);
        const targetX = DASH_CHAIN_POSITION.x;
        const targetY = DASH_CHAIN_POSITION.y;
        const dx = targetX - selfX;
        const dy = targetY - selfY;
        const length = Math.sqrt(dx * dx + dy * dy);
        const stop = Math.max(0, params.dashChainStopDistance ?? 30) * scale;
        const landX = length > stop && length > 1e-9 ? targetX - dx / length * stop : targetX;
        const landY = length > stop && length > 1e-9 ? targetY - dy / length * stop : targetY;
        if (!this.advanceDashTo(unit, selfX, selfY, landX, landY, step, context, ZC_EFFECT_BEHAVIOR_KEYS.dashChain)) return;

        const damageRate = Math.max(0, params.dashChainDamageRate ?? 0);
        const hitRadius = Math.max(1, Math.max(0, params.dashChainHitRadius ?? 40) * scale);
        if (damageRate > 0) {
            context.strike(unit, {
                count: 1, radius: hitRadius, damageRate, nearest: true,
                origin: { x: targetX, y: targetY },
            });
        }

        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Melee,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: victim.id,
            skillId: 0,
            skillName: 'dash_chain',
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_QUAKE_STRIKE_PREFAB_PATH,
            fromX: selfX,
            fromY: selfY,
            toX: targetX,
            toY: targetY,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: now,
            durationSeconds: ZC_QUAKE_STRIKE_SECONDS,
        });
        this.markCastAction(unit, now, false);
        unit.dashChainIndex = index + 1;
    }

    private static advanceDashTo(unit: ZCUnitState, fromX: number, fromY: number,
        x: number, y: number, step: number, context: IZCSkillTriggerContext,
        behaviorKey: string): boolean {
        const dx = x - fromX;
        const dy = y - fromY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > step && distance > 1e-6) {
            context.blinkTo(unit, fromX + dx / distance * step, fromY + dy / distance * step, behaviorKey);
            return false;
        }
        context.blinkTo(unit, x, y, behaviorKey);
        return true;
    }

    private static clearDashChain(unit: ZCUnitState): void {
        delete unit.dashChainPendingAt;
        delete unit.dashChainTargetId;
        delete unit.dashChainIds;
        delete unit.dashChainIndex;
        delete unit.dashChainReturnX;
        delete unit.dashChainReturnY;
    }

    private static applySummonUnit(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!params) return;
        const every = Math.max(0, Math.round(params.summonEvery ?? 0));
        if (every > 0) {
            this.applySummonByCount(unit, every, now, context, runtime);
            return;
        }
        const cooldown = Math.max(0, params.summonCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.summonReadyAt;
        if (readyAt === undefined) {
            unit.summonReadyAt = now + cooldown;
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`summon-arm:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} 召唤冷却挂上：${now.toFixed(1)}s → `
                    + `${(now + cooldown).toFixed(1)}s 首次可召唤（cooldown=${cooldown}s）`);
            }
            return;
        }
        if (now < readyAt) return;
        const cast = context.cast(ZCSkillCastKey.SummonUnit, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`summon-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 召唤成功，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 召唤被拒（参数不全）⇒ 不消费 CD，下帧重试`);
        }
        if (!cast) return;
        unit.summonReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applySummonByCount(
        unit: ZCUnitState,
        every: number,
        now: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
    ): void {
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.summonFiredCount;
        if (fired === undefined) {
            unit.summonFiredCount = done;
            return;
        }
        if (done - fired < every) return;
        const cast = context.cast(ZCSkillCastKey.SummonUnit, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`summon-count:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} 累计普攻 ${done} 次（阈值 ${every}）⇒ 召唤成功`
                : `${unit.unitId}#${unit.id} 累计普攻 ${done} 次但召唤被拒（参数不全）`
                    + ' ⇒ 不消费次数，下帧重试');
        }
        if (!cast) return;
        unit.summonFiredCount = done;
        this.markCastAction(unit, now, false);
    }

    private static applyTrap(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!params) return;
        const every = Math.max(0, Math.round(params.trapEvery ?? 0));
        if (every > 0) {
            this.applyTrapByCount(unit, every, now, context, runtime);
            return;
        }
        const cooldown = Math.max(0, params.trapCooldown ?? 0);
        if (!(cooldown > 0)) {

            const declared = params.trapEvery !== undefined || params.trapCooldown !== undefined
                || params.trapRadius !== undefined || params.trapDamageRate !== undefined;
            if (declared && zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`trap-params:${unit.unitId}`, '触发',
                    `${unit.unitId}#${unit.id} 精密陷阱参数不全：trapCooldown=${params.trapCooldown ?? 'undefined'}`
                    + ' ⇒ 这条车道整段不执行');
            }
            return;
        }
        const readyAt = unit.trapReadyAt;
        if (readyAt === undefined) {
            unit.trapReadyAt = now + cooldown;
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogOnce(`trap-arm:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} 精密陷阱冷却挂上：${now.toFixed(1)}s → `
                    + `${(now + cooldown).toFixed(1)}s 首次可布置（cooldown=${cooldown}s）`);
            }
            return;
        }
        if (now < readyAt) return;
        const cast = context.cast(ZCSkillCastKey.TrapPlace, unit, runtime);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`trap-cast:${unit.id}`, '触发', cast
                ? `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 放下陷阱，CD 推到 ${(now + cooldown).toFixed(1)}s`
                : `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 放陷阱被拒（参数不全）⇒ 不消费 CD，下帧重试`);
        }
        if (!cast) return;
        unit.trapReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyTrapByCount(
        unit: ZCUnitState,
        every: number,
        now: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
    ): void {
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.trapFiredCount;
        if (fired === undefined) {
            unit.trapFiredCount = done;
            return;
        }
        if (done - fired < every) return;
        if (!context.cast(ZCSkillCastKey.TrapPlace, unit, runtime)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`trap-partial:${unit.id}`, '触发',
                    `${unit.unitId}#${unit.id} 攒满 ${every} 次但陷阱参数不全 ⇒ 不消费次数，下帧重试`);
            }
            return;
        }
        unit.trapFiredCount = done;
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`trap-count:${unit.id}`, '触发',
                `${unit.unitId}#${unit.id} 累计普攻 ${done} 次（上次 ${fired}）⇒ 丢出陷阱`);
        }
        this.markCastAction(unit, now, false);
    }

    private static applySplashShot(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.shotCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.splashReadyAt;
        if (readyAt === undefined) {
            unit.splashReadyAt = now + cooldown;
            return;
        }
        if (now < readyAt) return;
        const selection = typeof release === 'function' ? release() : release;
        if (!selection) return;
        const slowStatusId = this.splashShotSlowStatusId(params, context);
        if (!context.cast(ZCSkillCastKey.SplashShot, unit, runtime, { statusId: slowStatusId, target: typeof selection === 'object' ? selection : undefined })) return;
        unit.splashReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static splashShotSlowStatusId(
        params: Readonly<Record<string, number>> | undefined,
        context: IZCSkillTriggerContext,
    ): string | undefined {
        if (!params) return undefined;
        const slowPct = Math.max(0, Math.min(100, params.shotSlowRatio ?? 0));
        const seconds = Math.max(0, params.shotSlowSeconds ?? 0);
        if (!(slowPct > 0) || !(seconds > 0)) return undefined;
        const statusId = splashShotSlowStatusId(slowPct, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { moveSpeedPct: -slowPct },
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        return statusId;
    }

    private static applyWindShot(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.windCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.windReadyAt;
        if (readyAt === undefined) {
            unit.windReadyAt = now + cooldown;
            return;
        }
        if (now < readyAt) return;
        if (typeof release === 'function' ? !release() : !release) return;
        if (!context.cast(ZCSkillCastKey.WindBolt, unit, runtime)) return;
        unit.windReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static applyMissileBarrage(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        if (!params) return;
        const interval = Math.max(0.05, params.barrageInterval ?? ZC_BARRAGE_DEFAULT_INTERVAL);
        const left = unit.barrageShotsLeft ?? 0;
        if (left > 0) {
            if (now < (unit.barrageNextAt ?? 0)) return;
            const fired = context.cast(ZCSkillCastKey.MissileBarrage, unit, runtime);
            // 失败只结束本轮连射。共用的施法停留时间由单位系统到期清除。
            unit.barrageShotsLeft = fired ? left - 1 : 0;
            unit.barrageNextAt = now + interval;
            if (unit.barrageShotsLeft <= 0) {
                delete unit.barrageShotsLeft;
                delete unit.barrageNextAt;
            }
            return;
        }
        const every = Math.max(0, Math.round(params.barrageEvery ?? 0));
        if (!(every > 0)) return;
        const done = unit.completedAttackCount ?? 0;
        if (done - (unit.barrageFiredCount ?? 0) < every) return;
        if (typeof release === 'function' ? !release() : !release) return;
        unit.barrageFiredCount = done;
        const count = Math.max(1, Math.round(params.barrageCount ?? 1));
        unit.barrageShotsLeft = count;
        unit.barrageNextAt = now;

        this.markCastAction(unit, now, false);
        unit.castHoldUntil = Math.max(unit.castHoldUntil ?? 0, now + interval * (count - 1) + ZC_SELF_CAST_HOLD_SECONDS);
    }

    private static applyBurstSkill(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
        lane: 'burst' | 'venom' = 'burst',
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params[`${lane}Cooldown`] ?? 0);
        if (!(cooldown > 0)) return;
        const readyField = lane === 'venom' ? 'venomReadyAt' : 'burstReadyAt';
        const readyAt = unit[readyField];
        if (readyAt === undefined) {
            unit[readyField] = now + cooldown;
            return;
        }
        if (now < readyAt) return;
        const guardStatusId = lane === 'burst' ? this.burstGuardStatusId(params, context) : undefined;
        if (!context.cast(lane === 'venom' ? ZCSkillCastKey.BurstAura : ZCSkillCastKey.SporeBurst, unit, runtime, { statusId: guardStatusId })) return;
        unit[readyField] = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static burstGuardStatusId(
        params: Readonly<Record<string, number>> | undefined,
        context: IZCSkillTriggerContext,
    ): string | undefined {
        if (!params) return undefined;
        const reducePct = Math.max(0, Math.min(95, params.burstShieldReducePct ?? 0));
        const seconds = Math.max(0, params.burstShieldSeconds ?? 0);
        if (!(reducePct > 0) || !(seconds > 0)) return undefined;
        const statusId = burstGuardStatusId(reducePct, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { damageTakenPct: -reducePct },
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        return statusId;
    }

    private static applyFanSweep(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.fanCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.fanReadyAt;
        if (readyAt === undefined) {
            unit.fanReadyAt = now + cooldown;
            return;
        }
        if (now < readyAt) return;

        const radiusTable = Math.max(0, params.fanRadius ?? 0);
        if (radiusTable > 0 && context.nearestEnemyDistance) {
            const limit = radiusTable * Math.max(1e-6, context.distanceScale ?? 1);
            const nearest = context.nearestEnemyDistance(unit);
            if (nearest > limit) {
                if (zcSkillCastWatched(unit.unitId)) {
                    skillCastLogChanging(`fan-pending:${unit.id}`, '触发',
                        `${unit.unitId}#${unit.id} ${now.toFixed(1)}s 冷却已就绪但扇形半径内没有目标`
                        + `（最近 ${nearest.toFixed(1)} 世界 px > ${limit.toFixed(1)}）⇒ 待触发`);
                }
                return;
            }
        }
        const slowStatusId = this.fanSweepSlowStatusId(params, context);
        if (!context.cast(ZCSkillCastKey.FanSlow, unit, runtime, { statusId: slowStatusId })) return;
        unit.fanReadyAt = now + cooldown;
        this.markCastAction(unit, now, false);
    }

    private static fanSweepSlowStatusId(
        params: Readonly<Record<string, number>> | undefined,
        context: IZCSkillTriggerContext,
    ): string | undefined {
        if (!params) return undefined;
        const slowPct = Math.max(0, Math.min(100, params.fanSlowRatio ?? 0));
        const seconds = Math.max(0, params.fanSlowSeconds ?? 0);
        if (!(slowPct > 0) || !(seconds > 0)) return undefined;
        const statusId = fanSweepSlowStatusId(slowPct, seconds);
        if (!context.statusSystem.hasDef(statusId)) {
            context.statusSystem.registerRuntime({
                id: statusId,
                name: statusId,
                durationSeconds: seconds,
                maxStacks: 1,
                refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { moveSpeedPct: -slowPct },
                behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        return statusId;
    }

    private static applyRandomStrike(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease,
    ): void {
        const strike = context.strike;
        if (!strike || !params) return;
        const count = Math.max(0, params.strikeCount ?? 0);
        const radius = Math.max(0, params.strikeRadius ?? 0);
        if (!(count >= 1) || !(radius > 0)) return;
        const cooldown = Math.max(0, params.strikeCooldown ?? 0);
        const every = Math.max(0, params.strikeEvery ?? 0);
        if (!(cooldown > 0) && !(every > 0)) return;
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const reachCap = context.selectSkillTarget || params.strikeTargetMode === 2 ? Number.POSITIVE_INFINITY : Math.max(0, context.attackReachOf?.(unit) ?? Number.POSITIVE_INFINITY);
        const searchRadius = params.strikeTargetMode === 2 ? Number.POSITIVE_INFINITY : Math.min(radius * scale, reachCap);
        const missileFx = zcMissileFxOf(unit.unitId);
        if (missileFx) {
            missileLogOnce(`strike-params:${unit.unitId}`,
                '模型',
                `单位 ${unit.unitId} 拿到导弹参数：strikeCount=${count} strikeRadius=${radius}`
                + `（世界 ${(radius * scale).toFixed(1)}，封顶后 ${searchRadius.toFixed(1)}）`
                + ` cooldown=${cooldown} every=${every}`
                + ` nearest=${params.strikeNearest ?? 0} splash=${params.strikeSplashRadius ?? 0}`
                + ` | 弹体=${missileFx.missilePrefabPath} 爆炸=${missileFx.impactPrefabPath}`);
        }

        const strikeCenter = { x: Number.NaN, y: Number.NaN };

        const fire = (forceVisual = false): boolean => {
            const options: IZCStrikeOptions = {
                count: Math.round(count),
                radius: searchRadius,
                damageRate: Math.max(0, params.strikeDamageRate ?? 1),
                nearest: (params.strikeNearest ?? 0) > 0,
                attackableTargetsOnly: !!context.selectSkillTarget,
                splashRadius: Math.max(0, params.strikeSplashRadius ?? 0) * scale,
                splashDamageRate: Math.max(0, params.strikeSplashDamageRate ?? 0),
                splashFalloff: Math.max(0, Math.min(1, params.strikeSplashFalloff ?? 0)),

                statusId: (params.strikeAppliesStatus ?? 0) > 0 ? ZC_STRIKE_NUMB_STATUS_ID : undefined,
                missilePrefabPath: missileFx?.missilePrefabPath,
                impactPrefabPath: missileFx?.impactPrefabPath,
                arcOffset: missileFx?.arcOffset ?? 0,

                missileSpeed: missileFx?.speed == null
                    ? undefined
                    : missileFx.speed * Math.max(0, params.strikeMissileSpeedRate ?? 1),
                missileCount: missileFx?.count,
                forceVisual: forceVisual || undefined,

                centerOut: strikeCenter,
            };
            const hits = strike(unit, options);
            if (missileFx) {
                missileLogChanging(`strike-fire:${unit.id}`,
                    '模型',
                    hits > 0
                        ? `单位 ${unit.unitId}#${unit.id} 开火成功：命中/发出 ${hits} 个（搜索半径 ${options.radius.toFixed(1)}）`
                        : `单位 ${unit.unitId}#${unit.id} 开火失败：搜索半径 ${options.radius.toFixed(1)} 内没有可用目标`
                        + `（包围盒内敌人不足 / 全在半径外）⇒ strike() 返回 0 ⇒ 冷却不推进，会每帧重试`);
            }
            if (hits > 0) {
                this.markCastAction(unit, now, false);
                if (!forceVisual) context.emitSkillAudio?.(unit);
            }
            if (hits > 0) context.announceCast?.(unit, ZC_EFFECT_BEHAVIOR_KEYS.randomStrike);
            return hits > 0;
        };
        const windowSeconds = Math.max(0, params.strikeSeconds ?? 0);
        const interval = Math.max(0.05, params.strikeInterval ?? 1);

        const ringEnabled = (params.strikeRing ?? 1) > 0;

        const until = unit.strikeUntil;
        if (until != null && now < until) {
            if (now < (unit.strikeNextAt ?? 0)) return;

            fire(true);
            unit.strikeNextAt = now + interval;

            if (ringEnabled) this.pushStrikeRangeRing(state, unit, params, radius, searchRadius, context, runtime, strikeCenter);
            return;
        }
        if (until != null) {
            delete unit.strikeUntil;
            delete unit.strikeNextAt;
        }

        if (cooldown > 0) {
            const readyAt = unit.strikeReadyAt;
            if (readyAt === undefined) {

                const phase = missileFx
                    ? (unit.id % STRIKE_PHASE_SLOTS) * STRIKE_PHASE_STRIDE
                    : 0;
                unit.strikeReadyAt = now + cooldown + phase;
                if (missileFx) {
                    missileLog('模型', `#${unit.id} 追踪导弹冷却挂上：${now.toFixed(1)}s → `
                        + `${(now + cooldown + phase).toFixed(1)}s 首次可开火`
                        + `（cooldown=${cooldown}s + 错峰 ${phase.toFixed(2)}s）`);
                }
                return;
            }
            if (now < readyAt) return;
            if (typeof release === 'function' ? !release() : !release) return;
            const retryOnFailure = now + STRIKE_RETRY_SECONDS
                + (missileFx ? (unit.id % STRIKE_RETRY_SLOTS) * STRIKE_RETRY_JITTER : 0);
            const retryAt = this.advanceRetry(now, unit.strikeRetryAt ?? 0, retryOnFailure, fire);
            if (retryAt !== undefined) {
                unit.strikeRetryAt = retryAt;
                return;
            }
            delete unit.strikeRetryAt;
            unit.strikeReadyAt = now + cooldown;
            if (windowSeconds > 0) {
                unit.strikeUntil = now + windowSeconds;
                unit.strikeNextAt = now + interval;
                if (ringEnabled) this.pushStrikeRangeRing(state, unit, params, radius, searchRadius, context, runtime, strikeCenter);
            }
            return;
        }
        const done = unit.completedAttackCount ?? 0;
        const fired = unit.strikeFiredCount;
        if (fired === undefined) { unit.strikeFiredCount = done; return; }
        if (done - fired < Math.round(every)) return;
        if (typeof release === 'function' ? !release() : !release) return;
        if (!fire()) return;
        unit.strikeFiredCount = done;
        if (windowSeconds > 0) {
            unit.strikeUntil = now + windowSeconds;
            unit.strikeNextAt = now + interval;
            if (ringEnabled) this.pushStrikeRangeRing(state, unit, params, radius, searchRadius, context, runtime, strikeCenter);
        }
    }

    private static advanceRetry(now: number, retryAt: number, retryOnFailure: number,
        attempt: () => boolean): number | undefined {
        if (now < retryAt) return retryAt;
        return attempt() ? undefined : retryOnFailure;
    }

    private static pushStrikeRangeRing(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        radiusTable: number,
        searchRadiusWorld: number,
        context: IZCSkillTriggerContext,
        runtime?: ZCSkillRuntimeDefinition,
        center?: { readonly x: number; readonly y: number },
    ): void {
        if (!zcRangeRingEnabledForUnit(unit.unitId)) return;
        const seconds0 = Math.max(0, params?.strikeSeconds ?? 0);
        if (!(seconds0 > 0)) return;

        const remaining = unit.strikeUntil != null ? Math.max(0, unit.strikeUntil - state.elapsedSeconds) : undefined;
        const seconds = remaining != null ? Math.min(seconds0, remaining) : seconds0;
        if (!(seconds > 0)) return;
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const position = center != null && Number.isFinite(center.x) && Number.isFinite(center.y)
            ? { x: center.x, y: center.y }
            : (context.unitPosition ? context.unitPosition(unit) : { x: unit.freeX, y: unit.freeY });
        const worldRadius = searchRadiusWorld > 0 ? searchRadiusWorld : radiusTable * scale;
        pushSkillRangeRingEvent(state, {
            x: position.x,
            y: position.y,
            logicRadius: worldRadius / scale,
            worldRadius,
            seconds,
            owner: unit.owner,
            sourceUnitId: unit.id,
            skillId: runtime?.skillId ?? 0,
            skillName: runtime?.behaviorKey ?? 'random_strike',
        }, true);
    }

    private static applyBlinkStrike(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: boolean | ZCSkillRelease = true,
    ): void {
        if (!params) return;
        const cooldown = Math.max(0, params.blinkCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const posOf = (target: ZCUnitState): { x: number; y: number } => (context.unitPosition
            ? { ...context.unitPosition(target) }
            : { x: target.freeX, y: target.freeY });

        if (this.advanceDelayedStrike(unit, now, unit.blinkCloneAt, unit.blinkCloneX, unit.blinkCloneY,
            BLINK_CLONE_MAX_TARGETS, params.blinkCloneRadius, params.blinkCloneDamageRate, scale, context)) {
            delete unit.blinkCloneAt;
            delete unit.blinkCloneX;
            delete unit.blinkCloneY;
        }

        if (!context.blinkTo || !context.strike) return;
        const readyAt = unit.blinkReadyAt;
        if (readyAt === undefined) { unit.blinkReadyAt = now + cooldown; return; }
        if (now < readyAt) return;

        const selection = typeof release === 'function' ? release() : release;
        if (!selection) return;
        const reachCap = params.blinkTargetMode === 2 ? Number.POSITIVE_INFINITY : Math.max(0, context.attackReachOf?.(unit) ?? Number.POSITIVE_INFINITY);
        const searchRadius = params.blinkTargetMode === 2 ? Number.POSITIVE_INFINITY : Math.min(Math.max(0, params.blinkSearchRadius ?? 0) * scale, reachCap);
        if (typeof selection !== 'object' && !(searchRadius > 0)) return;
        const self = posOf(unit);
        let victim = typeof selection === 'object' ? selection : undefined;
        if (!victim) {
            let best = Number.POSITIVE_INFINITY;
            for (const candidate of state.units) {
                if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
                const pos = posOf(candidate);
                const gap = Math.hypot(pos.x - self.x, pos.y - self.y);
                if (gap > searchRadius || gap >= best) continue;
                best = gap;
                victim = candidate;
            }
        }
        if (!victim) return;

        const target = posOf(victim);
        const dx = target.x - self.x;
        const dy = target.y - self.y;
        const length = Math.hypot(dx, dy);
        const stop = Math.max(0, params.blinkStopDistance ?? 30) * scale;

        const ratio = Math.max(0, Math.min(1, params.blinkTravelRatio ?? 1));
        const reach = length > stop ? length - stop : length;
        const travel = reach * ratio;
        const landX = length > 1e-9 ? self.x + dx / length * travel : target.x;
        const landY = length > 1e-9 ? self.y + dy / length * travel : target.y;
        const hitRadius = Math.max(1, Math.max(0, params.blinkHitRadius ?? 40) * scale);
        const damageRate = Math.max(0, params.blinkDamageRate ?? 0);

        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Melee,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: null,
            skillId: runtime?.skillId ?? 0,
            skillName: runtime?.behaviorKey ?? 'blink_strike',
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_BLINK_CAST_EFFECT_PREFAB_PATH,
            fromX: self.x,
            fromY: self.y,
            toX: self.x,
            toY: self.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: now,
            durationSeconds: ZC_BLINK_CAST_EFFECT_SECONDS,
        });
        context.blinkTo(unit, landX, landY, ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike);
        this.markCastAction(unit, now, false);
        context.emitSkillAudio?.(unit);
        if (damageRate > 0) {
            context.strike(unit, { count: 1, radius: hitRadius, damageRate, nearest: true });
        }
        if ((params.blinkRoundTrip ?? 0) > 0) {
            context.blinkTo(unit, self.x, self.y, ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike);
            if (damageRate > 0) {
                context.strike(unit, { count: 1, radius: hitRadius, damageRate, nearest: true });
            }
        }
        const cloneRate = Math.max(0, params.blinkCloneDamageRate ?? 0);
        if (cloneRate > 0) {
            unit.blinkCloneX = self.x;
            unit.blinkCloneY = self.y;
            unit.blinkCloneAt = now + Math.max(0, params.blinkCloneSeconds ?? 0);
        }
        unit.blinkReadyAt = now + cooldown;
    }

    private static advanceDelayedStrike(unit: ZCUnitState, now: number, dueAt: number | undefined,
        x: number | undefined, y: number | undefined, count: number, radiusTable: number | undefined,
        damageRate: number | undefined, scale: number, context: IZCSkillTriggerContext): boolean {
        if (dueAt == null || !(now >= dueAt)) return false;
        const radius = Math.max(0, radiusTable ?? 0) * scale;
        if (radius > 0 && damageRate > 0 && context.strike) {
            context.strike(unit, {
                count, radius, damageRate, nearest: true,
                origin: { x: x ?? unit.freeX, y: y ?? unit.freeY },
            });
        }
        return true;
    }

    private static applySingleStrike(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!context.blinkTo || !context.strike || !params) return;
        const cooldown = Math.max(0, params.singleCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.singleReadyAt;
        if (readyAt === undefined) { unit.singleReadyAt = now + cooldown; return; }
        if (now < readyAt) return;

        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const searchRadius = Math.max(0, params.singleSearchRadius ?? 0) * scale;
        if (!(searchRadius > 0)) return;
        const posOf = (target: ZCUnitState): { x: number; y: number } => (context.unitPosition
            ? { ...context.unitPosition(target) }
            : { x: target.freeX, y: target.freeY });
        const self = posOf(unit);
        let victim: ZCUnitState | undefined;
        let best = Number.POSITIVE_INFINITY;
        for (const candidate of state.units) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = posOf(candidate);
            const gap = Math.hypot(pos.x - self.x, pos.y - self.y);
            if (gap > searchRadius || gap >= best) continue;
            best = gap;
            victim = candidate;
        }
        if (!victim) return;

        const target = posOf(victim);
        const dx = target.x - self.x;
        const dy = target.y - self.y;
        const length = Math.hypot(dx, dy);
        const stop = Math.max(0, params.singleStopDistance ?? 30) * scale;
        const landX = length > stop && length > 1e-9 ? target.x - dx / length * stop : target.x;
        const landY = length > stop && length > 1e-9 ? target.y - dy / length * stop : target.y;
        const hitRadius = Math.max(1, Math.max(0, params.singleHitRadius ?? 40) * scale);
        const damageRate = Math.max(0, params.singleDamageRate ?? 0);
        if (!(damageRate > 0)) return;

        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Melee,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: victim.id,
            skillId: 0,
            skillName: 'single_strike',
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_SINGLE_STRIKE_EFFECT_PREFAB_PATH,
            fromX: target.x,
            fromY: target.y,
            toX: target.x,
            toY: target.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: now,
            durationSeconds: ZC_SINGLE_STRIKE_EFFECT_SECONDS,
        });
        context.blinkTo(unit, landX, landY, ZC_EFFECT_BEHAVIOR_KEYS.singleStrike);
        this.markCastAction(unit, now, false);
        context.emitSkillAudio?.(unit);

        const stunSeconds = Math.max(0, params.singleStunSeconds ?? 0);
        let stunStatusId: string | undefined;
        if (stunSeconds > 0) {
            stunStatusId = singleStrikeStunStatusId(stunSeconds);
            if (!context.statusSystem.hasDef(stunStatusId)) {
                context.statusSystem.registerRuntime({
                    id: stunStatusId,
                    name: stunStatusId,
                    durationSeconds: stunSeconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    control: ZCControlKind.Stun,
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
        }
        const hits = context.strike(unit, {
            count: 1, radius: hitRadius, damageRate, nearest: true, statusId: stunStatusId,
        });

        const hastePct = Math.max(0, params.singleHastePct ?? 0);
        const hasteSeconds = Math.max(0, params.singleHasteSeconds ?? 0);
        if (hits > 0 && hastePct > 0 && hasteSeconds > 0) {
            const hasteStatusId = singleStrikeHasteStatusId(hastePct, hasteSeconds);
            if (!context.statusSystem.hasDef(hasteStatusId)) {
                context.statusSystem.registerRuntime({
                    id: hasteStatusId,
                    name: hasteStatusId,
                    durationSeconds: hasteSeconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: { attackIntervalPct: hastePct },
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
            context.statusSystem.apply(String(unit.id), hasteStatusId,
                { at: state.elapsedSeconds, durationSeconds: hasteSeconds });
            state.statusEffects = context.statusSystem.exportSnapshot();
        }
        unit.singleReadyAt = now + cooldown;
    }

    private static applyChargeShield(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        gate: () => boolean,
    ): void {
        if (!context.blinkTo || !params) return;
        const cooldown = Math.max(0, params.chargeCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.chargeReadyAt;
        if (readyAt === undefined) { unit.chargeReadyAt = now + cooldown; return; }
        if (now < readyAt) return;

        if (!gate()) return;
        const damageRate = Math.max(0, params.chargeDamageRate ?? 0);
        if (!(damageRate > 0)) return;
        const heading = this.dashHeadingTowardTarget(unit, context);
        if (heading === null) return;
        const destination = this.dashDestination(unit, heading,
            Math.max(0, params.chargeCells ?? 1), Number.POSITIVE_INFINITY, context);
        if (!destination) return;
        const origin = this.dashOrigin(unit, context);
        this.pushDashCastEvent(state, unit, origin, destination, now, 'charge_shield');
        context.blinkTo(unit, destination.x, destination.y, ZC_EFFECT_BEHAVIOR_KEYS.chargeShield);
        this.markCastAction(unit, now, false);
        context.emitSkillAudio?.(unit);

        const shieldRatio = Math.max(0, params.chargeShieldRatio ?? 0);
        const shieldSeconds = Math.max(0, params.chargeShieldSeconds ?? 0);
        const hitRadius = Math.max(1, Math.max(0, params.chargeHitRadius ?? 40)
            * Math.max(1e-6, context.distanceScale ?? 1));
        context.cast(ZCSkillCastKey.ChargeShield, unit, runtime, { dash: {
            origin,
            destination,
            hitRadius,
            damageRate,
            shieldRatio,
            shieldSeconds,
        } });
        unit.chargeReadyAt = now + cooldown;
    }

    private static applyLegacyDash(
        state: ZCSnapshot,
        unit: ZCUnitState,
        params: Readonly<Record<string, number>> | undefined,
        now: number,
        dt: number,
        context: IZCSkillTriggerContext,
        runtime: ZCSkillRuntimeDefinition | undefined,
        release: ZCSkillRelease,
    ): void {
        if (!context.blinkTo || !params) return;
        const cooldown = Math.max(0, params.dashCooldown ?? 0);
        if (!(cooldown > 0)) return;
        const readyAt = unit.dashReadyAt;
        if (readyAt === undefined) { unit.dashReadyAt = now + cooldown; return; }
        if (now < readyAt) return;
        const damageRate = Math.max(0, params.dashDamageRate ?? 0);
        if (!(damageRate > 0)) return;
        const cells = Math.max(0, params.dashCells ?? 0);
        if (!(cells > 0)) return;
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const towardNearest = (params.dashTowardNearest ?? 0) > 0;
        let limit = Number.POSITIVE_INFINITY;
        let heading: number | null;
        if (towardNearest) {
            const searchRadius = Math.max(0, params.dashSearchRadius ?? 0) * scale;
            const target = searchRadius > 0
                ? this.nearestEnemy(unit, searchRadius, state, context)
                : null;
            if (!target) return;
            const self = this.dashOrigin(unit, context);
            heading = Math.atan2(target.y - self.y, target.x - self.x);
            limit = Math.hypot(target.x - self.x, target.y - self.y);
        } else {
            heading = Number.isFinite(unit.facingRadians) ? unit.facingRadians : 0;
        }
        const destination = this.dashDestination(unit, heading, cells, limit, context);
        if (!destination) return;
        const origin = this.dashOrigin(unit, context);
        this.pushDashCastEvent(state, unit, origin, destination, now, 'legacy_dash');
        context.blinkTo(unit, destination.x, destination.y, ZC_EFFECT_BEHAVIOR_KEYS.legacyDash);
        this.markCastAction(unit, now, false);
        context.emitSkillAudio?.(unit);

        let statusId: string | undefined;
        const stunSeconds = Math.max(0, params.dashStunSeconds ?? 0);
        if (stunSeconds > 0) {
            statusId = singleStrikeStunStatusId(stunSeconds);
            this.ensureControlStatus(context, statusId, stunSeconds);
        }
        const vulnPct = Math.max(0, params.dashVulnerablePct ?? 0);
        const vulnSeconds = Math.max(0, params.dashVulnerableSeconds ?? 0);
        if (vulnPct > 0 && vulnSeconds > 0) {
            statusId = dashVulnerableStatusId(vulnPct, vulnSeconds);
            if (!context.statusSystem.hasDef(statusId)) {
                context.statusSystem.registerRuntime({
                    id: statusId,
                    name: statusId,
                    durationSeconds: vulnSeconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: { damageTakenPct: vulnPct },
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
        }
        const guardPct = Math.max(0, params.dashGuardReducePct ?? 0);
        const guardSeconds = Math.max(0, params.dashGuardSeconds ?? 0);
        let guardStatusId: string | undefined;
        if (guardPct > 0 && guardSeconds > 0) {
            guardStatusId = dashGuardStatusId(guardPct, guardSeconds);
            if (!context.statusSystem.hasDef(guardStatusId)) {
                context.statusSystem.registerRuntime({
                    id: guardStatusId,
                    name: guardStatusId,
                    durationSeconds: guardSeconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: { damageTakenPct: -guardPct },
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
        }
        context.cast(ZCSkillCastKey.ChargeShield, unit, runtime, { dash: {
            origin,
            destination,
            hitRadius: Math.max(1, Math.max(0, params.dashHitRadius ?? 40) * scale),
            damageRate,
            statusId,
            shieldRatio: Math.max(0, params.dashShieldRatio ?? 0),
            shieldSeconds: Math.max(0, params.dashShieldSeconds ?? 0),
            guardStatusId,
            guardSeconds,
        } });
        unit.dashReadyAt = now + cooldown;
    }

    private static dashOrigin(unit: ZCUnitState, context: IZCSkillTriggerContext):
        { readonly x: number; readonly y: number } {
        return context.unitPosition
            ? { ...context.unitPosition(unit) }
            : { x: unit.freeX, y: unit.freeY };
    }

    private static dashHeadingTowardTarget(unit: ZCUnitState,
        context: IZCSkillTriggerContext): number | null {
        const origin = this.dashOrigin(unit, context);
        const target = context.currentTarget?.(unit) ?? null;
        if (target && Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y) > 1e-9) {
            return Math.atan2(target.y - origin.y, target.x - origin.x);
        }
        return Number.isFinite(unit.facingRadians) ? unit.facingRadians : 0;
    }

    private static nearestEnemy(unit: ZCUnitState, radius: number, state: ZCSnapshot,
        context: IZCSkillTriggerContext): { readonly x: number; readonly y: number } | null {
        const self = this.dashOrigin(unit, context);
        let best = Number.POSITIVE_INFINITY;
        let found: { readonly x: number; readonly y: number } | null = null;
        for (const candidate of state.units) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = context.unitPosition ? context.unitPosition(candidate)
                : { x: candidate.freeX, y: candidate.freeY };
            const gap = Math.hypot(pos.x - self.x, pos.y - self.y);
            if (gap > radius || gap >= best) continue;
            best = gap;
            found = { x: pos.x, y: pos.y };
            if (gap <= 1e-9) break;
        }
        return found;
    }

    private static dashDestination(unit: ZCUnitState, heading: number, cells: number,
        limit: number, context: IZCSkillTriggerContext): { x: number; y: number } | null {
        const scale = Math.max(1e-6, context.distanceScale ?? 1);
        const full = Math.min(cells * HEX_GRID_LOGICAL_ROW_STEP * scale, limit);
        const origin = this.dashOrigin(unit, context);
        if (!Number.isFinite(heading)) return null;
        if (!(full > 0)) return { x: origin.x, y: origin.y };
        const canStand = (x: number, y: number): boolean => {
            if (!context.hexIdAt) return true;
            return context.hexIdAt(x, y) !== null;
        };
        for (const ratio of [1, 0.75, 0.5, 0.25]) {
            const x = origin.x + Math.cos(heading) * full * ratio;
            const y = origin.y + Math.sin(heading) * full * ratio;
            if (canStand(x, y)) return { x, y };
        }
        return null;
    }

    private static pushDashCastEvent(state: ZCSnapshot, unit: ZCUnitState,
        origin: { readonly x: number; readonly y: number },
        destination: { readonly x: number; readonly y: number },
        now: number, skillName: string): void {
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Melee,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: null,
            skillId: 0,
            skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_DASH_EFFECT_PREFAB_PATH,
            fromX: origin.x,
            fromY: origin.y,
            toX: destination.x,
            toY: destination.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: now,

            durationSeconds: ZC_DASH_EFFECT_TOTAL_SECONDS,

            flightSeconds: ZC_DASH_EFFECT_SECONDS,

            visualLiftPx: ZC_DASH_EFFECT_LIFT_PX,
        });
    }

    private static ensureControlStatus(context: IZCSkillTriggerContext, statusId: string,
        seconds: number): void {
        if (context.statusSystem.hasDef(statusId)) return;
        context.statusSystem.registerRuntime({
            id: statusId,
            name: statusId,
            durationSeconds: seconds,
            maxStacks: 1,
            refreshPolicy: ZCStatusRefreshPolicy.Refresh,
            control: ZCControlKind.Stun,
            behavior: { kind: ZCStatusBehaviorKind.None },
        });
    }

    static readonly BOLT_STRIKE = Object.freeze({
        key: ZCSkillCastKey.BoltStrike,
        resolve: ZCSkillResolutionSystem.castBoltLine,
        advance: ZCSkillTriggerSystem.applyBoltStrike,
    });

    static readonly LANES: readonly ZCSkillLaneSpec[] = Object.freeze([
        {
            lane: SKILL_LANE.TeamBuff, behaviorKeys: ['team_buff'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['teamBuffCooldown', 'teamBuffSeconds', 'teamBuffRadius', 'teamBuffDamagePct'],
            gate: 'none', advance: ZCSkillTriggerSystem.applyTeamBuff,
        },
        {
            lane: SKILL_LANE.SelfCast, behaviorKeys: ['self_cast'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['selfCastCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applySelfCast,
        },
        {
            lane: SKILL_LANE.CounterBuff, behaviorKeys: ['counter_self_buff'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['counterEvery', 'counterSeconds'], gate: 'none', advance: ZCSkillTriggerSystem.applyCounterBuff,
        },
        {
            lane: SKILL_LANE.SelfAura, behaviorKeys: ['self_aura'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['auraCooldown', 'auraEvery', 'auraSeconds', 'auraInterval'],
            gate: 'skill', radiusKeys: ['auraTriggerRange', 'auraRadius'], radiusFallback: 100, radiusZeroish: true,
            modeKeys: ['auraTargetMode'], advance: ZCSkillTriggerSystem.applySelfAura,
        },
        {
            lane: SKILL_LANE.Bolt, behaviorKeys: [ZCSkillTriggerSystem.BOLT_STRIKE.key], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['boltCooldown', 'boltCount', 'boltDamageRate', 'boltRadius'],
            gate: 'skill', radiusKeys: ['boltSearchRadius', 'boltRadius'], radiusFallback: 150, modeKeys: ['boltTargetMode'],
            advance: ZCSkillTriggerSystem.BOLT_STRIKE.advance,
        },
        {
            lane: SKILL_LANE.Chain, behaviorKeys: ['chain_damage'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['chainCooldown'], gate: 'release', advance: ZCSkillTriggerSystem.applyChainLightning,
        },
        {
            lane: SKILL_LANE.Summon, behaviorKeys: ['summon_unit'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['summonEvery', 'summonCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applySummonUnit,
        },
        {
            lane: SKILL_LANE.Roar, behaviorKeys: ['roar'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['roarCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyRoar,
        },
        {
            lane: SKILL_LANE.Storm, behaviorKeys: ['storm_zone'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['stormCooldown'], gate: 'release', advance: ZCSkillTriggerSystem.applyStorm,
        },
        {
            lane: SKILL_LANE.RayBeam, behaviorKeys: ['ray_beam'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['rayEvery'], gate: 'release', advance: ZCSkillTriggerSystem.applyRayBeam,
        },
        {
            lane: SKILL_LANE.FireZone, behaviorKeys: ['fire_zone'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['fireEvery'], gate: 'release', advance: ZCSkillTriggerSystem.applyFireZone,
        },
        {
            lane: SKILL_LANE.DashChain, behaviorKeys: ['dash_chain'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['dashChainSpeed'], gate: 'none', advance: ZCSkillTriggerSystem.applyDashChain,
        },
        {
            lane: SKILL_LANE.Trap, behaviorKeys: ['trap_place'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['trapEvery', 'trapCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyTrap,
        },
        {
            lane: SKILL_LANE.SplashShot, behaviorKeys: ['splash_shot', 'spore_burst'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['shotCooldown'],
            gate: 'skill', radiusKeys: ['shotSearchRadius', 'shotRadius', 'splashRadius'], radiusFallback: 150,
            modeKeys: ['shotTargetMode', 'splashTargetMode'], advance: ZCSkillTriggerSystem.applySplashShot,
        },
        {
            lane: SKILL_LANE.WindShot, behaviorKeys: ['wind_bolt'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['windCooldown'], gate: 'release', advance: ZCSkillTriggerSystem.applyWindShot,
        },
        {
            lane: SKILL_LANE.MissileBarrage, behaviorKeys: ['missile_barrage'], trigger: ZCSkillTriggerKind.PerAttack,
            signatureKeys: ['barrageEvery', 'barrageInterval', 'barrageCount'], gate: 'release', advance: ZCSkillTriggerSystem.applyMissileBarrage,
        },
        {
            lane: SKILL_LANE.Burst, behaviorKeys: ['burst_aura', 'burst_knockback'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['burstCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyBurstSkill, burstLane: 'burst',
        },
        {
            lane: SKILL_LANE.Venom, behaviorKeys: ['burst_aura'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['venomCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyBurstSkill, burstLane: 'venom',
        },
        {
            lane: SKILL_LANE.FanSweep, behaviorKeys: ['fan_slow'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['fanCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyFanSweep,
        },
        {
            lane: SKILL_LANE.ChargeShield, behaviorKeys: ['charge_shield'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['chargeCooldown'], gate: 'release', advance: ZCSkillTriggerSystem.applyChargeShield,
        },
        {
            lane: SKILL_LANE.RandomStrike, behaviorKeys: ['random_strike'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['strikeCooldown', 'strikeEvery', 'strikeCount', 'strikeRadius'],
            gate: 'skill', radiusKeys: ['strikeRadius'], radiusFallback: 300, modeKeys: ['strikeTargetMode'],
            advance: ZCSkillTriggerSystem.applyRandomStrike,
        },
        {
            lane: SKILL_LANE.BlinkStrike, behaviorKeys: ['blink_strike'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['blinkCooldown', 'blinkSearchRadius'],
            gate: 'skill', radiusKeys: ['blinkSearchRadius'], radiusFallback: 300, modeKeys: ['blinkTargetMode'],
            advance: ZCSkillTriggerSystem.applyBlinkStrike,
        },
        {
            lane: SKILL_LANE.SingleStrike, behaviorKeys: ['single_strike'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['singleCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applySingleStrike,
        },
        {
            lane: SKILL_LANE.LegacyDash, behaviorKeys: ['legacy_dash'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['dashCooldown'], gate: 'none', advance: ZCSkillTriggerSystem.applyLegacyDash,
        },
        {
            lane: SKILL_LANE.Secondary, behaviorKeys: ['secondary_fan', 'skill_params'], trigger: ZCSkillTriggerKind.Cd,
            signatureKeys: ['secondaryCooldown'],
            gate: 'skill', radiusKeys: ['secondaryRadius', 'fanRadius'], radiusFallback: 150, modeKeys: ['secondaryTargetMode'],
            advance: ZCSkillTriggerSystem.advanceSecondary,
        },
        {
            lane: SKILL_LANE.LowHpGuard, behaviorKeys: ['low_hp_guard', 'skill_params'], trigger: ZCSkillTriggerKind.Always,
            signatureKeys: ['lowHpThreshold', 'lowHpCooldown', 'lowHpReducePct', 'lowHpSeconds'],
            gate: 'none', advance: ZCSkillTriggerSystem.applyLowHpGuard,
        },
    ]);

    private static readonly BEHAVIOR_BITS: ReadonlyMap<string, number> = buildBehaviorLaneBits(ZCSkillTriggerSystem.LANES);

    private static readonly LANE_MASK_CACHE = new WeakMap<readonly string[], number>();

    private static computeSkillLaneMask(runtime: ZCSkillRuntimeDefinition | undefined): number {
        if (!runtime) return SKILL_LANE.None;
        const bits = ZCSkillTriggerSystem.BEHAVIOR_BITS;
        const keys = runtime.behaviorKeys;

        if (!keys) return bits.get(runtime.behaviorKey) ?? SKILL_LANE.None;
        const cache = ZCSkillTriggerSystem.LANE_MASK_CACHE;
        const cached = cache.get(keys);
        if (cached !== undefined) return cached;
        let mask = SKILL_LANE.None;
        for (let i = 0; i < keys.length; i += 1) {
            mask |= bits.get(keys[i]) ?? SKILL_LANE.None;
        }
        cache.set(keys, mask);
        return mask;
    }

}

function isDebuffStatus(statusSystem: ZCStatusSystem, defId: string): boolean {
    const def = statusSystem.getDef(defId);
    if (!def) return false;
    if (def.control) return true;
    const mods = def.statMods;
    if (!mods) return false;
    for (const key of Object.keys(mods) as (keyof ZCStatusStatMods)[]) {
        if ((mods[key] ?? 0) < 0) return true;
    }
    return false;
}
