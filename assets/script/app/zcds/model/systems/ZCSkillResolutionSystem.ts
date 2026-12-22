import { ZCStatusRefreshPolicy } from '../../../generated/refGen/ZCConfigEnums';
import { ZCStatusBehaviorKind } from '../ZCStatusEffect';
import { ZCCombatAudioCue, ZCCombatTargetKind, ZCDamageSourceKind, ZCUnitBattleState, type ZCCombatTarget, type ZCProjectileState, type ZCSnapshot, type ZCUnitState } from '../ZCGameTypes';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../../core/hex/HexGridLayout';
import { ZCCombatEventType, type ZCAttackProfile, type ZCUnitDefinition } from '../ZCCombatCatalog';
import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_EFFECT_PATHS,
    zcEffectBeamOf,
    zcSelfAuraLandingPath,
} from '../ZCEffectCatalog';

import {
    ZC_EFFECT_STATUS_PREFIX,
    ZC_EFFECT_TUNING
} from '../ZCEffectTuning';
import { ZC_FIRE_ZONE_TINT } from '../ZCFireZoneFx';
import {
    ZC_ICE_SLAM_FRAME_COUNT, ZC_ICE_SLAM_UNIT_ID, zcIceSlamTotalSeconds,
} from '../ZCIceSlamFx';
import { ZC_SELF_AURA_LANDING_ANGLE_DEGREES, ZC_SELF_AURA_LANDING_SECONDS, zcSelfAuraEffectPath } from '../ZCSelfAuraFx';

import { missileLog } from '../../ZCMissileSkillDiagnostics';
import { skillCastLog, skillCastLogChanging, zcSkillCastWatched } from '../../ZCSkillCastDiagnostics';
import { zcBurstEffectScale } from '../ZCBurstFx';
import {
    ZC_CHAIN_EFFECT_PREFAB_PATH, ZC_CHAIN_EFFECT_SECONDS,
    zcChainArcPieceLayout, zcChainEffectAlpha,
} from '../ZCChainLightningFx';
import type { ZCSkillRuntimeDefinition } from '../ZCSkillRuntime';
import { ZC_COMBAT_DEFAULTS } from '../ZCCombatDefaults';
import {
    ZC_DASH_GUARD_PREFAB_PATH, ZC_DASH_GUARD_SECONDS,
} from '../ZCDashFx';
import { sameSide, ZCOwner } from '../ZCMapConfig';
import {
    ZC_BULLET_RAIN_ORIGIN_LIFT_PX, ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS,
    zcBulletDropHeightOf, zcBulletRainFieldsAt, zcBulletRainImpactAt, zcBulletRainStyleOf, ZCBulletRainChannel,
} from '../ZCProjectileDropCurve';
import { zcRayBeamEffectScale } from '../ZCRayBeamFx';
import { roarDebuffStatusId } from '../ZCRoarFx';
import {
    pushSkillRangeRingEvent, zcRangeRingEnabledForUnit,
} from '../ZCSkillRangeRingFx';
import {
    ZC_TRAP_EXPIRE_SECONDS,
    ZC_TRAP_IDLE_PREFAB_PATH, ZC_TRAP_SPAWN_PREFAB_PATH, ZC_TRAP_SPAWN_SECONDS,
    zcTrapExpirePath, zcTrapFlightPath,
} from '../ZCTrapFx';
import {
    ZC_BARRAGE_FLIGHT_SPEED,
    ZC_BARRAGE_IMPACT_PREFAB_PATH, ZC_BARRAGE_MISSILE_PREFAB_PATH,
    ZC_BARRAGE_SCATTER_RADIUS,
    ZC_WIND_BOLT_PREFAB_PATH, ZC_WIND_HURRICANE_PREFAB_PATH,
    zcBarrageFlightSeconds, zcBarrageImpactScale,
} from '../ZCWindBarrageFx';
import {
    damageFloatTextKind,
    distance,
    ZCAttackResolutionSystem,
    type IZCAttackResolutionContext,
    type IZCChargeDashOptions,
    type IZCStrikeOptions,
} from './ZCAttackResolutionSystem';
import { ZC_PROJECTILE_MISS_DISTANCE, ZCCombatSystem } from './ZCCombatSystem';
import { ZCStatusResolutionSystem } from './ZCStatusResolutionSystem';
import { ZCTargetingSystem } from './ZCTargetingSystem';

const ZC_STORM_GROW_FROM = 0.1;
const ZC_TRAP_FLIGHT_ARC_PX = 92;

function rivalOf(context: IZCAttackResolutionContext, owner: ZCOwner): ZCOwner {
    const boss = context.rallyBossOwner;
    if (boss) return owner === boss ? ZCOwner.Player : boss;
    return owner === ZCOwner.Player ? ZCOwner.Enemy : ZCOwner.Player;
}

export class ZCSkillResolutionSystem {

