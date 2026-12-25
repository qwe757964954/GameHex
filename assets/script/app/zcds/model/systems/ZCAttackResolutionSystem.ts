import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../../core/hex/HexGridLayout';
import { ZCDC_LOG_DAMAGE_FLOAT } from '../../ZCDCLogSwitch';
import { skillCastLogChanging, zcSkillCastWatched } from '../../ZCSkillCastDiagnostics';
import { cardCounterMultiplier, ZC_ATTACK_TRAITS, ZC_CAMP_TRAITS, ZC_EMPOWERED_FX_SCALE, ZCCombatEventType, type ZCAttackProfile, type ZCCardTraits, type ZCCounterRule, type ZCDeckBonuses, type ZCDeckCard, type ZCUnitDefinition } from '../ZCCombatCatalog';
import { ZC_COMBAT_DEFAULTS, zcSkillSuppressesBulletSplit } from '../ZCCombatDefaults';
import { zcCombatEffectTravelSeconds } from '../ZCCombatEffectFlight';
import { ZC_EFFECT_PATHS, zcEffectDurationOf, zcRangeRingEnabledForUnit } from '../ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from '../ZCEffectTuning';
import { type ZCCombatEvent, type ZCCombatTarget, type ZCFloatText, type ZCHexState, type ZCProjectileState, type ZCSnapshot, type ZCUnitState, ZCCombatAudioCue, ZCCombatFloatTextKind, ZCCombatTargetKind, ZCDamageSourceKind, ZCUnitBattleState } from '../ZCGameTypes';
import { zcImpactEffectAnchor } from '../ZCImpactEffectFx';
import { zcLanceEffectPrefabPath } from '../ZCLanceFx';
import type { ZCLegacyBuffApplication, ZCLegacySkillEvaluation } from '../ZCLegacySkillEffect';
import { sameSide, type IZCCombatSides, ZCOwner } from '../ZCMapConfig';
import type { ZCUnitStatPatch } from '../ZCModifierRuntime';
import { neutralResourceItemOf, ZCNeutralResourceType } from '../ZCNeutralResourceGroup';
import { pushQuakeStrikeVisualEvent, ZC_QUAKE_STRIKE_SECONDS, zcEmpoweredFxOverrideOf } from '../ZCQuakeFx';
import { pushSkillRangeRingEvent } from '../ZCSkillRangeRingFx';
import { type ZCSkillRuntimeDefinition, ZC_EMPOWERED_LOCK_PARAM } from '../ZCSkillRuntime';
import { zcZoneExpireFxOf } from '../ZCZoneExpireFx';
import { ZC_PROJECTILE_MISS_DISTANCE, ZCCombatSystem } from './ZCCombatSystem';
import type { IZCModelServices } from './ZCModelServices';
import { ZCStatusResolutionSystem } from './ZCStatusResolutionSystem';

export const ZC_BULLET_SPLIT_DELAY_SECONDS = 0.08;

export interface IZCStructureDamageSource {
    readonly owner: ZCOwner;
    readonly freeX: number;
    readonly freeY: number;
    readonly id?: number;
}

export interface IZCAttackResolutionContext extends IZCCombatSides, Pick<IZCModelServices, 'rules' | 'statusSystem' | 'geometry' | 'random' | 'effectiveDefinition' | 'unitPosition' | 'damageUnit'> {
    readonly counters: readonly ZCCounterRule[];
    readonly cards: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCDeckCard>>>;
    readonly skillRuntime: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>>;
    readonly neutralSkillRuntime?: ReadonlyMap<string, ZCSkillRuntimeDefinition>;
    readonly statPatches: Readonly<Partial<Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>>>;
    readonly deckBonuses: Readonly<Record<ZCOwner, ZCDeckBonuses>>;
    readonly unitById: ReadonlyMap<number, ZCUnitState>;
    currentTarget(unit: ZCUnitState, out?: ZCCombatTarget): ZCCombatTarget | null;
    evaluateLegacySkill(source: ZCUnitState, keys: readonly string[], target: ZCCombatTarget, critical: boolean): ZCLegacySkillEvaluation;
    applyLegacySelfBuffs(source: ZCUnitState, buffs: readonly ZCLegacyBuffApplication[]): readonly ZCLegacyBuffApplication[];
    tryExecuteUnit(target: ZCUnitState, chance: number | undefined, owner: ZCOwner, sourceId: number, precedingText?: ZCFloatText | null): void;
    applyHitStatus(target: ZCUnitState, statusId: string | undefined, sourceId?: number): void;
    applyLegacyBuffs(target: ZCUnitState, buffs: readonly ZCLegacyBuffApplication[], sourceId?: number): void;
    damageWall(source: IZCStructureDamageSource, wall: ZCHexState, damage: number): void;
    damageBuilding(source: IZCStructureDamageSource, building: ZCHexState, damage: number): void;
    unitsInRadius(hexId: number, radiusHex: number): ZCUnitState[];

    healUnit(unit: ZCUnitState, amount: number): void;

    applyKnockback(target: ZCUnitState, source: ZCUnitState, rawDistance: number): void;

    pushProjectile(projectile: ZCProjectileState): void;

    emitAudioCue?(unit: ZCUnitState, kind: Exclude<ZCCombatAudioCue, ZCCombatAudioCue.Mute>): void;
}

export interface IZCStrikeOptions {
    readonly targetUnit?: ZCUnitState;
    readonly attackableTargetsOnly?: boolean;

    readonly count: number;

    readonly radius: number;

    readonly damageRate: number;

    readonly nearest: boolean;

    readonly splashRadius?: number;

    readonly splashDamageRate?: number;

    readonly splashFalloff?: number;

    readonly origin?: { readonly x: number; readonly y: number };

    readonly statusId?: string;

    readonly missilePrefabPath?: string;
    readonly impactPrefabPath?: string;
    readonly arcOffset?: number;

    readonly missileSpeed?: number;

    readonly missileCount?: number;

    readonly forceVisual?: boolean;

    readonly centerOut?: { x: number; y: number };
}

export interface IZCChargeDashOptions {

    readonly origin: { readonly x: number; readonly y: number };

    readonly destination: { readonly x: number; readonly y: number };

    readonly hitRadius: number;

    readonly damageRate: number;

    readonly statusId?: string;

    readonly shieldRatio?: number;

    readonly shieldSeconds?: number;

    readonly guardStatusId?: string;

    readonly guardSeconds?: number;
}

interface IZCPreparedAttack {
    readonly target: ZCCombatTarget;
    readonly definition: ReturnType<IZCAttackResolutionContext['effectiveDefinition']>;
    readonly patch: ZCUnitStatPatch;
    readonly activeProfile: ZCAttackProfile;

    readonly profile: ZCAttackProfile;
    readonly empowered: boolean;

    readonly lance: boolean;
    readonly skillRuntime: ZCSkillRuntimeDefinition | undefined;
    projectileCount: number;

    readonly bulletNumExtra: number;

    readonly bulletFalloff: number;

    readonly baseProjectileCount: number;
    readonly criticalMultiplier: number;
    readonly damageRateMultiplier: number;
    readonly skillDamageRate: number;

    readonly lanceDamageRate: number;
    readonly legacy: ZCLegacySkillEvaluation;
    readonly legacyTargetBuffs: readonly ZCLegacyBuffApplication[];
    readonly criticalHit: boolean;
    readonly floatTextKind: ZCCombatFloatTextKind;
    readonly onHitStatusId: string | undefined;
    readonly damage: number;
    readonly legacyAreaRadius: number;
    readonly effectiveAreaRadius: number;
    readonly from: { readonly x: number; readonly y: number };
    readonly event: ZCCombatEvent;
}

export function damageFloatTextKind(critical: boolean, counterMultiplier = 1): ZCCombatFloatTextKind {
    if (critical) return ZCCombatFloatTextKind.Critical;
    if (counterMultiplier > 1) return ZCCombatFloatTextKind.Restraint;
    if (counterMultiplier < 1) return ZCCombatFloatTextKind.Resisted;
    return ZCCombatFloatTextKind.Damage;
}

function counterPctOf(patch: ZCUnitStatPatch, key: string): number {

    const table = patch as unknown as Readonly<Record<string, number | undefined>>;
    return Math.max(0, Number(table[key] ?? 0));
}

export function zcSkillCounterMultiplier(
    attackerPatch: ZCUnitStatPatch,
    defenderPatch: ZCUnitStatPatch,
    attackerTraits: ZCCardTraits | undefined,
    defenderTraits: ZCCardTraits | undefined,
): number {
    let multiplier = 1;

    const targetCamp = defenderTraits ? ZC_CAMP_TRAITS.indexOf(defenderTraits.camp) + 1 : 0;
    if (targetCamp > 0) {
        multiplier *= 1 + counterPctOf(attackerPatch, `counterCamp${targetCamp}Pct`) / 100;
    }
    const targetRole = defenderTraits ? ZC_ATTACK_TRAITS.indexOf(defenderTraits.attack) + 1 : 0;
    if (targetRole > 0) {
        multiplier *= 1 + counterPctOf(attackerPatch, `counterRole${targetRole}Pct`) / 100;
    }

    const sourceCamp = attackerTraits ? ZC_CAMP_TRAITS.indexOf(attackerTraits.camp) + 1 : 0;
    if (sourceCamp > 0) {
        multiplier *= Math.max(0, 1 - counterPctOf(defenderPatch, `counteredCamp${sourceCamp}Pct`) / 100);
    }
    const sourceRole = attackerTraits ? ZC_ATTACK_TRAITS.indexOf(attackerTraits.attack) + 1 : 0;
    if (sourceRole > 0) {
        multiplier *= Math.max(0, 1 - counterPctOf(defenderPatch, `counteredRole${sourceRole}Pct`) / 100);
    }
    return multiplier;
}

