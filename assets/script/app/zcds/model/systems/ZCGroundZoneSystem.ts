import { sameSide, type IZCCombatSides } from '../ZCMapConfig';
import { ZCCombatEventType } from '../ZCCombatCatalog';
import { ZCCombatAudioCue, ZCDamageSourceKind, ZCUnitBattleState, type ZCFloatText, type ZCGroundZoneState, type ZCSnapshot, type ZCUnitState } from '../ZCGameTypes';
import { zcEffectDurationOf } from '../ZCEffectCatalog';
import {
    ZC_BULLET_RAIN_ORIGIN_LIFT_PX, ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS,
    zcBulletDropHeightOf, zcBulletFlyArcPx, zcBulletFlySecondsFor, zcBulletRainFieldsAt,
    zcBulletRainImpactAt, zcBulletRainStyleOf, ZCBulletRainChannel,
} from '../ZCProjectileDropCurve';
import type { ZCStatusApplyOptions, ZCStatusSystemSnapshot } from '../ZCStatusEffect';
import type { IZCModelServices } from './ZCModelServices';

type IZCZoneShape = Pick<ZCGroundZoneState,
    'x' | 'y' | 'radius' | 'rectHalfLength' | 'rectHalfHeight' | 'angleDegrees'>;

export function zcGroundZoneReaches(zone: IZCZoneShape, x: number, y: number): boolean {
    const halfHeight = zone.rectHalfHeight ?? 0;
    if (halfHeight > 0) {
        const halfLength = (zone.rectHalfLength ?? 0) > 0 ? (zone.rectHalfLength as number) : zone.radius;
        let dx = x - zone.x;
        let dy = y - zone.y;
        const radians = (zone.angleDegrees ?? 0) * Math.PI / 180;
        if (radians !== 0) {

            const cos = Math.cos(radians);
            const sin = Math.sin(radians);
            const localX = dx * cos + dy * sin;
            const localY = -dx * sin + dy * cos;
            dx = localX;
            dy = localY;
        }
        return Math.abs(dx) <= halfLength && Math.abs(dy) <= halfHeight;
    }
    return Math.hypot(zone.x - x, zone.y - y) <= zone.radius;
}

export function zcGroundZoneBroadRadius(zone: IZCZoneShape): number {
    const halfHeight = zone.rectHalfHeight ?? 0;
    if (!(halfHeight > 0)) return zone.radius;
    const halfLength = (zone.rectHalfLength ?? 0) > 0 ? (zone.rectHalfLength as number) : zone.radius;
    return Math.hypot(halfLength, halfHeight);
}

export interface IZCGroundZoneContext extends IZCCombatSides, Pick<IZCModelServices, 'unitPosition' | 'damageUnit'> {
    readonly hexStep: number;
    hexIdAt(x: number, y: number): number | null;
    unitsInRadius(hexId: number, radiusHex: number): ZCUnitState[];
    ensureSlowStatus(id: string, speedPct: number, durationSeconds: number): void;
    applyStatus(unit: ZCUnitState, id: string, options: ZCStatusApplyOptions): void;
    exportStatusEffects(): ZCStatusSystemSnapshot | undefined;

    random?(): number;

    lifestealFromHit?(sourceUnitId: number, hitText: ZCFloatText | null): void;

    unitById?(id: number): ZCUnitState | undefined;

    displaceUnit?(unit: ZCUnitState, dx: number, dy: number): void;

    combatDistanceScale?: number;
}

const ZONE_APPROACH_ANIMATION = 'move';

const ZONE_SPRINT_ANIMATION = 'move';

const ZONE_RETARGET_RANGE = 600;

const ZONE_FACING_HYSTERESIS_COS = 0.15;

const ZC_ZONE_WANDER_SWING_RADIANS = Math.PI / 3;

type IZCGroundZoneStepState = Pick<ZCSnapshot,
    'elapsedSeconds' | 'groundZones' | 'combatEvents' | 'nextCombatEventId' | 'statusEffects'>;

