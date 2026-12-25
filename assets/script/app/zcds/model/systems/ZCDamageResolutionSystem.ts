import { ZCStatusRefreshPolicy } from '../../../generated/refGen/ZCConfigEnums';
import { ZCStatusBehaviorKind } from '../ZCStatusEffect';
import { ZCBuildingType, ZCTileState, ZCUnitBattleState, ZCDamageSourceKind, type ZCDamageSource, type ZCHexState, type ZCSnapshot, type ZCUnitState } from '../ZCGameTypes';
import { ZCDC_LOG_DAMAGE_FLOAT } from '../../ZCDCLogSwitch';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { zcHexTopEdgeToward } from '../ZCHexTopGeometry';
import type { IZCWallSkills } from '../ZCMatchConfig';
import type { IZCStructureDamageSource } from './ZCAttackResolutionSystem';
import type { ZCOwner } from '../ZCMapConfig';
import type { ZCDeckBonuses } from '../ZCCombatCatalog';
import type { ZCUnitStatPatch } from '../ZCModifierRuntime';
import { ZCCombatSystem } from './ZCCombatSystem';
import type { IZCModelServices } from './ZCModelServices';
import type { ZCUnitRegistry } from './ZCUnitRegistry';

export const HATRED_SECONDS = 5;
const DEATH_SECONDS = 0.45;

export interface IZCDamageResolutionContext extends Pick<IZCModelServices, 'statusSystem'> {
    readonly units: ZCUnitRegistry;
    readonly damageDealt: Record<ZCOwner, number>;
    readonly damageTaken: Record<ZCOwner, number>;
    readonly rules?: Readonly<ZCRuntimeRules>;

    readonly random?: () => number;

    /** 单位属性补丁：受击方 `damageTakenPct` 与 statusMods 同口径相加。 */
    readonly statPatches?: Readonly<Partial<Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>>>;
    readonly bonuses?: (owner: ZCOwner) => ZCDeckBonuses;
    onCaptainDeath?(unit: ZCUnitState): void;
}

export interface IZCDamageResult {
    readonly damageBeforeHpCap: number;
    readonly applied: number;
    readonly killed: boolean;
}

