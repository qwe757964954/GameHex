/**
 * 状态系统：Def 是表驱动只读配置，Instance 是对局运行时，两者分离。
 * 状态按战斗实例 id 索引，快照里独立成块，不塞进 ZCUnitState。
 * 数值修正由消费方读取时聚合（flat 相加、pct 相加），行为型状态走 behavior 钩子。
 * 只依赖 TS 标准库，可独立单测。
*/

import { ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
import { ZC_EFFECT_STATUS_PREFIX } from './ZCEffectTuning';
import {
    ZCControlKind, ZCStatusBasis, ZCStatusRefreshPolicy,
} from '../../generated/refGen/ZCConfigEnums';
import { zcNumericEnumValues } from './ZCEnumValues';

// 配置枚举真源在表（登记单 tools/config/config_enums.json），这里转发保持既有路径兼容。
export { ZCControlKind, ZCStatusBasis, ZCStatusRefreshPolicy };

// 运行时投影，顺序即枚举声明顺序；只用于本文件的状态定义校验。
const ZC_CONTROL_KINDS: readonly ZCControlKind[] = zcNumericEnumValues<ZCControlKind>(ZCControlKind);
const ZC_STATUS_REFRESH_POLICIES: readonly ZCStatusRefreshPolicy[] =
    zcNumericEnumValues<ZCStatusRefreshPolicy>(ZCStatusRefreshPolicy);

// 数值修正：映射到占城单位属性（ZCUnitDefinition）

/**
 * 状态对单位属性的数值修正。
 *
 * pct 字段按直接相加聚合（80 表示加 80%，负 19 表示减 19%），保持与配表口径一致。
*/
export interface ZCStatusStatMods {
    /** 攻击力固定值修正（正=加，负=减）。*/
    attackFlat?: number;
    /** 攻击力百分比修正（80 = +80%）。*/
    attackPct?: number;
    /** 生命上限百分比修正。*/
    maxHpPct?: number;
    /** 移速百分比修正。*/
    moveSpeedPct?: number;
    /** 攻击距离百分比修正。*/
    attackRangePct?: number;
    /** 攻击间隔百分比修正（正值 = 间隔缩短，20 = -20% 间隔 = 攻速提升）。*/
    attackIntervalPct?: number;
    /** 闪避概率（0 到 1，例如 20% 对应 0.2）。*/
    dodgePct?: number;
    /** 暴击率（0~1）。*/
    critPct?: number;
    /** 暴击伤害百分比修正（50 = +50% 暴伤）。*/
    critDamagePct?: number;
    /** 受到伤害百分比修正（25 = 受到的伤害 +25%，-10 = -10%）；在受伤结算时一次性乘算。*/
    damageTakenPct?: number;
    /**
     * 受到远程伤害百分比修正，仅对标记 ZCDamageSource.ranged 的投射或范围伤害生效。
    */
    damageTakenRangedPct?: number;
    /**
     * 造成伤害百分比修正，仅在伤害最终结算处乘算，不提升面板攻击力。
    */
    damageRatePct?: number;
    /**
     * 伤害转生命比例（小数，0.10 表示造成伤害的 10% 回血），与单位域吸血值累加。
    */
    lifestealRate?: number;
    /**
     * 禁止普攻（软控，`numb`）：1 = 禁，0/缺省 = 不禁。
     * 与硬控 `control` 不同，只在 startAttack / 起冲处挡下这一拳，移动与技能照常。
    */
    attackDisabled?: number;
    /**
     * 本体体型缩放百分点（100 表示放大至 2 倍），与 patch 来源累加后由 syncBodyScale 同步。
    */
    bodySizePct?: number;
    /**
     * 受到的治疗效果修正（百分点整数，负 50 表示治疗量减半），在 healUnit 结算点生效。
    */
    healTakenRate?: number;
    /**
     * 受伤反弹比例（百分点，50 表示按实际扣血的 50% 反弹给攻击者）；
     * 反弹伤害不重复触发减伤、闪避或二次反弹。
    */
    reflectRate?: number;
}

/** 周期效果的结算方式：伤害 / 治疗。*/
export enum ZCStatusEffectKind {
    Damage = 'damage',
    Heal = 'heal',
}

// 行为钩子（行为型 buff）

/**
 * 状态行为种类。表驱动定义与实例覆写共用这一套枚举，不再另写字符串联合。
 * `legacyDot` / `legacyTraction` 只由旧快照读回时产生，新定义不写这两个值。
*/
export enum ZCStatusBehaviorKind {
    /** 纯数值状态，无行为钩子。*/
    None = 'none',
    /** 连击：每 N 次攻击额外触发一次伤害（额外伤害等于攻击力乘以 extraDamagePct%）。*/
    ExtraHit = 'extraHit',
    /** 周期效果：每 intervalSeconds 秒结算一次 amountPct（%）的伤害/治疗。*/
    Periodic = 'periodic',
    /** 附带效果：攻击命中时按 chancePct 概率附加效果（冻结/麻痹/点燃等，由效果表名标识）。*/
    OnHitAppend = 'onHitAppend',
    /** 条件触发：满足 condition 时一次性执行（如「拒马血量低于 25%」），执行后移除。*/
    ConditionalOneShot = 'conditionalOneShot',
    /** 扩展占位钩子，供未归类的兼容效果显式实现。*/
    Custom = 'custom',
    /** 旧快照持续伤害参数。*/
    LegacyDot = 'legacyDot',
    /** 旧快照牵引光环参数。*/
    LegacyTraction = 'legacyTraction',
}

/**
 * 行为型状态的钩子声明。具体结算由战斗事件流（ZCGameModel）按 kind 分发；
 * 本文件只负责定义与携带，不实现结算，避免状态系统反向依赖战斗模型。
*/
export type ZCStatusBehaviorEvent =
    | { kind: ZCStatusBehaviorKind.None }
    | { kind: ZCStatusBehaviorKind.ExtraHit; everyNAttacks: number; extraDamagePct: number }
    | {
        kind: ZCStatusBehaviorKind.Periodic;
        intervalSeconds: number;
        effect: ZCStatusEffectKind;
        /** 每周期百分比数值（1 = 1%）。*/
        amountPct: number;
        /** 结算基准：目标最大生命 或 施加者攻击力。*/
        basis: ZCStatusBasis;
        /** 单次结算封顶为施加者攻击力乘以该倍数；缺省不封顶。*/
        capAttackMultiplier?: number;
    }
    | { kind: ZCStatusBehaviorKind.OnHitAppend; chancePct: number; effectName: string }
    | { kind: ZCStatusBehaviorKind.ConditionalOneShot; condition: string; effectName: string }
    | { kind: ZCStatusBehaviorKind.Custom; key: string }
    /** 实例覆写：旧 skillEffect/skillBuff 冻结下来的持续伤害参数。*/
    | {
        kind: ZCStatusBehaviorKind.LegacyDot;
        intervalSeconds: number;
        /** 已按施法时攻击力冻结的每层直接伤害。*/
        flatDamagePerStack: number;
        /** 每层按目标最大生命扣血的百分比（1 = 1%）。*/
        targetMaxHpPctPerStack: number;
        capAttackMultiplier?: number;
        senderAttack: number;
        sourceOwner: ZCOwner;
        /** 旧流血血爆：每 N 次周期结算追加一笔固定伤害。*/
        extraEveryTicks?: number;
        extraFlatDamage?: number;
    }
    /** 实例覆写：施法者携带的牵引光环，每个固定逻辑拍把范围内敌人拉向自身。*/
    | { kind: ZCStatusBehaviorKind.LegacyTraction; range: number; speed: number };

// 定义与实例

export interface ZCStatusEffectDef {
    /** 稳定状态标识，来自配置名称或编号。*/
    id: string;
    name: string;
    description?: string;
    /** 持续时间（秒）；缺省或 0 = 永久（持续到对局结束/被移除）。*/
    durationSeconds?: number;
    /** 叠加上限；缺省 1。*/
    maxStacks?: number;
    /** 重复施加时的刷新策略；缺省 Refresh。*/
    refreshPolicy?: ZCStatusRefreshPolicy;
    statMods?: ZCStatusStatMods;
    behavior?: ZCStatusBehaviorEvent;
    /** 硬控类别；非空时单位进入受控（停止一切行动），由单位状态机闸门处理。*/
    control?: ZCControlKind;
    /** 来源配置类型名称，用于溯源与排查。*/
    sourceType?: string;
    /** 适用兵种目标提示，供接入方筛选目标单位。*/
    targetUnitHint?: string;
}

export interface ZCStatusInstance {
    /** 实例唯一 id（对局内自增）。*/
    uid: number;
    defId: string;
    stacks: number;
    /** 剩余秒数；null = 永久。*/
    remainingSeconds: number | null;
    /** 施加时刻（对局内秒，由 tick 驱动更新）。*/
    appliedAt: number;
    /** 来源 modifier id（skillAttrModifier 的行 id），溯源用。*/
    sourceModifierId?: number;
    /** 施加者单位 id（periodic 按施加者攻击力结算/封顶时使用）。*/
    sourceUnitId?: string;
    /** 上一次周期触发的对局时刻；缺省时首次触发 = appliedAt + intervalSeconds。*/
    lastFiredAt?: number;
    /** Number of periodic settlements already emitted; persisted for bleed extra-hit cadence.*/
    periodicCount?: number;
    /** Independent remaining lifetime of each legacy DOT stack.*/
    stackRemainingSeconds?: number[];
    /** Dynamic legacy behavior parameters frozen at application time.*/
    runtimeBehavior?: ZCStatusBehaviorEvent;
}

type ZCRuntimeStatusDefinition = Pick<ZCStatusEffectDef,
    'id' | 'name' | 'durationSeconds' | 'maxStacks' | 'refreshPolicy' | 'statMods' | 'control'>
    & { behavior?: { kind: ZCStatusBehaviorKind.None } };

export interface ZCStatusSystemSnapshot {
    runtimeDefinitions?: readonly ZCRuntimeStatusDefinition[];
    nextUid: number;
    units: Array<{ unitId: string; instances: ZCStatusInstance[] }>;
}

// 状态系统

const DEFAULT_MAX_STACKS = 1;

export interface ZCStatusApplyOptions {
    stacks?: number;
    /** Overrides the registered stack cap for dynamic legacy buff parameters.*/
    maxStacks?: number;
    sourceModifierId?: number;
    /** 施加者单位 id（periodic 状态记录来源，用于按攻击力结算/封顶）。*/
    sourceUnitId?: string;
    /** 当前对局时刻（秒）；缺省 0。*/
    at?: number;
    /** Overrides the registered duration for this concrete status instance.*/
    durationSeconds?: number;
    /** Runtime behavior override for this concrete legacy status instance.*/
    runtimeBehavior?: ZCStatusBehaviorEvent;
    /** Legacy burn/bleed/rend stacks expire independently instead of refreshing as one block.*/
    independentStackDuration?: boolean;
}

export interface ZCStatusApplyResult {
    applied: boolean;
    reason?: 'unknown-def' | 'max-stacks';
}

/** 周期结算事件：状态系统只产出事件，由状态结算 System 换算实际伤害/治疗，避免反向依赖。*/
export interface ZCPeriodicEvent {
    targetId: string;
    defId: string;
    sourceUnitId?: string;
    stacks: number;
    effect: ZCStatusEffectKind;
    amountPct: number;
    basis: ZCStatusBasis;
    capAttackMultiplier?: number;
    /** Legacy DOT direct damage per stack, already frozen against cast-time attack.*/
    flatDamagePerStack?: number;
    senderAttack?: number;
    /** Extra flat damage fired on the configured bleed tick.*/
    extraFlatDamage?: number;
    sourceOwner?: ZCOwner;
}

const EMPTY_STATUS_INSTANCES: readonly ZCStatusInstance[] = Object.freeze([]);

/**
 * 状态系统：按 unitId 维护单位实例集合，提供注册 / 施加 / 移除 / 过期结算 / 修正聚合。
 * 只管理状态，不读单位属性；聚合结果由消费方取走自行应用，避免系统间循环依赖。
*/
export class ZCStatusSystem {
    private readonly defs = new Map<string, ZCStatusEffectDef>();
    private runtimeDefinitions: readonly ZCRuntimeStatusDefinition[] = [];
    /** unitId 映射到该单位按施加顺序排列的状态实例列表。*/
    private readonly instances = new Map<string, ZCStatusInstance[]>();
    private nextUid = 1;
    /** 状态实例或剩余时间发生变化后置位；快照读取方在取用时才重新物化。*/
    private dirty = false;
    /** 属性版本：只有层数/实例变化才自增，剩余时间变化不影响属性。*/
    private readonly revisions = new Map<string, number>();
    private readonly statModsCache = new Map<string, { revision: number; mods: ZCStatusStatMods; count: number }>();

    

    register(def: ZCStatusEffectDef): this {
        if (this.defs.has(def.id)) {
            throw new Error(`[ZCStatusSystem] 状态定义重复注册：${def.id}`);
        }
        this.defs.set(def.id, { ...def, behavior: def.behavior ?? { kind: ZCStatusBehaviorKind.None } });
        return this;
    }

    registerRuntime(def: ZCRuntimeStatusDefinition): void {
        const frozen = Object.freeze({
            ...def,
            statMods: def.statMods && Object.freeze({ ...def.statMods }),
            behavior: def.behavior && Object.freeze({ ...def.behavior }),
        });
        this.register(frozen);
        const existingIndex = this.runtimeDefinitions.findIndex(item => item.id === frozen.id);
        this.runtimeDefinitions = Object.freeze(existingIndex >= 0
            ? this.runtimeDefinitions.map((item, index) => index === existingIndex ? frozen : item)
            : [...this.runtimeDefinitions, frozen]);
    }

    hasDef(defId: string): boolean {
        return this.defs.has(defId);
    }

    getDef(defId: string): ZCStatusEffectDef | undefined {
        return this.defs.get(defId);
    }

    /** 全部已注册定义（仅供启动检查/调试）。*/
    allDefs(): readonly ZCStatusEffectDef[] {
        return Array.from(this.defs.values());
    }

    // ---- 实例管理 ----

    /** 属性变更版本；剩余时间刷新不调用，避免无意义的 effectiveDefinition 失效。*/
    private bump(unitId: string): void {
        this.revisions.set(unitId, this.revisionOf(unitId) + 1);
        this.statModsCache.delete(unitId);
    }

    private forget(unitId: string): void {
        this.revisions.delete(unitId);
        this.statModsCache.delete(unitId);
    }

    apply(unitId: string, defId: string, options: ZCStatusApplyOptions = {}): ZCStatusApplyResult {
        const def = this.defs.get(defId);
        if (!def) return { applied: false, reason: 'unknown-def' };

        const at = options.at ?? 0;
        const addStacks = Math.max(1, options.stacks ?? 1);
        const current = this.instances.get(unitId) ?? [];
        const existing = current.find((inst) => inst.defId === defId);

        if (existing) {
            const maxStacks = options.maxStacks ?? def.maxStacks ?? DEFAULT_MAX_STACKS;
            const nextStacks = Math.min(maxStacks, existing.stacks + addStacks);
            if (nextStacks <= 0) return { applied: false, reason: 'max-stacks' };
            const previousStacks = existing.stacks;
            existing.stacks = nextStacks;
            const refreshPolicy = def.refreshPolicy ?? ZCStatusRefreshPolicy.Refresh;
            const durationSeconds = options.durationSeconds ?? def.durationSeconds;
            if (durationSeconds && refreshPolicy === ZCStatusRefreshPolicy.Refresh) {
                existing.remainingSeconds = durationSeconds;
            } else if (durationSeconds && refreshPolicy === ZCStatusRefreshPolicy.Extend) {
                existing.remainingSeconds = (existing.remainingSeconds ?? 0) + durationSeconds;
            }
            if (options.sourceUnitId) existing.sourceUnitId = options.sourceUnitId;
            if (options.runtimeBehavior) existing.runtimeBehavior = cloneRuntimeBehavior(options.runtimeBehavior);
            if (options.independentStackDuration && durationSeconds && durationSeconds > 0) {
                const timers = existing.stackRemainingSeconds ?? Array(existing.stacks - 1).fill(existing.remainingSeconds ?? durationSeconds);
                const append = Math.max(0, nextStacks - timers.length);
                for (let index = 0; index < append; index += 1) timers.push(durationSeconds);
                existing.stackRemainingSeconds = timers;
                existing.remainingSeconds = Math.max(...timers);
            }
            existing.appliedAt = at;
            this.dirty = true;
            if (existing.stacks !== previousStacks) this.bump(unitId);
            return { applied: true };
        }

        const initialStacks = Math.min(options.maxStacks ?? def.maxStacks ?? DEFAULT_MAX_STACKS, addStacks);
        current.push({
            uid: this.nextUid++,
            defId,
            stacks: initialStacks,
            remainingSeconds: (options.durationSeconds ?? def.durationSeconds) || null,
            appliedAt: at,
            sourceModifierId: options.sourceModifierId,
            sourceUnitId: options.sourceUnitId,
            runtimeBehavior: options.runtimeBehavior ? cloneRuntimeBehavior(options.runtimeBehavior) : undefined,
            stackRemainingSeconds: options.independentStackDuration && (options.durationSeconds ?? def.durationSeconds)
                ? Array(initialStacks).fill(options.durationSeconds ?? def.durationSeconds)
                : undefined,
        });
        this.instances.set(unitId, current);
        this.bump(unitId);
        this.dirty = true;
        return { applied: true };
    }

    /** 移除单位上的指定状态（全部层数）。*/
    remove(unitId: string, defId: string): boolean {
        const current = this.instances.get(unitId);
        if (!current) return false;
        const next = current.filter((inst) => inst.defId !== defId);
        if (next.length === current.length) return false;
        if (next.length) this.instances.set(unitId, next);
        else this.instances.delete(unitId);
        this.bump(unitId);
        this.dirty = true;
        return true;
    }

    /** 移除单位上的全部状态；返回是否实际删除。*/
    removeAll(unitId: string): boolean {
        if (!this.instances.has(unitId)) return false;
        this.instances.delete(unitId);
        this.forget(unitId);
        this.dirty = true;
        return true;
    }

    /** 推进过期结算：所有有限时长状态按 dt 衰减，到期移除。*/
    tick(unitIds: readonly string[], dt: number): void {
        let changed = false;
        for (const unitId of unitIds) {
            const current = this.instances.get(unitId);
            if (!current) continue;
            let statsChanged = false;
            // 双指针原地压缩：不建收集数组、不建链式中间数组与闭包，也不把剩余层数摊成临时参数列表。
            // 快照由 cloneStatusInstance 深拷贝数组，复用同一个数组引用不会串到历史快照。
            let write = 0;
            for (let read = 0; read < current.length; read++) {
                const inst = current[read];
                const timers = inst.stackRemainingSeconds;
                if (timers && timers.length) {
                    let timerWrite = 0;
                    let maxRemaining = 0;
                    for (let index = 0; index < timers.length; index++) {
                        const remaining = timers[index] - dt;
                        if (remaining <= 0) continue;
                        timers[timerWrite++] = remaining;
                        if (remaining > maxRemaining) maxRemaining = remaining;
                    }
                    timers.length = timerWrite;
                    if (inst.stacks !== timerWrite) statsChanged = true;
                    inst.stacks = timerWrite;
                    changed = true;
                    if (timerWrite === 0) continue;
                    inst.remainingSeconds = maxRemaining;
                } else if (inst.remainingSeconds != null) {
                    inst.remainingSeconds -= dt;
                    changed = true;
                    if (inst.remainingSeconds <= 0) continue;
                }
                current[write++] = inst;
            }
            if (write !== current.length) {
                changed = true;
                statsChanged = true;
            }
            current.length = write;
            if (write === 0) {
                this.instances.delete(unitId);
                changed = true;
                statsChanged = true;
            }
            if (statsChanged) this.bump(unitId);
        }
        if (changed) this.dirty = true;
    }

    /**
     * 推进周期效果：返回到点（now）的全部 periodic 结算事件，并把每个实例的 lastFiredAt
     * 推进到最后一个触发点（确定性，可回放）。调用方应在过期 tick 之前调用，使本帧到期的状态仍结算最后一次。
     * 传入输出缓冲时先清空。
    */
    collectPeriodicEvents(now: number, events: ZCPeriodicEvent[] = []): ZCPeriodicEvent[] {
        events.length = 0;
        let changed = false;
        for (const [unitId, instances] of this.instances) {
            for (const inst of instances) {
                const def = this.defs.get(inst.defId);
                const runtime = inst.runtimeBehavior;
                const behavior = runtime && (runtime.kind === ZCStatusBehaviorKind.Periodic
                    || runtime.kind === ZCStatusBehaviorKind.LegacyDot)
                    ? runtime : (def ? def.behavior : undefined);
                if (!behavior) continue;
                if (behavior.kind !== ZCStatusBehaviorKind.Periodic
                    && behavior.kind !== ZCStatusBehaviorKind.LegacyDot) continue;
                const intervalSeconds = behavior.intervalSeconds;
                if (!(intervalSeconds > 0)) continue;
                let nextAt = (inst.lastFiredAt ?? inst.appliedAt) + intervalSeconds;
                while (nextAt <= now) {
                    inst.periodicCount = (inst.periodicCount ?? 0) + 1;
                    if (behavior.kind === ZCStatusBehaviorKind.LegacyDot) {
                        const extra = behavior.extraEveryTicks && inst.periodicCount % behavior.extraEveryTicks === 0
                            ? behavior.extraFlatDamage : undefined;
                        events.push({
                            targetId: unitId, defId: inst.defId, sourceUnitId: inst.sourceUnitId,
                            stacks: inst.stacks, effect: ZCStatusEffectKind.Damage,
                            amountPct: behavior.targetMaxHpPctPerStack, basis: ZCStatusBasis.TargetMaxHp,
                            capAttackMultiplier: behavior.capAttackMultiplier,
                            flatDamagePerStack: behavior.flatDamagePerStack,
                            senderAttack: behavior.senderAttack,
                            extraFlatDamage: extra,
                            sourceOwner: behavior.sourceOwner,
                        });
                    } else {
                        events.push({
                            targetId: unitId,
                            defId: inst.defId,
                            sourceUnitId: inst.sourceUnitId,
                            stacks: inst.stacks,
                            effect: behavior.effect,
                            amountPct: behavior.amountPct,
                            basis: behavior.basis,
                            capAttackMultiplier: behavior.capAttackMultiplier,
                        });
                    }
                    inst.lastFiredAt = nextAt;
                    changed = true;
                    nextAt += intervalSeconds;
                }
            }
        }
        if (changed) this.dirty = true;
        return events;
    }

    instancesOf(unitId: string): readonly ZCStatusInstance[] {
        return this.instances.get(unitId) ?? EMPTY_STATUS_INSTANCES;
    }

    cloneUnitStatuses(sourceId: string, targetId: string): void {
        const source = this.instances.get(sourceId);
        if (!source) return;
        this.instances.set(targetId, source.map(instance => ({
            ...cloneStatusInstance(instance),
            uid: this.nextUid++,
            sourceUnitId: instance.sourceUnitId === sourceId ? targetId : instance.sourceUnitId,
        })));
        this.bump(targetId);
        this.dirty = true;
    }

    stacksOf(unitId: string, defId: string): number {
        const inst = this.instancesOf(unitId).find((item) => item.defId === defId);
        return inst ? inst.stacks : 0;
    }

    // ---- 聚合 ----

    /**
     * 聚合单位全部状态的数值修正（flat / pct 相加；0 或缺省的键不写出）。
     * 返回值是缓存中的共享只读对象，调用方不得修改。同一版本内返回同一引用；
     * 需要派生值就读取字段后自建新对象。Object.freeze 在缓存生成时执行一次，版本失效后重建。
     */
    statModsOf(unitId: string): ZCStatusStatMods {
        const revision = this.revisionOf(unitId);
        const cached = this.statModsCache.get(unitId);
        if (cached && cached.revision === revision) return cached.mods;
        const result: ZCStatusStatMods = {};
        let count = 0;
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.statMods) continue;
            const mods = def.statMods;
            for (const key of Object.keys(mods) as (keyof ZCStatusStatMods)[]) {
                const value = mods[key];
                if (value == null || value === 0) continue;
                const scaled = value * inst.stacks;
                result[key] = (result[key] ?? 0) + scaled;
                count += 1;
            }
        }
        Object.freeze(result);
        this.statModsCache.set(unitId, { revision, mods: result, count });
        return result;
    }

    /** 与 `statModsOf` 共用缓存；调用方只判断有无修正时用它，避免 `Object.keys`。*/
    statModsCountOf(unitId: string): number {
        this.statModsOf(unitId);
        const cached = this.statModsCache.get(unitId);
        return cached ? cached.count : 0;
    }

    /**
     * 聚合单位当前的硬控；多个硬控同时存在时取剩余时间最长者（永久视为最长，同级取后者），
     * 供单位状态机在最前置闸门判断并决定表现类型。
    */
    controlOf(unitId: string): { kind: ZCControlKind; defId: string } | null {
        let best: { kind: ZCControlKind; defId: string; remaining: number } | null = null;
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.control) continue;
            const remaining = inst.remainingSeconds ?? Number.POSITIVE_INFINITY;
            if (!best || remaining > best.remaining) {
                best = { kind: def.control, defId: inst.defId, remaining };
            }
        }
        return best ? { kind: best.kind, defId: best.defId } : null;
    }

    /**
     * 聚合单位当前的软控：statMods.attackDisabled > 0 即禁普攻（移动/技能不受影响）。
     * 与 controlOf 分开而不是并进硬控：并进去会让 updateUnit 开头整段 return，连移动都停，
     * 那是麻痹，不是磁电菇要的「只禁攻击 + 移速 -50%」。
    */
    attackBlockedOf(unitId: string): boolean {
        return (this.statModsOf(unitId).attackDisabled ?? 0) > 0;
    }

    /**
     * 单位当前是否「被减速」：移速修正聚合为负即算（`fan_slow` / `splash_slow` / 区域减速 / 受击反弹降速…）。
     * 只认净值为负 —— 同时挂加速与减速时按代数和判定，否则「加速盖过减速」也会闪脚印。
     * 口径给表现层用（脚底蓝色脚印粒子），逻辑侧仍直接读 `effectiveUnitDefinition().moveSpeed`。
     */
    isMoveSlowed(unitId: string): boolean {
        return (this.statModsOf(unitId).moveSpeedPct ?? 0) < 0;
    }

    /** 聚合单位全部行为钩子（含层数缩放，kind='none' 跳过）。*/
    behaviorsOf(unitId: string): readonly (ZCStatusBehaviorEvent & { defId: string; stacks: number })[] {
        const result: (ZCStatusBehaviorEvent & { defId: string; stacks: number })[] = [];
        for (const inst of this.instancesOf(unitId)) {
            const def = this.defs.get(inst.defId);
            if (!def || !def.behavior || def.behavior.kind === ZCStatusBehaviorKind.None) continue;
            result.push({ ...def.behavior, defId: inst.defId, stacks: inst.stacks });
        }
        return result;
    }

    /** 单位身上是否有任一状态（供结算层跳过无状态单位）。*/
    hasAny(unitId: string): boolean {
        const list = this.instances.get(unitId);
        return list !== undefined && list.length > 0;
    }

    /** 返回独立 ID 快照；提供 out 时清空并复用该缓冲，避免结算层每步分配。*/
    unitIdsWithStatuses(out: string[] = []): readonly string[] {
        out.length = 0;
        for (const unitId of this.instances.keys()) out.push(unitId);
        return out;
    }

    /** 是否存在尚未写入 state.statusEffects 的状态变更；exportSnapshot 后清零。*/
    isDirty(): boolean {
        return this.dirty;
    }

    /** 单位属性版本；层数/实例变化时自增，剩余时间刷新保持不变。*/
    revisionOf(unitId: string): number {
        return this.revisions.get(unitId) ?? 0;
    }

    exportSnapshot(): ZCStatusSystemSnapshot {
        const rows = Array.from(this.instances.entries());
        rows.sort((left, right) => {
            const a = Number(left[0]);
            const b = Number(right[0]);
            return Number.isFinite(a) && Number.isFinite(b)
                ? a - b
                : left[0].localeCompare(right[0], undefined, { numeric: true });
        });
        const units: Array<{ unitId: string; instances: ZCStatusInstance[] }> = [];
        for (const [unitId, instances] of rows) {
            const cloned: ZCStatusInstance[] = [];
            for (const instance of instances) cloned.push(cloneStatusInstance(instance));
            units.push({ unitId, instances: cloned });
        }
        this.dirty = false;
        return this.runtimeDefinitions.length
            ? { nextUid: this.nextUid, units, runtimeDefinitions: this.runtimeDefinitions }
            : { nextUid: this.nextUid, units };
    }

    restore(snapshot?: ZCStatusSystemSnapshot | null): void {
        const errors = snapshot ? ZCStatusSystem.snapshotErrors(snapshot) : [];
        if (errors.length) throw new Error(`[ZCStatusSystem] 无效状态快照：${errors.join(', ')}`);
        const previousRuntimeIds = new Set(this.runtimeDefinitions.map(def => def.id));
        const restoredDefs = new Map((snapshot?.runtimeDefinitions ?? []).map(def => [def.id, def]));
        for (const id of restoredDefs.keys()) {
            if (this.defs.has(id) && !previousRuntimeIds.has(id)) {
                throw new Error(`[ZCStatusSystem] 状态定义重复注册：${id}`);
            }
        }
        for (const row of snapshot?.units ?? []) {
            for (const { defId } of row.instances) {
                if (restoredDefs.has(defId) || (this.defs.has(defId) && !previousRuntimeIds.has(defId))) continue;
                const legacy = legacyRuntimeDefinition(defId);
                if (!legacy) throw new Error(`[ZCStatusSystem] 状态快照引用未知定义：${defId}`);
                restoredDefs.set(defId, legacy);
            }
        }
        for (const id of previousRuntimeIds) this.defs.delete(id);
        this.runtimeDefinitions = [];
        for (const def of restoredDefs.values()) this.registerRuntime(def);

        this.instances.clear();
        this.revisions.clear();
        this.statModsCache.clear();
        this.dirty = true;
        for (const row of snapshot?.units ?? []) {
            this.instances.set(row.unitId, row.instances.map(cloneStatusInstance));
        }
        this.nextUid = snapshot?.nextUid ?? 1;
    }

    static snapshotErrors(value: unknown): string[] {
        const errors: string[] = [];
        const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
        if (!record(value)) return ['statusEffects'];
        if (!Number.isSafeInteger(value.nextUid) || Number(value.nextUid) < 1) errors.push('statusEffects.nextUid');
        if (!Array.isArray(value.units)) return [...errors, 'statusEffects.units'];
        if (value.runtimeDefinitions !== undefined) {
            const ids = new Set<string>();
            if (!Array.isArray(value.runtimeDefinitions)) errors.push('statusEffects.runtimeDefinitions');
            else for (const [index, def] of value.runtimeDefinitions.entries()) {
                if (!validRuntimeDefinition(def) || ids.has(def.id)) {
                    errors.push(`statusEffects.runtimeDefinitions[${index}]`);
                } else {
                    ids.add(def.id);
                }
            }
        }
        const uids = new Set<number>();
        for (const [rowIndex, rawRow] of value.units.entries()) {
            const path = `statusEffects.units[${rowIndex}]`;
            if (!record(rawRow) || typeof rawRow.unitId !== 'string' || !Array.isArray(rawRow.instances)) {
                errors.push(path);
                continue;
            }
            for (const [index, rawInstance] of rawRow.instances.entries()) {
                const itemPath = `${path}.instances[${index}]`;
                if (!record(rawInstance)) { errors.push(itemPath); continue; }
                const uid = Number(rawInstance.uid);
                if (!Number.isSafeInteger(uid) || uid < 1 || uids.has(uid)) errors.push(`${itemPath}.uid`);
                uids.add(uid);
                if (typeof rawInstance.defId !== 'string' || !rawInstance.defId) errors.push(`${itemPath}.defId`);
                if (!Number.isSafeInteger(rawInstance.stacks) || Number(rawInstance.stacks) < 1) errors.push(`${itemPath}.stacks`);
                if (rawInstance.remainingSeconds !== null
                    && (typeof rawInstance.remainingSeconds !== 'number' || !Number.isFinite(rawInstance.remainingSeconds) || rawInstance.remainingSeconds < 0)) {
                    errors.push(`${itemPath}.remainingSeconds`);
                }
                if (typeof rawInstance.appliedAt !== 'number' || !Number.isFinite(rawInstance.appliedAt) || rawInstance.appliedAt < 0) {
                    errors.push(`${itemPath}.appliedAt`);
                }
                if (rawInstance.periodicCount != null
                    && (!Number.isSafeInteger(rawInstance.periodicCount) || Number(rawInstance.periodicCount) < 0)) {
                    errors.push(`${itemPath}.periodicCount`);
                }
                if (rawInstance.stackRemainingSeconds != null
                    && (!Array.isArray(rawInstance.stackRemainingSeconds)
                        || rawInstance.stackRemainingSeconds.length !== Number(rawInstance.stacks)
                        || rawInstance.stackRemainingSeconds.some((seconds: unknown) => (
                            typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0
                        )))) {
                    errors.push(`${itemPath}.stackRemainingSeconds`);
                }
                if (rawInstance.runtimeBehavior != null && !validRuntimeBehavior(rawInstance.runtimeBehavior)) {
                    errors.push(`${itemPath}.runtimeBehavior`);
                }
            }
        }
        for (const uid of uids) if (Number(value.nextUid) <= uid) errors.push('statusEffects.nextUid');
        return errors;
    }
}