export function zcBulletDamageScale(index: number, baseProjectileCount: number, bulletFalloff: number): number {
    if (!(bulletFalloff > 0)) return 1;
    const extra = index - (Math.max(1, baseProjectileCount) - 1);
    if (extra <= 0) return 1;
    return Math.pow(1 - Math.min(1, bulletFalloff), extra);
}

export function zcBulletSizeScale(value: number | undefined): number {
    if (value === undefined || !Number.isFinite(value) || value <= 0) return 1;
    return value;
}

export function distance(fromX: number, fromY: number, toX: number, toY: number): number {
    return Math.hypot(fromX - toX, fromY - toY);
}

export class ZCAttackResolutionSystem {
    private static readonly emptySkillRuntime = new Map<string, ZCSkillRuntimeDefinition>();
    private static readonly emptyStatPatch: ZCUnitStatPatch = Object.freeze({});

    public static statPatchOf(context: IZCAttackResolutionContext, owner: ZCOwner, id: string): ZCUnitStatPatch {
        const ownerPatches = context.statPatches[owner];
        return (ownerPatches && ownerPatches.get(id)) || this.emptyStatPatch;
    }

    private static skillRuntimeFor(unit: ZCUnitState, context: IZCAttackResolutionContext): ReadonlyMap<string, ZCSkillRuntimeDefinition> {
        return unit.neutralReinforcement ? context.neutralSkillRuntime ?? this.emptySkillRuntime : context.skillRuntime[unit.owner];
    }

    public static skillRuntimeOf(
        unit: ZCUnitState,
        skillId: number,
        context: IZCAttackResolutionContext,
    ): ZCSkillRuntimeDefinition | undefined {
        return this.skillRuntimeFor(unit, context).get(`${unit.unitId}:${skillId}`);
    }

    public static skillParamsOf(
        unit: ZCUnitState,
        skillId: number,
        context: IZCAttackResolutionContext,
    ): Readonly<Record<string, number>> | undefined {
        const runtime = this.skillRuntimeOf(unit, skillId, context);
        return runtime ? runtime.parameters : undefined;
    }

    public static cardById(context: IZCAttackResolutionContext, owner: ZCOwner, id: string): ZCDeckCard | undefined {
        return context.cards[owner].get(id);
    }

    public static unitStatPatchOf(unit: ZCUnitState, context: IZCAttackResolutionContext): ZCUnitStatPatch {
        return unit.neutralReinforcement ? this.emptyStatPatch : this.statPatchOf(context, unit.owner, unit.unitId);
    }

    public static counterMultiplierFor(
        unit: ZCUnitState,
        targetOwner: ZCOwner,
        targetCardId: string | null,
        context: IZCAttackResolutionContext,
        targetUnitId?: number,
    ): number {
        const targetUnit = targetUnitId != null ? context.unitById.get(targetUnitId) : undefined;
        const effectiveCardId = targetCardId ?? (targetUnit ? targetUnit.cardId : null);
        const attackerCard = this.cardById(context, unit.owner, unit.cardId);
        const defenderCard = effectiveCardId ? this.cardById(context, targetOwner, effectiveCardId) : undefined;
        const base = cardCounterMultiplier(attackerCard, defenderCard, context.counters);
        const defenderPatch = targetUnit
            ? this.statPatchOf(context, targetUnit.owner, targetUnit.unitId)
            : (effectiveCardId ? this.statPatchOf(context, targetOwner, effectiveCardId) : this.emptyStatPatch);
        return base * zcSkillCounterMultiplier(
            this.unitStatPatchOf(unit, context), defenderPatch,
            attackerCard ? attackerCard.traits : undefined, defenderCard ? defenderCard.traits : undefined);
    }

    public static projectileCounterMultiplier(
        projectile: ZCProjectileState,
        targetOwner: ZCOwner,
        targetCardId: string | null,
        context: IZCAttackResolutionContext,
        targetUnitId?: number,
    ): number {
        const shooter = context.unitById.get(projectile.sourceUnitId);
        if (shooter) {
            return this.counterMultiplierFor(shooter, targetOwner, targetCardId, context, targetUnitId);
        }
        return cardCounterMultiplier(
            this.cardById(context, projectile.owner, projectile.sourceCardId),
            targetCardId ? this.cardById(context, targetOwner, targetCardId) : undefined,
            context.counters);
    }

    static criticalMultiplier(unit: ZCUnitState, context: IZCAttackResolutionContext): number {
        const mods = context.statusSystem.statModsOf(String(unit.id));
        const patch = this.unitStatPatchOf(unit, context);
        const chance = Math.max(0, Math.min(1, ((mods.critPct ?? 0) + (patch.critRatePct ?? 0)) / 100));
        if (chance <= 0 || context.random() >= chance) return 1;
        return 1 + Math.max(0, ((mods.critDamagePct ?? 0) + (patch.critDamagePct ?? 0)) / 100);
    }

    public static targetOwner(state: ZCSnapshot, target: ZCCombatTarget, context: IZCAttackResolutionContext): ZCOwner {
        if (target.kind === ZCCombatTargetKind.Unit) {
            const unit = context.unitById.get(target.id);
            return unit ? unit.owner : ZCOwner.Enemy;
        }
        const hex = this.hex(state, target.id);
        if (!hex) return ZCOwner.Enemy;

        const resourceItem = neutralResourceItemOf(hex.neutralResourceId);
        if (resourceItem && resourceItem.resourceType === ZCNeutralResourceType.Monster) {
            return ZCOwner.Enemy;
        }
        const owner = hex.owner;
        return owner && owner !== 'neutral' ? owner : ZCOwner.Enemy;
    }

    public static hex(state: ZCSnapshot, id: number): ZCHexState | null {
        return state.hexes[id] || null;
    }

