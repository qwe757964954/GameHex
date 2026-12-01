import type { ZCGameModel } from '../../assets/script/app/zcds/model/ZCGameModel';
import type { ZCUnitState } from '../../assets/script/app/zcds/model/ZCGameTypes';
import { ZCAttackResolutionSystem, type IZCAttackResolutionContext } from '../../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import type { IZCSkillTriggerContext } from '../../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';

export function skillRuntimeForTest(unit: ZCUnitState, context: IZCAttackResolutionContext) {
    return ZCAttackResolutionSystem.skillRuntimeOf(unit, context.effectiveDefinition(unit).attackProfile.skillId, context);
}

export function summonForTest(model: ZCGameModel, unit: ZCUnitState): boolean {
    const { skillTriggerContext } = model as unknown as { skillTriggerContext: IZCSkillTriggerContext };
    return skillTriggerContext.cast('summon_unit', unit, skillTriggerContext.runtimeOf(unit));
}
