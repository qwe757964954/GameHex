import { ZCModifierDomain, ZCSkillStateMode, ZCSkillTrigger, ZCStatOperation } from '../../generated/refGen/ZCConfigEnums';
import { ZC_SKILL_BEHAVIORS } from './ZCSkillBehaviors';
import type { ZCSkillBinding, ZCTypedModifier } from './ZCStatSchema';

export enum ZCSkillTargetMode {
    Range = 1,
    All = 2,
}

export interface ZCSkillRuntimeDefinition {
    unitId: string;
    skillId: number;
    behaviorKey: string;
    trigger: string;
    stateMode: ZCSkillStateMode;
    parameters: Readonly<Record<string, number>>;
    statusId?: string;
    targetSelector?: string;
    replacementSkillId?: number;
    cooldown?: number;
    maxTriggers?: number;

    passiveStatusId?: string;

    behaviorKeys?: readonly string[];
}

export const ZC_EMPOWERED_LOCK_PARAM = 'zcEmpoweredLocked';

type ZCSkillRuntimeBinding = Omit<ZCSkillBinding, 'legacySkillId' | 'enabled' | 'trigger'>
    & Partial<Pick<ZCSkillBinding, 'legacySkillId' | 'enabled' | 'trigger'>>;

export class ZCSkillRuntimeRegistry {
    private readonly handlers = new Map<string, ZCSkillStateMode>();

    constructor() {
        for (const entry of ZC_SKILL_BEHAVIORS) {
            this.register(entry.key, entry.stateMode);
        }
    }

    register(key: string, stateMode: ZCSkillStateMode): this {
        if (!key) throw new Error('[ZCSkillRuntime] behaviorKey 不能为空');
        this.handlers.set(key, stateMode);
        return this;
    }

    compile(
        binding: ZCSkillRuntimeBinding,
        modifiers: readonly ZCTypedModifier[],
    ): ZCSkillRuntimeDefinition {
        return this.compileBindings([binding], modifiers)[0];
    }

    compileBindings(
        bindings: readonly ZCSkillRuntimeBinding[],
        modifiers: readonly ZCTypedModifier[],
    ): readonly ZCSkillRuntimeDefinition[] {
        const groups = new Map<string, ZCSkillRuntimeBinding[]>();
        for (const binding of bindings) {
            const key = `${binding.targetUnitId}:${binding.pvpSkillId}`;
            const group = groups.get(key) ?? [];
            group.push(binding);
            groups.set(key, group);
        }

        const result: ZCSkillRuntimeDefinition[] = [];
        for (const group of groups.values()) {
            const first = group[0];
            const registered = this.handlers.get(first.behaviorKey);
            if (!registered) throw new Error(`[ZCSkillRuntime] 未注册 behaviorKey：${first.behaviorKey}`);
            if (first.stateMode !== registered && first.stateMode !== ZCSkillStateMode.None) {
                throw new Error(`[ZCSkillRuntime] ${first.behaviorKey} 需要 ${registered}，表中却是 ${first.stateMode}`);
            }
            for (const binding of group.slice(1)) {
                if (binding.behaviorKey !== first.behaviorKey
                    || binding.trigger !== first.trigger
                    || binding.stateMode !== first.stateMode) {
                    throw new Error(`[ZCSkillRuntime] 同一技能的行为配置不一致：${first.targetUnitId}:${first.pvpSkillId}`);
                }
            }

            const parameters: Record<string, number> = {};
            for (const binding of group) {
                for (const modifier of modifiers) {
                    if (modifier.domain !== ZCModifierDomain.Skill || modifier.targetUnitId !== binding.targetUnitId) continue;
                    if (binding.parameterKey && modifier.legacyKey !== binding.parameterKey) continue;
                    if (binding.parameterStatId && modifier.statId !== binding.parameterStatId) continue;
                    parameters[modifier.statId] = modifier.operation === ZCStatOperation.Add
                        ? (parameters[modifier.statId] ?? 0) + modifier.value
                        : modifier.value;
                }
            }
            result.push({
                unitId: first.targetUnitId,
                skillId: first.pvpSkillId,
                behaviorKey: first.behaviorKey,
                behaviorKeys: Object.freeze([first.behaviorKey]),
                trigger: skillTriggerLaneOf(first.trigger),
                stateMode: first.stateMode,
                parameters,

                ...runtimeStatusOf(first),
            });
        }
        return result;
    }
}

function runtimeStatusOf(binding: ZCSkillRuntimeBinding): Pick<ZCSkillRuntimeDefinition, 'statusId' | 'passiveStatusId'> {
    const statusId = typeof binding.statusId === 'string' && binding.statusId.trim()
        ? binding.statusId.trim() : undefined;
    if (!statusId) return {};
    return binding.behaviorKey === 'passive_status'
        ? { passiveStatusId: statusId }
        : { statusId };
}

function skillTriggerLaneOf(trigger: ZCSkillTrigger): string {
    if (trigger === ZCSkillTrigger.everyNAttacks) return 'every_n_attacks';
    if (trigger === ZCSkillTrigger.everySeconds) return 'every_seconds';
    return 'none';
}

export function appendZCSkillBehaviorKey(
    keys: readonly string[] | undefined,
    fallback: string,
    key: string | null | undefined,
): readonly string[] {
    const base = keys ?? Object.freeze([fallback]);
    if (!key || base.includes(key)) return base;
    return Object.freeze([...base, key]);
}
