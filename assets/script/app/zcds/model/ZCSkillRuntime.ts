import type { ZCSkillBinding, ZCSkillStateMode, ZCTypedModifier } from './ZCStatSchema';

/**
 * 技能目标范围模式：Range 限半径，All 全场。
*/
export const ZCSkillTargetMode = {
    Range: 1,
    All: 2,
} as const;

export type ZCSkillTargetMode = (typeof ZCSkillTargetMode)[keyof typeof ZCSkillTargetMode];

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


interface IZCSkillBehaviorEntry {
    readonly key: string;
    readonly stateMode: ZCSkillStateMode;
    readonly lane: string;
    readonly notes: string;
}

const ZC_SKILL_BEHAVIORS: readonly IZCSkillBehaviorEntry[] = [
    { key: 'empowered_attack', stateMode: 'counter', lane: 'attack', notes: '累计N次普攻后触发强化普攻' },
    { key: 'multi_projectile', stateMode: 'counter', lane: 'attack', notes: '累计N次普攻后散射多枚弹道' },
    { key: 'periodic_damage', stateMode: 'none', lane: 'status', notes: '状态宿主周期性持续伤害' },
    { key: 'on_hit_status', stateMode: 'none', lane: 'attack', notes: '命中目标时附带状态' },
    { key: 'skill_params', stateMode: 'none', lane: 'passive', notes: '纯数值参数载体，沿用普攻或强化结算' },
    { key: 'passive_status', stateMode: 'none', lane: 'passive', notes: '开局给自身挂载常驻状态，不混作命中减益' },
    { key: 'on_cast_end_spawn_zone', stateMode: 'none', lane: 'attack', notes: '收招阶段从施法者抛出移动区域' },
    { key: 'team_aura', stateMode: 'none', lane: 'trigger', notes: '友军常驻光环增益' },
    { key: 'team_buff', stateMode: 'none', lane: 'trigger', notes: '限时团队增益窗口' },
    { key: 'roar', stateMode: 'none', lane: 'trigger', notes: '自心圆怒吼伤害、敌方减攻与友军护盾' },
    { key: 'storm_zone', stateMode: 'none', lane: 'trigger', notes: '生成可移动飓风区域' },
    { key: 'ray_beam', stateMode: 'none', lane: 'trigger', notes: '身前矩形射线集束每秒多段跳伤' },
    { key: 'fire_zone', stateMode: 'none', lane: 'trigger', notes: '目标点附近散布多块同时存在的火焰区域' },
    { key: 'dash_chain', stateMode: 'none', lane: 'trigger', notes: '连续突进多目标依次打击后返回' },
    { key: 'self_cast', stateMode: 'none', lane: 'trigger', notes: '冷却触发自身限时增益、治疗或净化' },
    { key: 'random_strike', stateMode: 'none', lane: 'trigger', notes: '半径内随机选取目标各自打击' },
    { key: 'blink_strike', stateMode: 'none', lane: 'trigger', notes: '闪现突袭并触发两端或分身爆炸结算' },
    { key: 'self_aura', stateMode: 'none', lane: 'trigger', notes: '随本体移动的自身环绕伤害区域' },
    { key: 'bolt_strike', stateMode: 'none', lane: 'trigger', notes: '目标点连续落雷并独立判定麻痹' },
    { key: 'trap_place', stateMode: 'none', lane: 'trigger', notes: '脚下布置踩踏或到期引爆的陷阱' },
    { key: 'chain_damage', stateMode: 'none', lane: 'trigger', notes: '向最近未命中目标弹射连锁闪电' },
    { key: 'summon_unit', stateMode: 'none', lane: 'trigger', notes: '冷却召唤随从跟随攻击' },
    { key: 'splash_shot', stateMode: 'none', lane: 'trigger', notes: '发射并在命中点半径内均等溅射' },
    { key: 'spore_burst', stateMode: 'none', lane: 'trigger', notes: '发射并在命中点溅射并附带减速' },
    { key: 'burst_aura', stateMode: 'none', lane: 'trigger', notes: '自身圆心爆发并套盾与减伤' },
    { key: 'burst_knockback', stateMode: 'none', lane: 'trigger', notes: '自身圆心爆发并击退命中目标' },
    { key: 'fan_slow', stateMode: 'none', lane: 'trigger', notes: '身前扇形范围挥击并减速' },
    { key: 'single_strike', stateMode: 'none', lane: 'trigger', notes: '贴近最近敌人单体突刺并眩晕' },
    { key: 'charge_shield', stateMode: 'none', lane: 'trigger', notes: '定长方向冲锋撞击并获护盾' },
    { key: 'legacy_dash', stateMode: 'none', lane: 'trigger', notes: '沿方向或向最近敌冲锋造成路径伤害与减益' },
    { key: 'wind_bolt', stateMode: 'none', lane: 'trigger', notes: '发射风弹并在命中点留下持续飓风' },
    { key: 'missile_barrage', stateMode: 'none', lane: 'trigger', notes: '累计普攻连射多枚抛物线炸弹' },
    { key: 'counter_self_buff', stateMode: 'none', lane: 'trigger', notes: '累计普攻触发限时自我属性与体型增益' },
];

/**
 * 技能行为注册表只接受显式处理器。旧 skillEffect 的数值公式由
 * ZCLegacySkillEffect 的受限解释器执行；它不会在这里注册任意脚本行为。
 * counter 适用于“每 N 次攻击”；只有带前摇/引导/打断阶段的技能才使用 cast-fsm。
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
        binding: ZCSkillBinding,
        modifiers: readonly ZCTypedModifier[],
    ): ZCSkillRuntimeDefinition {
        return this.compileBindings([binding], modifiers)[0];
    }

    /**
     * 同一技能允许多行 parameterKey。每行只消费自己声明的旧字段，避免同一武将的
     * 火船撞击/爆炸、冰雕冻结/消失伤害等参数互相覆盖。
    */
    compileBindings(
        bindings: readonly ZCSkillBinding[],
        modifiers: readonly ZCTypedModifier[],
    ): readonly ZCSkillRuntimeDefinition[] {
        const groups = new Map<string, ZCSkillBinding[]>();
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
            if (first.stateMode !== registered && first.stateMode !== 'none') {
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
                    if (modifier.domain !== 'skill' || modifier.targetUnitId !== binding.targetUnitId) continue;
                    if (binding.parameterKey && modifier.legacyKey !== binding.parameterKey) continue;
                    if (binding.parameterStatId && modifier.statId !== binding.parameterStatId) continue;
                    parameters[modifier.statId] = modifier.operation === 'add'
                        ? (parameters[modifier.statId] ?? 0) + modifier.value
                        : modifier.value;
                }
            }
            result.push({
                unitId: first.targetUnitId,
                skillId: first.pvpSkillId,
                behaviorKey: first.behaviorKey,
                trigger: first.trigger ?? 'none',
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
function runtimeStatusOf(binding: ZCSkillBinding): Pick<ZCSkillRuntimeDefinition, 'statusId' | 'passiveStatusId'> {
    const statusId = typeof binding.statusId === 'string' && binding.statusId.trim()
        ? binding.statusId.trim() : undefined;
    if (!statusId) return {};
    return binding.behaviorKey === 'passive_status'
        ? { passiveStatusId: statusId }
        : { statusId };
}