export class ZCDamageResolutionSystem {
    static damageUnit(state: ZCSnapshot, target: ZCUnitState, damage: number,
        source: ZCDamageSource, context: IZCDamageResolutionContext): IZCDamageResult | null {
        if (target.battleState === ZCUnitBattleState.Dead || damage <= 0) return null;
        const takenMods = context.statusSystem.statModsOf(String(target.id));

        const dodgeChance = Math.max(0, Math.min(1, takenMods.dodgePct ?? 0));
        if (dodgeChance > 0 && source.kind === ZCDamageSourceKind.Unit && context.random && context.random() < dodgeChance) {
            if (ZCDC_LOG_DAMAGE_FLOAT) {
                console.info('[伤害飘字][受击结算]', {
                    sourceId: source.unitId, projectileId: source.projectileId, targetId: target.id,
                    incomingDamage: damage, dodgeChance, dodged: true, applied: 0,
                });
            }
            return { damageBeforeHpCap: 0, applied: 0, killed: false };
        }

        const rangedReduce = source.ranged ? (takenMods.damageTakenRangedPct ?? 0) : 0;
        const patchTakenPct = target.neutralReinforcement
            ? 0 : (context.statPatches?.[target.owner]?.get(target.unitId)?.damageTakenPct ?? 0);
        const damageTakenPct = (takenMods.damageTakenPct ?? 0) + patchTakenPct;

        const bondTaken = source.kind === ZCDamageSourceKind.Unit
            ? Math.max(0, context.bonuses?.(target.owner)?.damageTakenMultiplier ?? 1)
            : 1;
        let scaledDamage = damage * Math.max(0, 1 + (damageTakenPct + rangedReduce) / 100) * bondTaken;
        const absorbed = Math.min(target.shield ?? 0, scaledDamage);
        if (absorbed > 0) {
            target.shield = Math.max(0, (target.shield ?? 0) - absorbed);
            scaledDamage -= absorbed;
        }
        const applied = ZCCombatSystem.applyDamage(target, scaledDamage);
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][受击结算]', {
                sourceId: source.unitId, projectileId: source.projectileId, targetId: target.id, incomingDamage: damage,
                damageTakenPct, patchDamageTakenPct: patchTakenPct, damageTakenRangedPct: rangedReduce,
                absorbed: Math.max(0, absorbed), damageAfterShield: scaledDamage, applied,
            });
        }
        this.recordDamage(source.owner, target.owner, applied, context);
        const sender = source.kind === ZCDamageSourceKind.Unit && source.unitId !== undefined && source.unitId !== null
            ? context.units.byId.get(source.unitId) : undefined;
        if (sender) {
            const hatredUnit = target.hatredUnitId !== null
                ? context.units.byId.get(target.hatredUnitId) ?? null : null;
            const oldHatred = hatredUnit && hatredUnit.battleState !== ZCUnitBattleState.Dead ? hatredUnit : null;
            if (target.hatredUnitId === sender.id || !oldHatred || state.elapsedSeconds > target.hatredUntil) {
                target.hatredUnitId = sender.id;
            }
            target.hatredUntil = state.elapsedSeconds + (context.rules?.hatredSeconds ?? HATRED_SECONDS);

            this.applyRetaliate(state, target, sender, context);

            this.applyReflect(state, target, sender, applied, context);
        }
        if (target.hp > 0) return { damageBeforeHpCap: scaledDamage, applied, killed: false };
        this.transferDeath(state, target, context);

        if (sender && sender !== target) sender.killCount = (sender.killCount ?? 0) + 1;
        return { damageBeforeHpCap: scaledDamage, applied, killed: true };
    }

    static damageWall(wall: ZCHexState, damage: number, attacker: IZCStructureDamageSource,
        isExposed: boolean, center: { readonly x: number; readonly y: number },
        context: IZCDamageResolutionContext, skills?: IZCWallSkills, state?: ZCSnapshot): IZCDamageResult | null {
        if (wall.owner === 'neutral' || !isExposed || wall.wallHp <= 0 || !Number.isFinite(damage) || damage <= 0) return null;
        const reduction = skills?.damageReductionPct ?? 0;
        const scaledDamage = reduction > 0 ? Math.ceil(damage * (100 - reduction) / 100) : damage;
        const wallHpBefore = wall.wallHp;
        wall.wallHp = Math.max(0, wallHpBefore - scaledDamage);
        const applied = wallHpBefore - wall.wallHp;
        this.recordDamage(attacker.owner, wall.owner, applied, context);
        if (state && applied > 0 && skills?.reflectChancePct > 0 && context.random
            && context.random() * 100 < skills.reflectChancePct) {
            const sender = attacker.id === undefined ? undefined : context.units.byId.get(attacker.id);
            if (sender) this.dealReflectedDamage(state, wall.owner, sender, applied, skills.reflectDamagePct, context);
        }
        const killed = wall.wallHp === 0;
        if (killed) wall.wallBreachedEdge = this.wallEdgeToward(attacker, center);
        return { damageBeforeHpCap: scaledDamage, applied, killed };
    }

    static damageBuilding(state: ZCSnapshot, building: ZCHexState, damage: number,
        attacker: Pick<ZCUnitState, 'owner'>, context: IZCDamageResolutionContext): IZCDamageResult | null {
        if (building.owner === 'neutral' || building.wallHp > 0) return null;
        const hpBefore = building.hp;
        building.hp -= damage;
        const applied = Math.min(damage, Math.max(0, hpBefore));
        this.recordDamage(attacker.owner, building.owner, applied, context);
        if (building.hp > 0) return { damageBeforeHpCap: damage, applied, killed: false };
        building.building = ZCBuildingType.None;
        building.state = ZCTileState.Ruins;
        building.owner = attacker.owner;
        building.tier = 0;
        building.hp = 0;
        building.maxHp = 0;
        building.wallHp = 0;
        building.wallMaxHp = 0;
        delete building.wallLevel;
        building.wallBreachedEdge = null;
        building.cardId = null;
        delete building.towerId;
        building.developmentResolved = false;
        building.constructionRemainingSeconds = 0;
        building.constructionTotalSeconds = 0;
        building.captureOwner = null;
        building.captureSeconds = 0;
        delete state.spawnClocks[String(building.id)];
        delete state.spawnClocks[`mine:${building.id}`];
        delete state.spawnClocks[`barracks:${building.id}`];
        delete state.spawnClocks[`tower:${building.id}`];
        return { damageBeforeHpCap: damage, applied, killed: true };
    }

    private static applyReflect(state: ZCSnapshot, target: ZCUnitState, sender: ZCUnitState,
        applied: number, context: IZCDamageResolutionContext): void {
        const pct = Math.max(0, context.statusSystem.statModsOf(String(target.id)).reflectRate ?? 0);
        this.dealReflectedDamage(state, target.owner, sender, applied, pct, context);
    }

    private static dealReflectedDamage(state: ZCSnapshot, owner: ZCOwner, sender: ZCUnitState,
        applied: number, pct: number, context: IZCDamageResolutionContext): void {
        if (!(pct > 0) || !(applied > 0) || sender.battleState === ZCUnitBattleState.Dead || sender.hp <= 0) return;
        const reflected = Math.max(1, Math.round(applied * pct / 100));
        const dealt = ZCCombatSystem.applyDamage(sender, reflected);
        this.recordDamage(owner, sender.owner, dealt, context);
        if (!(sender.hp > 0)) this.transferDeath(state, sender, context);
    }

    private static transferDeath(state: ZCSnapshot, target: ZCUnitState,
        context: IZCDamageResolutionContext): void {
        target.hp = 0;

        target.targetUnitId = null;
        target.targetWallHexId = null;
        target.targetBuildingHexId = null;
        target.targetHexId = null;
        target.progress = 0;
        target.deathRemoveAt = state.elapsedSeconds + DEATH_SECONDS;
        context.units.markDead(target);
        if (target.captain) context.onCaptainDeath?.(target);
        ZCCombatSystem.switchState(target, ZCUnitBattleState.Dead);
    }

    private static applyRetaliate(state: ZCSnapshot, target: ZCUnitState, sender: ZCUnitState,
        context: IZCDamageResolutionContext): void {
        const pct = target.retaliateSlowPct ?? 0;
        if (pct <= 0 || state.elapsedSeconds > (target.retaliateUntil ?? 0)) return;
        const seconds = 3;
        const id = `__retaliate:${pct.toFixed(4)}__`;
        if (!context.statusSystem.hasDef(id)) {
            context.statusSystem.registerRuntime({
                id, name: id, durationSeconds: seconds, refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                statMods: { attackIntervalPct: -pct }, behavior: { kind: ZCStatusBehaviorKind.None },
            });
        }
        context.statusSystem.apply(String(sender.id), id, { at: state.elapsedSeconds, durationSeconds: seconds });
    }

    private static recordDamage(attacker: ZCOwner | 'neutral', defender: ZCOwner, amount: number,
        context: IZCDamageResolutionContext): void {
        if (amount <= 0) return;
        if (attacker !== 'neutral') context.damageDealt[attacker] += amount;
        context.damageTaken[defender] += amount;
    }

    private static wallEdgeToward(unit: Pick<ZCUnitState, 'freeX' | 'freeY'>,
        center: { readonly x: number; readonly y: number }): number {
        return zcHexTopEdgeToward(unit.freeX, unit.freeY, center.x, center.y);
    }
}
