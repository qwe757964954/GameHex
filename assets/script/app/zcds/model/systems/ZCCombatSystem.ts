import { type ZCAttackProfile, type ZCDeckBonuses, type ZCUnitDefinition, ZCCombatEventType, ZCSkillTrigger } from '../ZCCombatCatalog';
import { ZC_COMBAT_DEFAULTS } from '../ZCCombatDefaults';
import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';
import { type ZCUnitState, ZCUnitBattleState } from '../ZCGameTypes';

/**
 * 弹道未命中时的续飞距离（世界像素）；命中即销毁，穿透弹命中后保留穿透并在余程结束时按此延长。
*/
export const ZC_PROJECTILE_MISS_DISTANCE = 100;

/** 单次伤害与单位战斗状态的纯规则；目标选择和事件发布由模型编排。*/
export class ZCCombatSystem {
    /** 强化节拍使用绝对时刻，empoweredReadyAt 随单位快照保存。*/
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
        //  「无进展」窗口只属于一次 Move：离开 Move 就作废，免得下次进来拿着上一段的旧锚点判停滞
        //  （部队站着打了两秒再重新追击，会被误判成「一秒没挪窝」）。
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

    /**
     * 计算单次攻击伤害，skillDamageRate 为本次技能倍率（缺省 1）。
     * 入参 unit 收窄为仅读取品级与中立增援标记，便于数值工具直接复用。
    */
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

    /**
     * 远程弹道的出手伤害：技能倍率在出手时乘进 `baseDamage`，命中时只再乘克制系数。
     * 这样 `ZCProjectileState.baseDamage` 仍是「出手时的攻击属性」，不必给快照加字段。
    */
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

    /** 计算单次攻击飞行时长（秒），missDistance 仅弹道生效，缺省 0。*/
    static attackTravelSeconds(mode: ZCCombatEventType, distance: number, projectileSpeed?: number, missDistance = 0): number {
        if (mode !== ZCCombatEventType.Projectile) return ZC_COMBAT_DEFAULTS.defaultAttackTravelSeconds;
        const travel = (Number.isFinite(distance) ? Math.max(0, distance) : 0) + Math.max(0, missDistance);
        return Math.max(1e-6, travel / (projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed));
    }
}
