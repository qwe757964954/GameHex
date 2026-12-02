import { ZCModifierDomain, ZCSkillStateMode, ZCSkillTrigger, ZCStatOperation } from '../../generated/refGen/ZCConfigEnums';
import { ZC_SKILL_BEHAVIORS } from './ZCSkillBehaviors';
import type { ZCSkillBinding, ZCTypedModifier } from './ZCStatSchema';

/**
 * 技能目标范围模式：Range 限半径，All 全场。
*/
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
    /**
     * 开局常驻状态配置（passive_status），在单位出生时施加给自身且不随攻击命中触发。
    */
    passiveStatusId?: string;
    /**
     * 并入本袋的全部 behaviorKey。同一 `${unitId}:${pvpSkillId}` 袋会并进同一单位的多条技能链
     * （被动参数行 + 各主动技），触发系统按它汇总车道位，不再按参数键前缀反推。
     * 缺省 = 只有 `behaviorKey` 一条（旧构造点与测试夹具）。
    */
    behaviorKeys?: readonly string[];
}

/**
 * 强化攻击未解锁标记键名：写在普攻参数袋 parameters 中且值为 1 时，
 * 该单位本次对局跳过 empoweredSkillId，按普通普攻结算。
*/
export const ZC_EMPOWERED_LOCK_PARAM = 'zcEmpoweredLocked';

/** 允许把 `pvpSkillPlan` 行直接喂进注册表：计划没有 `legacySkillId`，只借行为/参数/状态三样。*/
export interface ZCSkillRuntimePlanLike {
    pvpSkillId: number;
    targetUnitId: string;
    behaviorKey?: string | null;
    trigger?: string | null;
    stateMode?: ZCSkillStateMode | null;
    statusId?: string | null;
}


type ZCSkillRuntimeBinding = Omit<ZCSkillBinding, 'legacySkillId' | 'enabled' | 'trigger'>
    & Partial<Pick<ZCSkillBinding, 'legacySkillId' | 'enabled' | 'trigger'>>;

/**
 * 技能行为注册表只接受显式处理器（白名单见 ZCSkillBehaviors）。
 */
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

    /**
     * 同一技能允许多行 parameterKey。每行只消费自己声明的旧字段，避免同一武将的
     * 火船撞击/爆炸、冰雕冻结/消失伤害等参数互相覆盖。
    */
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
                //  2026-10-29：把状态 id 透传到运行时。此前这里只吐 `parameters`，而
                //  `ZCAttackResolutionSystem.sendAttack` 早就在读 `skillRuntime?.statusId`，
                //  结果是「计划行按等级挂命中减益」永远不生效（只认 profile 上那个定死的 onHitStatusId）。
                //  缺省 undefined ⇒ 所有既有行行为不变。
                ...runtimeStatusOf(first),
            });
        }
        return result;
    }
}

/** 从绑定行/计划行上取两种状态 id；`passive_status` 走常驻槽，其余走命中槽。*/
function runtimeStatusOf(binding: ZCSkillRuntimeBinding): Pick<ZCSkillRuntimeDefinition, 'statusId' | 'passiveStatusId'> {
    const statusId = typeof binding.statusId === 'string' && binding.statusId.trim()
        ? binding.statusId.trim() : undefined;
    if (!statusId) return {};
    return binding.behaviorKey === 'passive_status'
        ? { passiveStatusId: statusId }
        : { statusId };
}

/** 运行时 lane 仍保留表内可读键名，供诊断与旧构造点比对。*/
function skillTriggerLaneOf(trigger: ZCSkillTrigger): string {
    if (trigger === ZCSkillTrigger.everyNAttacks) return 'every_n_attacks';
    if (trigger === ZCSkillTrigger.everySeconds) return 'every_seconds';
    return 'none';
}

/**
 * 把一条计划行的 behaviorKey 并进袋的键集合。运行时对象编译后不再变，
 * 触发系统以返回的冻结数组作缓存键，一袋只汇总一次车道位。
*/
export function appendZCSkillBehaviorKey(
    keys: readonly string[] | undefined,
    fallback: string,
    key: string | null | undefined,
): readonly string[] {
    const base = keys ?? Object.freeze([fallback]);
    if (!key || base.includes(key)) return base;
    return Object.freeze([...base, key]);
}