const STATUS_STAT_MOD_KEYS = new Set<keyof ZCStatusStatMods>([
    'attackFlat', 'attackPct', 'maxHpPct', 'moveSpeedPct', 'attackRangePct', 'attackIntervalPct',
    'dodgePct', 'critPct', 'critDamagePct', 'damageTakenPct', 'damageTakenRangedPct', 'damageRatePct',
    'lifestealRate', 'attackDisabled', 'bodySizePct', 'healTakenRate', 'reflectRate',
]);

const LEGACY_STATUS_STAT_MODS = new Map<string, readonly [keyof ZCStatusStatMods, number]>([
    ['__lowhp', ['damageTakenPct', -1]],
    ['__rayvuln', ['damageTakenPct', 1]],
    ['__roar', ['attackPct', 1]],
    ['__retaliate', ['attackIntervalPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.burstGuard, ['damageTakenPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.dashGuard, ['damageTakenPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.dashVulnerable, ['damageTakenPct', 1]],
    [ZC_EFFECT_STATUS_PREFIX.fanSlow, ['moveSpeedPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.splashSlow, ['moveSpeedPct', -1]],
    [ZC_EFFECT_STATUS_PREFIX.singleStrikeHaste, ['attackIntervalPct', 1]],
]);

// Older snapshots carry runtime status values only in the rounded status ID.
function legacyRuntimeDefinition(id: string): ZCRuntimeStatusDefinition | undefined {
    const base = { id, name: id, refreshPolicy: ZCStatusRefreshPolicy.Refresh };
    const signature = /^__(selfcast|aura):([a-zA-Z0-9=.,-]+)(?:@(\d+\.\d{2}))?__$/.exec(id);
    if (signature) {
        const [, kind, fields, duration] = signature;
        if ((kind === 'selfcast') !== (duration !== undefined)) return undefined;
        const statMods: ZCStatusStatMods = {};
        for (const field of fields.split(',')) {
            const pair = /^([a-zA-Z]+)=(-?\d+\.\d{4})$/.exec(field);
            const key = pair?.[1] as keyof ZCStatusStatMods;
            if (!pair || !STATUS_STAT_MOD_KEYS.has(key) || !Number.isFinite(Number(pair[2]))) return undefined;
            statMods[key] = Number(pair[2]);
        }
        const def = { ...base, statMods, durationSeconds: duration === undefined ? undefined : Number(duration) };
        return validRuntimeDefinition(def) ? def : undefined;
    }
    const numeric = /^(__[a-z]+):(-?\d+\.\d+)(?::(\d+\.\d{2}))?__$/.exec(id);
    if (!numeric) return undefined;
    const [, prefix, value, duration] = numeric;
    if (prefix === ZC_EFFECT_STATUS_PREFIX.singleStrikeStun && duration === undefined) {
        const def = { ...base, control: ZCControlKind.Stun, durationSeconds: Number(value) };
        return validRuntimeDefinition(def) ? def : undefined;
    }
    const property = LEGACY_STATUS_STAT_MODS.get(prefix);
    if (!property || (duration === undefined && prefix !== '__retaliate')) return undefined;
    const [key, sign] = property;
    const def = { ...base, statMods: { [key]: Number(value) * sign },
        durationSeconds: duration === undefined ? undefined : Number(duration) };
    return validRuntimeDefinition(def) ? def : undefined;
}

function validRuntimeDefinition(value: unknown): value is ZCRuntimeStatusDefinition {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const def = value as Record<string, unknown>;
    return typeof def.id === 'string' && def.id.startsWith('__') && typeof def.name === 'string'
        && (def.durationSeconds === undefined || (typeof def.durationSeconds === 'number'
            && Number.isFinite(def.durationSeconds) && def.durationSeconds >= 0))
        && (def.maxStacks === undefined || (Number.isSafeInteger(def.maxStacks) && Number(def.maxStacks) > 0))
        && (def.refreshPolicy === undefined || ZC_STATUS_REFRESH_POLICIES.some(policy => policy === def.refreshPolicy))
        && (def.control === undefined || ZC_CONTROL_KINDS.some(control => control === def.control))
        && (def.behavior === undefined || (!!def.behavior && typeof def.behavior === 'object'
            && 'kind' in def.behavior && def.behavior.kind === ZCStatusBehaviorKind.None))
        && (def.statMods === undefined || (!!def.statMods && typeof def.statMods === 'object'
            && !Array.isArray(def.statMods) && Object.entries(def.statMods).every(([key, amount]) =>
                STATUS_STAT_MOD_KEYS.has(key as keyof ZCStatusStatMods) && Number.isFinite(amount))));
}

function cloneRuntimeBehavior(value: ZCStatusBehaviorEvent): ZCStatusBehaviorEvent {
    return { ...value };
}

function cloneStatusInstance(instance: ZCStatusInstance): ZCStatusInstance {
    return {
        ...instance,
        stackRemainingSeconds: instance.stackRemainingSeconds ? [...instance.stackRemainingSeconds] : undefined,
        runtimeBehavior: instance.runtimeBehavior ? cloneRuntimeBehavior(instance.runtimeBehavior) : undefined,
    };
}

function validRuntimeBehavior(value: unknown): value is ZCStatusBehaviorEvent {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const finiteNonNegative = (child: unknown) => typeof child === 'number' && Number.isFinite(child) && child >= 0;
    const finitePositive = (child: unknown) => typeof child === 'number' && Number.isFinite(child) && child > 0;
    switch (record.kind) {
        case ZCStatusBehaviorKind.None:
            return true;
        case ZCStatusBehaviorKind.ExtraHit:
            return Number.isSafeInteger(record.everyNAttacks) && Number(record.everyNAttacks) > 0
                && finiteNonNegative(record.extraDamagePct);
        case ZCStatusBehaviorKind.Periodic:
            return finitePositive(record.intervalSeconds)
                && (record.effect === ZCStatusEffectKind.Damage || record.effect === ZCStatusEffectKind.Heal)
                && finiteNonNegative(record.amountPct)
                && (record.basis === ZCStatusBasis.TargetMaxHp || record.basis === ZCStatusBasis.SenderAttack)
                && (record.capAttackMultiplier == null || finiteNonNegative(record.capAttackMultiplier));
        case ZCStatusBehaviorKind.OnHitAppend:
            return finiteNonNegative(record.chancePct) && typeof record.effectName === 'string';
        case ZCStatusBehaviorKind.ConditionalOneShot:
            return typeof record.condition === 'string' && typeof record.effectName === 'string';
        case ZCStatusBehaviorKind.Custom:
            return typeof record.key === 'string';
        case ZCStatusBehaviorKind.LegacyTraction:
            return finiteNonNegative(record.range) && finiteNonNegative(record.speed);
        case ZCStatusBehaviorKind.LegacyDot:
            return finitePositive(record.intervalSeconds)
                && finiteNonNegative(record.flatDamagePerStack)
                && finiteNonNegative(record.targetMaxHpPctPerStack)
                && finiteNonNegative(record.senderAttack)
                && ZC_OWNER_ORDER.some((owner) => owner === record.sourceOwner)
                && (record.capAttackMultiplier == null || finiteNonNegative(record.capAttackMultiplier))
                && (record.extraEveryTicks == null
                    || (Number.isSafeInteger(record.extraEveryTicks) && Number(record.extraEveryTicks) >= 1))
                && (record.extraFlatDamage == null || finiteNonNegative(record.extraFlatDamage));
        default:
            return false;
    }
}