export class ZCGroundZoneSystem {
    static tick(state: IZCGroundZoneStepState, dt: number, context: IZCGroundZoneContext): void {
        const zones = state.groundZones;
        if (!zones.length) return;
        const now = state.elapsedSeconds;

        let write = 0;
        for (let read = 0; read < zones.length; read++) {
            const zone = zones[read];

            const chased = this.advanceChase(zone, dt, now, context);
            if (!chased) {

                this.advanceWander(zone, now, context, dt);

                const vx = zone.moveVelocityX ?? 0;
                const vy = zone.moveVelocityY ?? 0;
                if (vx !== 0 || vy !== 0) {
                    zone.x += vx * dt;
                    zone.y += vy * dt;
                }
            }

            this.settleFlight(state, zone, dt);

            const approaching = this.isApproaching(zone);
            if (!approaching) zone.remainingSeconds -= dt;

            this.followCaster(zone, context);

            this.pullEnemies(zone, dt, context);

            this.updateFacing(zone);

            this.syncHoldVisual(state, zone);

            if (this.resolveContact(state, zone, context)) zone.remainingSeconds = 0;
            const maxHits = zone.maxHits ?? 0;
            while (!approaching && zone.wavesLeft > 0 && now >= zone.nextWaveAt) {
                this.resolveWave(state, zone, context);
                zone.wavesLeft -= 1;
                zone.nextWaveAt += zone.waveInterval;

                if (maxHits > 0 && zone.hitUnitIds && zone.hitUnitIds.length >= maxHits) {
                    zone.remainingSeconds = 0;
                    break;
                }
            }
            if (zone.remainingSeconds > 0.0001) {
                zones[write++] = zone;
            } else {

                this.dropHoldVisual(state, zone);
                const detonate = zone.expireRequiresContact !== true || zone.contactTriggered === true;
                if (detonate) this.pushExpireVisual(state, zone);
                if (detonate && (zone.expireDamage ?? 0) > 0) this.resolveExpiry(state, zone, context);
            }
        }
        zones.length = write;
    }

    private static settleFlight(state: IZCGroundZoneStepState, zone: ZCGroundZoneState, dt: number): void {
        const left = zone.flightSeconds;
        if (left === undefined || !(left > 0)) return;
        const next = left - dt;

        const arc = Math.max(0, zone.flightArcPx ?? 0);
        const total = Math.max(1e-6, zone.flightTotalSeconds ?? 0);
        if (arc > 0) {
            const progress = Math.min(1, Math.max(0, 1 - Math.max(0, next) / total));
            zone.visualLiftPx = Math.round(arc * 4 * progress * (1 - progress));
        }
        if (next > 0.0001) {
            zone.flightSeconds = next;
            return;
        }
        zone.flightSeconds = 0;
        zone.moveVelocityX = 0;
        zone.moveVelocityY = 0;

        if (arc > 0) zone.visualLiftPx = undefined;

        zone.angleDegrees = undefined;

        if (zone.flightVisualPath === undefined && zone.visualEventId === undefined) return;
        const live = zone.visualEventId === undefined
            ? undefined : state.combatEvents.find((event) => event.id === zone.visualEventId);
        if (live) {
            live.durationSeconds = Math.max(0, state.elapsedSeconds - live.startedAt);
        }
        zone.visualEventId = undefined;
        zone.flightVisualPath = undefined;
    }

