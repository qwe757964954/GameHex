import { type ZCAttackProfile, type ZCDeckBonuses, type ZCUnitDefinition, ZCCombatEventType, ZCSkillTrigger } from '../ZCCombatCatalog';
import { ZC_COMBAT_DEFAULTS } from '../ZCCombatDefaults';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCUnitState, ZCUnitBattleState } from '../ZCGameTypes';

export const ZC_PROJECTILE_MISS_DISTANCE = 100;

export class ZCCombatSystem {

    static consumeEmpoweredAttack(
        unit: Pick<ZCUnitState, 'completedAttackCount' | 'empoweredReadyAt'>,
        profile: Pick<ZCAttackProfile, 'trigger' | 'cooldown' | 'empoweredEvery'>,
        now: number,
    ): boolean {
        const currentCount = (unit.completedAttackCount ?? 0) + 1;
        unit.completedAttackCount = currentCount;
        if (profile.trigger !== ZCSkillTrigger.everySeconds) {
            const every = profile.empoweredEvery ?? 0;
            return every > 0 && currentCount % every === 0;
        }
        const cooldown = profile.cooldown ?? 0;
        if (cooldown <= 0) return false;
        if (unit.empoweredReadyAt === undefined) {
            unit.empoweredReadyAt = now + cooldown;
            return false;
        }
        if (now < unit.empoweredReadyAt) return false;
        unit.empoweredReadyAt = now + cooldown;
        return true;
    }

    static switchState(unit: ZCUnitState, state: ZCUnitBattleState): void {
        if (unit.battleState === state) return;
        unit.battleState = state;
        unit.stateTime = 0;

        if (state !== ZCUnitBattleState.Move) delete unit.moveStall;
        if (state !== ZCUnitBattleState.MoveForward) {
            unit.marchAngle = null;
            delete unit.marchSteerHexId;
            delete unit.marchPrevHexId;
        }
        if (state !== ZCUnitBattleState.Move && state !== ZCUnitBattleState.MoveForward) {
            unit.targetHexId = null;
            unit.progress = 0;
        }
    }

    static unitDamage(
        unit: Pick<ZCUnitState, 'tier' | 'neutralReinforcement'>,
        definition: ZCUnitDefinition,
        bonuses: ZCDeckBonuses,
        counterMultiplier: number,
        rules: Readonly<ZCRuntimeRules>,
        skillDamageRate = 1,
    ): number {
        const tierMultiplier = this.unitTierAttackMultiplier(unit, rules);
        return Math.round(definition.attack * (unit.neutralReinforcement ? 1 : bonuses.unitAttackMultiplier * tierMultiplier)
            * counterMultiplier * rules.combatDamageMultiplier * skillDamageRate);
    }

    static unitDamageBase(
        unit: Pick<ZCUnitState, 'tier' | 'neutralReinforcement'>,
        definition: ZCUnitDefinition,
        bonuses: ZCDeckBonuses,
        rules: Readonly<ZCRuntimeRules>,
        skillDamageRate = 1,
    ): number {
        const tierMultiplier = this.unitTierAttackMultiplier(unit, rules);
        return definition.attack * (unit.neutralReinforcement ? 1 : bonuses.unitAttackMultiplier * tierMultiplier) * rules.combatDamageMultiplier * skillDamageRate;
    }

    static unitTierAttackMultiplier(unit: Pick<ZCUnitState, 'tier'>, rules: Readonly<ZCRuntimeRules>): number {
        return 1 + (unit.tier - 1) * rules.unitAttackPerTier;
    }

    static applyDamage(target: { hp: number }, damage: number): number {
        if (!Number.isFinite(damage) || damage <= 0 || target.hp <= 0) return 0;
        const before = target.hp;
        target.hp = Math.max(0, before - damage);
        return before - target.hp;
    }

    static attackTravelSeconds(mode: ZCCombatEventType, distance: number, projectileSpeed?: number, missDistance = 0): number {
        if (mode !== ZCCombatEventType.Projectile) return ZC_COMBAT_DEFAULTS.defaultAttackTravelSeconds;
        const travel = (Number.isFinite(distance) ? Math.max(0, distance) : 0) + Math.max(0, missDistance);
        return Math.max(1e-6, travel / (projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed));
    }
}