    static castFanSkill(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, selected?: ZCUnitState): boolean {
        const definition = context.effectiveDefinition(unit);
        const parameters = runtime?.parameters;
        if (!parameters || !(Math.max(0, parameters.secondaryCooldown ?? 0) > 0)) return false;
        const activeProfile = definition.secondaryProfile;
        if (!activeProfile) return false;
        const target = this.castTarget(unit, context, selected);
        if (!target) return false;
        const origin = context.unitPosition(unit);
        const heading = Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y) > 1e-9
            ? Math.atan2(target.y - origin.y, target.x - origin.x)
            : unit.facingRadians;
        const reach = ZCTargetingSystem.attackReach(
            definition, definition.bodyRadius, context.rules.combatDistanceScale);
        const radius = Math.max(1, reach * Math.max(0.1, parameters.secondaryRadiusScale ?? 1.4));
        const halfAngle = Math.max(0, Math.min(180, parameters.secondaryFanDeg ?? 120)) * Math.PI / 360;
        const skillDamageRate = Math.max(0, parameters.secondaryDamageRate ?? 1);
        const knockbackCells = Math.max(0, parameters.secondaryKnockback ?? 0);
        const appliesHitStatus = (parameters.secondaryAppliesHitStatus ?? 0) > 0;
        const onHitStatusId = appliesHitStatus
            ? ((runtime ? runtime.statusId : undefined) ?? activeProfile.onHitStatusId)
            : activeProfile.onHitStatusId;
        const targetOwner = ZCAttackResolutionSystem.targetOwner(state, target, context);
        const targetUnitId = target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, target.cardId, skillDamageRate,
            targetUnitId) * criticalMultiplier);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
            unit, targetOwner, target.cardId, context, targetUnitId);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);

        const beamSpec = zcEffectBeamOf(activeProfile.effectPrefabPath);

        if (beamSpec) {
            const raw = Math.atan2(target.y - origin.y, target.x - origin.x);
            unit.facingRadians = Math.round(raw / (Math.PI / 4)) * (Math.PI / 4);
        }
        const muzzleLiftPx = beamSpec
            ? beamSpec.muzzleLift * Math.max(0.1, definition.prefabSize ?? 1)
            : 0;
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
            skillId: activeProfile.skillId,
            skillName: activeProfile.name,
            effectKey: activeProfile.effectKey ?? null,
            projectileKey: null,
            effectPrefabPath: activeProfile.effectPrefabPath ?? null,
            fromX: origin.x,
            fromY: origin.y,
            toX: origin.x,
            toY: origin.y,
            radius,
            damage,
            empowered: false,
            audioCue: ZCCombatAudioCue.Skill,
            startedAt: state.elapsedSeconds,
            durationSeconds: 0.3,

            visualLiftPx: beamSpec ? muzzleLiftPx : undefined,
            aimAtX: beamSpec ? target.x : undefined,
            aimAtY: beamSpec ? target.y : undefined,
        });
        const hitTargets = state.units.filter((candidate) => {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) return false;
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            const dist = Math.hypot(dx, dy);
            if (dist > radius) return false;
            if (dist <= 1e-6) return true;
            const delta = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - heading),
                Math.cos(Math.atan2(dy, dx) - heading)));
            return delta <= halfAngle;
        });
        for (const victim of hitTargets) {
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
            });
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
            if (onHitStatusId) context.applyHitStatus(victim, onHitStatusId, unit.id);
            if (knockbackCells > 0 && victim.hp > 0) {
                context.applyKnockback(victim, unit, knockbackCells * HEX_GRID_LOGICAL_ROW_STEP);
            }
        }
        return true;
    }

    static castSelfAura(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, selected?: ZCUnitState): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        if (!runtime || !runtime.parameters) return false;
        const parameters = runtime.parameters;
        const radius = Math.max(0, parameters.auraRadius ?? 0) * context.rules.combatDistanceScale;
        const seconds = Math.max(0, parameters.auraSeconds ?? 0);
        const interval = Math.max(0.05, parameters.auraInterval ?? 1);
        const damageRate = Math.max(0, parameters.auraDamageRate ?? 0);
        const atTarget = (parameters.auraAtTarget ?? 0) > 0;
        if (!(radius > 0) || !(seconds > 0) || !(damageRate > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`selfaura-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 自身光环（${profile.name}）参数不全：`
                    + `radius=${radius}（表值 ${parameters.auraRadius ?? 'undefined'}）`
                    + ` seconds=${seconds} damageRate=${damageRate} ⇒ 不开区域、不消费 CD`);
            }
            return false;
        }

        const target = this.castTarget(unit, context, selected);
        if (atTarget && !target) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`selfaura-losttarget:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 自身光环（${profile.name}）要求落在受击目标身上，`
                    + '但当前没有目标 ⇒ 不开区域、不消费 CD');
            }
            return false;
        }
        const targetOwner = target ? ZCAttackResolutionSystem.targetOwner(state, target, context) : unit.owner;
        const targetCardId = target ? target.cardId : null;
        const targetUnitId = target && target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const damage = Math.round(
            ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, targetCardId, damageRate, targetUnitId) * criticalMultiplier);
        const counterMultiplier = target
            ? ZCAttackResolutionSystem.counterMultiplierFor(unit, ZCAttackResolutionSystem.targetOwner(state, target, context), target.cardId, context, targetUnitId)
            : 1;
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        const waves = Math.max(1, Math.round(seconds / interval + 1e-6));
        const origin = context.unitPosition(unit);
        const forward = Math.max(0, parameters.auraForward ?? 0) * context.rules.combatDistanceScale;
        const atTargetPoint = atTarget ? target : null;
        const shape = ZCTargetingSystem.auraShape(origin, unit.facingRadians, parameters, context.rules.combatDistanceScale, target);
        const { x: spawnX, y: spawnY, rectHalfLength, rectHalfHeight, angleDegrees } = shape;
        const visualLiftPx = Math.max(0, parameters.auraVisualLiftPx ?? 0);
        const follow = !atTarget && (parameters.auraFollow ?? 1) > 0;
        const followForward = follow && forward > 0 ? forward : 0;
        const waveMaxTargets = Math.max(0, Math.round(parameters.auraWaveMaxTargets ?? 0));
        const casterLiftPx = Math.max(0, parameters.casterLiftPx ?? 0);
        const slowRatio = Math.max(0, Math.min(1, parameters.auraSlowRatio ?? 0));
        const iceSlam = unit.unitId === ZC_ICE_SLAM_UNIT_ID;
        state.groundZones.push({
            x: spawnX,
            y: spawnY,
            radius,
            owner: unit.owner,
            sourceUnitId: unit.id,
            skillId: profile.skillId,
            skillName: profile.name,

            effectPrefabPath: iceSlam
                ? null
                : (zcSelfAuraEffectPath(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, unit.unitId)
                    ?? ZC_EFFECT_PATHS.sustainedAura),
            remainingSeconds: seconds,
            wavesLeft: waves,
            nextWaveAt: state.elapsedSeconds,
            waveInterval: interval,
            damage,
            floatTextKind,
            slowRatio,

            holdVisual: !iceSlam,

            muteWaveVisual: iceSlam,
            growSeconds: 0.2,
            followUnitId: follow ? unit.id : undefined,
            followForward: followForward > 0 ? followForward : undefined,
            waveMaxTargets: waveMaxTargets > 0 ? waveMaxTargets : undefined,
            casterLiftPx: casterLiftPx > 0 ? casterLiftPx : undefined,
            rectHalfLength: rectHalfLength > 0 ? rectHalfLength : undefined,
            rectHalfHeight: rectHalfHeight > 0 ? rectHalfHeight : undefined,
            angleDegrees,
            visualLiftPx: visualLiftPx > 0 ? visualLiftPx : undefined,
        });

        if (zcRangeRingEnabledForUnit(unit.unitId)) {
            pushSkillRangeRingEvent(state, {
                x: spawnX,
                y: spawnY,
                logicRadius: Math.max(0, parameters.auraRadius ?? 0),
                worldRadius: radius,
                seconds,
                owner: unit.owner,
                sourceUnitId: unit.id,
                skillId: profile.skillId,
                skillName: profile.name,
            });
        }

        if (iceSlam) {
            state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: ZC_EFFECT_PATHS.iceSlam,
                fromX: spawnX,
                fromY: spawnY,
                toX: spawnX,
                toY: spawnY,
                radius: Math.max(1, radius),
                damage: 0,
                empowered: false,
                startedAt: state.elapsedSeconds,

                durationSeconds: zcIceSlamTotalSeconds(ZC_ICE_SLAM_FRAME_COUNT, seconds),

                iceSlamHoldSeconds: seconds,
            });
        }
        const landingPath = iceSlam
            ? null
            : zcSelfAuraLandingPath(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, unit.unitId);
        if (landingPath) {

            const rain = zcBulletRainStyleOf(unit.unitId, ZCBulletRainChannel.Aura);
            if (rain) {
                const originX = origin.x;
                const originY = origin.y;
                const seed = state.nextCombatEventId;
                for (let index = 0; index < rain.count; index += 1) {
                    const fields = zcBulletRainFieldsAt(rain, index, {
                        originX, originY, centerX: spawnX, centerY: spawnY, radiusWorld: radius,
                    }, seed);

                    const fireAt = state.elapsedSeconds + index * ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS;
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: unit.owner,
                        sourceUnitId: unit.id,
                        targetUnitId,
                        skillId: profile.skillId,
                        skillName: profile.name,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: landingPath,
                        fromX: spawnX,
                        fromY: spawnY,
                        toX: spawnX,
                        toY: spawnY,
                        radius: 1,
                        damage: 0,
                        empowered: false,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: fireAt,

                        durationSeconds: fields.flyInSeconds,

                        visualLiftPx: ZC_BULLET_RAIN_ORIGIN_LIFT_PX,
                        ...fields,
                    });

                    const impact = zcBulletRainImpactAt(rain, fields, fireAt);
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: unit.owner,
                        sourceUnitId: unit.id,
                        targetUnitId: null,
                        skillId: profile.skillId,
                        skillName: profile.name,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: impact.effectPrefabPath,
                        fromX: impact.x,
                        fromY: impact.y,
                        toX: impact.x,
                        toY: impact.y,
                        radius: 1,
                        damage: 0,
                        empowered: false,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: impact.startedAt,
                        durationSeconds: impact.durationSeconds,
                    });
                }
            } else {
                state.combatEvents.push({
                    id: state.nextCombatEventId++,
                    type: ZCCombatEventType.Area,
                    owner: unit.owner,
                    sourceUnitId: unit.id,
                    targetUnitId,
                    skillId: profile.skillId,
                    skillName: profile.name,
                    effectKey: null,
                    projectileKey: null,
                    effectPrefabPath: landingPath,
                    fromX: spawnX,
                    fromY: spawnY,
                    toX: spawnX,
                    toY: spawnY,
                    radius: 1,
                    damage: 0,
                    empowered: false,
                    startedAt: state.elapsedSeconds,
                    durationSeconds: ZC_SELF_AURA_LANDING_SECONDS,
                    angleDegrees: ZC_SELF_AURA_LANDING_ANGLE_DEGREES,

                    dropFromPx: zcBulletDropHeightOf(unit.unitId),
                });
            }
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLog('施法', `${unit.unitId}#${unit.id} 在 (${origin.x.toFixed(1)}, ${origin.y.toFixed(1)})`
                + ` 开出【${profile.name}】：半径 ${radius.toFixed(1)} 世界px（表值 ${parameters.auraRadius}）`
                + (rectHalfHeight > 0
                    ? `，矩形判定 ${(rectHalfLength * 2).toFixed(1)}×${(rectHalfHeight * 2).toFixed(1)} 世界px`
                    : '')
                + `，${seconds}s × 每 ${interval}s = ${waves} 波，单跳 ${damage}，`
                + (atTargetPoint
                    ? `落点在受击目标 #${targetUnitId ?? '?'}`
                        + ` (${atTargetPoint.x.toFixed(1)}, ${atTargetPoint.y.toFixed(1)})、不跟随本体`
                    : (follow
                        ? (followForward > 0 ? `跟随本体 #${unit.id}、身前 ${followForward.toFixed(1)} 世界px` : `跟随本体 #${unit.id}`)
                        : '站桩（不跟随本体）')));
        }
        return true;
    }

    static castBoltLine(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, selected?: ZCUnitState): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`bolt-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 五雷轰顶参数不全：count=0 damageRate=0`
                    + ` radius=0 ⇒ 不放雷、不消费 CD`);
            }
            return false;
        }
        const count = Math.max(0, Math.round(parameters.boltCount ?? 0));
        const damageRate = Math.max(0, parameters.boltDamageRate ?? 0);
        const radiusTable = Math.max(0, parameters.boltRadius ?? 0);
        if (!(count >= 1) || !(damageRate > 0) || !(radiusTable > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`bolt-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 五雷轰顶参数不全：count=${count} damageRate=${damageRate}`
                    + ` radius=${radiusTable} ⇒ 不放雷、不消费 CD`);
            }
            return false;
        }
        const target = ZCSkillResolutionSystem.castTarget(unit, context, selected);
        if (!target) return false;
        const scale = context.rules.combatDistanceScale;
        const radius = radiusTable * scale;
        const spacing = Math.max(0, parameters.boltSpacing ?? 0) * scale;
        const interval = Math.max(0.02, parameters.boltInterval ?? 0.1);
        const delay = Math.max(0, parameters.boltDelay ?? 0.15);
        const numbChance = Math.max(0, Math.min(1, parameters.boltNumbChance ?? 0));
        const numbSeconds = Math.max(0, parameters.boltNumbSeconds ?? 0);
        const origin = context.unitPosition(unit);
        const dx = target.x - origin.x;
        const dy = target.y - origin.y;
        const length = Math.hypot(dx, dy);
        const dirX = length > 1e-6 ? dx / length : Math.cos(unit.facingRadians);
        const dirY = length > 1e-6 ? dy / length : Math.sin(unit.facingRadians);
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
            unit, ZCAttackResolutionSystem.targetOwner(state, target, context), target.cardId, context,
            target.kind === ZCCombatTargetKind.Unit ? target.id : undefined);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit,
            ZCAttackResolutionSystem.targetOwner(state, target, context), target.cardId, damageRate,
            target.kind === ZCCombatTargetKind.Unit ? target.id : undefined) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        for (let index = 0; index < count; index += 1) {
            const x = target.x + dirX * spacing * index;
            const y = target.y + dirY * spacing * index;
            const waveAt = state.elapsedSeconds + index * interval + delay;
            state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: ZC_EFFECT_PATHS.bolt,
                fromX: x,
                fromY: y,
                toX: x,
                toY: y,
                radius,
                damage,
                empowered: false,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds + index * interval,
                durationSeconds: delay + ZC_EFFECT_TUNING.boltSeconds,
            });
            state.groundZones.push({
                x, y, radius,
                owner: unit.owner,
                sourceUnitId: unit.id,
                skillId: profile.skillId,
                skillName: profile.name,
                effectPrefabPath: null,
                remainingSeconds: index * interval + delay + 0.3,
                wavesLeft: 1,
                nextWaveAt: waveAt,
                waveInterval: interval,
                damage,
                floatTextKind,
                slowRatio: 0,
                hitStatusId: numbChance > 0 ? ZC_EFFECT_STATUS_PREFIX.boltNumb : undefined,
                hitStatusChance: numbChance > 0 ? numbChance : undefined,
                hitStatusSeconds: numbSeconds > 0 ? numbSeconds : undefined,
            });
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLog('施法', `${unit.unitId}#${unit.id} 放【五雷轰顶】：${count} 道，`
                + `间距 ${spacing.toFixed(1)}（表值 ${parameters.boltSpacing}）`
                + `，逐道 ${interval}s、延迟 ${delay}s 判伤，单道 ${damage}`
                + `，麻痹 ${(numbChance * 100).toFixed(0)}% / ${numbSeconds}s`);
        }
        return true;
    }

    static castChainLightning(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`chain-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 闪电链参数不全：count=0`
                    + ` damageRate=0 jumpRadius=0 ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const count = Math.max(0, Math.round(parameters.chainTargetCount ?? 0));
        const damageRate = Math.max(0, parameters.chainDamageRate ?? 0);
        const jumpTable = Math.max(0, parameters.chainJumpRadius ?? 0);
        const falloff = Math.max(0, Math.min(1, parameters.chainFalloff ?? 0));
        const finalCritMultiplier = Math.max(1, parameters.chainFinalCritMultiplier ?? 1);
        if (!(count >= 1) || !(damageRate > 0) || !(jumpTable > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`chain-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 闪电链参数不全：count=${count}`
                    + ` damageRate=${damageRate} jumpRadius=${jumpTable} ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const jumpRadius = jumpTable * context.rules.combatDistanceScale;
        const target = context.currentTarget(unit);
        let firstUnit = target && target.kind === ZCCombatTargetKind.Unit
            ? context.unitById.get(target.id)
            : undefined;
        if (!firstUnit && target && target.kind !== ZCCombatTargetKind.Unit) {
            const fallback = this.stormDeliveryTarget(unit, context.unitPosition(unit), context, definition, context.rules.combatDistanceScale);
            if (fallback) firstUnit = context.unitById.get(fallback.id);
        }
        if (!firstUnit || firstUnit.battleState === ZCUnitBattleState.Dead || firstUnit.hp <= 0) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`chain-target:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 闪电链没有活着的单位目标 ⇒ 不消费 CD，下帧重试`);
            }
            return false;
        }
        const victims: ZCUnitState[] = [firstUnit];
        const hitIds = new Set<number>([firstUnit.id]);
        let cursor = 0;
        while (cursor < victims.length && victims.length < count) {
            const center = context.unitPosition(victims[cursor]);
            cursor += 1;
            for (const candidate of state.units) {
                if (victims.length >= count) break;
                if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
                if (hitIds.has(candidate.id)) continue;
                const pos = context.unitPosition(candidate);
                if (Math.hypot(pos.x - center.x, pos.y - center.y) > jumpRadius) continue;
                victims.push(candidate);
                hitIds.add(candidate.id);
            }
        }
        const origin = context.unitPosition(unit);
        const rolledCrit = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        for (let index = 0; index < victims.length; index += 1) {
            const victim = victims[index];
            const criticalMultiplier = index === victims.length - 1
                ? Math.max(rolledCrit, finalCritMultiplier)
                : rolledCrit;

            const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
                unit, victim.owner, victim.cardId, context, victim.id);
            const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, victim.owner, victim.cardId,
                damageRate * Math.pow(1 - falloff, index), victim.id) * criticalMultiplier);
            const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
            });
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
        }

        const points = victims.map((victim) => context.unitPosition(victim));
        const anchors = [unit.id, ...victims.map((victim) => victim.id)];
        const ends = [origin, ...points];
        for (let index = 1; index < ends.length; index += 1) {
            const previous = index >= 2 ? ends[index - 2] : null;
            const from = ends[index - 1];
            const fallbackRadians = previous
                ? Math.atan2(from.y - previous.y, from.x - previous.x)
                : unit.facingRadians;
            this.pushChainArc(state, unit, profile,
                anchors[index - 1], anchors[index],
                from, ends[index],
                fallbackRadians, zcChainEffectAlpha(index - 1));
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`chain-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 放出【${profile.name}】：${victims.length}/${count} 个、`
                + `传导半径 ${jumpTable} 表值 px（世界 ${jumpRadius.toFixed(1)}）、`
                + `首跳 ${damageRate}、每跳 ×${(1 - falloff).toFixed(2)}`
                + (finalCritMultiplier > 1 ? `、终跳至少 ×${finalCritMultiplier}` : ''));
        }
        return true;
    }

    private static pushChainArc(
        state: ZCSnapshot,
        unit: ZCUnitState,
        profile: ZCAttackProfile,
        fromUnitId: number,
        toUnitId: number,
        from: { x: number; y: number },
        to: { x: number; y: number },
        fallbackRadians: number,
        alpha: number,
    ): void {
        const layout = zcChainArcPieceLayout(from.x, from.y, to.x, to.y, fallbackRadians);
        for (let piece = 0; piece < layout.count; piece += 1) {
            const x = from.x + layout.stepX * piece + layout.offsetX;
            const y = from.y + layout.stepY * piece + layout.offsetY;
            state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId: null,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: ZC_CHAIN_EFFECT_PREFAB_PATH,
                fromX: x,
                fromY: y,
                toX: x,
                toY: y,
                radius: 0,
                damage: 0,
                empowered: false,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,
                durationSeconds: ZC_CHAIN_EFFECT_SECONDS,
                angleDegrees: layout.angleDegrees,
                effectAlpha: alpha,
                followFromUnitId: fromUnitId,
                followToUnitId: toUnitId,
                followPieceIndex: piece,
                followPieceCount: layout.count,
                stretchAlongAxis: layout.stretch,
            });
        }
    }

    static castTrap(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        if (!runtime) return false;
        const parameters = runtime.parameters;
        const hitStatusId = runtime.statusId;
        const scale = context.rules.combatDistanceScale;
        const staySeconds = Math.max(0, parameters.trapDuration ?? 0);
        const contactTable = Math.max(0, parameters.trapRadius ?? 0);
        const contactRate = Math.max(0, parameters.trapDamageRate ?? 0);
        const explodeTable = Math.max(0, parameters.trapExplodeRadius ?? 0);
        const explodeRate = Math.max(0, parameters.trapExplodeDamageRate ?? 0);
        const flightSpeed = Math.max(0, parameters.trapFlightSpeed ?? 0);
        const flightSeconds = Math.max(0, parameters.trapFlightSeconds ?? 0);
        const flying = flightSpeed > 0 && flightSeconds > 0;
        const expireOnTimeout = (parameters.trapExpireOnTimeout ?? 1) > 0;
        if (!(staySeconds > 0) || !(contactTable > 0)
            || (!(contactRate > 0) && !flying)
            || !(explodeTable > 0) || !(explodeRate > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`trap-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 精密陷阱参数不全：duration=${staySeconds}`
                    + ` contact=${contactTable}/${contactRate} explode=${explodeTable}/${explodeRate}`
                    + ` flight=${flightSpeed}/${flightSeconds} ⇒ 不放陷阱、不消费 CD`);
            }
            return false;
        }

        const target = context.currentTarget(unit);
        const targetOwner = target ? ZCAttackResolutionSystem.targetOwner(state, target, context) : unit.owner;
        const targetCardId = target ? target.cardId : null;
        const targetUnitId = target && target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = target
            ? ZCAttackResolutionSystem.counterMultiplierFor(unit, targetOwner, targetCardId, context, targetUnitId)
            : 1;
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        const contactDamage = contactRate > 0
            ? Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, targetCardId, contactRate,
                targetUnitId) * criticalMultiplier)
            : 0;
        const explodeDamage = Math.round(
            ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, targetCardId, explodeRate,
                targetUnitId) * criticalMultiplier);

        const origin = context.unitPosition(unit);
        const forward = Math.max(0, parameters.trapForward ?? 0) * scale;
        const x = forward > 0 ? origin.x + Math.cos(unit.facingRadians) * forward : origin.x;
        const y = forward > 0 ? origin.y + Math.sin(unit.facingRadians) * forward : origin.y;

        let velocityX = 0;
        let velocityY = 0;

        let flightAngleDegrees: number | undefined;
        if (flying) {
            const dx = target ? target.x - x : 0;
            const dy = target ? target.y - y : 0;
            const radians = Math.hypot(dx, dy) > 0.0001
                ? Math.atan2(dy, dx)
                : unit.facingRadians;
            velocityX = Math.cos(radians) * flightSpeed * scale;
            velocityY = Math.sin(radians) * flightSpeed * scale;
            flightAngleDegrees = radians * 180 / Math.PI;
        }

        state.groundZones.push({
            x, y,
            radius: explodeTable * scale,
            owner: unit.owner,
            sourceUnitId: unit.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectPrefabPath: ZC_TRAP_IDLE_PREFAB_PATH,
            holdVisual: true,

            flightVisualPath: flying ? zcTrapFlightPath(unit.unitId) : undefined,
            flightTotalSeconds: flying ? flightSeconds : undefined,
            flightArcPx: flying ? ZC_TRAP_FLIGHT_ARC_PX : undefined,
            visualDelaySeconds: flying ? 0 : ZC_TRAP_SPAWN_SECONDS,
            remainingSeconds: staySeconds + flightSeconds,
            wavesLeft: 0,
            nextWaveAt: state.elapsedSeconds + staySeconds + flightSeconds,
            waveInterval: Math.max(0.05, staySeconds + flightSeconds),
            flightSeconds: flying ? flightSeconds : undefined,
            moveVelocityX: flying ? velocityX : undefined,
            moveVelocityY: flying ? velocityY : undefined,

            angleDegrees: flightAngleDegrees,
            expireRequiresContact: expireOnTimeout ? undefined : true,
            damage: 0,
            slowRatio: 0,
            floatTextKind,
            contactRadius: contactTable * scale,
            contactDamage,
            expireDamage: explodeDamage,
            expireStatusId: hitStatusId,
            expireStatusDuration: Math.max(0, parameters.trapStatusSeconds ?? 0) || undefined,
            expirePrefabPath: zcTrapExpirePath(unit.unitId),
            expireFxSeconds: ZC_TRAP_EXPIRE_SECONDS,
        });

        if (!flying) {
            state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId: targetUnitId ?? null,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: ZC_TRAP_SPAWN_PREFAB_PATH,
                fromX: x,
                fromY: y,
                toX: x,
                toY: y,
                radius: contactTable * scale,
                damage: 0,
                empowered: false,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,
                durationSeconds: ZC_TRAP_SPAWN_SECONDS,
            });
        }

        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLog('施法', `${unit.unitId}#${unit.id} 放下【${profile.name}】：`
                + (flying
                    ? `投掷 ${flightSpeed}px/s × ${flightSeconds}s（${(flightSpeed * flightSeconds).toFixed(0)}px）`
                        + `、落地停留 ${staySeconds}s${expireOnTimeout ? '、到期自爆' : '、到期直接消失'}、`
                    : `存活 ${staySeconds}s、`)
                + `触碰 ${contactTable}px/${contactDamage}、`
                + `爆炸 ${explodeTable}px/${explodeDamage}（均等、无递减）`);
        }
        return true;
    }

    static castSplashShot(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, slowStatusId?: string, selected?: ZCUnitState): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const damageRate = Math.max(0, parameters.shotDamageRate ?? 0);
        const splashTable = Math.max(0, parameters.shotRadius ?? 0);
        const splashRadius = splashTable * context.rules.combatDistanceScale;
        if (!(damageRate > 0) || !(splashRadius > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`splash-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} ${profile.name}（wind_bolt）参数不全：`
                    + `damageRate=${damageRate} shotRadius=${parameters.shotRadius ?? 'undefined'}`
                    + ` ⇒ 不出弹、不消费 CD`);
            }
            return false;
        }
        const reach = Math.max(1, ZCTargetingSystem.attackReach(
            definition, definition.bodyRadius, context.rules.combatDistanceScale));
        const target = this.castTarget(unit, context, selected);
        if (target && !selected) {
            const origin = context.unitPosition(unit);
            if (Math.hypot(target.x - origin.x, target.y - origin.y) > reach) return false;
        }
        const fired = this.strikeTargets(state, unit, {
            count: 1,
            radius: selected ? Infinity : reach,
            targetUnit: selected,
            damageRate,
            nearest: true,
            splashRadius,
            splashDamageRate: 1,
            splashFalloff: 0,
            statusId: slowStatusId,
            missilePrefabPath: ZC_EFFECT_PATHS.splashMissile,
            impactPrefabPath: ZC_EFFECT_PATHS.burstImpact,
        }, context);
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`splash-cast:${unit.id}`, '施法', fired > 0
                ? `${unit.unitId}#${unit.id} 射出【${profile.name}】：倍率 ${damageRate}、`
                + `爆点 ${splashTable} 表值 px（世界 ${splashRadius.toFixed(1)}）、`
                + `射程 ${reach.toFixed(1)}、减速=${slowStatusId ?? '无'}`
                : `${unit.unitId}#${unit.id} 射【${profile.name}】被拒：射程 ${reach.toFixed(1)} 内没有可打目标`
                + ` ⇒ 不消费 CD，下帧重试`);
        }
        return fired > 0;
    }

    static castWindBolt(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const damageRate = Math.max(0, parameters.windDamageRate ?? 0);
        const speedTable = Math.max(0, parameters.windSpeed ?? 0);
        const lifeSeconds = Math.max(0, parameters.windLifeSeconds ?? 0);
        const zoneRate = Math.max(0, parameters.windZoneDamageRate ?? 0);
        const zoneRadiusTable = Math.max(0, parameters.windZoneRadius ?? 0);
        const zoneSeconds = Math.max(0, parameters.windZoneSeconds ?? 0);
        if (!(damageRate > 0) || !(speedTable > 0) || !(lifeSeconds > 0)
            || !(zoneRate > 0) || !(zoneRadiusTable > 0) || !(zoneSeconds > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`wind-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} ${profile.name}（wind_bolt）参数不全：`
                    + `damageRate=${damageRate} speed=${speedTable} life=${lifeSeconds} `
                    + `zone=${zoneRadiusTable}/${zoneSeconds}/${zoneRate} ⇒ 不出弹、不消费 CD`);
            }
            return false;
        }
        const scale = context.rules.combatDistanceScale;
        const target = context.currentTarget(unit);
        if (!target) return false;
        const origin = context.unitPosition(unit);
        const reach = Math.max(1, ZCTargetingSystem.attackReach(definition, definition.bodyRadius, scale));
        const dx = target.x - origin.x;
        const dy = target.y - origin.y;
        const length = Math.hypot(dx, dy);
        if (length > reach) return false;
        const goal = target.kind === ZCCombatTargetKind.Unit ? context.unitById.get(target.id) : undefined;
        if (!goal) return false;
        const heading = length > 1e-9 ? Math.atan2(dy, dx) : unit.facingRadians;
        const speedWorld = Math.max(1e-3, speedTable * scale);
        context.pushProjectile({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Projectile,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
            skillId: profile.skillId,
            skillName: profile.name,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_WIND_BOLT_PREFAB_PATH,
            fromX: origin.x,
            fromY: origin.y,
            toX: target.x,
            toY: target.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: lifeSeconds,
            targetKind: ZCCombatTargetKind.Unit,
            targetId: goal.id,
            sourceCardId: unit.cardId,
            baseDamage: ZCAttackResolutionSystem.unitDamage(context, unit, goal.owner, goal.cardId, damageRate, goal.id),
            x: origin.x,
            y: origin.y,
            previousX: origin.x,
            previousY: origin.y,
            velocityX: Math.cos(heading) * speedWorld,
            velocityY: Math.sin(heading) * speedWorld,
            collisionRadius: (profile.collisionRadius ?? 3) * scale,
            canHitAir: definition.canAttackAir,
            remainingPierces: 0,
            hitUnitIds: [],
            hurricaneRadius: zoneRadiusTable * scale,
            hurricaneSeconds: zoneSeconds,
            hurricaneDamage: ZCAttackResolutionSystem.unitDamage(context, unit, goal.owner, goal.cardId, zoneRate, goal.id),
            hurricanePrefabPath: ZC_WIND_HURRICANE_PREFAB_PATH,
        });
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`wind-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 射出【${profile.name}】：倍率 ${damageRate}、`
                + `弹速 ${speedTable} 表值 px/s、寿命 ${lifeSeconds}s、`
                + `飓风 ${zoneRadiusTable} 表值 px / ${zoneSeconds}s / 每次 ${zoneRate}`);
        }
        return true;
    }

    static castBarrageShot(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const damageRate = Math.max(0, parameters.barrageDamageRate ?? 0);
        const radiusTable = Math.max(0, parameters.barrageRadius ?? 0);
        if (!(damageRate > 0) || !(radiusTable > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`barrage-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 连射导弹（${profile.name}）参数不全：`
                    + `damageRate=${damageRate} radius=${radiusTable} ⇒ 不出弹、不记次数`);
            }
            return false;
        }
        const scale = context.rules.combatDistanceScale;
        const origin = context.unitPosition(unit);
        const reach = Math.max(1, ZCTargetingSystem.attackReach(definition, definition.bodyRadius, scale));
        const goal = this.barrageTarget(unit, reach, context);
        if (!goal) return false;
        const goalPosition = context.unitPosition(goal);
        const scatter = ZC_BARRAGE_SCATTER_RADIUS * scale;
        const angle = context.random() * Math.PI * 2;
        const spread = Math.sqrt(context.random()) * scatter;
        const landingX = goalPosition.x + Math.cos(angle) * spread;
        const landingY = goalPosition.y + Math.sin(angle) * spread;
        let dx = landingX - origin.x;
        let dy = landingY - origin.y;
        let length = Math.hypot(dx, dy);
        if (length < 1e-6) {
            dx = Math.cos(unit.facingRadians);
            dy = Math.sin(unit.facingRadians);
            length = 1;
        }
        const seconds = zcBarrageFlightSeconds(length, ZC_BARRAGE_FLIGHT_SPEED, scale);
        context.pushProjectile({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Projectile,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: goal.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_BARRAGE_MISSILE_PREFAB_PATH,
            fromX: origin.x,
            fromY: origin.y,
            toX: landingX,
            toY: landingY,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: seconds,
            targetKind: ZCCombatTargetKind.Unit,
            targetId: goal.id,
            sourceCardId: unit.cardId,
            baseDamage: ZCAttackResolutionSystem.unitDamage(context, unit, goal.owner, goal.cardId, damageRate, goal.id),
            x: origin.x,
            y: origin.y,
            previousX: origin.x,
            previousY: origin.y,
            velocityX: (dx / length) * (length / seconds),
            velocityY: (dy / length) * (length / seconds),
            collisionRadius: (profile.collisionRadius ?? 3) * scale,
            canHitAir: definition.canAttackAir,
            remainingPierces: 0,
            hitUnitIds: [],
            ignoresMidAirCollision: true,
            explodeOnArrival: true,
            arriveRadius: radiusTable * scale,
            arriveDamage: ZCAttackResolutionSystem.unitDamage(context, unit, goal.owner, goal.cardId, damageRate, goal.id),
            impactEffectPrefabPath: ZC_BARRAGE_IMPACT_PREFAB_PATH,
            impactEffectScale: zcBarrageImpactScale(radiusTable),
            arcOffset: Math.max(0, spread) + 6,
        });
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`barrage-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 发射连射导弹：倍率 ${damageRate}、`
                + `爆炸 ${radiusTable} 表值 px、落点散布 ${ZC_BARRAGE_SCATTER_RADIUS} 表值 px、`
                + `飞行 ${seconds.toFixed(2)}s`);
        }
        return true;
    }

    private static barrageTarget(unit: ZCUnitState, reach: number,
        context: IZCAttackResolutionContext): ZCUnitState | null {
        const origin = context.unitPosition(unit);
        const current = context.currentTarget(unit);
        if (current && current.kind === ZCCombatTargetKind.Unit) {
            const locked = context.unitById.get(current.id);
            if (locked) {
                const position = context.unitPosition(locked);
                if (Math.hypot(position.x - origin.x, position.y - origin.y) <= reach) return locked;
            }
        }
        const hexId = context.geometry.hexIdAt(origin.x, origin.y);
        if (hexId == null) return null;
        const radiusHex = Math.ceil(reach / HEX_GRID_LOGICAL_ROW_STEP) + 1;
        let best: ZCUnitState | null = null;
        let bestDistance = Infinity;
        for (const candidate of context.unitsInRadius(hexId, radiusHex)) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const position = context.unitPosition(candidate);
            const gap = distance(origin.x, origin.y, position.x, position.y);
            if (gap > reach || gap >= bestDistance) continue;
            bestDistance = gap;
            best = candidate;
        }
        return best;
    }

    static castBurstSkill(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, guardStatusId?: string,
        lane: 'burst' | 'venom' = 'burst'): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        if (!runtime) return false;
        const parameters = runtime.parameters;
        const damageRate = Math.max(0, parameters?.[`${lane}DamageRate`] ?? 0);
        const radiusTable = Math.max(0, parameters?.[`${lane}Radius`] ?? 0);
        const hitStatusId = runtime?.statusId;
        const radius = radiusTable * context.rules.combatDistanceScale;
        if (!(damageRate > 0) || !(radius > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`burst-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 自心爆发（${profile.name}）参数不全：`
                    + `damageRate=${damageRate} ${lane}Radius=${radiusTable || 'undefined'}`
                    + ` ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const origin = context.unitPosition(unit);
        const radiusSq = radius * radius;
        const victims: ZCUnitState[] = [];
        for (let i = 0; i < state.units.length; i++) {
            const candidate = state.units[i];
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            if (dx * dx + dy * dy <= radiusSq) {
                victims.push(candidate);
            }
        }
        if (!victims.length) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`burst-empty:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 自心爆发（${profile.name}）半径 ${radiusTable} 表值 px`
                    + `（世界 ${radius.toFixed(1)}）内没有敌人 ⇒ 不消费 CD，下帧重试`);
            }
            return false;
        }
        let primary = victims[0];
        let bestDistSq = Number.POSITIVE_INFINITY;
        for (let i = 0; i < victims.length; i++) {
            const candidate = victims[i];
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                primary = candidate;
            }
        }
        const primaryOwner = primary.owner;

        const primaryCardId = primary.cardId;
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
            unit, primaryOwner, primaryCardId, context, primary.id);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, primaryOwner, primaryCardId,
            damageRate, primary.id) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: primary.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
            fromX: origin.x,
            fromY: origin.y,
            toX: origin.x,
            toY: origin.y,
            radius,
            damage,
            empowered: false,
            audioCue: ZCCombatAudioCue.Skill,
            startedAt: state.elapsedSeconds,
            durationSeconds: 0.3,
            effectScale: zcBurstEffectScale(radiusTable),
        });
        const knockbackCells = Math.max(0, parameters?.[`${lane}KnockbackCells`] ?? 0);
        let statusApplied = false;
        for (const victim of victims) {
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
            });
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
            if (hitStatusId && victim.hp > 0 && victim.battleState !== ZCUnitBattleState.Dead) {
                const result = context.statusSystem.apply(String(victim.id), hitStatusId,
                    { at: state.elapsedSeconds });
                if (result.applied) statusApplied = true;
            }
            if (knockbackCells > 0 && victim.hp > 0) {
                context.applyKnockback(victim, unit, knockbackCells * HEX_GRID_LOGICAL_ROW_STEP);
            }
        }
        const shieldRatio = Math.max(0, parameters?.[`${lane}ShieldRatio`] ?? 0);
        const shieldSeconds = Math.max(0, parameters?.[`${lane}ShieldSeconds`] ?? 0);
        if (shieldRatio > 0) ZCStatusResolutionSystem.applySelfShield(state, unit, shieldRatio, shieldSeconds);
        if (guardStatusId && shieldSeconds > 0) {
            context.statusSystem.apply(String(unit.id), guardStatusId,
                { at: state.elapsedSeconds, durationSeconds: shieldSeconds });
            state.statusEffects = context.statusSystem.exportSnapshot();
        } else if (statusApplied) {
            state.statusEffects = context.statusSystem.exportSnapshot();
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`burst-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 引爆【${profile.name}】：倍率 ${damageRate}、`
                + `半径 ${radiusTable} 表值 px（世界 ${radius.toFixed(1)}）、命中 ${victims.length} 人、`
                + `单发 ${damage}、减伤=${guardStatusId ? '已挂' : '无'}、护盾=${(shieldRatio * 100).toFixed(0)}%`);
        }
        return true;
    }

    static castRoar(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const damageRate = Math.max(0, parameters.roarDamageRate ?? 0);
        const radiusTable = Math.max(0, parameters.roarRadius ?? 0);
        const attackPct = Math.min(0, parameters.roarAttackPct ?? 0);
        const seconds = Math.max(0, parameters.roarSeconds ?? 0);
        const shieldRatio = Math.max(0, parameters.roarShieldRatio ?? 0);
        const radius = radiusTable * context.rules.combatDistanceScale;
        if (!(damageRate > 0) || !(radius > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`roar-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 怒吼（${profile.name}）参数不全：`
                    + `damageRate=${damageRate} radius=${radiusTable || 'undefined'}`
                    + ` ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const origin = context.unitPosition(unit);
        const radiusSq = radius * radius;
        const victims: ZCUnitState[] = [];
        for (let i = 0; i < state.units.length; i++) {
            const candidate = state.units[i];
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            if (dx * dx + dy * dy <= radiusSq) {
                victims.push(candidate);
            }
        }
        if (!victims.length) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`roar-empty:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 怒吼（${profile.name}）半径 ${radiusTable} 表值 px`
                    + `（世界 ${radius.toFixed(1)}）内没有敌人 ⇒ 不消费 CD，下帧重试`);
            }
            return false;
        }
        let primary = victims[0];
        let bestDistSq = Number.POSITIVE_INFINITY;
        for (let i = 0; i < victims.length; i++) {
            const candidate = victims[i];
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                primary = candidate;
            }
        }
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);

        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(unit, primary.owner, primary.cardId, context, primary.id);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, primary.owner, primary.cardId,
            damageRate, primary.id) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: primary.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
            fromX: origin.x,
            fromY: origin.y,
            toX: origin.x,
            toY: origin.y,
            radius,
            damage,
            empowered: false,
            audioCue: ZCCombatAudioCue.Skill,
            startedAt: state.elapsedSeconds,
            durationSeconds: 0.3,
            effectScale: zcBurstEffectScale(radiusTable),
        });
        for (const victim of victims) {
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
            });
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
        }
        let statusApplied = false;
        if (attackPct !== 0 && seconds > 0) {
            const debuffId = roarDebuffStatusId(attackPct, seconds);
            if (!context.statusSystem.hasDef(debuffId)) {
                context.statusSystem.registerRuntime({
                    id: debuffId,
                    name: debuffId,
                    durationSeconds: seconds,
                    maxStacks: 1,
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    statMods: { attackPct },
                    behavior: { kind: ZCStatusBehaviorKind.None },
                });
            }
            for (const victim of victims) {
                if (victim.hp <= 0 || victim.battleState === ZCUnitBattleState.Dead) continue;
                const result = context.statusSystem.apply(String(victim.id), debuffId,
                    { at: state.elapsedSeconds, durationSeconds: seconds, sourceUnitId: String(unit.id) });
                if (result.applied) statusApplied = true;
            }
        }

        if (shieldRatio > 0) {
            for (const ally of state.units) {
                if (ally.owner !== unit.owner || ally.battleState === ZCUnitBattleState.Dead || ally.hp <= 0) continue;
                const pos = context.unitPosition(ally);
                if (Math.hypot(pos.x - origin.x, pos.y - origin.y) > radius) continue;
                ally.shield = Math.max(ally.shield ?? 0, unit.maxHp * shieldRatio);
                if (seconds > 0) {
                    const nextExpire = state.elapsedSeconds + seconds;
                    ally.shieldExpireAt = Math.max(ally.shieldExpireAt ?? 0, nextExpire);
                }
            }
        }
        if (statusApplied) state.statusEffects = context.statusSystem.exportSnapshot();
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`roar-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 怒吼【${profile.name}】：倍率 ${damageRate}、`
                + `半径 ${radiusTable} 表值 px、命中 ${victims.length} 人、单发 ${damage}、`
                + `减攻 ${attackPct}% / ${seconds}s、护盾=${(shieldRatio * 100).toFixed(0)}%`);
        }
        return true;
    }

    static castStorm(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const scale = Math.max(1e-6, context.rules.combatDistanceScale);
        const radiusTable = Math.max(0, parameters.stormRadius ?? 0);
        const seconds = Math.max(0, parameters.stormSeconds ?? 0);
        const interval = Math.max(0.05, parameters.stormInterval ?? 0.5);
        const damageRate = Math.max(0, parameters.stormDamageRate ?? 0);
        if (!(radiusTable > 0) || !(seconds > 0) || !(damageRate > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`storm-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 飓风参数不全：radius=${radiusTable || 'undefined'}`
                    + ` seconds=${seconds} rate=${damageRate} ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const origin = context.unitPosition(unit);
        const rivalOwner = rivalOf(context, unit.owner);

        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(unit, rivalOwner, null, context);
        const damage = Math.max(1, Math.round(
            ZCAttackResolutionSystem.unitDamage(context, unit, rivalOwner, null, damageRate) * criticalMultiplier));
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        const wanderSpeed = Math.max(0, parameters.stormWanderSpeed ?? 0) * scale;
        const turnSeconds = Math.max(0.05, parameters.stormTurnSeconds ?? 1);
        const pullSpeed = Math.max(0, parameters.stormPullSpeed ?? 0) * scale;
        const pullRadius = Math.max(0, parameters.stormPullRadius ?? 0) * scale;
        const travelSpeed = Math.max(0, definition.moveSpeed);
        const lock = context.currentTarget(unit);
        const lockedTarget = lock && lock.kind === ZCCombatTargetKind.Unit && lock.id > 0 ? lock : null;
        const chaseTarget = lockedTarget ?? this.stormDeliveryTarget(unit, origin, context, definition, scale);
        const arriveRange = radiusTable * scale * 0.25;
        const canTravel = chaseTarget ? travelSpeed > 0 : false;
        const travelSeconds = chaseTarget && travelSpeed > 0
            ? Math.max(0, Math.hypot(chaseTarget.x - origin.x, chaseTarget.y - origin.y) - arriveRange) / travelSpeed
            : 0;
        state.groundZones.push({
            x: origin.x,
            y: origin.y,
            radius: radiusTable * scale,
            owner: unit.owner,
            sourceUnitId: unit.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectPrefabPath: ZC_EFFECT_PATHS.windHurricane,
            holdVisual: true,
            growSeconds: travelSeconds > 0.05 ? travelSeconds : 0.2,
            growFrom: travelSeconds > 0.05 ? ZC_STORM_GROW_FROM : undefined,
            approachSpeed: canTravel ? travelSpeed : undefined,
            approachTargetId: chaseTarget && canTravel ? chaseTarget.id : undefined,
            sprintRange: arriveRange,
            arriveWander: canTravel ? true : undefined,
            remainingSeconds: seconds,
            wavesLeft: Math.max(1, Math.round(seconds / interval)),
            nextWaveAt: state.elapsedSeconds,
            waveInterval: interval,
            damage,
            floatTextKind,
            slowRatio: 0,
            wanderSpeed: wanderSpeed > 0 ? wanderSpeed : undefined,
            wanderTurnSeconds: wanderSpeed > 0 ? turnSeconds : undefined,
            pullSpeed: pullSpeed > 0 ? pullSpeed : undefined,
            pullRadius: pullRadius > 0 ? pullRadius : undefined,
        });
        if (zcSkillCastWatched(unit.unitId)) {
            const travelLog = chaseTarget && canTravel
                ? `投送 目标#${chaseTarget.id} @ ${travelSpeed} 世界 px/s（面板移速，约 `
                    + `${travelSeconds.toFixed(2)}s 抵达，入场 ${ZC_STORM_GROW_FROM * 100}% → 100%）`
                : '投送 无活目标 ⇒ 原地生成、不走赶路段';
            skillCastLogChanging(`storm-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 放出飓风【${profile.name}】：半径 ${radiusTable} 表值 px、`
                + `${seconds}s / 每 ${interval}s 一跳、单跳 ${damage}、`
                + `游走 ${(parameters.stormWanderSpeed ?? 0)} 表值 px/s（每 ${turnSeconds}s 换向）、`
                + `牵引 ${(parameters.stormPullSpeed ?? 0)} 表值 px/s @ ${(parameters.stormPullRadius ?? 0)} 表值 px、`
                + travelLog);
        }
        return true;
    }

    private static stormDeliveryTarget(
        unit: ZCUnitState,
        origin: { readonly x: number; readonly y: number },
        context: IZCAttackResolutionContext,
        definition: ZCUnitDefinition,
        scale: number,
    ): ZCCombatTarget | null {
        let bestId = 0;
        let bestX = 0;
        let bestY = 0;
        let bestRadius = 0;
        let bestCardId: string | null = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const other of context.unitById.values()) {
            if (other.id === unit.id || sameSide(context, other.owner, unit.owner)) continue;
            if (other.battleState === ZCUnitBattleState.Dead || other.hp <= 0) continue;
            const otherDefinition = context.effectiveDefinition(other);
            if (otherDefinition.flying && !definition.canAttackAir) continue;
            const position = context.unitPosition(other);
            const distance = Math.hypot(position.x - origin.x, position.y - origin.y);
            if (distance > ZCTargetingSystem.attackReach(definition, otherDefinition.bodyRadius, scale)) continue;
            if (distance >= bestDistance) continue;
            bestDistance = distance;
            bestId = other.id;
            bestX = position.x;
            bestY = position.y;
            bestRadius = otherDefinition.bodyRadius;
            bestCardId = other.cardId ?? null;
        }
        if (!(bestId > 0)) return null;
        return { kind: ZCCombatTargetKind.Unit, id: bestId, x: bestX, y: bestY, bodyRadius: bestRadius, cardId: bestCardId };
    }

    static castRayBeam(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, vulnStatusId?: string): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const scale = Math.max(1e-6, context.rules.combatDistanceScale);
        const halfLengthTable = Math.max(0, parameters.rayHalfLength ?? 0);
        const halfWidthTable = Math.max(0, parameters.rayHalfWidth ?? 0);
        const seconds = Math.max(0, parameters.raySeconds ?? 0);
        const interval = Math.max(0.05, parameters.rayInterval ?? 0.2);
        const damageRate = Math.max(0, parameters.rayDamageRate ?? 0);
        if (!(halfLengthTable > 0) || !(halfWidthTable > 0) || !(seconds > 0) || !(damageRate > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`ray-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 射线集束参数不全：halfLength=${halfLengthTable}`
                    + ` halfWidth=${halfWidthTable} seconds=${seconds} rate=${damageRate}`
                    + ' ⇒ 不出手、不消费次数');
            }
            return false;
        }
        const origin = context.unitPosition(unit);
        const target = context.currentTarget(unit);
        const aim = target && (target.x !== origin.x || target.y !== origin.y)
            ? Math.atan2(target.y - origin.y, target.x - origin.x)
            : unit.facingRadians;
        const halfLength = halfLengthTable * scale;
        const forward = Math.max(0, parameters.rayForward ?? 0) * scale;
        const centerForward = forward + halfLength;
        const targetOwner = target ? ZCAttackResolutionSystem.targetOwner(state, target, context) : (rivalOf(context, unit.owner));
        const targetCardId = target ? target.cardId : null;
        const targetUnitId = target && target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;

        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(unit, targetOwner, targetCardId, context, targetUnitId);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, targetCardId, damageRate, targetUnitId) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        const waves = Math.max(1, Math.round(seconds / interval + 1e-6));
        const vulnPct = Math.max(0, parameters.rayVulnPct ?? 0);
        const spotRadiusTable = Math.max(0, parameters.raySpotRadius ?? 0);
        const spotRate = Math.max(0, parameters.raySpotDamageRate ?? 0);
        state.groundZones.push({
            x: origin.x + Math.cos(aim) * centerForward,
            y: origin.y + Math.sin(aim) * centerForward,
            radius: halfLength,
            owner: unit.owner,
            sourceUnitId: unit.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectPrefabPath: ZC_EFFECT_PATHS.laserAttack,
            holdVisual: true,
            growSeconds: 0.1,
            remainingSeconds: seconds,
            wavesLeft: waves,
            nextWaveAt: state.elapsedSeconds,
            waveInterval: interval,
            damage,
            floatTextKind,
            slowRatio: 0,
            rectHalfLength: halfLength,
            rectHalfHeight: halfWidthTable * scale,
            angleDegrees: aim * 180 / Math.PI,
            followUnitId: unit.id,
            followForward: centerForward,
            hitStatusId: vulnPct > 0 ? vulnStatusId : undefined,
            hitStatusChance: vulnPct > 0 ? 1 : undefined,
            hitStatusSeconds: vulnPct > 0
                ? Math.max(interval, parameters.rayVulnSeconds ?? 0.3) : undefined,
            effectScale: zcRayBeamEffectScale(halfLengthTable),
        });
        if (spotRadiusTable > 0 && spotRate > 0) {
            const spotCriticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
            const spotRivalOwner = rivalOf(context, unit.owner);
            const spotCounterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(unit, spotRivalOwner, null, context);
            const spotExpireDamage = Math.max(1, Math.round(
                ZCAttackResolutionSystem.unitDamage(context, unit, spotRivalOwner, null, spotRate) * spotCriticalMultiplier));
            const spotFloatTextKind = damageFloatTextKind(spotCriticalMultiplier > 1, spotCounterMultiplier);
            state.groundZones.push({
                x: origin.x + Math.cos(aim) * (forward + halfLength * 2),
                y: origin.y + Math.sin(aim) * (forward + halfLength * 2),
                radius: spotRadiusTable * scale,
                owner: unit.owner,
                sourceUnitId: unit.id,
                skillId: profile.skillId,
                skillName: profile.name,
                effectPrefabPath: null,
                remainingSeconds: seconds,
                wavesLeft: 0,
                nextWaveAt: state.elapsedSeconds + seconds,
                waveInterval: Math.max(0.05, seconds),
                damage: 0,
                expireDamage: spotExpireDamage,
                floatTextKind: spotFloatTextKind,
                expirePrefabPath: ZC_EFFECT_PATHS.burstImpact,
                expireFxSeconds: 0.4,
                slowRatio: 0,
                followUnitId: unit.id,
                followForward: forward + halfLength * 2,
                angleDegrees: aim * 180 / Math.PI,
                effectScale: 1,
            });
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`ray-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 射出【${profile.name}】：${(halfLengthTable * 2)}×${(halfWidthTable * 2)}`
                + ` 表值 px 矩形、${seconds}s / 每 ${interval}s = ${waves} 跳、单跳 ${damage}、`
                + `破甲 ${vulnPct > 0 ? `+${vulnPct}%` : '无'}、`
                + `末端光斑 ${spotRadiusTable > 0 ? `${spotRadiusTable} 表值 px × ${(spotRate * 100).toFixed(0)}%` : '无'}`);
        }
        return true;
    }

    static castFireZone(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const scale = Math.max(1e-6, context.rules.combatDistanceScale);
        const count = Math.round(parameters.fireCount ?? 0);
        const radiusTable = Math.max(0, parameters.fireRadius ?? 0);
        const spreadTable = Math.max(0, parameters.fireSpreadRadius ?? 0);
        const seconds = Math.max(0, parameters.fireSeconds ?? 0);
        const interval = Math.max(0.05, parameters.fireInterval ?? 1);
        const damageRate = Math.max(0, parameters.fireDamageRate ?? 0);
        if (!(count > 0) || !(radiusTable > 0) || !(spreadTable > 0)
            || !(seconds > 0) || !(damageRate > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`fire-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 文明之火参数不全：count=${count} radius=${radiusTable}`
                    + ` spread=${spreadTable} seconds=${seconds} rate=${damageRate} ⇒ 不撒区域、不消费次数`);
            }
            return false;
        }
        const target = context.currentTarget(unit);
        if (!target) return false;
        const targetOwner = ZCAttackResolutionSystem.targetOwner(state, target, context);
        const targetCardId = target.cardId;
        const targetUnitId = target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;

        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);
        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(unit, targetOwner, targetCardId, context, targetUnitId);
        const damage = Math.round(
            ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, targetCardId, damageRate, targetUnitId) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
        const waves = Math.max(1, Math.round(seconds / interval + 1e-6));
        const spread = spreadTable * scale;
        for (let index = 0; index < count; index += 1) {
            const angle = context.random() * Math.PI * 2;
            const distance = Math.sqrt(context.random()) * spread;
            state.groundZones.push({
                x: target.x + Math.cos(angle) * distance,
                y: target.y + Math.sin(angle) * distance,
                radius: radiusTable * scale,
                owner: unit.owner,
                sourceUnitId: unit.id,
                skillId: profile.skillId,
                skillName: profile.name,
                effectPrefabPath: ZC_EFFECT_PATHS.hotZone,
                holdVisual: true,
                growSeconds: 0.2,
                remainingSeconds: seconds,
                wavesLeft: waves,
                nextWaveAt: state.elapsedSeconds,
                waveInterval: interval,
                damage,
                floatTextKind,
                slowRatio: 0,
                tint: [ZC_FIRE_ZONE_TINT[0], ZC_FIRE_ZONE_TINT[1], ZC_FIRE_ZONE_TINT[2]],
            });
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`fire-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 撒出【${profile.name}】：${count} 块区域、`
                + `单块半径 ${radiusTable} 表值 px、散布半径 ${spreadTable} 表值 px、`
                + `${seconds}s / 每 ${interval}s = ${waves} 跳、单跳单块 ${damage}`);
        }
        return true;
    }

    static castFanSweep(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext,
        runtime: ZCSkillRuntimeDefinition | undefined, slowStatusId?: string): boolean {
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const parameters = runtime?.parameters;
        if (!parameters) return false;
        const damageRate = Math.max(0, parameters.fanDamageRate ?? 0);
        const radiusTable = Math.max(0, parameters.fanRadius ?? 0);
        const radius = radiusTable * context.rules.combatDistanceScale;
        const fanDeg = Math.max(0, Math.min(360, parameters.fanAngle ?? 120));
        const halfAngle = (fanDeg * Math.PI) / 360;
        const maxTargets = Math.max(1, Math.round(parameters.fanMaxTargets ?? 1));
        if (!(damageRate > 0) || !(radius > 0) || !(halfAngle > 0)) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`fan-params:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 扇形甩击（${profile.name}）参数不全：`
                    + `damageRate=${damageRate} fanRadius=${parameters.fanRadius ?? 'undefined'}`
                    + ` fanAngle=${parameters.fanAngle ?? 'undefined'} ⇒ 不出手、不消费 CD`);
            }
            return false;
        }
        const origin = context.unitPosition(unit);
        const target = context.currentTarget(unit);
        const heading = target && Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y) > 1e-9
            ? Math.atan2(target.y - origin.y, target.x - origin.x)
            : unit.facingRadians;
        const inFan: { unit: ZCUnitState; distance: number }[] = [];
        for (const candidate of state.units) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = context.unitPosition(candidate);
            const dx = pos.x - origin.x;
            const dy = pos.y - origin.y;
            const distance = Math.hypot(dx, dy);
            if (distance > radius) continue;
            if (distance > 1e-6) {
                const delta = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - heading),
                    Math.cos(Math.atan2(dy, dx) - heading)));
                if (delta > halfAngle) continue;
            }
            inFan.push({ unit: candidate, distance });
        }
        if (!inFan.length) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`fan-empty:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 扇形甩击（${profile.name}）${fanDeg}° / 半径 ${radiusTable}`
                    + ` 表值 px（世界 ${radius.toFixed(1)}）内没有敌人 ⇒ 不消费 CD，下帧重试`);
            }
            return false;
        }
        inFan.sort((a, b) => a.distance - b.distance);
        const victims = inFan.slice(0, maxTargets);
        const primary = victims[0].unit;
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);

        const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
            unit, primary.owner, primary.cardId, context, primary.id);
        const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, primary.owner, primary.cardId,
            damageRate, primary.id) * criticalMultiplier);
        const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);

        const fanX = origin.x + Math.cos(heading) * radius;
        const fanY = origin.y + Math.sin(heading) * radius;
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Melee,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: primary.id,
            skillId: profile.skillId,
            skillName: profile.name,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_EFFECT_PATHS.jiajiguFan,
            fromX: origin.x,
            fromY: origin.y,
            toX: fanX,
            toY: fanY,
            radius,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: ZC_EFFECT_TUNING.fanSweepSeconds,
        });
        for (const { unit: victim } of victims) {
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
            });
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
            if (slowStatusId) context.applyHitStatus(victim, slowStatusId, unit.id);
        }
        if (zcSkillCastWatched(unit.unitId)) {
            skillCastLogChanging(`fan-cast:${unit.id}`, '施法',
                `${unit.unitId}#${unit.id} 甩出【${profile.name}】：倍率 ${damageRate}、`
                + `${fanDeg}° / 半径 ${radiusTable} 表值 px（世界 ${radius.toFixed(1)}）、`
                + `命中 ${victims.length}/${inFan.length} 人（上限 ${maxTargets}）、单发 ${damage}`);
        }
        return true;
    }

    static castChargeDash(state: ZCSnapshot, unit: ZCUnitState,
        context: IZCAttackResolutionContext, options: IZCChargeDashOptions): number {
        const { origin, destination } = options;
        const damageRate = Math.max(0, options.damageRate);
        const hitRadius = Math.max(0, options.hitRadius);
        if (!(damageRate > 0) || !(hitRadius > 0)) return 0;
        const profile = context.effectiveDefinition(unit).attackProfile;
        const spanX = destination.x - origin.x;
        const spanY = destination.y - origin.y;
        const spanSquared = spanX * spanX + spanY * spanY;
        const distanceToSegment = (x: number, y: number): number => {
            if (spanSquared <= 1e-12) return Math.hypot(x - origin.x, y - origin.y);
            const t = Math.max(0, Math.min(1,
                ((x - origin.x) * spanX + (y - origin.y) * spanY) / spanSquared));
            return Math.hypot(x - (origin.x + spanX * t), y - (origin.y + spanY * t));
        };
        const victims: { unit: ZCUnitState; distance: number }[] = [];
        for (const candidate of state.units) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            const pos = context.unitPosition(candidate);
            const distance = distanceToSegment(pos.x, pos.y);
            if (distance > hitRadius) continue;
            victims.push({ unit: candidate, distance });
        }
        victims.sort((a, b) => a.distance - b.distance);
        const shieldRatio = Math.max(0, options.shieldRatio ?? 0);
        const shieldSeconds = Math.max(0, options.shieldSeconds ?? 0);
        if (victims.length) {
            const primary = victims[0].unit;
            const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);

            const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
                unit, primary.owner, primary.cardId, context, primary.id);
            const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, primary.owner, primary.cardId,
                damageRate, primary.id) * criticalMultiplier);
            const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
            for (const { unit: victim } of victims) {
                const hitText = context.damageUnit(victim, damage, {
                    owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
                });
                ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
                context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
                if (options.statusId && victim.hp > 0) {
                    context.applyHitStatus(victim, options.statusId, unit.id);
                }
            }
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`dash-cast:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 冲锋（${profile.name}）：倍率 ${damageRate}、`
                    + `命中 ${victims.length} 人、单发 ${damage}、状态 ${options.statusId ?? '无'}、`
                    + `护盾 ${shieldRatio > 0 ? `${(shieldRatio * 100).toFixed(0)}%·${shieldSeconds}s` : '无'}、`
                    + `减伤 ${options.guardStatusId ?? '无'}`);
            }
        }
        if (shieldRatio > 0) ZCStatusResolutionSystem.applySelfShield(state, unit, shieldRatio, shieldSeconds);
        if (options.guardStatusId && (options.guardSeconds ?? 0) > 0) {
            context.statusSystem.apply(String(unit.id), options.guardStatusId,
                { at: state.elapsedSeconds, durationSeconds: options.guardSeconds });
            state.statusEffects = context.statusSystem.exportSnapshot();
        }
        if (shieldRatio > 0 || (options.guardStatusId && (options.guardSeconds ?? 0) > 0)) {
            state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId: unit.id,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: ZC_DASH_GUARD_PREFAB_PATH,
                fromX: destination.x,
                fromY: destination.y,
                toX: destination.x,
                toY: destination.y,
                radius: 0,
                damage: 0,
                empowered: false,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,
                durationSeconds: ZC_DASH_GUARD_SECONDS,
            });
        }
        return victims.length;
    }

    private static castTarget(unit: ZCUnitState, context: IZCAttackResolutionContext, selected?: ZCUnitState) {
        if (!selected) return context.currentTarget(unit);
        return {
            ...context.unitPosition(selected), kind: ZCCombatTargetKind.Unit, id: selected.id, cardId: selected.cardId,
            bodyRadius: context.effectiveDefinition(selected).bodyRadius,
        };
    }

    static strikeTargets(state: ZCSnapshot, unit: ZCUnitState, options: IZCStrikeOptions,
        context: IZCAttackResolutionContext): number {
        const count = Math.max(1, Math.round(options.count));
        const radius = Math.max(1, options.radius);
        const origin = options.origin ?? context.unitPosition(unit);
        const candidates: { unit: ZCUnitState; distance: number }[] = [];
        for (const candidate of options.targetUnit ? [options.targetUnit] : state.units) {
            if (sameSide(context, candidate.owner, unit.owner) || candidate.battleState === ZCUnitBattleState.Dead || candidate.hp <= 0) continue;
            if (options.attackableTargetsOnly && !ZCTargetingSystem.isSkillEnemy(unit, candidate, context)) continue;
            const pos = context.unitPosition(candidate);
            const dist = Math.hypot(pos.x - origin.x, pos.y - origin.y);
            if (dist > radius) continue;
            candidates.push({ unit: candidate, distance: dist });
        }

        if (!candidates.length && !options.forceVisual) return 0;
        if (options.nearest) candidates.sort((a, b) => a.distance - b.distance || a.unit.id - b.unit.id);
        else {
            for (let index = 0; index < Math.min(count, candidates.length); index += 1) {
                const pick = index + Math.floor(context.random() * (candidates.length - index));
                const swap = candidates[index];
                candidates[index] = candidates[Math.min(pick, candidates.length - 1)];
                candidates[Math.min(pick, candidates.length - 1)] = swap;
            }
        }
        const victims = candidates.slice(0, count);

        if (options.centerOut && victims.length > 0) {
            const spot = context.unitPosition(victims[0].unit);
            options.centerOut.x = spot.x;
            options.centerOut.y = spot.y;
        }
        const profile = context.effectiveDefinition(unit).attackProfile;
        const splashRadius = Math.max(0, options.splashRadius ?? 0);
        const splashRate = Math.max(0, options.splashDamageRate ?? 0);
        const splashFalloff = Math.max(0, Math.min(1, options.splashFalloff ?? 0));
        const criticalMultiplier = ZCAttackResolutionSystem.criticalMultiplier(unit, context);

        if (options.missilePrefabPath) {
            let fired = 0;
            const speed = options.missileSpeed ?? (profile.projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed);
            const volley = options.missileCount == null
                ? victims
                : candidates.slice(0, Math.max(1, Math.round(options.missileCount)));
            for (let index = 0; index < volley.length; index += 1) {
                const { unit: victim } = volley[index];
                const point = context.unitPosition(victim);
                const from = context.unitPosition(unit);
                const dx = point.x - from.x;
                const dy = point.y - from.y;
                const length = Math.hypot(dx, dy);
                const arc = options.arcOffset ?? 0;
                const sign = index % 2 === 0 ? 1 : -1;
                const arcOffset = arc > 0 ? arc * sign * (0.5 + 0.5 * (index % 2)) : 0;
                const heading = length > 0 ? Math.atan2(dy, dx) : unit.facingRadians;
                context.pushProjectile({
                    id: state.nextCombatEventId++,
                    type: ZCCombatEventType.Projectile,
                    owner: unit.owner,
                    sourceUnitId: unit.id,
                    targetUnitId: victim.id,
                    skillId: profile.skillId,
                    skillName: profile.name,
                    effectKey: null,
                    projectileKey: null,
                    effectPrefabPath: options.missilePrefabPath,
                    fromX: from.x,
                    fromY: from.y,
                    toX: point.x,
                    toY: point.y,
                    radius: 0,
                    damage: 0,
                    empowered: false,
                    audioCue: ZCCombatAudioCue.Mute,
                    startedAt: state.elapsedSeconds,
                    durationSeconds: ZCCombatSystem.attackTravelSeconds(
                        ZCCombatEventType.Projectile, length, speed, ZC_PROJECTILE_MISS_DISTANCE),
                    targetKind: ZCCombatTargetKind.Unit,
                    targetId: victim.id,
                    sourceCardId: unit.cardId,
                    baseDamage: ZCAttackResolutionSystem.unitDamage(context, unit, victim.owner, victim.cardId,
                        options.damageRate, victim.id),
                    x: from.x,
                    y: from.y,
                    previousX: from.x,
                    previousY: from.y,
                    velocityX: Math.cos(heading) * speed,
                    velocityY: Math.sin(heading) * speed,
                    collisionRadius: (profile.collisionRadius ?? 3) * context.rules.combatDistanceScale,
                    canHitAir: context.effectiveDefinition(unit).canAttackAir,
                    remainingPierces: 0,
                    hitUnitIds: [],
                    splashRadius: splashRadius > 0 ? splashRadius : undefined,
                    splashDamageRate: splashRate > 0 ? splashRate : undefined,
                    impactEffectPrefabPath: options.impactPrefabPath ?? null,
                    arcOffset,
                    onHitStatusId: options.statusId,
                });
                fired += 1;
            }
            missileLog('模型', `导弹分支已推进 ${fired} 个弹体`
                + `（候选 ${candidates.length} / 本次上限 ${volley.length}，`
                + `配表 count=${count}，恒定发数=${options.missileCount ?? '未登记'}，`
                + `弧线偏移基准 ${(options.arcOffset ?? 0).toFixed(1)}，速度 ${speed}）`);
            return fired;
        }

        let hits = 0;

        const rain = zcBulletRainStyleOf(unit.unitId, ZCBulletRainChannel.Strike);
        if (rain) {
            const origin = context.unitPosition(unit);
            const originX = origin.x;
            const originY = origin.y;
            let centerX = originX;
            let centerY = originY;

            let spreadWorld = options.radius;
            if (victims.length > 0) {
                let sumX = 0;
                let sumY = 0;
                for (const { unit: victim } of victims) {

                    const spot = context.unitPosition(victim);
                    sumX += spot.x;
                    sumY += spot.y;
                }
                centerX = sumX / victims.length;
                centerY = sumY / victims.length;
            } else {

                const forward = Number.isFinite(options.radius) ? Math.max(0, options.radius) * 0.5 : 0;
                centerX = originX + Math.cos(unit.facingRadians) * forward;
                centerY = originY + Math.sin(unit.facingRadians) * forward;
                spreadWorld = forward;
            }

            if (options.centerOut) {
                options.centerOut.x = centerX;
                options.centerOut.y = centerY;
            }
            const seed = state.nextCombatEventId;

            const shots = Math.max(1, Math.round(count));
            for (let index = 0; index < shots; index += 1) {
                const fields = zcBulletRainFieldsAt(rain, index, {
                    originX, originY, centerX, centerY, radiusWorld: spreadWorld,
                }, seed, shots);

                const fireAt = state.elapsedSeconds + index * ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS;
                state.combatEvents.push({
                    id: state.nextCombatEventId++,
                    type: ZCCombatEventType.Area,
                    owner: unit.owner,
                    sourceUnitId: unit.id,
                    targetUnitId: null,
                    skillId: profile.skillId,
                    skillName: profile.name,
                    effectKey: profile.effectKey ?? null,
                    projectileKey: null,
                    effectPrefabPath: profile.effectPrefabPath ?? null,

                    fromX: fields.flyToX,
                    fromY: fields.flyToY,
                    toX: fields.flyToX,
                    toY: fields.flyToY,
                    radius: Math.max(1, splashRadius),
                    damage: 0,
                    empowered: false,
                    audioCue: ZCCombatAudioCue.Mute,
                    startedAt: fireAt,

                    durationSeconds: fields.flyInSeconds,

                    visualLiftPx: ZC_BULLET_RAIN_ORIGIN_LIFT_PX,
                    ...fields,
                });

                const impact = zcBulletRainImpactAt(rain, fields, fireAt);
                state.combatEvents.push({
                    id: state.nextCombatEventId++,
                    type: ZCCombatEventType.Area,
                    owner: unit.owner,
                    sourceUnitId: unit.id,
                    targetUnitId: null,
                    skillId: profile.skillId,
                    skillName: profile.name,
                    effectKey: null,
                    projectileKey: null,
                    effectPrefabPath: impact.effectPrefabPath,
                    fromX: impact.x,
                    fromY: impact.y,
                    toX: impact.x,
                    toY: impact.y,
                    radius: 1,
                    damage: 0,
                    empowered: false,
                    audioCue: ZCCombatAudioCue.Mute,
                    startedAt: impact.startedAt,
                    durationSeconds: impact.durationSeconds,
                });
            }
        }

        const dropHeight = rain ? 0 : zcBulletDropHeightOf(unit.unitId);
        for (const { unit: victim } of victims) {
            const targetOwner = victim.owner;
            const damage = Math.round(ZCAttackResolutionSystem.unitDamage(context, unit, targetOwner, victim.cardId,
                options.damageRate, victim.id) * criticalMultiplier);
            const counterMultiplier = ZCAttackResolutionSystem.counterMultiplierFor(
                unit, targetOwner, victim.cardId, context, victim.id);
            const floatTextKind = damageFloatTextKind(criticalMultiplier > 1, counterMultiplier);
            const point = context.unitPosition(victim);
            if (!rain) state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: unit.owner,
                sourceUnitId: unit.id,
                targetUnitId: victim.id,
                skillId: profile.skillId,
                skillName: profile.name,
                effectKey: profile.effectKey ?? null,
                projectileKey: null,
                effectPrefabPath: profile.effectPrefabPath ?? null,
                fromX: point.x,
                fromY: point.y,
                toX: point.x,
                toY: point.y,
                radius: Math.max(1, splashRadius),
                damage,
                empowered: false,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,
                durationSeconds: 0.3,

                angleDegrees: dropHeight > 0 ? 180 : undefined,
                dropFromPx: dropHeight,
            });
            const hitText = context.damageUnit(victim, damage, {
                owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind, ranged: true,
            });
            if (!hitText) continue;
            hits += 1;
            ZCAttackResolutionSystem.applyLifesteal(unit, hitText, context);
            context.tryExecuteUnit(victim, undefined, unit.owner, unit.id, hitText);
            if (options.statusId) context.applyHitStatus(victim, options.statusId, unit.id);
            if (!(splashRadius > 0) || !(splashRate > 0)) continue;
            const bystanders: { unit: ZCUnitState; distance: number }[] = [];
            for (const bystander of state.units) {
                if (bystander === victim || sameSide(context, bystander.owner, unit.owner)) continue;
                if (bystander.battleState === ZCUnitBattleState.Dead || bystander.hp <= 0) continue;
                const pos = context.unitPosition(bystander);
                const dist = Math.hypot(pos.x - point.x, pos.y - point.y);
                if (dist > splashRadius) continue;
                bystanders.push({ unit: bystander, distance: dist });
            }
            bystanders.sort((a, b) => a.distance - b.distance);
            for (let index = 0; index < bystanders.length; index += 1) {
                const splashDamage = Math.max(1, Math.round(
                    damage * splashRate * Math.pow(1 - splashFalloff, index)));
                context.damageUnit(bystanders[index].unit, splashDamage, {
                    owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind, ranged: true,
                });
            }
        }
        return hits;
    }

    static resolveProjectileArrival(
        state: ZCSnapshot,
        projectile: ZCProjectileState,
        context: IZCAttackResolutionContext,
    ): void {
        const radius = Math.max(0, projectile.arriveRadius ?? 0);
        if (!(radius > 0)) return;
        const hexId = context.geometry.hexIdAt(projectile.x, projectile.y);
        if (hexId == null) return;
        const radiusHex = Math.ceil(radius / HEX_GRID_LOGICAL_ROW_STEP) + 1;
        const shooter = context.unitById.get(projectile.sourceUnitId);
        let hit = 0;
        for (const victim of context.unitsInRadius(hexId, radiusHex)) {
            if (sameSide(context, victim.owner, projectile.owner) || victim.battleState === ZCUnitBattleState.Dead || victim.hp <= 0) continue;
            const position = context.unitPosition(victim);
            if (distance(projectile.x, projectile.y, position.x, position.y) > radius) continue;
            const multiplier = ZCAttackResolutionSystem.projectileCounterMultiplier(
                projectile, victim.owner, victim.cardId, context, victim.id);
            const damage = Math.round(Math.max(0, projectile.arriveDamage ?? 0) * multiplier);
            if (!(damage > 0)) continue;
            const hitText = context.damageUnit(victim, damage, {
                owner: projectile.owner, kind: ZCDamageSourceKind.Unit, unitId: projectile.sourceUnitId,
                floatTextKind: damageFloatTextKind(projectile.criticalHit === true, multiplier),
                ranged: true,
            });
            hit += 1;
            if (shooter) ZCAttackResolutionSystem.applyLifesteal(shooter, hitText, context);
            context.tryExecuteUnit(victim, projectile.executeChance, projectile.owner,
                projectile.sourceUnitId, hitText);
            context.applyHitStatus(victim, projectile.onHitStatusId, projectile.sourceUnitId);
        }
        if (zcSkillCastWatched(shooter ? shooter.unitId : '')) {
            skillCastLogChanging(`barrage-boom:${projectile.id}`, '施法',
                `连射导弹在落点引爆：半径 ${radius.toFixed(1)}（世界 px）、命中 ${hit} 人`);
        }
    }

    static applyBannerBuff(state: ZCSnapshot, owner: ZCOwner, rawCount: number,
        rawRate: number, context: IZCAttackResolutionContext): void {
        ZCStatusResolutionSystem.applyBannerBuff(state, owner, rawCount, rawRate, context);
    }
}