    private static advanceChase(
        zone: ZCGroundZoneState,
        dt: number,
        now: number,
        context: IZCGroundZoneContext,
    ): boolean {
        const slowSpeed = Math.max(0, zone.approachSpeed ?? 0);
        if (!(slowSpeed > 0)) return false;

        zone.approachSeconds = (zone.approachSeconds ?? 0) + dt;

        if (zone.arriveWander === true && zone.approachSeconds >= zone.remainingSeconds) {
            this.releaseToWander(zone, now);
            return false;
        }

        let target: ZCUnitState | undefined;
        if (zone.approachTargetId !== undefined && context.unitById) {
            target = context.unitById(zone.approachTargetId);
        }
        if (!this.isChaseable(target)) {
            target = this.nearestChaseTarget(zone, context);
            zone.approachTargetId = target ? target.id : undefined;
        }

        if (target) {
            const known = context.unitPosition(target);
            zone.chaseGoalX = known.x;
            zone.chaseGoalY = known.y;
        }

        let fast = zone.sprinting === true;
        zone.visualAnimation = fast ? ZONE_SPRINT_ANIMATION : ZONE_APPROACH_ANIMATION;

        if (!target) {

            const goalX = zone.chaseGoalX;
            const goalY = zone.chaseGoalY;

            const chaseSpeed = Math.max(0, zone.sprintSpeed ?? 0) || slowSpeed;
            const goalDx = goalX === undefined ? 0 : goalX - zone.x;
            const goalDy = goalY === undefined ? 0 : goalY - zone.y;
            const goalDistance = Math.hypot(goalDx, goalDy);
            if (goalX !== undefined && goalY !== undefined
                && goalDistance > Math.max(0, zone.sprintRange ?? 0)) {

                if (zone.arriveWander !== true && !fast) {
                    fast = true;
                    this.enterSprint(zone, now);
                    zone.visualAnimation = ZONE_SPRINT_ANIMATION;
                }
                const nx = goalDx / goalDistance;
                const ny = goalDy / goalDistance;
                const step = Math.min(chaseSpeed * dt, goalDistance);
                zone.moveVelocityX = nx * chaseSpeed;
                zone.moveVelocityY = ny * chaseSpeed;
                zone.x += nx * step;
                zone.y += ny * step;
                return true;
            }

            if (zone.arriveWander === true) {
                this.releaseToWander(zone, now);
                return false;
            }

            const vx = zone.moveVelocityX ?? 0;
            const vy = zone.moveVelocityY ?? 0;
            const length = Math.hypot(vx, vy);
            const dirX = length > 1e-9 ? vx / length : 1;
            const dirY = length > 1e-9 ? vy / length : 0;
            if (!fast) {
                fast = true;
                this.enterSprint(zone, now);
                zone.visualAnimation = ZONE_SPRINT_ANIMATION;
            }
            const speed = chaseSpeed;
            zone.moveVelocityX = dirX * speed;
            zone.moveVelocityY = dirY * speed;
            zone.x += dirX * speed * dt;
            zone.y += dirY * speed * dt;
            return true;
        }

        const goal = context.unitPosition(target);
        const dx = goal.x - zone.x;
        const dy = goal.y - zone.y;
        const distance = Math.hypot(dx, dy);
        if (!fast && distance <= Math.max(0, zone.sprintRange ?? 0)) {
            if (zone.arriveWander === true) {
                this.releaseToWander(zone, now);
                return false;
            }
            fast = true;
            this.enterSprint(zone, now);
            zone.visualAnimation = ZONE_SPRINT_ANIMATION;
        }

        const speed = fast ? (Math.max(0, zone.sprintSpeed ?? 0) || slowSpeed) : slowSpeed;
        const nx = distance > 1e-9 ? dx / distance : 1;
        const ny = distance > 1e-9 ? dy / distance : 0;
        zone.moveVelocityX = nx * speed;
        zone.moveVelocityY = ny * speed;
        const step = Math.min(speed * dt, distance);
        if (distance > 1e-9) {
            zone.x += nx * step;
            zone.y += ny * step;
        }
        return true;
    }

    private static isChaseable(unit: ZCUnitState | undefined | null): unit is ZCUnitState {
        return !!unit && unit.hp > 0 && unit.battleState !== ZCUnitBattleState.Dead;
    }

