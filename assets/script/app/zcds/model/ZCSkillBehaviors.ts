import { ZCSkillStateMode } from '../../generated/refGen/ZCConfigEnums';

/** 行为车道：attack / status / passive 由攻击系统、状态系统或 tick 无条件段消费；trigger 由 ZCSkillTriggerSystem 按位推进。 */
export enum ZCSkillBehaviorLane {
    Attack = 'attack',
    Status = 'status',
    Passive = 'passive',
    Trigger = 'trigger',
}

export interface IZCSkillBehaviorEntry {
    readonly key: string;
    readonly stateMode: ZCSkillStateMode;
    readonly lane: ZCSkillBehaviorLane;
    readonly notes: string;
}

/**
 * 技能行为白名单的唯一真源：`ZCSkillRuntimeRegistry` 按 key 注册，`ZCStatSchema` 按同一集合校验配表。
 * 旧 skillEffect 的数值公式由 ZCLegacySkillEffect 的受限解释器执行，不在这里注册脚本行为。
 * counter 适用于“每 N 次攻击”；只有带前摇/引导/打断阶段的技能才使用 cast-fsm。
 */
export const ZC_SKILL_BEHAVIORS: readonly IZCSkillBehaviorEntry[] = Object.freeze([
    { key: 'empowered_attack', stateMode: ZCSkillStateMode.Counter, lane: ZCSkillBehaviorLane.Attack, notes: '累计N次普攻后触发强化普攻' },
    { key: 'multi_projectile', stateMode: ZCSkillStateMode.Counter, lane: ZCSkillBehaviorLane.Attack, notes: '累计N次普攻后散射多枚弹道' },
    { key: 'periodic_damage', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Status, notes: '状态宿主周期性持续伤害' },
    { key: 'on_hit_status', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Attack, notes: '命中目标时附带状态' },
    { key: 'skill_params', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Passive, notes: '纯数值参数载体，沿用普攻或强化结算' },
    { key: 'secondary_fan', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '副轨扇形：冷却就绪后朝锁定目标挥击扇形（横扫 / 声波扫射 / 能量光束）' },
    { key: 'low_hp_guard', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '低血护体：生命跌破阈值时减伤，按内置冷却重复' },
    { key: 'passive_status', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Passive, notes: '开局给自身挂载常驻状态，不混作命中减益' },
    { key: 'on_cast_end_spawn_zone', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Attack, notes: '收招阶段从施法者抛出移动区域' },
    { key: 'team_aura', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '友军常驻光环增益' },
    { key: 'team_buff', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '限时团队增益窗口' },
    { key: 'roar', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '自心圆怒吼伤害、敌方减攻与友军护盾' },
    { key: 'storm_zone', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '生成可移动飓风区域' },
    { key: 'ray_beam', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '身前矩形射线集束每秒多段跳伤' },
    { key: 'fire_zone', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '目标点附近散布多块同时存在的火焰区域' },
    { key: 'dash_chain', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '连续突进多目标依次打击后返回' },
    { key: 'self_cast', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '冷却触发自身限时增益、治疗或净化' },
    { key: 'random_strike', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '半径内随机选取目标各自打击' },
    { key: 'blink_strike', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '闪现突袭并触发两端或分身爆炸结算' },
    { key: 'self_aura', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '随本体移动的自身环绕伤害区域' },
    { key: 'bolt_strike', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '目标点连续落雷并独立判定麻痹' },
    { key: 'trap_place', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '脚下布置踩踏或到期引爆的陷阱' },
    { key: 'chain_damage', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '向最近未命中目标弹射连锁闪电' },
    { key: 'summon_unit', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '冷却召唤随从跟随攻击' },
    { key: 'splash_shot', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '发射并在命中点半径内均等溅射' },
    { key: 'spore_burst', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '发射并在命中点溅射并附带减速' },
    { key: 'burst_aura', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '自身圆心爆发并套盾与减伤' },
    { key: 'burst_knockback', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '自身圆心爆发并击退命中目标' },
    { key: 'fan_slow', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '身前扇形范围挥击并减速' },
    { key: 'single_strike', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '贴近最近敌人单体突刺并眩晕' },
    { key: 'charge_shield', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '定长方向冲锋撞击并获护盾' },
    { key: 'legacy_dash', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '沿方向或向最近敌冲锋造成路径伤害与减益' },
    { key: 'wind_bolt', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '发射风弹并在命中点留下持续飓风' },
    { key: 'missile_barrage', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '累计普攻连射多枚抛物线炸弹' },
    { key: 'counter_self_buff', stateMode: ZCSkillStateMode.None, lane: ZCSkillBehaviorLane.Trigger, notes: '累计普攻触发限时自我属性与体型增益' },
]);

/** 行为键集合；schema 校验与注册表共用，新增行为只改 ZC_SKILL_BEHAVIORS 一处。 */
export const ZC_SKILL_BEHAVIOR_KEYS: ReadonlySet<string> = new Set(ZC_SKILL_BEHAVIORS.map((entry) => entry.key));