    public static unitDamage(context: IZCAttackResolutionContext, unit: ZCUnitState,
        targetOwner: ZCOwner, targetCardId: string | null, skillDamageRate = 1,
        targetUnitId?: number): number {
        const definition = context.effectiveDefinition(unit);
        const bonuses = context.deckBonuses[unit.owner];

        const patch = this.unitStatPatchOf(unit, context);
        const highHpDamageRatePct = this.highHpDamageRatePctOf(patch, targetUnitId, context);
        const rawMultiplier = 1 + ((patch.damageRatePct ?? 0) + highHpDamageRatePct) / 100;
        const skillDamagePct = patch.skillDamagePct ?? 0;
        const skillDamageMultiplier = Math.max(0, 1 + skillDamagePct / 100);

        const statusMultiplier = 1 + (context.statusSystem.statModsOf(String(unit.id)).damageRatePct ?? 0) / 100;
        const counterMultiplier = this.counterMultiplierFor(unit, targetOwner, targetCardId, context, targetUnitId);
        const damage = ZCCombatSystem.unitDamage(unit, definition, bonuses,

            counterMultiplier,
            context.rules,
            skillDamageRate * Math.max(0, rawMultiplier) * Math.max(0, statusMultiplier) * skillDamageMultiplier);
        const resolvedDamage = Math.max(1, Math.round(damage * (unit.attackMultiplier ?? 1)));
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][攻击计算]', {
                ...this.attackLogFields(unit, definition, context),
                targetOwner, targetCardId, targetId: targetUnitId, skillDamageRate, counterMultiplier,
                highHpDamageRatePct, skillDamagePct,
                damageRateMultiplier: Math.max(0, rawMultiplier), statusDamageMultiplier: Math.max(0, statusMultiplier),
                skillDamageMultiplier, damageBeforeUnitMultiplier: damage, resolvedDamage,
            });
        }
        return resolvedDamage;
    }

    private static highHpDamageRatePctOf(
        patch: ZCUnitStatPatch,
        targetUnitId: number | undefined,
        context: IZCAttackResolutionContext,
    ): number {
        const bonus = patch.highHpDamageRatePct ?? 0;
        if (bonus === 0 || targetUnitId == null) return 0;
        const target = context.unitById.get(targetUnitId);
        if (!target || !(target.maxHp > 0)) return 0;
        return target.hp / target.maxHp > 0.7 ? bonus : 0;
    }

    private static attackLogFields(unit: ZCUnitState, definition: ZCUnitDefinition, context: IZCAttackResolutionContext) {
        const status = context.statusSystem.statModsOf(String(unit.id));
        return {
            sourceId: unit.id, sourceCardId: unit.cardId, unitId: unit.unitId, owner: unit.owner,
            attack: definition.attack, inheritedAttack: unit.inheritedStats ? unit.inheritedStats.attack : undefined,
            gateDamageMultiplier: unit.gateSize ? (unit.gateDamageMultiplier ?? 1) : 1,
            statusAttackFlat: status.attackFlat ?? 0, statusAttackPct: status.attackPct ?? 0,
            tier: unit.tier, tierMultiplier: unit.neutralReinforcement ? 1 : ZCCombatSystem.unitTierAttackMultiplier(unit, context.rules),
            bondMultiplier: unit.neutralReinforcement ? 1 : context.deckBonuses[unit.owner].unitAttackMultiplier,
            globalMultiplier: context.rules.combatDamageMultiplier, unitAttackMultiplier: unit.attackMultiplier ?? 1,
        };
    }

    static applyLifesteal(source: ZCUnitState, hitText: ZCFloatText | null,
        context: IZCAttackResolutionContext, spreadRate = 1): void {
        const ratio = this.lifestealRatioOf(source, context) * Math.max(0, Math.min(1, spreadRate));
        if (!(ratio > 0)) return;
        const dealt = hitText ? (hitText.appliedDamage ?? hitText.value) : 0;
        if (!(dealt > 0)) return;
        context.healUnit(source, dealt * ratio);
    }

    private static lifestealSpreadRateOf(unit: ZCUnitState, context: IZCAttackResolutionContext): number {
        const skillId = context.effectiveDefinition(unit).attackProfile.skillId;
        const params = this.skillParamsOf(unit, skillId, context);
        const value = params ? params.lifestealSpreadRate : undefined;
        if (value === undefined || !Number.isFinite(value)) return 1;
        return Math.max(0, Math.min(1, value));
    }

    private static lifestealRatioOf(unit: ZCUnitState, context: IZCAttackResolutionContext): number {
        const skillId = context.effectiveDefinition(unit).attackProfile.skillId;
        const params = this.skillParamsOf(unit, skillId, context);
        const fromParams = (params && params.lifestealRate) ?? (this.unitStatPatchOf(unit, context).lifestealRate ?? 0);

        const fromStatus = context.statusSystem.statModsOf(String(unit.id)).lifestealRate ?? 0;
        return Math.max(0, Math.min(1, fromParams + fromStatus));
    }

    private static extraHitCountOf(projectile: ZCProjectileState, context: IZCAttackResolutionContext): number {
        const source = context.unitById.get(projectile.sourceUnitId);
        if (!source) return 0;
        return this.extraHitCountForUnit(source, context);
    }

    private static extraHitCountForUnit(unit: ZCUnitState, context: IZCAttackResolutionContext): number {
        const extra = this.unitStatPatchOf(unit, context).multiHitFlat ?? 0;
        return extra > 0 ? Math.min(20, Math.round(extra)) : 0;
    }

    private static comboDamageMultiplierOf(unit: ZCUnitState | undefined, skillId: number,
        extraHits: number, context: IZCAttackResolutionContext): number {
        if (extraHits <= 0) return 0;

        const params = unit ? this.skillParamsOf(unit, skillId, context) : undefined;
        const first = Math.max(0, Math.min(100, (params && params.comboDamage) ?? 100)) / 100;
        const falloff = Math.max(0, Math.min(1, (params && params.comboFalloff) ?? 0));
        let total = 0;
        for (let index = 0; index < extraHits; index += 1) total += first * Math.pow(1 - falloff, index);
        return total;
    }

    private static lanceBeatOf(unit: ZCUnitState, skillRuntime: ZCSkillRuntimeDefinition | undefined,
        empowered: boolean): boolean {
        if (empowered || !skillRuntime) return false;
        const every = Math.max(0, Math.round(skillRuntime.parameters.lanceEvery ?? 0));
        if (every <= 0) return false;
        return (unit.completedAttackCount ?? 0) % every === 0;
    }

    private static lanceProfileOf(base: ZCAttackProfile,
        skillRuntime: ZCSkillRuntimeDefinition | undefined,
        unitId?: string): ZCAttackProfile {
        const params = skillRuntime ? skillRuntime.parameters : undefined;
        return {
            ...base,
            mode: ZCCombatEventType.Projectile,
            projectileSpeed: Math.max(1, (params ? params.lanceSpeed : undefined) ?? ZC_COMBAT_DEFAULTS.lance.speed),
            effectPrefabPath: zcLanceEffectPrefabPath(unitId),
            onHitStatusId: undefined,
            impactEffectPrefabPath: undefined,

            impactEffectAnchor: undefined,
            areaRadius: 0,
            durationSeconds: 0,
            waves: 1,
            slowRatio: undefined,
            empoweredEvery: 0,
            empoweredSkillId: 0,
        };
    }

    private static pushImpactEffect(state: ZCSnapshot, event: ZCCombatEvent, profile: ZCAttackProfile): void {
        const effectPrefabPath = profile.impactEffectPrefabPath;
        if (!effectPrefabPath) return;
        const anchor = zcImpactEffectAnchor(profile.impactEffectAnchor,
            event.fromX, event.fromY, event.toX, event.toY);
        state.combatEvents.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: event.owner,
            sourceUnitId: event.sourceUnitId,
            targetUnitId: event.targetUnitId,
            skillId: event.skillId,
            skillName: event.skillName,
            effectKey: null,
            projectileKey: null,
            effectPrefabPath,
            fromX: anchor.x,
            fromY: anchor.y,
            toX: anchor.x,
            toY: anchor.y,
            radius: 1,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: event.startedAt,

            durationSeconds: 0.35,

            effectScale: event.empowered ? ZC_EMPOWERED_FX_SCALE : undefined,
        });
    }

    static resolveRadialSkill(state: ZCSnapshot, source: ZCUnitState, event: ZCCombatEvent,
        damage: number, rawDirectionCount: number, onHitStatusId: string | undefined,
        legacyBuffs: readonly ZCLegacyBuffApplication[], floatTextKind: ZCCombatFloatTextKind,
        context: IZCAttackResolutionContext): void {
        const directionCount = Math.max(1, Math.round(rawDirectionCount));
        const origin = context.unitPosition(source);
        const corridor = 6 * context.rules.combatDistanceScale;
        const eventRange = Math.hypot(event.toX - event.fromX, event.toY - event.fromY);
        const defRange = context.effectiveDefinition(source).attackRange * context.rules.combatDistanceScale;
        const maxRange = Math.max(eventRange, defRange);
        state.combatEvents.push(event);
        for (const target of state.units) {
            if (sameSide(context, target.owner, source.owner) || target.battleState === ZCUnitBattleState.Dead || target.hp <= 0) continue;
            const pos = context.unitPosition(target);
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            const targetBodyRadius = context.effectiveDefinition(target).bodyRadius * context.rules.combatDistanceScale;
            let hit = false;
            for (let index = 0; index < directionCount && !hit; index += 1) {
                const angle = source.facingRadians + Math.PI * 2 * index / directionCount;
                const ux = Math.cos(angle), uy = Math.sin(angle);
                const along = dx * ux + dy * uy;
                const perpendicular = Math.abs(dx * uy - dy * ux);
                hit = along >= 0 && (maxRange <= 0 || along <= maxRange + targetBodyRadius)
                    && perpendicular <= corridor + targetBodyRadius;
            }
            if (!hit) continue;

            context.damageUnit(target, damage, {
                owner: source.owner, kind: ZCDamageSourceKind.Unit, unitId: source.id, floatTextKind, ranged: true,
            });
            context.applyHitStatus(target, onHitStatusId, source.id);
            context.applyLegacyBuffs(target, legacyBuffs, source.id);
        }
    }

    private static hitStatusOnBeat(
        runtime: ZCSkillRuntimeDefinition | undefined,
        unit: ZCUnitState,
    ): boolean {
        const every = runtime ? runtime.parameters.statusEveryNAttacks ?? 0 : 0;
        if (!(every > 0)) return true;
        const count = unit.completedAttackCount ?? 0;
        return count > 0 && count % every === 0;
    }

    static sendAttack(state: ZCSnapshot, unit: ZCUnitState, context: IZCAttackResolutionContext): void {
        const attack = this.prepareAttack(state, unit, context);
        if (!attack) return;
        const { empowered, skillRuntime, activeProfile, event, damage, onHitStatusId, legacyTargetBuffs, floatTextKind } = attack;
        const parameters = skillRuntime ? skillRuntime.parameters : undefined;
        if (empowered && parameters && parameters.shieldRatio > 0) {
            ZCStatusResolutionSystem.applyShieldAura(state, unit, parameters.shieldRatio);
        }
        if (empowered && parameters && parameters.moveSpeedBoost > 0) {
            ZCStatusResolutionSystem.applyMoveSpeedAura(state, unit.owner, parameters.moveSpeedBoost, 5, context);
        }
        if (empowered && parameters && parameters.bannerTargetCount > 0
            && parameters.bannerCritRate > 0) {
            ZCStatusResolutionSystem.applyBannerBuff(state, unit.owner, parameters.bannerTargetCount, parameters.bannerCritRate, context);
        }
        if (empowered && parameters && parameters.directionCount > 1) {
            this.resolveRadialSkill(state, unit, event, damage, parameters.directionCount,
                onHitStatusId, legacyTargetBuffs, floatTextKind, context);
            return;
        }

        if (empowered && parameters && parameters.selfShieldRatio > 0) {
            ZCStatusResolutionSystem.applySelfShield(state, unit, parameters.selfShieldRatio, parameters.shieldSeconds ?? 0);
            ZCStatusResolutionSystem.pushSelfShieldVisual(state, unit, context, activeProfile.skillId, activeProfile.name);
        }

        const burstCount = empowered && parameters ? Math.max(1, Math.round(parameters.burstCount ?? 1)) : 1;
        if (burstCount > 1 && parameters && activeProfile.mode === ZCCombatEventType.Projectile) {
            const burstSeconds = Math.max(0.05, parameters.burstSeconds ?? 1.2);
            unit.burstShotsLeft = burstCount - 1;
            unit.burstInterval = Math.max(0.01, burstSeconds / Math.max(1, burstCount - 1));
            unit.burstNextAt = state.elapsedSeconds + unit.burstInterval;
            unit.burstDamageRate = parameters.damageRate ?? activeProfile.damageRate ?? 1;
            attack.projectileCount = 1;
        }
        if (activeProfile.mode === ZCCombatEventType.Projectile) {
            this.createAttackProjectiles(state, unit, attack, context);
        } else if ((activeProfile.durationSeconds ?? 0) > 0 && attack.effectiveAreaRadius > 0) {
            this.createAttackGroundZones(state, unit, attack, context);
        } else {
            this.resolveImmediateAttack(state, unit, attack, context);
        }
    }

    private static prepareAttack(state: ZCSnapshot, unit: ZCUnitState, context: IZCAttackResolutionContext): IZCPreparedAttack | null {
        unit.attackHitDone = true;
        const rawTarget = context.currentTarget(unit);
        if (!rawTarget) return null;

        const target: ZCCombatTarget = {
            kind: rawTarget.kind, id: rawTarget.id, x: rawTarget.x, y: rawTarget.y,
            bodyRadius: rawTarget.bodyRadius, cardId: rawTarget.cardId,
        };
        const definition = context.effectiveDefinition(unit);
        const patch = this.unitStatPatchOf(unit, context);
        const profile = definition.attackProfile;

        const skillRuntime = this.skillRuntimeOf(unit, profile.skillId, context);
        const skillParams = skillRuntime ? skillRuntime.parameters : undefined;
        const empoweredBeat = ZCCombatSystem.consumeEmpoweredAttack(unit, profile, state.elapsedSeconds);
        const empowered = empoweredBeat
            && (!skillParams || (skillParams[ZC_EMPOWERED_LOCK_PARAM] ?? 0) <= 0);

        if (empowered && target.kind === ZCCombatTargetKind.Unit && skillParams && (skillParams.dashChainSpeed ?? 0) > 0) {
            unit.dashChainPendingAt = state.elapsedSeconds;
            unit.dashChainTargetId = target.id;
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`dash-chain:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 强化那一击 → 腾云驾雾起手，目标 1 = ${target.id}`);
            }
            return null;
        }

        const lance = this.lanceBeatOf(unit, skillRuntime, empowered);

        const declaredProjectileCount = empowered && skillParams
            ? Math.max(0, Math.round(skillParams.projectileCount ?? 0))
            : 0;
        let projectileCount = declaredProjectileCount > 0 ? declaredProjectileCount : 1;
        const criticalMultiplier = this.criticalMultiplier(unit, context);

        const damageRateMultiplier = Math.max(0, 1 + (patch.damageRatePct ?? 0) / 100);

        const activeProfile = lance
            ? this.lanceProfileOf(profile, skillRuntime, unit.unitId)
            : ((empowered && definition.empoweredProfile) ? definition.empoweredProfile : profile);

        const onHitStatusId = this.hitStatusOnBeat(skillRuntime, unit)
            ? ((skillRuntime ? skillRuntime.statusId : undefined) ?? activeProfile.onHitStatusId)
            : undefined;
        const skillDamageRate = empowered
            ? skillParams?.impactDamageRate ?? skillParams?.damageRate ?? definition.empoweredProfile?.damageRate ?? 1
            : profile.damageRate ?? 1;
        const legacy = context.evaluateLegacySkill(unit, activeProfile.legacyEffectKeys ?? [], target, criticalMultiplier > 1);

        const legacyTargetBuffs = context.applyLegacySelfBuffs(unit, legacy.buffs);
        const legacyHitCount = legacy.hitCount ?? 0;
        if (legacyHitCount > 0) projectileCount = Math.max(projectileCount, Math.round(legacyHitCount));

        const bulletNumExtra = (patch.bulletNumFlat && declaredProjectileCount <= 0
            && !zcSkillSuppressesBulletSplit(empowered ? (profile.empoweredSkillId ?? 0) : 0))
            ? Math.max(0, Math.round(patch.bulletNumFlat))
            : 0;
        if (bulletNumExtra > 0) {
            projectileCount = Math.max(1, Math.round(projectileCount + bulletNumExtra));
        }

        if (lance) projectileCount = 1;

        const bulletFalloff = Math.max(0, Math.min(1, skillParams ? (skillParams.bulletFalloff ?? 0) : 0));
        const baseProjectileCount = Math.max(1, projectileCount - bulletNumExtra);
        const targetOwner = this.targetOwner(state, target, context);
        const targetUnitId = target.kind === ZCCombatTargetKind.Unit ? target.id : undefined;
        const counterMultiplier = this.counterMultiplierFor(
            unit, targetOwner, target.cardId, context, targetUnitId);
        const criticalHit = criticalMultiplier > 1;
        const floatTextKind = damageFloatTextKind(criticalHit, counterMultiplier);

        const lanceDamageRate = lance
            ? Math.max(0, (skillParams ? skillParams.lanceDamageRate : undefined) ?? ZC_COMBAT_DEFAULTS.lance.damageRate)
            : 1;

        const damage = legacy.hasDamageFormula && !lance
            ? Math.round(legacy.damage * criticalMultiplier * counterMultiplier)
            : Math.round(this.unitDamage(context, unit, targetOwner, target.cardId,
                skillDamageRate * lanceDamageRate, targetUnitId) * criticalMultiplier);
        if (ZCDC_LOG_DAMAGE_FLOAT && activeProfile.mode !== ZCCombatEventType.Projectile && !lance) {
            console.info('[伤害飘字][技能出手]', {
                ...this.attackLogFields(unit, definition, context),
                targetKind: target.kind, targetId: target.id,
                skillId: activeProfile.skillId, skillName: activeProfile.name, skillDamageRate, criticalMultiplier,
                counterMultiplier, legacyDamage: legacy.hasDamageFormula ? legacy.damage : undefined, damage,
            });
        }
        const legacyAreaRadius = Math.max(0, legacy.range ?? 0) * context.rules.combatDistanceScale;
        const effectiveAreaRadius = legacyAreaRadius > 0
            ? legacyAreaRadius
            : (activeProfile.areaRadius || 0) * context.rules.combatDistanceScale;
        const from = context.unitPosition(unit);

        const empoweredFxOverride = (empowered && !lance)
            ? zcEmpoweredFxOverrideOf(activeProfile.skillId)
            : undefined;
        const fxPrefabPath = lance
            ? activeProfile.effectPrefabPath
            : (empoweredFxOverride === undefined ? profile.effectPrefabPath : empoweredFxOverride);
        const travelSeconds = zcCombatEffectTravelSeconds(
            activeProfile.mode,
            distance(from.x, from.y, target.x, target.y),
            activeProfile.projectileSpeed,
            fxPrefabPath,
        );

        const eventSeconds = Math.max(travelSeconds, zcEffectDurationOf(fxPrefabPath));
        const event: ZCCombatEvent = {
            id: state.nextCombatEventId++,
            type: activeProfile.mode,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
            skillId: empowered && profile.empoweredSkillId ? profile.empoweredSkillId : profile.skillId,
            skillName: empowered ? `${profile.name}·强化` : (lance ? `${profile.name}·投枪` : profile.name),
            effectKey: activeProfile.effectKey ?? profile.effectKey ?? null,
            projectileKey: activeProfile.projectileKey ?? profile.projectileKey ?? null,

            effectPrefabPath: fxPrefabPath || null,

            effectScale: (empowered && empoweredFxOverride === undefined) ? ZC_EMPOWERED_FX_SCALE : undefined,
            fromX: from.x,
            fromY: from.y,
            toX: target.x,
            toY: target.y,
            radius: effectiveAreaRadius,
            damage,
            empowered,
            startedAt: state.elapsedSeconds,
            durationSeconds: eventSeconds,
        };

        const penetrateRange = activeProfile.penetrateRange ?? profile.penetrateRange;
        if (penetrateRange && penetrateRange > 0) {
            const dx = target.x - from.x;
            const dy = target.y - from.y;
            const len = Math.hypot(dx, dy);
            const nx = len > 0 ? dx / len : Math.cos(unit.facingRadians);
            const ny = len > 0 ? dy / len : Math.sin(unit.facingRadians);
            event.toX = from.x + nx * penetrateRange;
            event.toY = from.y + ny * penetrateRange;
            event.durationSeconds = penetrateRange / (activeProfile.projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed);
        }
        return { target, definition, patch, profile, activeProfile, empowered, lance, skillRuntime, projectileCount, bulletNumExtra, bulletFalloff, baseProjectileCount, criticalMultiplier, damageRateMultiplier, skillDamageRate, lanceDamageRate, legacy, legacyTargetBuffs, criticalHit, floatTextKind, damage, legacyAreaRadius, effectiveAreaRadius, from, event, onHitStatusId };
    }

    private static createAttackProjectiles(
        state: ZCSnapshot, unit: ZCUnitState, attack: IZCPreparedAttack, context: IZCAttackResolutionContext,
    ): void {
        const { target, definition, patch, activeProfile, empowered, lance, skillRuntime, projectileCount,
            bulletNumExtra, bulletFalloff, baseProjectileCount, lanceDamageRate,
            criticalMultiplier, damageRateMultiplier, skillDamageRate, legacy, legacyTargetBuffs,
            criticalHit, onHitStatusId, legacyAreaRadius, from, event } = attack;
        const { profile } = attack;
        const parameters = skillRuntime ? skillRuntime.parameters : undefined;
        const empParams = empowered ? parameters : undefined;
        const dx = target.x - from.x, dy = target.y - from.y;
        const length = Math.hypot(dx, dy);
        const speed = activeProfile.projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed;

        const lifeSeconds = empParams
            ? Math.max(0, empParams.projectileLifeSeconds ?? 0)
            : 0;

        const projectileSeconds = lifeSeconds > 0
            ? lifeSeconds
            : event.durationSeconds + ZC_PROJECTILE_MISS_DISTANCE / speed;
        const bonuses = context.deckBonuses[unit.owner];

        const bulletSizeScale = zcBulletSizeScale(patch.bulletSizeScale);

        const allyHealPct = parameters ? Math.max(0, Math.min(1, parameters.allyPierceHealPct ?? 0)) : 0;
        const allyHealMaxCount = parameters ? Math.max(0, Math.round(parameters.allyPierceMaxCount ?? 0)) : 0;
        const allyHeal = allyHealPct > 0 && allyHealMaxCount > 0
            ? { allyHealPct, allyHealLeft: allyHealMaxCount }
            : {};

        const burstRadius = (empParams ? Math.max(0, empParams.impactBurstRadius ?? 0) : 0)
            * context.rules.combatDistanceScale;
        const burstRate = empParams ? Math.max(0, empParams.impactBurstDamageRate ?? 0) : 0;
        const burstBase = burstRadius > 0 && burstRate > 0
            ? ZCCombatSystem.unitDamageBase(unit, definition, bonuses, context.rules, burstRate)
                * (unit.attackMultiplier ?? 1) * criticalMultiplier
            : 0;
        const burstSecondRate = empParams ? Math.max(0, empParams.impactBurstSecondRate ?? 0) : 0;
        const burstSecondBase = burstRadius > 0 && burstSecondRate > 0
            ? ZCCombatSystem.unitDamageBase(unit, definition, bonuses, context.rules, burstSecondRate)
                * (unit.attackMultiplier ?? 1) * criticalMultiplier
            : 0;

        const burstSecondDelay = empParams ? Math.max(0, empParams.impactBurstSecondDelay ?? 0) : 0;
        const burstEffectSeconds = empParams ? Math.max(0, empParams.impactBurstEffectSeconds ?? 0) : 0;

        const burstImpactPrefab = empowered ? (profile.impactEffectPrefabPath ?? null) : null;

        const quakeFirstRate = empParams ? Math.max(0, empParams.quakeFirstRate ?? 0) : 0;

        const quakeBase = quakeFirstRate > 0
            ? ZCCombatSystem.unitDamageBase(unit, definition, bonuses, context.rules, quakeFirstRate)
                * (unit.attackMultiplier ?? 1) * criticalMultiplier
            : 0;
        const quakeRadius = quakeBase > 0 && empParams
            ? Math.max(0, empParams.quakeRadius ?? 0) * context.rules.combatDistanceScale
            : 0;

        const quakeEffectSeconds = quakeBase > 0 ? ZC_QUAKE_STRIKE_SECONDS : 0;

        const aimedIndex = bulletNumExtra > 0 && projectileCount > 1
            ? (projectileCount % 2 === 1 ? (projectileCount - 1) / 2 : projectileCount - 1)
            : -1;
        for (let index = 0; index < projectileCount; index += 1) {
            const projectileEvent = index === 0 ? event : { ...event, id: state.nextCombatEventId++ };

            const spreadTable = (empParams ? Math.max(0, empParams.projectileSpreadDeg ?? 0) : 0)
                || (patch.bulletAngleFlat ?? 0);

            const fullCircle = spreadTable >= 359.999 && projectileCount > 1;
            const halfSpan = spreadTable > 0 && projectileCount > 1 && !fullCircle
                ? (spreadTable * Math.PI / 180) / 2
                : 0;
            const spread = projectileCount > 1
                ? (index === aimedIndex ? 0 : (index / (projectileCount - 1)) * 2 - 1)
                : 0;
            const aim = length > 0 ? Math.atan2(dy, dx) : unit.facingRadians;
            const heading = fullCircle
                ? aim + index * (Math.PI * 2 / projectileCount)
                : aim + spread * halfSpan;
            const dirX = length > 0 || halfSpan > 0 || fullCircle ? Math.cos(heading) : Math.cos(unit.facingRadians);
            const dirY = length > 0 || halfSpan > 0 || fullCircle ? Math.sin(heading) : Math.sin(unit.facingRadians);

            const fanned = length > 0 && (halfSpan > 0 || fullCircle);
            const bulletToX = fanned ? from.x + dirX * length : projectileEvent.toX;
            const bulletToY = fanned ? from.y + dirY * length : projectileEvent.toY;

            const bulletScale = zcBulletDamageScale(index, baseProjectileCount, bulletFalloff);
            const usesLegacyDamage = legacy.hasDamageFormula && !lance;
            const baseDamage = (usesLegacyDamage
                ? legacy.damage * criticalMultiplier
                : ZCCombatSystem.unitDamageBase(unit, definition, bonuses, context.rules,
                    skillDamageRate * damageRateMultiplier * lanceDamageRate)
                    * (unit.attackMultiplier ?? 1) * criticalMultiplier) * bulletScale;
            if (ZCDC_LOG_DAMAGE_FLOAT) {
                console.info('[伤害飘字][弹道出手]', {
                    ...this.attackLogFields(unit, definition, context),
                    projectileId: projectileEvent.id, skillId: activeProfile.skillId, skillName: activeProfile.name,
                    skillDamageRate, damageRateMultiplier, lanceDamageRate, criticalMultiplier, bulletScale,
                    legacyDamage: usesLegacyDamage ? legacy.damage : undefined, baseDamage,
                });
            }

            const splitDelay = index >= baseProjectileCount
                ? (index - baseProjectileCount + 1) * ZC_BULLET_SPLIT_DELAY_SECONDS
                : 0;
            state.projectiles.push({
                ...projectileEvent, type: ZCCombatEventType.Projectile, targetKind: target.kind, targetId: target.id,
                sourceCardId: unit.cardId,
                toX: bulletToX,
                toY: bulletToY,

                baseDamage,
                x: from.x, y: from.y, previousX: from.x, previousY: from.y,
                velocityX: dirX * speed,
                velocityY: dirY * speed,

                startedAt: projectileEvent.startedAt + splitDelay,

                durationSeconds: projectileSeconds,
                collisionRadius: (activeProfile.collisionRadius ?? 3)
                    * context.rules.combatDistanceScale * bulletSizeScale,

                sizeScale: bulletSizeScale,

                ...allyHeal,
                canHitAir: definition.canAttackAir,

                zoneDuration: activeProfile.durationSeconds ?? 0,
                zoneWaves: Math.max(1, activeProfile.waves ?? 1),
                zoneSlow: activeProfile.slowRatio ?? 0,
                zoneDamage: empowered && parameters && parameters.explosionDamageRate != null
                    ? this.unitDamage(context, unit, this.targetOwner(state, target, context), target.cardId,
                        parameters.explosionDamageRate,
                        target.kind === ZCCombatTargetKind.Unit ? target.id : undefined) * criticalMultiplier
                    : undefined,
                remainingPierces: lance

                    ? Math.max(0, Math.floor(
                        ((parameters ? parameters.lancePierceCount : undefined) ?? ZC_COMBAT_DEFAULTS.lance.pierceCount) - 1))
                    : empowered
                    ? Math.max(0, Math.floor((parameters ? parameters.pierceCount : undefined) ?? 0))

                    : Math.max(0, Math.floor((parameters ? parameters.normalPierceCount : undefined) ?? 0)),

                pierceFalloff: lance
                    ? Math.max(0, Math.min(1,
                        (parameters ? parameters.lancePierceFalloff : undefined) ?? ZC_COMBAT_DEFAULTS.lance.pierceFalloff))
                    : empowered
                    ? Math.max(0, Math.min(1, (parameters ? parameters.pierceFalloff : undefined) ?? 0))
                    : Math.max(0, Math.min(1, (parameters ? parameters.normalPierceFalloff : undefined) ?? 0)),
                hitUnitIds: [],
                executeChance: Math.max(0, Math.min(1,
                    (empParams ? empParams.executeChance : undefined)
                    ?? legacy.executeChance ?? 0)),
                criticalHit,
                onHitStatusId,
                legacyBuffs: [...legacyTargetBuffs],

                splashRadius: legacyAreaRadius > 0
                    ? legacyAreaRadius
                    : (empowered ? 0 : (parameters ? (parameters.splashRadius ?? 0) : 0) * context.rules.combatDistanceScale) || undefined,
                splashDamageRate: legacyAreaRadius > 0
                    ? undefined
                    : (empowered ? undefined : (parameters ? parameters.splashDamageRate : undefined)),

                splashFalloff: legacyAreaRadius > 0
                    ? undefined
                    : (empowered ? undefined : (parameters ? parameters.splashFalloff : undefined)),

                impactEffectPrefabPath: burstImpactPrefab,
                burstRadius: burstRadius > 0 ? burstRadius : undefined,
                burstDamage: burstBase > 0 ? burstBase : undefined,
                burstSecondDamage: burstSecondBase > 0 ? burstSecondBase : undefined,
                burstSecondDelay: burstSecondBase > 0 ? burstSecondDelay : undefined,
                burstEffectSeconds: burstEffectSeconds > 0 ? burstEffectSeconds : undefined,

                quakeDamage: quakeBase > 0 ? quakeBase : undefined,
                quakeRadius: quakeRadius > 0 ? quakeRadius : undefined,
                quakeEffectSeconds: quakeEffectSeconds > 0 ? quakeEffectSeconds : undefined,
            });
        }
    }

    private static createAttackGroundZones(
        state: ZCSnapshot, unit: ZCUnitState, attack: IZCPreparedAttack, context: IZCAttackResolutionContext,
    ): void {
        const { target, activeProfile, profile, empowered, skillRuntime, criticalMultiplier, damage,
            floatTextKind, onHitStatusId, effectiveAreaRadius, from, event } = attack;
        const skillParams = skillRuntime ? skillRuntime.parameters : undefined;
        const durationSeconds = activeProfile.durationSeconds ?? 0;
        const waves = Math.max(1, activeProfile.waves ?? 1);
        const slowRatio = empowered
            ? Math.max(0, Math.min(1, (skillParams ? skillParams.slowRatio : undefined) ?? activeProfile.slowRatio ?? 0))
            : activeProfile.slowRatio ?? 0;
        const areaRadius = effectiveAreaRadius;

        const zoneSelfCenteredEarly = skillParams ? (skillParams.zoneSelfCentered ?? 0) > 0 : false;
        const zoneMovingEarly = empowered && skillParams ? (skillParams.zoneMoveSpeed ?? 0) > 0 : false;
        if (!zoneMovingEarly && !zoneSelfCenteredEarly && target.kind !== ZCCombatTargetKind.Unit) {
            if (zcSkillCastWatched(unit.unitId)) {
                skillCastLogChanging(`ground-zone-target:${unit.id}`, '施法',
                    `${unit.unitId}#${unit.id} 区域技能没有敌方单位目标（目标 = ${target.kind}#${target.id}）`
                    + ` ⇒ 不建区域、不结算；命中状态与伤害一并不发`);
            }
            return;
        }

        const waveInterval = durationSeconds / waves;

        if (onHitStatusId && target.kind === ZCCombatTargetKind.Unit) {
            const zoneTarget = context.unitById.get(target.id);
            if (zoneTarget) context.applyHitStatus(zoneTarget, onHitStatusId, unit.id);
        }
        const zoneCount = empowered && skillParams ? Math.max(1, Math.round(skillParams.zoneCount ?? 1)) : 1;
        const expireDamage = empowered && skillParams && skillParams.expireDamageRate != null
            ? this.unitDamage(context, unit, this.targetOwner(state, target, context), target.cardId,
                skillParams.expireDamageRate,
                target.kind === ZCCombatTargetKind.Unit ? target.id : undefined) * criticalMultiplier
            : 0;

        const moveSpeed = empowered && skillParams ? Math.max(0, skillParams.zoneMoveSpeed ?? 0) : 0;
        const moving = moveSpeed > 0;
        const movingDuration = moving && skillParams ? Math.max(0, skillParams.zoneDuration ?? durationSeconds) : durationSeconds;

        const movingInterval = skillParams ? Math.max(0.05, skillParams.zoneWaveInterval ?? 0.15) : 0.15;
        const movingWaves = Math.max(1, Math.ceil(movingDuration / movingInterval));
        const maxHits = moving && skillParams ? Math.max(0, Math.round(skillParams.zoneMaxHits ?? 0)) : 0;
        const spawnSpread = skillParams ? Math.max(0, skillParams.zoneSpreadDeg ?? 0) * Math.PI / 180 : 0;

        const axis = moving ? unit.facingRadians : Math.atan2(target.y - from.y, target.x - from.x);

        const selfCentered = !moving && skillParams && (skillParams.zoneSelfCentered ?? 0) > 0;

        const spawnForward = moving && skillParams
            ? Math.max(0, skillParams.zoneSpawnForward ?? 0) * context.rules.combatDistanceScale
            : 0;

        const approachSpeed = moving && skillParams
            ? Math.max(0, skillParams.zoneApproachSpeed ?? 0) * context.rules.combatDistanceScale
            : 0;
        const sprintRange = skillParams ? Math.max(0, skillParams.zoneSprintRange ?? 0) * context.rules.combatDistanceScale : 0;

        const expireFx = moving ? zcZoneExpireFxOf(unit.unitId) : null;
        context.emitAudioCue?.(
            unit,
            event.empowered || activeProfile.skillId !== profile.skillId
                ? ZCCombatAudioCue.Skill
                : ZCCombatAudioCue.Attack,
        );
        for (let index = 0; index < zoneCount; index += 1) {

            const fanOffset = zoneCount === 1 ? 0 : ((index / (zoneCount - 1)) * 2 - 1) * spawnSpread / 2;
            const angle = moving ? axis + fanOffset
                : (zoneCount === 1 ? 0 : unit.facingRadians + Math.PI * 2 * index / zoneCount);
            const offset = zoneCount === 1 || moving || selfCentered ? 0 : areaRadius * .45;

            const zoneX = moving
                ? from.x + Math.cos(angle) * spawnForward
                : (selfCentered ? from.x : target.x + Math.cos(angle) * offset);
            const zoneY = moving
                ? from.y + Math.sin(angle) * spawnForward
                : (selfCentered ? from.y : target.y + Math.sin(angle) * offset);
            state.groundZones.push({

                x: zoneX,
                y: zoneY,
                radius: areaRadius,
                owner: unit.owner,
                sourceUnitId: unit.id,
                skillId: event.skillId,
                skillName: event.skillName,
                effectPrefabPath: event.effectPrefabPath ?? null,
                remainingSeconds: movingDuration,
                wavesLeft: moving ? movingWaves : waves,
                nextWaveAt: state.elapsedSeconds,
                waveInterval: moving ? movingInterval : waveInterval,
                damage,
                floatTextKind,
                slowRatio,
                expireDamage,
                expireStatusId: expireDamage > 0 ? 'freeze' : undefined,
                expireStatusDuration: Math.max(0, skillParams ? (skillParams.freezeDuration ?? 0) : 0),

                moveVelocityX: moving ? Math.cos(angle) * moveSpeed * context.rules.combatDistanceScale : undefined,
                moveVelocityY: moving ? Math.sin(angle) * moveSpeed * context.rules.combatDistanceScale : undefined,
                hitUnitIds: maxHits > 0 ? [] : undefined,
                maxHits: maxHits > 0 ? maxHits : undefined,

                damageFalloff: moving
                    ? Math.max(0, Math.min(1, (skillParams ? skillParams.zoneDamageFalloff : undefined) ?? 0)) || undefined
                    : undefined,

                holdVisual: moving && skillParams && (skillParams.zoneHoldVisual ?? 0) > 0 ? true : undefined,

                growSeconds: moving
                    ? Math.max(0, (skillParams ? skillParams.zoneGrowSeconds : undefined) ?? 0) || undefined
                    : undefined,

                approachSpeed: approachSpeed > 0 ? approachSpeed : undefined,

                approachTargetId: approachSpeed > 0 && target.kind === ZCCombatTargetKind.Unit ? target.id : undefined,
                sprintRange: approachSpeed > 0 ? sprintRange : undefined,
                sprintSpeed: approachSpeed > 0 ? moveSpeed * context.rules.combatDistanceScale : undefined,
                sprinting: approachSpeed > 0 ? false : undefined,

                expirePrefabPath: expireFx ? expireFx.prefabPath : undefined,
                expireFxSeconds: expireFx ? expireFx.fxSeconds : undefined,
                expireEffectScale: expireFx ? expireFx.effectScale : undefined,
            });

            if (zcRangeRingEnabledForUnit(unit.unitId)) {
                const distanceScale = Math.max(1e-6, context.rules.combatDistanceScale);
                pushSkillRangeRingEvent(state, {
                    x: zoneX,
                    y: zoneY,
                    logicRadius: areaRadius / distanceScale,
                    worldRadius: areaRadius,
                    seconds: moving ? movingDuration : durationSeconds,
                    owner: unit.owner,
                    sourceUnitId: unit.id,
                    skillId: event.skillId,
                    skillName: event.skillName,
                });
            }
        }
    }

    private static resolveImmediateAttack(
        state: ZCSnapshot, unit: ZCUnitState, attack: IZCPreparedAttack, context: IZCAttackResolutionContext,
    ): void {
        const { target, activeProfile, profile, lance, empowered, skillRuntime, legacy, legacyTargetBuffs,
            floatTextKind, onHitStatusId, damage, legacyAreaRadius, event, skillDamageRate, criticalMultiplier } = attack;
        const skillParams = skillRuntime ? skillRuntime.parameters : undefined;
        const areaRadius = attack.effectiveAreaRadius;

        state.combatEvents.push(event);

        this.pushImpactEffect(state, event, lance ? activeProfile : profile);
        if (target.kind === ZCCombatTargetKind.Unit) {
            const targetUnit = context.unitById.get(target.id) ?? null;
            if (targetUnit) {
                const hitText = context.damageUnit(targetUnit, damage, {
                    owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind,
                });
                this.applyLifesteal(unit, hitText, context);
                context.tryExecuteUnit(targetUnit,
                    (empowered && skillParams ? skillParams.executeChance : undefined) ?? legacy.executeChance,
                    unit.owner, unit.id, hitText);
                context.applyHitStatus(targetUnit, onHitStatusId, unit.id);
                context.applyLegacyBuffs(targetUnit, legacyTargetBuffs, unit.id);

                const comboHits = this.extraHitCountForUnit(unit, context);
                if (comboHits > 0) {
                    const comboDamage = Math.round(damage * this.comboDamageMultiplierOf(
                        unit, event.skillId, comboHits, context));
                    if (comboDamage > 0) {
                        context.damageUnit(targetUnit, comboDamage, {
                            owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id,
                            floatTextKind: ZCCombatFloatTextKind.Damage, ranged: activeProfile.mode === ZCCombatEventType.Area,
                        });
                    }
                }
            }
        } else if (target.kind === ZCCombatTargetKind.Wall) {
            const targetWall = this.hex(state, target.id);
            if (targetWall) context.damageWall(unit, targetWall, damage);
        } else {
            const targetBuilding = this.hex(state, target.id);
            if (targetBuilding) context.damageBuilding(unit, targetBuilding, damage);
        }
        if ((activeProfile.mode === ZCCombatEventType.Area || legacyAreaRadius > 0) && areaRadius > 0) {
            const targetHexId = context.geometry.hexIdAt(target.x, target.y);
            const radiusHex = targetHexId === null ? 0 : Math.ceil(areaRadius / HEX_GRID_LOGICAL_ROW_STEP) + 1;
            const splashCandidates = targetHexId === null ? [] : context.unitsInRadius(targetHexId, radiusHex);
            for (const splash of splashCandidates) {
                if ((target.kind === ZCCombatTargetKind.Unit && splash.id === target.id) || sameSide(context, splash.owner, unit.owner) || splash.battleState === ZCUnitBattleState.Dead || splash.hp <= 0) continue;
                const pos = context.unitPosition(splash);
                if (distance(target.x, target.y, pos.x, pos.y) <= areaRadius) {
                    const splashCounterMultiplier = this.counterMultiplierFor(unit, splash.owner, splash.cardId, context, splash.id);
                    const splashDamage = Math.round(this.unitDamage(context, unit, splash.owner, splash.cardId, skillDamageRate, splash.id) * criticalMultiplier);
                    const splashFloatKind = damageFloatTextKind(criticalMultiplier > 1, splashCounterMultiplier);
                    const hitText = context.damageUnit(splash, splashDamage, {
                        owner: unit.owner, kind: ZCDamageSourceKind.Unit, unitId: unit.id, floatTextKind: splashFloatKind, ranged: true,
                    });
                    this.applyLifesteal(unit, hitText, context, this.lifestealSpreadRateOf(unit, context));
                    context.tryExecuteUnit(splash, empowered && skillParams ? skillParams.executeChance : undefined,
                        unit.owner, unit.id, hitText);
                    context.applyHitStatus(splash, activeProfile.onHitStatusId, unit.id);
                    context.applyLegacyBuffs(splash, legacyTargetBuffs, unit.id);
                }
            }
        }
    }

    static sendBurstShot(state: ZCSnapshot, unit: ZCUnitState, context: IZCAttackResolutionContext): void {
        const target = context.currentTarget(unit);
        if (!target) return;
        const definition = context.effectiveDefinition(unit);
        const profile = definition.attackProfile;
        const skillRuntime = this.skillRuntimeOf(unit, profile.skillId, context);
        const damageRate = Math.max(0, unit.burstDamageRate ?? 1);
        const criticalMultiplier = this.criticalMultiplier(unit, context);
        const bonuses = context.deckBonuses[unit.owner];
        const from = context.unitPosition(unit);
        const dx = target.x - from.x;
        const dy = target.y - from.y;
        const length = Math.hypot(dx, dy);
        const heading = length > 0 ? Math.atan2(dy, dx) : unit.facingRadians;
        const speed = profile.projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed;
        const skillId = profile.skillId;

        const patch = this.unitStatPatchOf(unit, context);
        const damageRateMultiplier = Math.max(0, 1 + (patch.damageRatePct ?? 0) / 100);
        const skillDamagePct = patch.skillDamagePct ?? 0;
        const skillDamageMultiplier = Math.max(0, 1 + skillDamagePct / 100);
        const baseDamage = ZCCombatSystem.unitDamageBase(unit, definition, bonuses, context.rules,
            damageRate * damageRateMultiplier * skillDamageMultiplier)
            * (unit.attackMultiplier ?? 1) * criticalMultiplier;
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][弹道出手]', {
                ...this.attackLogFields(unit, definition, context),
                projectileId: state.nextCombatEventId, skillId, skillName: profile.name,
                skillDamageRate: damageRate, damageRateMultiplier, skillDamagePct, skillDamageMultiplier,
                criticalMultiplier, baseDamage,
            });
        }
        state.projectiles.push({
            id: state.nextCombatEventId++,
            type: ZCCombatEventType.Projectile,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
            skillId,
            skillName: profile.name,
            effectKey: profile.effectKey ?? null,
            projectileKey: profile.projectileKey ?? null,
            effectPrefabPath: profile.effectPrefabPath ?? null,
            fromX: from.x,
            fromY: from.y,
            toX: target.x,
            toY: target.y,
            radius: 0,
            damage: Math.round(baseDamage),
            empowered: true,
            startedAt: state.elapsedSeconds,
            durationSeconds: ZCCombatSystem.attackTravelSeconds(
                ZCCombatEventType.Projectile, distance(from.x, from.y, target.x, target.y), speed,
                ZC_PROJECTILE_MISS_DISTANCE),
            targetKind: ZCCombatTargetKind.Unit,
            targetId: target.id,
            sourceCardId: unit.cardId,
            baseDamage,
            x: from.x, y: from.y, previousX: from.x, previousY: from.y,
            velocityX: Math.cos(heading) * speed,
            velocityY: Math.sin(heading) * speed,
            collisionRadius: (profile.collisionRadius ?? 3) * context.rules.combatDistanceScale,
            canHitAir: definition.canAttackAir,
            zoneDuration: 0,
            zoneWaves: 1,
            zoneSlow: 0,
            remainingPierces: 0,
            hitUnitIds: [],
            executeChance: 0,
            criticalHit: criticalMultiplier > 1,
            onHitStatusId: (skillRuntime ? skillRuntime.statusId : undefined) ?? profile.onHitStatusId,
            legacyBuffs: [],
        });
    }

    static resolveProjectileHit(state: ZCSnapshot, projectile: ZCProjectileState, target: ZCCombatTarget,
        context: IZCAttackResolutionContext): void {
        const targetOwner = this.targetOwner(state, target, context);

        const quakeBase = projectile.quakeDamage ?? 0;
        const isQuakeHit = quakeBase > 0 && target.kind === ZCCombatTargetKind.Unit
            && (projectile.hitUnitIds?.length ?? 0) === 0;
        const multiplier = this.projectileCounterMultiplier(projectile, targetOwner, target.cardId, context,
            target.kind === ZCCombatTargetKind.Unit ? target.id : undefined);

        const damage = Math.round((isQuakeHit ? quakeBase : projectile.baseDamage) * multiplier);
        const floatTextKind = damageFloatTextKind(projectile.criticalHit === true, multiplier);
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][弹道命中]', {
                projectileId: projectile.id, sourceId: projectile.sourceUnitId, skillId: projectile.skillId,
                targetKind: target.kind, targetId: target.id, baseDamage: projectile.baseDamage,
                quakeDamage: quakeBase, quakeHit: isQuakeHit,
                counterMultiplier: multiplier, pierceFalloff: projectile.pierceFalloff ?? 0, damage, floatTextKind,
            });
        }

        const sender: IZCStructureDamageSource = {
            id: projectile.sourceUnitId, owner: projectile.owner, freeX: projectile.x, freeY: projectile.y,
        };

        const shooter = context.unitById.get(projectile.sourceUnitId);

        const extraHits = this.extraHitCountOf(projectile, context);
        if (target.kind === ZCCombatTargetKind.Unit) {
            const unit = context.unitById.get(target.id);
            if (unit) {
                const hitText = context.damageUnit(unit, damage, {
                    owner: projectile.owner, kind: projectile.sourceUnitId === 0 ? ZCDamageSourceKind.Building : ZCDamageSourceKind.Unit,
                    unitId: projectile.sourceUnitId,
                    projectileId: projectile.id, floatTextKind, ranged: true,

                    ...(projectile.attackerTrait ? { attackerTrait: projectile.attackerTrait } : {}),
                });
                if (shooter) this.applyLifesteal(shooter, hitText, context);
                if (extraHits > 0) {

                    const comboTotal = this.comboDamageMultiplierOf(
                        shooter, projectile.skillId, extraHits, context);
                    const comboDamage = Math.round(damage * comboTotal);
                    if (comboDamage > 0) {
                        context.damageUnit(unit, comboDamage, {
                            owner: projectile.owner, kind: ZCDamageSourceKind.Unit, unitId: projectile.sourceUnitId,
                            floatTextKind: ZCCombatFloatTextKind.Damage, ranged: true,
                        });
                    }
                }
                context.tryExecuteUnit(unit, projectile.executeChance, projectile.owner, projectile.sourceUnitId, hitText);
                context.applyHitStatus(unit, projectile.onHitStatusId, projectile.sourceUnitId);
                context.applyLegacyBuffs(unit, projectile.legacyBuffs ?? [], projectile.sourceUnitId);
            }
        } else {
            const hex = this.hex(state, target.id);
            if (hex) {
                if (target.kind === ZCCombatTargetKind.Wall) context.damageWall(sender, hex, damage);
                else context.damageBuilding(sender, hex, damage);
            }
        }

        if (isQuakeHit) {
            const quakeRadius = projectile.quakeRadius ?? 0;
            if (quakeRadius > 0) {
                const quakeHexId = context.geometry.hexIdAt(projectile.x, projectile.y);
                const quakeHexRadius = quakeHexId == null
                    ? 0 : Math.ceil(quakeRadius / HEX_GRID_LOGICAL_ROW_STEP) + 1;
                const quakeCandidates = quakeHexId == null ? [] : context.unitsInRadius(quakeHexId, quakeHexRadius);
                for (const victim of quakeCandidates) {
                    if (victim.id === target.id) continue;
                    if (sameSide(context, victim.owner, projectile.owner) || victim.battleState === ZCUnitBattleState.Dead || victim.hp <= 0) continue;
                    const position = context.unitPosition(victim);
                    if (distance(projectile.x, projectile.y, position.x, position.y) > quakeRadius) continue;

                    const quakeMultiplier = this.projectileCounterMultiplier(
                        projectile, victim.owner, victim.cardId, context, victim.id);
                    const quakeDamage = Math.round(quakeBase * quakeMultiplier);
                    if (ZCDC_LOG_DAMAGE_FLOAT) {
                        console.info('[伤害飘字][首目标落点圆]', {
                            projectileId: projectile.id, sourceId: projectile.sourceUnitId, targetId: victim.id,
                            base: quakeBase, counterMultiplier: quakeMultiplier, damage: quakeDamage,
                        });
                    }
                    const quakeText = context.damageUnit(victim, quakeDamage, {
                        owner: projectile.owner,
                        kind: ZCDamageSourceKind.Unit,
                        unitId: projectile.sourceUnitId,
                        projectileId: projectile.id,
                        floatTextKind: damageFloatTextKind(projectile.criticalHit === true, quakeMultiplier),
                        ranged: true,
                    });
                    if (shooter) this.applyLifesteal(shooter, quakeText, context, this.lifestealSpreadRateOf(shooter, context));
                    context.tryExecuteUnit(victim, projectile.executeChance, projectile.owner,
                        projectile.sourceUnitId, quakeText);
                    context.applyHitStatus(victim, projectile.onHitStatusId, projectile.sourceUnitId);
                }
            }
            const quakeSeconds = projectile.quakeEffectSeconds ?? 0;
            if (quakeSeconds > 0) {

                pushQuakeStrikeVisualEvent(state, projectile.x, projectile.y, state.elapsedSeconds, {
                    owner: projectile.owner,
                    sourceUnitId: projectile.sourceUnitId,
                    skillId: projectile.skillId,
                    skillName: projectile.skillName,
                });
            }
        }
        if ((projectile.splashRadius ?? 0) > 0) {
            const centerHexId = context.geometry.hexIdAt(projectile.x, projectile.y);
            const radius = projectile.splashRadius ?? 0;
            const radiusHex = centerHexId == null ? 0 : Math.ceil(radius / HEX_GRID_LOGICAL_ROW_STEP) + 1;
            const candidates = centerHexId == null ? [] : context.unitsInRadius(centerHexId, radiusHex);

            const splashFalloff = Math.max(0, Math.min(1, projectile.splashFalloff ?? 0));
            const splashTargets: { unit: ZCUnitState; distance: number }[] = [];
            for (const splash of candidates) {
                if ((target.kind === ZCCombatTargetKind.Unit && splash.id === target.id)
                    || sameSide(context, splash.owner, projectile.owner) || splash.battleState === ZCUnitBattleState.Dead || splash.hp <= 0) continue;
                const position = context.unitPosition(splash);
                const gap = distance(projectile.x, projectile.y, position.x, position.y);
                if (gap > radius) continue;
                splashTargets.push({ unit: splash, distance: gap });
            }
            splashTargets.sort((a, b) => a.distance - b.distance);
            for (let index = 0; index < splashTargets.length; index += 1) {
                const splash = splashTargets[index].unit;
                const splashMultiplier = this.projectileCounterMultiplier(
                    projectile, splash.owner, splash.cardId, context, splash.id);
                const splashDamage = Math.round(projectile.baseDamage * splashMultiplier
                    * (projectile.splashDamageRate ?? 1) * Math.pow(1 - splashFalloff, index));
                if (ZCDC_LOG_DAMAGE_FLOAT) {
                    console.info('[伤害飘字][弹道溅射]', {
                        projectileId: projectile.id, sourceId: projectile.sourceUnitId, targetId: splash.id,
                        baseDamage: projectile.baseDamage, counterMultiplier: splashMultiplier,
                        splashDamageRate: projectile.splashDamageRate ?? 1, splashFalloff, index, damage: splashDamage,
                    });
                }
                const splashText = context.damageUnit(splash, splashDamage, {
                    owner: projectile.owner,
                    kind: ZCDamageSourceKind.Unit,
                    unitId: projectile.sourceUnitId,
                    projectileId: projectile.id,
                    floatTextKind: damageFloatTextKind(projectile.criticalHit === true, splashMultiplier),
                    ranged: true,

                    ...(projectile.attackerTrait ? { attackerTrait: projectile.attackerTrait } : {}),
                });
                if (shooter) this.applyLifesteal(shooter, splashText, context, this.lifestealSpreadRateOf(shooter, context));
                context.tryExecuteUnit(splash, projectile.executeChance, projectile.owner, projectile.sourceUnitId, splashText);
                context.applyHitStatus(splash, projectile.onHitStatusId, projectile.sourceUnitId);
                context.applyLegacyBuffs(splash, projectile.legacyBuffs ?? [], projectile.sourceUnitId);
            }
        }

        const hurricaneRadius = projectile.hurricaneRadius ?? 0;
        if (hurricaneRadius > 0) {
            const hurricaneSeconds = Math.max(0, projectile.hurricaneSeconds ?? 0);
            state.groundZones.push({
                x: projectile.x,
                y: projectile.y,
                radius: hurricaneRadius,
                owner: projectile.owner,
                sourceUnitId: projectile.sourceUnitId,
                skillId: projectile.skillId,
                skillName: projectile.skillName,
                effectPrefabPath: projectile.hurricanePrefabPath ?? ZC_EFFECT_PATHS.windHurricane,
                remainingSeconds: hurricaneSeconds,

                wavesLeft: Math.max(1, Math.round(hurricaneSeconds / ZC_EFFECT_TUNING.hurricaneTouchSeconds)),
                nextWaveAt: state.elapsedSeconds,
                waveInterval: ZC_EFFECT_TUNING.hurricaneTouchSeconds,
                damage: Math.max(0, projectile.hurricaneDamage ?? 0),
                slowRatio: 0,
                hitUnitIds: [],
                hitOncePerUnit: true,
                holdVisual: true,
            });
        }

        const burstRadius = projectile.burstRadius ?? 0;
        if (burstRadius > 0 && (projectile.burstDamage ?? 0) > 0) {
            const burstHexId = context.geometry.hexIdAt(projectile.x, projectile.y);
            const burstHexRadius = burstHexId == null
                ? 0 : Math.ceil(burstRadius / HEX_GRID_LOGICAL_ROW_STEP) + 1;
            const burstCandidates = burstHexId == null ? [] : context.unitsInRadius(burstHexId, burstHexRadius);
            for (const victim of burstCandidates) {
                if (sameSide(context, victim.owner, projectile.owner) || victim.battleState === ZCUnitBattleState.Dead || victim.hp <= 0) continue;
                const position = context.unitPosition(victim);
                if (distance(projectile.x, projectile.y, position.x, position.y) > burstRadius) continue;
                const burstMultiplier = this.projectileCounterMultiplier(
                    projectile, victim.owner, victim.cardId, context, victim.id);
                const burstDamage = Math.round((projectile.burstDamage ?? 0) * burstMultiplier);
                if (ZCDC_LOG_DAMAGE_FLOAT) {
                    console.info('[伤害飘字][弹道爆炸]', {
                        projectileId: projectile.id, sourceId: projectile.sourceUnitId, targetId: victim.id,
                        baseDamage: projectile.burstDamage ?? 0, counterMultiplier: burstMultiplier, damage: burstDamage,
                    });
                }
                const burstText = context.damageUnit(victim,
                    burstDamage, {
                        owner: projectile.owner,
                        kind: ZCDamageSourceKind.Unit,
                        unitId: projectile.sourceUnitId,
                        projectileId: projectile.id,
                        floatTextKind: damageFloatTextKind(projectile.criticalHit === true, burstMultiplier),
                        ranged: true,
                    });
                if (shooter) this.applyLifesteal(shooter, burstText, context, this.lifestealSpreadRateOf(shooter, context));
                context.tryExecuteUnit(victim, projectile.executeChance, projectile.owner,
                    projectile.sourceUnitId, burstText);
            }
            const secondDamage = projectile.burstSecondDamage ?? 0;
            if (secondDamage > 0) {
                const delay = Math.max(0, projectile.burstSecondDelay ?? 0);
                state.groundZones.push({
                    x: projectile.x,
                    y: projectile.y,
                    radius: burstRadius,
                    owner: projectile.owner,
                    sourceUnitId: projectile.sourceUnitId,
                    skillId: projectile.skillId,
                    skillName: projectile.skillName,
                    effectPrefabPath: null,

                    remainingSeconds: delay + 0.3,
                    wavesLeft: 1,
                    nextWaveAt: state.elapsedSeconds + delay,
                    waveInterval: Math.max(0.05, delay),

                    damage: Math.round(secondDamage),
                    floatTextKind,
                    slowRatio: 0,
                });
            }
        }
        state.combatEvents.push({
            id: state.nextCombatEventId++, type: ZCCombatEventType.Area, owner: projectile.owner,
            sourceUnitId: projectile.sourceUnitId, skillId: projectile.skillId, skillName: projectile.skillName,
            empowered: projectile.empowered,
            targetUnitId: target.kind === ZCCombatTargetKind.Unit ? target.id : null,
            fromX: projectile.x, fromY: projectile.y, toX: projectile.x, toY: projectile.y,

            effectPrefabPath: projectile.impactEffectPrefabPath ?? null,
            effectKey: projectile.impactEffectPrefabPath ? null : 'hit',
            projectileKey: null,

            radius: 4, damage,
            audioCue: projectile.impactEffectPrefabPath && damage > 0
                ? ZCCombatAudioCue.Explosion
                : ZCCombatAudioCue.Mute,
            startedAt: state.elapsedSeconds,

            effectScale: projectile.empowered ? ZC_EMPOWERED_FX_SCALE : undefined,
            durationSeconds: projectile.impactEffectPrefabPath
                ? (projectile.burstEffectSeconds ?? 0.5) : .18,
        });

        if ((projectile.zoneDuration ?? 0) > 0 && projectile.radius > 0) {
            const waves = Math.max(1, projectile.zoneWaves ?? 1);
            state.groundZones.push({
                x: projectile.x,
                y: projectile.y,
                radius: projectile.radius,
                owner: projectile.owner,
                sourceUnitId: projectile.sourceUnitId,
                skillId: projectile.skillId,
                skillName: projectile.skillName,
                effectPrefabPath: 'units/projectiles/普攻爆炸/普攻爆炸',
                remainingSeconds: projectile.zoneDuration ?? 0,
                wavesLeft: waves,
                nextWaveAt: state.elapsedSeconds,
                waveInterval: (projectile.zoneDuration ?? 0) / waves,
                damage: projectile.zoneDamage ?? damage,
                floatTextKind,
                slowRatio: projectile.zoneSlow ?? 0,
            });
        }
    }
}