    private static nearestChaseTarget(
        zone: ZCGroundZoneState,
        context: IZCGroundZoneContext,
    ): ZCUnitState | undefined {
        if (!(context.hexStep > 0)) return undefined;
        const hexId = context.hexIdAt(zone.x, zone.y);
        if (hexId === null) return undefined;
        const range = Math.max(0, zone.sprintRange ?? 0) || ZONE_RETARGET_RANGE;
        const radiusHex = Math.ceil(Math.max(range, ZONE_RETARGET_RANGE) / context.hexStep) + 1;
        let best: ZCUnitState | undefined;
        let bestDistance = Infinity;
        for (const candidate of context.unitsInRadius(hexId, radiusHex)) {
            if (sameSide(context, candidate.owner, zone.owner) || !this.isChaseable(candidate)) continue;
            const pos = context.unitPosition(candidate);
            const distance = Math.hypot(pos.x - zone.x, pos.y - zone.y);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = candidate;
            }
        }
        return best;
    }

    private static isApproaching(zone: ZCGroundZoneState): boolean {
        return Math.max(0, zone.approachSpeed ?? 0) > 0 && zone.sprinting !== true;
    }

    private static updateFacing(zone: ZCGroundZoneState): void {
        const vx = zone.moveVelocityX ?? 0;
        const vy = zone.moveVelocityY ?? 0;
        const speed = Math.hypot(vx, vy);
        if (!(speed > 1e-6)) return;
        const cos = vx / speed;
        if (cos < -ZONE_FACING_HYSTERESIS_COS) zone.facingLeft = true;
        else if (cos > ZONE_FACING_HYSTERESIS_COS) zone.facingLeft = false;
    }

    private static enterSprint(zone: ZCGroundZoneState, now: number): void {
        zone.sprinting = true;
        zone.nextWaveAt = now;
    }

    private static releaseToWander(zone: ZCGroundZoneState, now: number): void {
        const travelled = Math.max(0, zone.approachSeconds ?? 0);
        if (travelled > 0) {
            zone.remainingSeconds = Math.max(0, zone.remainingSeconds - travelled);
            const interval = Math.max(0.05, zone.waveInterval);
            zone.wavesLeft = Math.max(0, Math.round(zone.remainingSeconds / interval));
        }
        this.enterSprint(zone, now);
        zone.approachSpeed = undefined;
        zone.approachTargetId = undefined;
        zone.sprintSpeed = undefined;

        zone.chaseGoalX = undefined;
        zone.chaseGoalY = undefined;
        zone.visualAnimation = undefined;
        zone.moveVelocityX = 0;
        zone.moveVelocityY = 0;
    }

    private static followCaster(zone: ZCGroundZoneState, context: IZCGroundZoneContext): void {
        const unitId = zone.followUnitId;
        if (unitId === undefined || !context.unitById) return;
        const caster = context.unitById(unitId);
        if (!caster || caster.battleState === ZCUnitBattleState.Dead || caster.hp <= 0) return;
        const pos = context.unitPosition(caster);
        const forward = Math.max(0, zone.followForward ?? 0);
        if (!(forward > 0)) {
            zone.x = pos.x;
            zone.y = pos.y;
            return;
        }
        const radians = caster.facingRadians;
        zone.x = pos.x + Math.cos(radians) * forward;
        zone.y = pos.y + Math.sin(radians) * forward;
        zone.angleDegrees = radians * 180 / Math.PI;
    }

    private static advanceWander(zone: ZCGroundZoneState, now: number,
        context: IZCGroundZoneContext, dt: number): void {
        const speed = Math.max(0, zone.wanderSpeed ?? 0);
        if (!(speed > 0)) return;
        const turnSeconds = Math.max(0.05, zone.wanderTurnSeconds ?? 1);

        if (zone.wanderAngleRadians === undefined) {
            const rnd = context.random ? context.random() : 0;
            zone.wanderAngleRadians = rnd * Math.PI * 2;
            zone.wanderTurnRate = ZC_ZONE_WANDER_SWING_RADIANS / turnSeconds;
            zone.wanderNextTurnAt = now + turnSeconds;
            zone.moveVelocityX = Math.cos(zone.wanderAngleRadians) * speed;
            zone.moveVelocityY = Math.sin(zone.wanderAngleRadians) * speed;
            return;
        }

        let rate = zone.wanderTurnRate;
        if (rate === undefined) {
            rate = ZC_ZONE_WANDER_SWING_RADIANS / turnSeconds;
        } else if (zone.wanderNextTurnAt === undefined || now >= zone.wanderNextTurnAt) {
            rate = -rate;
            zone.wanderNextTurnAt = now + turnSeconds;
        }
        zone.wanderTurnRate = rate;
        zone.wanderAngleRadians = (zone.wanderAngleRadians as number) + rate * dt;
        const angle = zone.wanderAngleRadians;
        zone.moveVelocityX = Math.cos(angle) * speed;
        zone.moveVelocityY = Math.sin(angle) * speed;
    }

    private static pullEnemies(zone: ZCGroundZoneState, dt: number,
        context: IZCGroundZoneContext): void {
        const speed = Math.max(0, zone.pullSpeed ?? 0);
        const range = Math.max(0, zone.pullRadius ?? 0);
        if (!(speed > 0) || !(range > 0) || !context.displaceUnit) return;
        const hexId = context.hexIdAt(zone.x, zone.y);
        if (hexId === null) return;
        const radiusHex = Math.ceil(range / context.hexStep) + 1;
        const minimum = 20 * Math.max(0, context.combatDistanceScale ?? 1);
        for (const target of context.unitsInRadius(hexId, radiusHex)) {
            if (sameSide(context, target.owner, zone.owner) || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
            const pos = context.unitPosition(target);
            const dx = zone.x - pos.x;
            const dy = zone.y - pos.y;
            const current = Math.hypot(dx, dy);
            if (current <= 1e-9 || current < minimum || current > range) continue;
            const step = Math.min(speed * dt, current - minimum);
            context.displaceUnit(target, dx / current * step, dy / current * step);
        }
    }

    private static syncHoldVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {

        const flying = (zone.flightSeconds ?? 0) > 0.0001;
        const holdPath = (flying ? (zone.flightVisualPath ?? zone.effectPrefabPath) : zone.effectPrefabPath);
        if (!zone.holdVisual || !holdPath) return;
        if (!(zone.remainingSeconds > 0.0001)) return;
        if (zone.visualEventId !== undefined) {
            const live = state.combatEvents.find((event) => event.id === zone.visualEventId);
            if (live) {
                live.fromX = zone.x; live.toX = zone.x;
                live.fromY = zone.y; live.toY = zone.y;

                live.angleDegrees = zone.angleDegrees;

                live.flipX = zone.facingLeft;
                live.visualLiftPx = zone.visualLiftPx;

                live.durationSeconds = Math.max(
                    live.durationSeconds,
                    state.elapsedSeconds - live.startedAt + Math.max(0, zone.remainingSeconds),
                );

                if (zone.visualAnimation) live.spineAnimation = zone.visualAnimation;

                live.overlayFx = zone.sprinting === true ? true : undefined;
                return;
            }
            zone.visualEventId = undefined;
        }
        const id = state.nextCombatEventId++;

        const delay = Math.max(0, zone.visualDelaySeconds ?? 0);
        state.combatEvents.push({
            id,
            type: ZCCombatEventType.Area,
            owner: zone.owner,
            sourceUnitId: zone.sourceUnitId,
            targetUnitId: null,
            skillId: zone.skillId,
            skillName: zone.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: holdPath,
            fromX: zone.x,
            fromY: zone.y,
            toX: zone.x,
            toY: zone.y,
            radius: zone.radius,

            damage: 0,
            empowered: true,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds + delay,
            durationSeconds: delay + zone.remainingSeconds,

            growSeconds: zone.growSeconds,

            growFrom: zone.growFrom,

            spineAnimation: zone.visualAnimation,

            overlayFx: zone.sprinting === true ? true : undefined,

            angleDegrees: zone.angleDegrees,

            flipX: zone.facingLeft,
            visualLiftPx: zone.visualLiftPx,

            effectScale: zone.effectScale,

            tint: zone.tint,
        });
        zone.visualEventId = id;
    }

    private static dropHoldVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {
        const id = zone.visualEventId;
        if (id === undefined) return;
        const index = state.combatEvents.findIndex((event) => event.id === id);
        if (index >= 0) state.combatEvents.splice(index, 1);
        zone.visualEventId = undefined;
    }

    private static pushExpireVisual(state: IZCGroundZoneStepState, zone: ZCGroundZoneState): void {
        const path = zone.expirePrefabPath;
        if (!path) return;
        const detonation = (zone.contactRadius ?? 0) > 0 && (zone.expireDamage ?? 0) > 0
            && (zone.expireRequiresContact !== true || zone.contactTriggered === true);
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: zone.owner,
            sourceUnitId: zone.sourceUnitId,
            targetUnitId: null,
            skillId: zone.skillId,
            skillName: zone.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: path,
            fromX: zone.x,
            fromY: zone.y,
            toX: zone.x,
            toY: zone.y,
            radius: zone.radius,

            damage: 0,
            empowered: true,
            audioCue: detonation ? ZCCombatAudioCue.Explosion : ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,
            durationSeconds: Math.max(0.05, zone.expireFxSeconds ?? 0.5),
            angleDegrees: zone.angleDegrees,
            visualLiftPx: zone.visualLiftPx,

            effectScale: zone.expireEffectScale ?? zone.effectScale,
            tint: zone.tint,
        });
    }

    private static resolveContact(state: IZCGroundZoneStepState, zone: ZCGroundZoneState,
        context: IZCGroundZoneContext): boolean {
        const contact = Math.max(0, zone.contactRadius ?? 0);
        if (!(contact > 0)) return false;
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return false;
        const radiusHex = Math.ceil(contact / context.hexStep) + 1;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (sameSide(context, target.owner, zone.owner) || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
            const pos = context.unitPosition(target);
            if (Math.hypot(pos.x - zone.x, pos.y - zone.y) > contact) continue;
            const contactDamage = Math.max(0, zone.contactDamage ?? 0);
            if (contactDamage > 0) {
                const hitText = context.damageUnit(target, contactDamage, {
                    owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                    floatTextKind: zone.floatTextKind,
                });
                if (context.lifestealFromHit) {
                    context.lifestealFromHit(zone.sourceUnitId, hitText);
                }
            }
            zone.contactTriggered = true;
            return true;
        }
        return false;
    }

    private static waveDamage(zone: ZCGroundZoneState, falloff: number, hitIndex: number): number {
        if (!(falloff > 0) || hitIndex <= 0) return zone.damage;
        return Math.max(1, Math.round(zone.damage * Math.pow(1 - falloff, hitIndex)));
    }

    private static resolveWave(state: IZCGroundZoneStepState, zone: ZCGroundZoneState, context: IZCGroundZoneContext): void {
        let statusChanged = false;
        if (!zone.holdVisual && !zone.muteWaveVisual) {

            const source = context.unitById?.(zone.sourceUnitId);
            const sourceUnitId = source ? source.unitId : undefined;

            let flyFromX: number | undefined;
            let flyFromY: number | undefined;
            let flySeconds = 0;
            if (source) {
                const origin = context.unitPosition(source);
                const originX = origin.x;
                const originY = origin.y;
                flySeconds = zcBulletFlySecondsFor(sourceUnitId, Math.hypot(zone.x - originX, zone.y - originY));
                if (flySeconds > 0) {
                    flyFromX = originX;
                    flyFromY = originY;
                }
            }

            const rain = zcBulletRainStyleOf(sourceUnitId, ZCBulletRainChannel.Zone);
            if (rain && source) {
                const origin = context.unitPosition(source);
                const originX = origin.x;
                const originY = origin.y;

                const seed = state.nextCombatEventId;
                for (let index = 0; index < rain.count; index += 1) {
                    const fields = zcBulletRainFieldsAt(rain, index, {
                        originX, originY, centerX: zone.x, centerY: zone.y, radiusWorld: zone.radius,
                    }, seed);

                    const fireAt = state.elapsedSeconds + index * ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS;
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: zone.owner,
                        sourceUnitId: zone.sourceUnitId,
                        targetUnitId: null,
                        skillId: zone.skillId,
                        skillName: zone.skillName,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: zone.effectPrefabPath ?? null,
                        fromX: zone.x,
                        fromY: zone.y,
                        toX: zone.x,
                        toY: zone.y,
                        radius: zone.radius,
                        damage: zone.damage,
                        empowered: true,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: fireAt,

                        durationSeconds: fields.flyInSeconds,
                        angleDegrees: zone.angleDegrees,

                        visualLiftPx: (zone.visualLiftPx ?? 0) + ZC_BULLET_RAIN_ORIGIN_LIFT_PX,
                        effectScale: zone.effectScale,
                        tint: zone.tint,
                        ...fields,
                    });

                    const impact = zcBulletRainImpactAt(rain, fields, fireAt);
                    state.combatEvents.push({
                        id: state.nextCombatEventId++,
                        type: ZCCombatEventType.Area,
                        owner: zone.owner,
                        sourceUnitId: zone.sourceUnitId,
                        targetUnitId: null,
                        skillId: zone.skillId,
                        skillName: zone.skillName,
                        effectKey: null,
                        projectileKey: null,
                        effectPrefabPath: impact.effectPrefabPath,
                        fromX: impact.x,
                        fromY: impact.y,
                        toX: impact.x,
                        toY: impact.y,
                        radius: 1,
                        damage: 0,
                        empowered: true,
                        audioCue: ZCCombatAudioCue.Mute,
                        startedAt: impact.startedAt,
                        durationSeconds: impact.durationSeconds,

                        visualLiftPx: zone.visualLiftPx,
                    });
                }

            } else state.combatEvents.push({
                id: state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: zone.owner,
                sourceUnitId: zone.sourceUnitId,
                targetUnitId: null,
                skillId: zone.skillId,
                skillName: zone.skillName,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: zone.effectPrefabPath ?? null,
                fromX: zone.x,
                fromY: zone.y,
                toX: zone.x,
                toY: zone.y,
                radius: zone.radius,
                damage: zone.damage,
                empowered: true,
                audioCue: ZCCombatAudioCue.Mute,
                startedAt: state.elapsedSeconds,

                durationSeconds: Math.max(zone.waveInterval, zcEffectDurationOf(zone.effectPrefabPath), flySeconds),
                angleDegrees: zone.angleDegrees,
                visualLiftPx: zone.visualLiftPx,

                dropFromPx: zcBulletDropHeightOf(sourceUnitId),
                flyFromX,
                flyFromY,
                flyInSeconds: flySeconds > 0 ? flySeconds : undefined,
                flyArcPx: flySeconds > 0 ? zcBulletFlyArcPx(sourceUnitId) : undefined,
                effectScale: zone.effectScale,
                tint: zone.tint,
            });
        }
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return;
        const maxHits = Math.max(0, zone.maxHits ?? 0);
        const hitUnitIds = zone.hitUnitIds;
        if (maxHits > 0 && hitUnitIds && hitUnitIds.length >= maxHits) return;
        const radiusHex = Math.ceil(zcGroundZoneBroadRadius(zone) / context.hexStep) + 1;
        const falloff = Math.max(0, Math.min(1, zone.damageFalloff ?? 0));
        const waveCap = Math.max(0, Math.round(zone.waveMaxTargets ?? 0));
        const hitOnce = zone.hitOncePerUnit === true;
        const onceIds = hitOnce ? (zone.hitUnitIds ?? (zone.hitUnitIds = [])) : null;
        let hitIndex = 0;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (sameSide(context, target.owner, zone.owner) || target.battleState === ZCUnitBattleState.Dead) continue;
            const pos = context.unitPosition(target);
            if (!zcGroundZoneReaches(zone, pos.x, pos.y)) continue;
            if (waveCap > 0 && hitIndex >= waveCap) break;
            if (onceIds) {
                if (onceIds.includes(target.id)) continue;
                onceIds.push(target.id);
            }
            if (maxHits > 0 && hitUnitIds) {
                if (hitUnitIds.includes(target.id)) continue;
                if (hitUnitIds.length >= maxHits) break;
                hitUnitIds.push(target.id);
            }
            const hitText = context.damageUnit(target, this.waveDamage(zone, falloff, hitIndex), {
                owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                floatTextKind: zone.floatTextKind,
            });
            hitIndex += 1;
            if (context.lifestealFromHit) {
                context.lifestealFromHit(zone.sourceUnitId, hitText);
            }
            if (zone.slowRatio > 0) {
                const id = `__slow:${zone.slowRatio}__`;
                context.ensureSlowStatus(id, -zone.slowRatio * 100, 1);
                context.applyStatus(target, id, { at: state.elapsedSeconds, durationSeconds: 1 });
            }
            const statusChance = Math.max(0, Math.min(1, zone.hitStatusChance ?? 0));
            if (zone.hitStatusId && statusChance > 0) {
                const roll = context.random ? context.random() : 1;
                if (roll < statusChance) {
                    context.applyStatus(target, zone.hitStatusId, {
                        at: state.elapsedSeconds,
                        durationSeconds: zone.hitStatusSeconds,
                    });
                    statusChanged = true;
                }
            }
        }
        if (zone.slowRatio > 0 || statusChanged) state.statusEffects = context.exportStatusEffects();
    }

    private static resolveExpiry(state: IZCGroundZoneStepState, zone: ZCGroundZoneState,
        context: IZCGroundZoneContext): void {
        const targetHexId = context.hexIdAt(zone.x, zone.y);
        if (targetHexId === null) return;
        const radiusHex = Math.ceil(zcGroundZoneBroadRadius(zone) / context.hexStep) + 1;
        for (const target of context.unitsInRadius(targetHexId, radiusHex)) {
            if (sameSide(context, target.owner, zone.owner) || target.battleState === ZCUnitBattleState.Dead) continue;
            const pos = context.unitPosition(target);
            if (!zcGroundZoneReaches(zone, pos.x, pos.y)) continue;
            const hitText = context.damageUnit(target, zone.expireDamage ?? 0, {
                owner: zone.owner, kind: ZCDamageSourceKind.Unit, unitId: zone.sourceUnitId,
                floatTextKind: zone.floatTextKind,
            });
            if (context.lifestealFromHit) {
                context.lifestealFromHit(zone.sourceUnitId, hitText);
            }
            if (target.hp <= 0 || !zone.expireStatusId || !zone.expireStatusDuration || !(zone.expireStatusDuration > 0)) continue;
            context.applyStatus(target, zone.expireStatusId, {
                at: state.elapsedSeconds,
                sourceUnitId: String(zone.sourceUnitId),
                durationSeconds: zone.expireStatusDuration,
            });
        }
        state.statusEffects = context.exportStatusEffects();
    }
}
