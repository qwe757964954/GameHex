import {
    readConfigArray, readConfigNumber, readConfigObject, readConfigText,
} from '../../../core/config/ConfigValue';
import type { ZCUnitDefinition } from './ZCCombatCatalog';
import type { ZCModifierRecord } from './ZCModifierEngine';
import { ZC_SKILL_BEHAVIOR_KEYS } from './ZCSkillBehaviors';
import {
    ZCCombatEventType, ZCControlKind, ZCModifierDomain,
    ZCSkillProgressionMode, ZCSkillStateMode, ZCSkillTrigger,
    ZCSourceUnit, ZCStatOperation, ZCStatId as ZCConfigStatIds,
    ZCStatusBasis, ZCStatusRefreshPolicy, ZCTextStatId,
} from '../../generated/refGen/ZCConfigEnums';
import { zcNumericEnumValues } from './ZCEnumValues';

// 配置枚举真源在表（登记单 tools/config/config_enums.json），这里转发保持既有路径兼容。
export {
    ZCModifierDomain, ZCSourceUnit, ZCStatOperation,
    ZCSkillProgressionMode, ZCSkillStateMode, ZCSkillTrigger, ZCTextStatId,
};
// 仅作类型引入以避免与 ZCModifierRuntime 形成运行时模块环依赖。
import type { ZCUnitStatPatch } from './ZCModifierRuntime';

/**
 * PVP 运行时允许出现的稳定属性 id；禁止把任意中文键带进战斗循环。
 * 取值真源 = pvpAttrMap.statId（生成物 ZCStatId）+ 代码扩展的克制属性；
 * 表里新增而代码没实现的 id 会先被纳入类型，再由 Schema 校验拦下。
*/
export type ZCConfigStatId = (typeof ZCConfigStatIds)[keyof typeof ZCConfigStatIds];
export type ZCStatId = ZCConfigStatId | ZCCounterStatId;

/**
 * 技能级克制与抗性属性编号，下标 1 到 4 对应 ZC_CAMP_TRAITS 与 ZC_ATTACK_TRAITS 声明顺序。
 * 放在 statPatch 中以支持同卡多条克制条累加与来源追踪。
*/
export const ZC_COUNTER_STAT_IDS = [
    'counterCamp1', 'counterCamp2', 'counterCamp3', 'counterCamp4',
    'counterRole1', 'counterRole2', 'counterRole3', 'counterRole4',
    'counteredCamp1', 'counteredCamp2', 'counteredCamp3', 'counteredCamp4',
    'counteredRole1', 'counteredRole2', 'counteredRole3', 'counteredRole4',
] as const;
export type ZCCounterStatId = (typeof ZC_COUNTER_STAT_IDS)[number];

/** 属性修正来源；运行时分类，不来自配置表。*/
export enum ZCModifierSourceKind {
    Server = 'server',
    GeneralStar = 'generalStar',
    Equipment = 'equipment',
    Gem = 'gem',
    Skill = 'skill',
    Growth = 'growth',
    Status = 'status',
}

export interface ZCAttributeMapping {
    legacyKey: string;
    domain: ZCModifierDomain;
    statId: ZCStatId;
    operation: ZCStatOperation;
    sourceUnit: ZCSourceUnit;
    scale: number;
    min?: number;
    max?: number;
    priority: number;
    enabled: boolean;
    handlerKey?: string;
}

export interface ZCTextAttributeMapping {
    legacyKey: string;
    domain: typeof ZCModifierDomain.Skill;
    statId: ZCTextStatId;
    operation: typeof ZCStatOperation.Override;
    sourceUnit: typeof ZCSourceUnit.Text;
    scale: 1;
    priority: number;
    enabled: boolean;
}

export interface ZCModifierOverride {
    modifierId: number;
    legacyKey: string;
    targetUnitId?: string;
    /** 养成方案；留空 = 通用，对所有方案生效。同一 modifierId + legacyKey 可按方案各给一套值。*/
    sourceKind?: ZCModifierSourceKind;
    domain: ZCModifierDomain;
    statId: ZCStatId;
    operation: ZCStatOperation;
    value: number;
    enabled: boolean;
}

export interface ZCTextModifierOverride {
    modifierId: number;
    legacyKey: string;
    targetUnitId?: string;
    sourceKind?: ZCModifierSourceKind;
    domain: typeof ZCModifierDomain.Skill;
    statId: ZCTextStatId;
    operation: typeof ZCStatOperation.Override;
    value: string;
    enabled: boolean;
}

export interface ZCTextAttackModifier {
    sourceId: number;
    targetUnitId: string;
    skillId: number;
    statId: ZCTextStatId;
    value: string;
    priority: number;
}

export interface ZCUnitGrowthRecord {
    unitId: string;
    level: number;
    attackFlat: number;
    attackRate: number;
    maxHpFlat: number;
    maxHpRate: number;
    moveSpeedRate: number;
    attackRangeFlat: number;
    enabled: boolean;
}

export interface ZCSkillBinding {
    legacySkillId: number;
    pvpSkillId: number;
    targetUnitId: string;
    behaviorKey: string;
    trigger: ZCSkillTrigger;
    stateMode: ZCSkillStateMode;
    parameterKey?: string;
    parameterStatId?: ZCStatId;
    /** 命中时挂给被打者的状态（`on_hit_status`）或开局挂给自己的常驻状态（`passive_status`）。*/
    statusId?: string;
    enabled: boolean;
}

/** J-技能表/PVP技能配置的一行。它既可提供被动数值，也可声明命中状态等行为参数。*/
export interface ZCSkillPlanRecord {
    enabled: boolean;
    modifierId: number;
    unitId: string;
    skillChainId: number;
    skillLevel: number;
    unlockHeroLevel: number;
    progressionMode: ZCSkillProgressionMode;
    pvpSkillId: number;
    statId?: ZCStatId;
    operation?: ZCStatOperation;
    value?: number;
    behaviorKey?: string;
    /**
     * 技能名称（来自 pvpSkillPlan.skillName），供行动车道在缺乏独立 pvpSkill 行时显示真实大招名称。
    */
    skillName?: string;
    /** 技能说明（`pvpSkillPlan.desc` 原样带过来）；兵营/卡牌详情直接展示这一行。*/
    description?: string;
    /**
     * 技能触发类型（active_cd、active_attack、passive_stat），大招通报仅放行主动技能。
     */
    skillKind?: string;
    triggerEvent?: string;
    stateMode: ZCSkillStateMode;
    targetSelector?: string;
    statusId?: string;
    statusStatMods?: Readonly<Record<string, number>>;
    durationSeconds?: number;
    maxStacks?: number;
    replacementSkillId?: number;
    cooldown?: number;
    maxTriggers?: number;
    /**
     * 技能数值参数字典，键名与 skillRuntime.parameters 对齐；留空为空对象。
    */
    skillParams?: Readonly<Record<string, number>>;
}

export interface ZCStatusConfigRecord {
    legacyBuffKey: string;
    statusId: string;
    name: string;
    durationSeconds: number;
    intervalSeconds: number;
    maxStacks: number;
    refreshPolicy: ZCStatusRefreshPolicy;
    handlerKey: string;
    statMods: Readonly<Record<string, number>>;
    enabled: boolean;
    /** periodic handler 每周期百分比（1 = 1%）；仅 periodic_damage/heal 使用。*/
    periodicAmountPct?: number;
    /** periodic 结算基准。*/
    periodicBasis?: ZCStatusBasis;
    /** 周期效果单次结算上限（施加者攻击力乘以该倍数）。*/
    periodicCapMultiplier?: number;
    /** 硬控类别（stun/freeze/paralysis/blind）；非空时单位受控。*/
    control?: ZCControlKind;
}

export interface ZCTypedModifier {
    sourceId: number | string;
    sourceKind: ZCModifierSourceKind;
    targetUnitId: string;
    domain: ZCModifierDomain;
    statId: ZCStatId;
    operation: ZCStatOperation;
    value: number;
    priority: number;
    legacyKey?: string;
    handlerKey?: string;
}

export interface ZCStatBreakdown {
    statId: ZCStatId;
    base: number;
    flat: number;
    rate: number;
    multiplier: number;
    override: number | null;
    effective: number;
    sources: readonly Pick<ZCTypedModifier, 'sourceId' | 'sourceKind' | 'operation' | 'value'>[];
}

export interface ZCModifierAdapterCatalogs {
    attrMap: ReadonlyMap<string, ZCAttributeMapping>;
    /** 文本覆盖按技能绑定进入攻击档案，不进入数值修正器。*/
    textAttrMap: ReadonlyMap<string, ZCTextAttributeMapping>;
    overrides: ReadonlyMap<string, ZCModifierOverride>;
    textOverrides: ReadonlyMap<string, ZCTextModifierOverride>;
    growth: ReadonlyMap<string, ZCUnitGrowthRecord>;
    skillBindings: readonly ZCSkillBinding[];
    statuses: readonly ZCStatusConfigRecord[];
    skillPlans: readonly ZCSkillPlanRecord[];
    configHash: string;
}

export interface ZCModifierAdapterTables {
    pvpAttrMap?: readonly Record<string, unknown>[];
    /**
     * 支持两种输入：
     * 1. 单属性行：legacyKey + targetUnitId + domain/statId/operation/value；
     * 2. 多属性行：targetUnitIds + valuesJson。优先用 statId.operation 选择器（如 attack.add），兼容旧中文 legacyKey。
    */
    pvpModifierOverride?: readonly Record<string, unknown>[];
    pvpUnitGrowth?: readonly Record<string, unknown>[];
    pvpSkillBinding?: readonly Record<string, unknown>[];
    pvpStatus?: readonly Record<string, unknown>[];
    pvpSkillPlan?: readonly Record<string, unknown>[];
}

const DOMAINS = new Set<ZCModifierDomain>(zcNumericEnumValues<ZCModifierDomain>(ZCModifierDomain));
const OPERATIONS = new Set<ZCStatOperation>(zcNumericEnumValues<ZCStatOperation>(ZCStatOperation));
const SOURCE_UNITS = new Set<ZCSourceUnit>(zcNumericEnumValues<ZCSourceUnit>(ZCSourceUnit));
const TEXT_STAT_IDS = new Set<ZCTextStatId>(Object.values(ZCTextStatId));
const SOURCE_KINDS = new Set<ZCModifierSourceKind>(Object.values(ZCModifierSourceKind));
const SKILL_STATES = new Set<ZCSkillStateMode>(zcNumericEnumValues<ZCSkillStateMode>(ZCSkillStateMode));
const SKILL_TRIGGERS = new Set<ZCSkillTrigger>(zcNumericEnumValues<ZCSkillTrigger>(ZCSkillTrigger));
const REFRESH_POLICIES = new Set<ZCStatusRefreshPolicy>(
    zcNumericEnumValues<ZCStatusRefreshPolicy>(ZCStatusRefreshPolicy),
);
const STAT_IDS = new Set<ZCStatId>([...Object.values(ZCConfigStatIds), ...ZC_COUNTER_STAT_IDS]);
/** 行为键白名单：与注册表共用 ZCSkillBehaviors 这一份真源，不再手抄一份。 */
const SKILL_BEHAVIORS: ReadonlySet<string> = ZC_SKILL_BEHAVIOR_KEYS;
const STATUS_HANDLERS = new Set([
    'none', 'periodic_damage', 'periodic_heal', 'on_hit_status',
    'legacy_dot', 'legacy_knockback', 'legacy_traction',
]);
const PERIODIC_BASES = new Set<ZCStatusBasis>(zcNumericEnumValues<ZCStatusBasis>(ZCStatusBasis));
const CONTROL_KINDS = new Set<ZCControlKind>(zcNumericEnumValues<ZCControlKind>(ZCControlKind));
const PROGRESSION_MODES = new Set<ZCSkillProgressionMode>(
    zcNumericEnumValues<ZCSkillProgressionMode>(ZCSkillProgressionMode),
);
/** 文本覆盖与 skillParamJson 仍以可读运算名书写；这里只做一次文本→数字映射。 */
const OPERATION_BY_TEXT: Readonly<Record<string, ZCStatOperation>> = {
    add: ZCStatOperation.Add,
    addRate: ZCStatOperation.AddRate,
    multiply: ZCStatOperation.Multiply,
    override: ZCStatOperation.Override,
};
const ATTACK_MODE_TEXT = new Set<string>([
    ...zcNumericEnumValues<ZCCombatEventType>(ZCCombatEventType).map(String),
    'melee', 'projectile', 'area',
]);

function bool(value: unknown): boolean {
    return value === true || value === 1 || value === '1';
}

function text(value: unknown, path: string): string {
    return readConfigText(value, `[ZCStatSchema] ${path}`).trim();
}

export function isZCTextAttackValue(statId: ZCTextStatId, value: unknown): value is string {
    if (typeof value !== 'string' || !value.trim() || value !== value.trim()) return false;
    if (statId !== 'model') {
        // 文本覆盖仍是字符串；兼容表里已写的 melee/projectile/area 与数字 id。
        return ATTACK_MODE_TEXT.has(value);
    }
    const segments = value.split('/');
    return segments.length >= 2 && !value.includes('\\') && !/\.[A-Za-z0-9]+$/.test(value)
        && segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function textOverrideValue(statId: ZCTextStatId, value: unknown, path: string): string {
    const parsed = text(value, path);
    if (!isZCTextAttackValue(statId, parsed)) {
        throw new Error(`[ZCStatSchema] ${path} 不符合新对局的攻击模式或 Prefab 路径：${parsed}`);
    }
    return parsed;
}

function number(value: unknown, path: string, fallback?: number): number {
    if ((value === '' || value == null) && fallback !== undefined) return fallback;
    return readConfigNumber(Number(value), `[ZCStatSchema] ${path}`);
}

function optionalNumber(value: unknown, path: string): number | undefined {
    if (value === '' || value == null) return undefined;
    return number(value, path);
}

function jsonValue(value: unknown, path: string): unknown {
    if (typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch {
        throw new Error(`[ZCStatSchema] ${path} 必须是合法 JSON`);
    }
}

function stringArray(value: unknown, path: string): string[] {
    if (value == null || value === '') return [];
    const source = readConfigArray(jsonValue(value, path), `[ZCStatSchema] ${path}`);
    const result = source.map((item, index) => text(String(item ?? ''), `${path}[${index}]`));
    if (new Set(result).size !== result.length) throw new Error(`[ZCStatSchema] ${path} 不能包含重复单位`);
    return result;
}

function overrideValueObject(value: unknown, path: string): Record<string, unknown> {
    const source = readConfigObject(jsonValue(value, path), `[ZCStatSchema] ${path}`);
    const entries = Object.entries(source);
    if (!entries.length) throw new Error(`[ZCStatSchema] ${path} 不能为空对象`);
    return Object.fromEntries(entries.map(([key, child]) => [text(key, `${path}.key`), child]));
}

function hasConfiguredValue(value: unknown): boolean {
    return value != null && value !== '';
}

/**
 * `pvpSkillPlan.skillParamJson` → 技能数值参数。
 * 留空/空串返回 undefined；键名不做白名单，写错只是没人读。
*/
function parseSkillParams(value: unknown, path: string): Readonly<Record<string, number>> | undefined {
    if (!hasConfiguredValue(value)) return undefined;
    const raw = readConfigObject(jsonValue(value, path), `[ZCStatSchema] ${path}`);
    const entries = Object.entries(raw);
    if (!entries.length) return undefined;
    return Object.fromEntries(entries.map(([key, child]) => {
        const k = text(key, `${path}.key`);
        const num = number(child, `${path}.${k}`);
        if (k.endsWith('TargetMode') || k === 'targetMode') {
            if (num !== 1 && num !== 2) {
                throw new Error(`[ZCStatSchema] ${path}.${k} 必须是 Range(1) 或 All(2)，读到 ${num}`);
            }
        }
        return [k, num];
    }));
}

/**
 * skillParamJson 里的「同条混搭」属性：一条技能既加主属性、又加第二条。
 * 一行计划只有一个 statId/operation/value 槽，而克制条、金卡混搭尾都是「主机制 + 1~2 条尾巴」。
 * 用保留前缀表达：`"mix.critRate": 4` → critRate.add；`"mix.maxHp.addRate": 0.06` → maxHp.addRate。
 * 只有 mix. 开头才当属性解析，其余键仍是技能参数；后缀缺省 add。
 * 写错 statId 一律抛错：静默忽略会变成「配了但没生效」，更难查。
*/
export function readZCSkillMixStats(
    params: Readonly<Record<string, number>> | undefined,
): readonly { statId: ZCStatId; operation: ZCStatOperation; value: number }[] {
    if (!params) return [];
    const out: { statId: ZCStatId; operation: ZCStatOperation; value: number }[] = [];
    for (const [key, value] of Object.entries(params)) {
        if (!key.startsWith('mix.')) continue;
        const match = /^mix\.([A-Za-z][A-Za-z0-9]*)(?:\.(add|addRate|multiply|override))?$/.exec(key);
        if (!match) throw new Error(`[ZCStatSchema] skillParamJson 混搭键非法：${key}；应写 mix.<statId>[.addRate]`);
        const statId = match[1] as ZCStatId;
        if (!STAT_IDS.has(statId)) throw new Error(`[ZCStatSchema] skillParamJson 混搭 statId 不存在：${key}`);
        const operation = OPERATION_BY_TEXT[match[2] ?? 'add'];
        assertZCUnitPatchOperation(statId, operation, key);
        out.push({ statId, operation, value });
    }
    return out;
}

function resolveOverrideValueField(
    field: string,
    modifierId: number,
    modifiers: ReadonlyMap<number, ZCModifierRecord>,
    attrMap: ReadonlyMap<string, ZCAttributeMapping>,
    textAttrMap: ReadonlyMap<string, ZCTextAttributeMapping>,
    path: string,
): { legacyKey: string } {
    const legacyMapping = attrMap.get(field) ?? textAttrMap.get(field);
    if (legacyMapping) return { legacyKey: field };

    const selector = /^([A-Za-z][A-Za-z0-9]*)\.(add|addRate|multiply|override)$/.exec(field);
    const statId = selector?.[1] as ZCStatId | undefined;
    const operation = selector?.[2] ? OPERATION_BY_TEXT[selector[2]] : undefined;
    if (!statId || !operation || (!STAT_IDS.has(statId) && !(operation === ZCStatOperation.Override && TEXT_STAT_IDS.has(statId as ZCTextStatId)))) {
        throw new Error(`[ZCStatSchema] ${path} 字段非法：${field}；应填写 statId.operation，例如 attack.addRate`);
    }

    const modifier = modifiers.get(modifierId);
    if (!modifier) throw new Error(`[ZCStatSchema] 覆盖引用的修改器不存在：${modifierId}`);
    const candidates = new Set<string>();
    for (const item of modifier.modify) {
        if (!item.data || typeof item.data !== 'object' || Array.isArray(item.data)) continue;
        for (const legacyKey of Object.keys(item.data as Record<string, unknown>)) {
            const mapping = attrMap.get(legacyKey) ?? textAttrMap.get(legacyKey);
            if (mapping?.statId === statId && mapping.operation === operation) candidates.add(legacyKey);
        }
    }
    if (!candidates.size) {
        throw new Error(`[ZCStatSchema] ${path} 字段 ${field} 未匹配到修改器 ${modifierId} 的已映射属性`);
    }
    if (candidates.size > 1) {
        throw new Error(`[ZCStatSchema] ${path} 字段 ${field} 匹配到多个旧属性：${Array.from(candidates).join(', ')}`);
    }
    const legacyKey = Array.from(candidates)[0];
    return { legacyKey };
}

function enumValue<T extends string | number>(value: unknown, values: ReadonlySet<T>, path: string): T {
    if (typeof value === 'number') {
        if (!values.has(value as T)) throw new Error(`[ZCStatSchema] ${path} 非法：${value}`);
        return value as T;
    }
    const raw = text(value, path);
    if (values.has(raw as T)) return raw as T;
    // 表列从 string 迁到 int 期间，历史缓存可能仍是 "1" 这类字符串。
    const numeric = Number(raw);
    if (raw !== '' && Number.isFinite(numeric) && values.has(numeric as T)) return numeric as T;
    throw new Error(`[ZCStatSchema] ${path} 非法：${raw}`);
}

function optionalEnumValue<T extends string | number>(value: unknown, values: ReadonlySet<T>, path: string): T | undefined {
    if (value == null || value === '') return undefined;
    return enumValue(value, values, path);
}

function overrideKey(modifierId: number, legacyKey: string, targetUnitId = '', sourceKind = ''): string {
    return `${modifierId}:${legacyKey}:${targetUnitId}:${sourceKind}`;
}

/**
 * 覆盖查找的回落顺序：单位+方案 → 单位通用 → 全单位+方案 → 全单位通用。
 * 于是「一个 modifierId 对应多个养成方案」只需按方案多写几行，未写方案的旧数据行为不变。
*/
export function findZCModifierOverride(
    catalogs: ZCModifierAdapterCatalogs,
    modifierId: number,
    legacyKey: string,
    targetUnitId: string,
    sourceKind?: ZCModifierSourceKind,
): ZCModifierOverride | undefined {
    const kind = sourceKind ?? '';
    return catalogs.overrides.get(overrideKey(modifierId, legacyKey, targetUnitId, kind))
        ?? catalogs.overrides.get(overrideKey(modifierId, legacyKey, targetUnitId))
        ?? catalogs.overrides.get(overrideKey(modifierId, legacyKey, '', kind))
        ?? catalogs.overrides.get(overrideKey(modifierId, legacyKey));
}

export function findZCTextModifierOverride(
    catalogs: ZCModifierAdapterCatalogs,
    modifierId: number,
    legacyKey: string,
    targetUnitId: string,
    sourceKind?: ZCModifierSourceKind,
): ZCTextModifierOverride | undefined {
    const kind = sourceKind ?? '';
    return catalogs.textOverrides.get(overrideKey(modifierId, legacyKey, targetUnitId, kind))
        ?? catalogs.textOverrides.get(overrideKey(modifierId, legacyKey, targetUnitId))
        ?? catalogs.textOverrides.get(overrideKey(modifierId, legacyKey, '', kind))
        ?? catalogs.textOverrides.get(overrideKey(modifierId, legacyKey));
}

function stableHash(value: unknown): string {
    const normalize = (item: unknown): unknown => {
        if (Array.isArray(item)) return item.map(normalize);
        if (item && typeof item === 'object') {
            return Object.fromEntries(Object.entries(item as Record<string, unknown>)
                .sort(([left], [right]) => left.localeCompare(right))
                .map(([key, child]) => [key, normalize(child)]));
        }
        return item;
    };
    const source = JSON.stringify(normalize(value));
    let hash = 0x811c9dc5;
    for (let index = 0; index < source.length; index += 1) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/** 两份映射是否等价（忽略 `priority`/`min`/`max` 这类可能按技能微调的字段之外的核心部分）。*/
function sameMapping(left: ZCAttributeMapping, right: ZCAttributeMapping): boolean {
    return left.domain === right.domain
        && left.statId === right.statId
        && left.operation === right.operation
        && left.sourceUnit === right.sourceUnit
        && left.scale === right.scale
        && left.enabled === right.enabled
        && left.handlerKey === right.handlerKey;
}

/** 解析并严格校验五张 PVP 适配表；失败时不应提交到全局运行时。*/
export function parseZCModifierAdapterCatalogs(
    tables: ZCModifierAdapterTables,
    modifiers: ReadonlyMap<number, ZCModifierRecord> = new Map(),
): ZCModifierAdapterCatalogs {
    const attrMap = new Map<string, ZCAttributeMapping>();
    const textAttrMap = new Map<string, ZCTextAttributeMapping>();
    for (const [index, row] of (tables.pvpAttrMap ?? []).entries()) {
        const path = `pvpAttrMap[${index}]`;
        const legacyKey = text(row.legacyKey, `${path}.legacyKey`);
        //  整行占位：表里预留的空行（`statId`/`sourceUnit`/`operation` 全空，只有 legacyKey）。
        //  不是配错，是还没填 —— 跳过，别在校验期炸掉整局加载。
        if (row.statId == null || row.statId === '') {
            continue;
        }
        const sourceUnit = enumValue(row.sourceUnit, SOURCE_UNITS, `${path}.sourceUnit`);
        const statId = text(row.statId, `${path}.statId`);
        //  文本覆盖留在独立 schema，避免字符串进入纯数值 stat 通道。
        if (TEXT_STAT_IDS.has(statId as ZCTextStatId)) {
            const domain = enumValue(row.domain, DOMAINS, `${path}.domain`);
            const operation = enumValue(row.operation, OPERATIONS, `${path}.operation`);
            const scale = number(row.scale, `${path}.scale`);
            if (sourceUnit !== ZCSourceUnit.Text) throw new Error(`[ZCStatSchema] ${path}.sourceUnit 必须是 text`);
            if (domain !== ZCModifierDomain.Skill) throw new Error(`[ZCStatSchema] ${path}.domain 必须是 skill`);
            if (operation !== ZCStatOperation.Override) throw new Error(`[ZCStatSchema] ${path}.operation 必须是 override`);
            if (scale !== 1) throw new Error(`[ZCStatSchema] ${path}.scale 必须是 1`);
            if (hasConfiguredValue(row.min) || hasConfiguredValue(row.max)) {
                throw new Error(`[ZCStatSchema] ${path} 文本覆盖不能设置 min/max`);
            }
            if (hasConfiguredValue(row.handlerKey)) {
                throw new Error(`[ZCStatSchema] ${path}.handlerKey 不适用于文本覆盖`);
            }
            const mapping: ZCTextAttributeMapping = {
                legacyKey, domain: ZCModifierDomain.Skill, statId: statId as ZCTextStatId,
                operation: ZCStatOperation.Override, sourceUnit: ZCSourceUnit.Text, scale,
                priority: number(row.priority, `${path}.priority`, 100), enabled: bool(row.enabled),
            };
            const previous = textAttrMap.get(legacyKey);
            if (attrMap.has(legacyKey) || (previous && (previous.statId !== mapping.statId
                || previous.priority !== mapping.priority || previous.enabled !== mapping.enabled))) {
                throw new Error(`[ZCStatSchema] legacyKey 重复且映射不一致：${legacyKey}（见 ${path}）`);
            }
            textAttrMap.set(legacyKey, mapping);
            continue;
        }
        const mapping: ZCAttributeMapping = {
            legacyKey,
            domain: enumValue(row.domain, DOMAINS, `${path}.domain`),
            statId: enumValue(row.statId, STAT_IDS, `${path}.statId`),
            operation: enumValue(row.operation, OPERATIONS, `${path}.operation`),
            sourceUnit,
            scale: number(row.scale, `${path}.scale`),
            min: optionalNumber(row.min, `${path}.min`),
            max: optionalNumber(row.max, `${path}.max`),
            priority: number(row.priority, `${path}.priority`, 100),
            enabled: bool(row.enabled),
            handlerKey: typeof row.handlerKey === 'string' && row.handlerKey.trim() ? row.handlerKey.trim() : undefined,
        };
        if (mapping.min != null && mapping.max != null && mapping.min > mapping.max) {
            throw new Error(`[ZCStatSchema] ${path} min 不能大于 max`);
        }
        //  同 `legacyKey` 允许重复出现：表里同一属性会按技能各复制一份（2348 行只有 2132 个不同 key）。
        //  内容完全一致时是冗余拷贝，覆盖即可；内容不一致说明两条适配规则打架，必须当场报出。
        const previous = attrMap.get(legacyKey);
        if (textAttrMap.has(legacyKey) || (previous && !sameMapping(previous, mapping))) {
            throw new Error(`[ZCStatSchema] legacyKey 重复且映射不一致：${legacyKey}（见 ${path}）`);
        }
        attrMap.set(legacyKey, mapping);
    }
    const overrides = new Map<string, ZCModifierOverride>();
    const textOverrides = new Map<string, ZCTextModifierOverride>();
    const appendOverride = (record: ZCModifierOverride, path: string) => {
        if (modifiers.size && !modifiers.has(record.modifierId)) {
            throw new Error(`[ZCStatSchema] 覆盖引用的修改器不存在：${record.modifierId}`);
        }
        if (!attrMap.has(record.legacyKey)) {
            throw new Error(`[ZCStatSchema] 覆盖引用的 legacyKey 未映射：${record.legacyKey}`);
        }
        const key = overrideKey(record.modifierId, record.legacyKey, record.targetUnitId, record.sourceKind);
        if (overrides.has(key)) throw new Error(`[ZCStatSchema] 修改器覆盖重复：${key} (${path})`);
        overrides.set(key, record);
    };
    const appendTextOverride = (record: ZCTextModifierOverride, path: string) => {
        if (modifiers.size && !modifiers.has(record.modifierId)) {
            throw new Error(`[ZCStatSchema] 覆盖引用的修改器不存在：${record.modifierId}`);
        }
        if (!textAttrMap.has(record.legacyKey)) {
            throw new Error(`[ZCStatSchema] 覆盖引用的 legacyKey 未映射：${record.legacyKey}`);
        }
        const key = overrideKey(record.modifierId, record.legacyKey, record.targetUnitId, record.sourceKind);
        if (textOverrides.has(key)) throw new Error(`[ZCStatSchema] 修改器覆盖重复：${key} (${path})`);
        textOverrides.set(key, record);
    };
    for (const [index, row] of (tables.pvpModifierOverride ?? []).entries()) {
        const path = `pvpModifierOverride[${index}]`;
        const modifierId = number(row.modifierId, `${path}.modifierId`);
        if (hasConfiguredValue(row.valuesJson)) {
            const mixedFields = ['legacyKey', 'targetUnitId', 'domain', 'statId', 'operation', 'value']
                .filter((field) => hasConfiguredValue(row[field]));
            if (mixedFields.length) {
                throw new Error(`[ZCStatSchema] ${path} 多属性模式不能同时填写单属性字段：${mixedFields.join(', ')}`);
            }
            const sourceKind = optionalEnumValue(row.sourceKind, SOURCE_KINDS, `${path}.sourceKind`);
            const targetUnitIds = stringArray(row.targetUnitIds, `${path}.targetUnitIds`);
            const values = overrideValueObject(row.valuesJson, `${path}.valuesJson`);
            const targets: Array<string | undefined> = targetUnitIds.length ? targetUnitIds : [undefined];
            for (const [field, value] of Object.entries(values)) {
                const { legacyKey } = resolveOverrideValueField(
                    field,
                    modifierId,
                    modifiers,
                    attrMap,
                    textAttrMap,
                    `${path}.valuesJson.${field}`,
                );
                const textMapping = textAttrMap.get(legacyKey);
                if (textMapping) {
                    const normalizedValue = textOverrideValue(textMapping.statId, value, `${path}.valuesJson.${field}`);
                    for (const targetUnitId of targets) {
                        appendTextOverride({
                            modifierId, legacyKey, targetUnitId, sourceKind,
                            domain: textMapping.domain, statId: textMapping.statId,
                            operation: textMapping.operation,
                            value: normalizedValue, enabled: bool(row.enabled),
                        }, path);
                    }
                    continue;
                }
                const numericMapping = attrMap.get(legacyKey);
                if (!numericMapping) {
                    throw new Error(`[ZCStatSchema] ${path}.valuesJson.${field} 未匹配到数值属性映射`);
                }
                const normalizedValue = number(value, `${path}.valuesJson.${field}`);
                for (const targetUnitId of targets) {
                    appendOverride({
                        modifierId,
                        legacyKey,
                        targetUnitId,
                        sourceKind,
                        domain: numericMapping.domain,
                        statId: numericMapping.statId,
                        operation: numericMapping.operation,
                        value: normalizedValue,
                        enabled: bool(row.enabled),
                    }, path);
                }
            }
            continue;
        }
        if (hasConfiguredValue(row.targetUnitIds)) {
            throw new Error(`[ZCStatSchema] ${path}.targetUnitIds 只能与 valuesJson 同时使用`);
        }
        const legacyKey = text(row.legacyKey, `${path}.legacyKey`);
        const targetUnitId = row.targetUnitId == null || row.targetUnitId === '' ? undefined : String(row.targetUnitId);
        const textMapping = textAttrMap.get(legacyKey);
        if (textMapping) {
            const domain = enumValue(row.domain, DOMAINS, `${path}.domain`);
            const statId = enumValue(row.statId, TEXT_STAT_IDS, `${path}.statId`);
            const operation = enumValue(row.operation, OPERATIONS, `${path}.operation`);
            if (domain !== textMapping.domain || statId !== textMapping.statId || operation !== ZCStatOperation.Override) {
                throw new Error(`[ZCStatSchema] ${path} 文本覆盖与属性映射不一致`);
            }
            appendTextOverride({
                modifierId, legacyKey, targetUnitId,
                sourceKind: optionalEnumValue(row.sourceKind, SOURCE_KINDS, `${path}.sourceKind`),
                domain: ZCModifierDomain.Skill, statId,
                operation: ZCStatOperation.Override,
                value: textOverrideValue(statId, row.value, `${path}.value`), enabled: bool(row.enabled),
            }, path);
            continue;
        }
        const record: ZCModifierOverride = {
            modifierId,
            legacyKey,
            targetUnitId,
            sourceKind: optionalEnumValue(row.sourceKind, SOURCE_KINDS, `${path}.sourceKind`),
            domain: enumValue(row.domain, DOMAINS, `${path}.domain`),
            statId: enumValue(row.statId, STAT_IDS, `${path}.statId`),
            operation: enumValue(row.operation, OPERATIONS, `${path}.operation`),
            value: number(row.value, `${path}.value`),
            enabled: bool(row.enabled),
        };
        appendOverride(record, path);
    }

    const growth = new Map<string, ZCUnitGrowthRecord>();
    for (const [index, row] of (tables.pvpUnitGrowth ?? []).entries()) {
        const path = `pvpUnitGrowth[${index}]`;
        const unitId = text(String(row.unitId ?? ''), `${path}.unitId`);
        const level = number(row.level, `${path}.level`);
        if (!Number.isSafeInteger(level) || level < 1) throw new Error(`[ZCStatSchema] ${path}.level 必须是正整数`);
        const key = `${unitId}:${level}`;
        if (growth.has(key)) throw new Error(`[ZCStatSchema] PVP 成长重复：${key}`);
        growth.set(key, {
            unitId,
            level,
            attackFlat: number(row.attackFlat, `${path}.attackFlat`, 0),
            attackRate: number(row.attackRate, `${path}.attackRate`, 0),
            maxHpFlat: number(row.maxHpFlat, `${path}.maxHpFlat`, 0),
            maxHpRate: number(row.maxHpRate, `${path}.maxHpRate`, 0),
            moveSpeedRate: number(row.moveSpeedRate, `${path}.moveSpeedRate`, 0),
            attackRangeFlat: number(row.attackRangeFlat, `${path}.attackRangeFlat`, 0),
            enabled: bool(row.enabled),
        });
    }

    const skillBindings: ZCSkillBinding[] = [];
    const bindingKeys = new Set<string>();
    for (const [index, row] of (tables.pvpSkillBinding ?? []).entries()) {
        const path = `pvpSkillBinding[${index}]`;
        const behaviorKey = text(row.behaviorKey, `${path}.behaviorKey`);
        if (!SKILL_BEHAVIORS.has(behaviorKey)) throw new Error(`[ZCStatSchema] 未注册 behaviorKey：${behaviorKey}`);
        const stateMode = enumValue(row.stateMode, SKILL_STATES, `${path}.stateMode`);
        const record: ZCSkillBinding = {
            legacySkillId: number(row.legacySkillId, `${path}.legacySkillId`),
            pvpSkillId: number(row.pvpSkillId, `${path}.pvpSkillId`),
            targetUnitId: text(String(row.targetUnitId ?? ''), `${path}.targetUnitId`),
            behaviorKey,
            trigger: enumValue(row.trigger, SKILL_TRIGGERS, `${path}.trigger`),
            stateMode,
            parameterKey: typeof row.parameterKey === 'string' && row.parameterKey.trim() ? row.parameterKey.trim() : undefined,
            parameterStatId: row.parameterStatId == null || row.parameterStatId === ''
                ? undefined
                : enumValue(row.parameterStatId, STAT_IDS, `${path}.parameterStatId`),
            statusId: typeof row.statusId === 'string' && row.statusId.trim() ? row.statusId.trim() : undefined,
            enabled: bool(row.enabled),
        };
        const key = `${record.targetUnitId}:${record.pvpSkillId}:${record.behaviorKey}`
            + `:${record.parameterKey ?? ''}:${record.parameterStatId ?? ''}:${record.statusId ?? ''}`;
        if (bindingKeys.has(key)) throw new Error(`[ZCStatSchema] 技能映射重复：${key}`);
        bindingKeys.add(key);
        skillBindings.push(record);
    }

    const statuses: ZCStatusConfigRecord[] = [];
    const statusIds = new Set<string>();
    for (const [index, row] of (tables.pvpStatus ?? []).entries()) {
        const path = `pvpStatus[${index}]`;
        const statusId = text(row.statusId, `${path}.statusId`);
        if (statusIds.has(statusId)) throw new Error(`[ZCStatSchema] statusId 重复：${statusId}`);
        statusIds.add(statusId);
        const handlerKey = text(row.handlerKey, `${path}.handlerKey`);
        if (!STATUS_HANDLERS.has(handlerKey)) throw new Error(`[ZCStatSchema] 未注册状态 handlerKey：${handlerKey}`);
        let statMods: Record<string, number> = {};
        try {
            const source = typeof row.statJson === 'string' && row.statJson.trim() ? JSON.parse(row.statJson) : {};
            if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('not-object');
            statMods = Object.fromEntries(Object.entries(source).map(([key, value]) => [key, number(value, `${path}.statJson.${key}`)]));
        } catch (error) {
            if (error instanceof Error && error.message.startsWith('[ZCStatSchema]')) throw error;
            throw new Error(`[ZCStatSchema] ${path}.statJson 必须是数字对象 JSON`);
        }
        const refreshPolicy = enumValue(row.refreshPolicy, REFRESH_POLICIES, `${path}.refreshPolicy`);
        const durationSeconds = number(row.durationSeconds, `${path}.durationSeconds`, 0);
        const intervalSeconds = number(row.intervalSeconds, `${path}.intervalSeconds`, 0);
        const maxStacks = number(row.maxStacks, `${path}.maxStacks`, 1);
        if (durationSeconds < 0 || intervalSeconds < 0 || !Number.isSafeInteger(maxStacks) || maxStacks < 1) {
            throw new Error(`[ZCStatSchema] ${path} 的时间或层数非法`);
        }
        const enabled = bool(row.enabled);
        const periodicAmountPct = number(row.periodicAmountPct, `${path}.periodicAmountPct`, 0);
        const periodicBasis = optionalEnumValue(
            row.periodicBasis, PERIODIC_BASES, `${path}.periodicBasis`,
        );
        const periodicCapMultiplier = optionalNumber(row.periodicCapMultiplier, `${path}.periodicCapMultiplier`);
        const control = optionalEnumValue(row.control, CONTROL_KINDS, `${path}.control`);
        if (enabled && (handlerKey === 'periodic_damage' || handlerKey === 'periodic_heal')) {
            if (!periodicBasis) {
                throw new Error(`[ZCStatSchema] ${path} 启用的 periodic handler 缺少 periodicBasis`);
            }
        }
        statuses.push({
            legacyBuffKey: text(row.legacyBuffKey, `${path}.legacyBuffKey`),
            statusId,
            name: text(row.name, `${path}.name`),
            durationSeconds,
            intervalSeconds,
            maxStacks,
            refreshPolicy,
            handlerKey,
            statMods,
            enabled,
            periodicAmountPct,
            periodicBasis,
            periodicCapMultiplier,
            control,
        });
    }

    const skillPlans: ZCSkillPlanRecord[] = [];
    const skillPlanKeys = new Set<string>();
    for (const [index, row] of (tables.pvpSkillPlan ?? []).entries()) {
        const path = `pvpSkillPlan[${index}]`;
        const enabled = bool(row.enabled);
        const unitId = text(String(row.unitId ?? ''), `${path}.unitId`);
        const skillChainId = number(row.skillChainId, `${path}.skillChainId`);
        const skillLevel = number(row.skillLevel, `${path}.skillLevel`);
        // unlockHeroLevel 允许 0：与旧 armySkillLevelUp 口径一致，0 表示一级就有（初始解锁），
        // 运行时筛选 `unlockHeroLevel > heroLevel` 对 0 档天然放行；负数/小数仍不合法。
        const unlockHeroLevel = number(row.unlockHeroLevel, `${path}.unlockHeroLevel`, 0);
        if (![skillChainId, skillLevel].every((value) => Number.isSafeInteger(value) && value >= 1)
            || !Number.isSafeInteger(unlockHeroLevel) || unlockHeroLevel < 0) {
            throw new Error(`[ZCStatSchema] ${path} 的技能/等级字段非法`);
        }
        const planKey = `${unitId}:${skillChainId}:${skillLevel}`;
        if (skillPlanKeys.has(planKey)) throw new Error(`[ZCStatSchema] PVP 技能升级档重复：${planKey}`);
        skillPlanKeys.add(planKey);
        const statId = row.statId == null || row.statId === ''
            ? undefined : enumValue(row.statId, STAT_IDS, `${path}.statId`);
        const operation = row.operation == null || row.operation === ''
            ? undefined : enumValue(row.operation, OPERATIONS, `${path}.operation`);
        const value = optionalNumber(row.value, `${path}.value`);
        if (enabled && ((statId == null) !== (operation == null) || (statId == null) !== (value == null))) {
            throw new Error(`[ZCStatSchema] ${path} 的 statId/operation/value 必须同时填写或同时留空`);
        }
        if (enabled && statId != null && operation != null) {
            assertZCUnitPatchOperation(statId, operation, path);
        }
        const behaviorKey = typeof row.behaviorKey === 'string' && row.behaviorKey.trim()
            ? row.behaviorKey.trim() : undefined;
        if (enabled && behaviorKey && !SKILL_BEHAVIORS.has(behaviorKey)) {
            throw new Error(`[ZCStatSchema] 未注册 behaviorKey：${behaviorKey}`);
        }
        const statusId = typeof row.statusId === 'string' && row.statusId.trim() ? row.statusId.trim() : undefined;
        let statusStatMods: Record<string, number> | undefined;
        if (statusId) {
            const raw = row.statusStatJson == null || row.statusStatJson === '' ? {} : jsonValue(row.statusStatJson, `${path}.statusStatJson`);
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`[ZCStatSchema] ${path}.statusStatJson 必须是对象`);
            statusStatMods = Object.fromEntries(Object.entries(raw).map(([name, child]) => [name, number(child, `${path}.statusStatJson.${name}`)]));
            if (!statusIds.has(statusId)) {
                statusIds.add(statusId);
                statuses.push({
                    legacyBuffKey: `pvpSkillPlan:${skillChainId}:${skillLevel}`,
                    statusId,
                    name: statusId,
                    durationSeconds: number(row.durationSeconds, `${path}.durationSeconds`, 0),
                    intervalSeconds: 0,
                    maxStacks: number(row.maxStacks, `${path}.maxStacks`, 1),
                    refreshPolicy: ZCStatusRefreshPolicy.Refresh,
                    handlerKey: 'none',
                    statMods: statusStatMods,
                    enabled,
                });
            }
        }
        skillPlans.push({
            enabled,
            modifierId: number(row.modifierId, `${path}.modifierId`),
            unitId,
            skillChainId,
            skillLevel,
            unlockHeroLevel,
            progressionMode: enumValue(row.progressionMode, PROGRESSION_MODES, `${path}.progressionMode`),
            pvpSkillId: number(row.pvpSkillId, `${path}.pvpSkillId`),
            statId,
            operation,
            value,
            behaviorKey,
            skillName: typeof row.skillName === 'string' && row.skillName.trim() ? row.skillName.trim() : undefined,
            description: typeof row.desc === 'string' && row.desc.trim() ? row.desc.trim() : undefined,
            skillKind: typeof row.skillKind === 'string' && row.skillKind.trim() ? row.skillKind.trim() : undefined,
            triggerEvent: typeof row.triggerEvent === 'string' && row.triggerEvent.trim() ? row.triggerEvent.trim() : undefined,
            stateMode: optionalEnumValue(row.stateMode, SKILL_STATES, `${path}.stateMode`) ?? ZCSkillStateMode.None,
            targetSelector: typeof row.targetSelector === 'string' && row.targetSelector.trim() ? row.targetSelector.trim() : undefined,
            statusId,
            statusStatMods,
            durationSeconds: optionalNumber(row.durationSeconds, `${path}.durationSeconds`),
            maxStacks: optionalNumber(row.maxStacks, `${path}.maxStacks`),
            replacementSkillId: optionalNumber(row.replacementSkillId, `${path}.replacementSkillId`),
            cooldown: optionalNumber(row.cooldown, `${path}.cooldown`),
            maxTriggers: optionalNumber(row.maxTriggers, `${path}.maxTriggers`),
            skillParams: parseSkillParams(row.skillParamJson, `${path}.skillParamJson`),
        });
    }

    return {
        attrMap,
        textAttrMap,
        overrides,
        textOverrides,
        growth,
        skillBindings,
        statuses,
        skillPlans,
        configHash: stableHash(tables),
    };
}

/** 扩展属性的战斗字段。比例修正交由持有基础伤害或招募间隔的系统消费。 */
const STAT_TO_PATCH: Readonly<Partial<Record<ZCStatId, readonly [
    keyof ZCUnitStatPatch | null,
    keyof ZCUnitStatPatch | null,
]>>> = Object.freeze({
    damageRate: [null, 'damageRatePct'],
    critRate: ['critRatePct', null],
    critDamage: ['critDamagePct', null],
    bulletNum: ['bulletNumFlat', null],
    bulletAngle: ['bulletAngleFlat', null],
    attackCount: ['multiHitFlat', null],
    recruitCd: ['recruitCdFlat', 'recruitCdPct'],
    recruitMaxNum: ['recruitMaxNumFlat', null],
    singleRecruitNum: ['singleRecruitNumFlat', null],
    singleRecruitLegionCount: ['singleRecruitLegionCountFlat', null],
    //  `add` 直接写比例（0.02 = 2%），不要写成 2 —— 这个字段是比例不是百分数，
    //  与 `critRatePct` 那批「20 = +20%」的口径不同。`addRate` 在这里没有意义
    //  （rate 分支要乘 `baseValue`，而它没有基础值 ⇒ 恒 0）。
    lifestealRate: ['lifestealRate', null],
    //  同样是「没有基础值、`add` 直接给绝对值」，所以第二个槽位是 null。
    hpRegenPct: ['hpRegenPct', null],
    bulletSizeScale: ['bulletSizeScale', null],
    //  体型。同样是「没有基础值、`add` 直接给百分点」（100 = ×2），
    //  所以第二个槽位是 null —— 写 `addRate` 会乘一个不存在的 baseValue，恒 0。
    bodySizePct: ['bodySizePct', null],

    //  克制条（判据即 statId）：`counter*` 是攻方增伤、`countered*` 是守方减伤。
    //  序号 = `ZC_CAMP_TRAITS` / `ZC_ATTACK_TRAITS` 的下标 + 1，值走 `add` + 百分点
    //  （45 = +45%，与 `critRate` 同口径），结算处 `zcSkillCounterMultiplier` 再除 100。
    //  `addRate` 在这里没有意义：这一列没有基础值，`rate` 分支要乘 baseValue ⇒ 恒 0。
    counterCamp1: ['counterCamp1Pct', null],
    counterCamp2: ['counterCamp2Pct', null],
    counterCamp3: ['counterCamp3Pct', null],
    counterCamp4: ['counterCamp4Pct', null],
    counterRole1: ['counterRole1Pct', null],
    counterRole2: ['counterRole2Pct', null],
    counterRole3: ['counterRole3Pct', null],
    counterRole4: ['counterRole4Pct', null],
    counteredCamp1: ['counteredCamp1Pct', null],
    counteredCamp2: ['counteredCamp2Pct', null],
    counteredCamp3: ['counteredCamp3Pct', null],
    counteredCamp4: ['counteredCamp4Pct', null],
    counteredRole1: ['counteredRole1Pct', null],
    counteredRole2: ['counteredRole2Pct', null],
    counteredRole3: ['counteredRole3Pct', null],
    counteredRole4: ['counteredRole4Pct', null],
});

const UNIT_STAT_IDS: readonly ZCStatId[] = [
    'attack', 'maxHp', 'moveSpeed', 'attackRange', 'attackInterval',
    'attackSpeed', 'attackDuration', 'attackHitTime',
    ...Object.keys(STAT_TO_PATCH) as ZCStatId[],
];

export function assertZCUnitPatchOperation(statId: ZCStatId, operation: ZCStatOperation, path: string): void {
    const fields = STAT_TO_PATCH[statId];
    if (!fields) return;
    if ((fields[0] === null && operation !== ZCStatOperation.AddRate)
        || (fields[1] === null && operation === ZCStatOperation.AddRate)) {
        throw new Error(`[ZCStatSchema] ${path} 的 ${statId} 不支持 ${ZCStatOperation[operation]}`);
    }
}

function baseValue(definition: ZCUnitDefinition, statId: ZCStatId): number {
    if (statId === 'attackSpeed') return 0;
    if (statId in definition) return Number(definition[statId as keyof ZCUnitDefinition]);
    return 0;
}

function clampStat(statId: ZCStatId, value: number): number {
    switch (statId) {
        case 'maxHp': return Math.max(1, value);
        case 'attackInterval':
        case 'attackDuration': return Math.max(0.01, value);
        case 'attack':
        case 'moveSpeed':
        case 'attackRange':
        case 'attackHitTime': return Math.max(0, value);
        default: return value;
    }
}

/** 单位定义与战斗补丁使用同一次修正折叠，属性来源明细按需生成。 */
export function applyZCTypedUnitModifiers(
    base: ZCUnitDefinition,
    modifiers: readonly ZCTypedModifier[],
    includeBreakdown = true,
): { definition: ZCUnitDefinition; breakdown: readonly ZCStatBreakdown[]; statPatch: ZCUnitStatPatch } {
    const unitMods = modifiers
        .filter((item) => item.domain === ZCModifierDomain.Unit && item.targetUnitId === base.unitId)
        .sort((left, right) => left.priority - right.priority || String(left.sourceId).localeCompare(String(right.sourceId)));
    const sourcesByStat = new Map<ZCStatId, ZCTypedModifier[]>();
    for (const item of unitMods) {
        const sources = sourcesByStat.get(item.statId);
        if (sources) sources.push(item);
        else sourcesByStat.set(item.statId, [item]);
    }

    const values = new Map<ZCStatId, number>();
    const breakdown: ZCStatBreakdown[] = [];
    const statPatch: ZCUnitStatPatch = {};
    for (const statId of UNIT_STAT_IDS) {
        const sources = sourcesByStat.get(statId) ?? [];
        if (!sources.length && (statId === 'attackSpeed' || (!includeBreakdown && STAT_TO_PATCH[statId]))) continue;
        const baseStat = baseValue(base, statId);
        let lastOverride: ZCTypedModifier | undefined;
        let flat = 0;
        let rate = 0;
        let serverRate = 0;
        let multiplier = 1;
        for (const source of sources) {
            assertZCUnitPatchOperation(statId, source.operation, `修改器 ${source.sourceId}`);
            switch (source.operation) {
                case ZCStatOperation.Override: lastOverride = source; break;
                case ZCStatOperation.Add: flat += source.value; break;
                case ZCStatOperation.AddRate:
                    rate += source.value;
                    if (source.sourceKind === ZCModifierSourceKind.Server) serverRate += source.value;
                    break;
                case ZCStatOperation.Multiply: multiplier *= source.value; break;
            }
        }
        const override = lastOverride?.value ?? null;
        const serverOverride = lastOverride?.sourceKind === ZCModifierSourceKind.Server;
        if (serverOverride) rate = serverRate;
        // 攻速自身是比例，折成攻击间隔时才应用于基础值。
        let effective = override ?? (statId === 'attackSpeed' ? flat + rate : (baseStat + flat) * (1 + rate)) * multiplier;
        if (serverOverride) {
            // 服务端定值已含本地构筑，只再叠加协议下发的比例，并收敛乘法浮点尾数。
            if (rate !== 0) effective = Number((effective * (1 + rate)).toPrecision(15));
        } else {
            effective = clampStat(statId, effective);
        }

        const fields = STAT_TO_PATCH[statId];
        if (fields) {
            const [flatKey, pctKey] = fields;
            if (statId === 'damageRate') effective = rate;
            const flatPatch = statId === 'recruitCd' ? override ?? flat : effective;
            const pctPatch = statId === 'recruitCd'
                ? (override === null ? rate * multiplier + (multiplier - 1) : 0)
                : rate;
            if (flatKey && flatPatch !== 0) statPatch[flatKey] = flatPatch;
            if (pctKey && pctPatch !== 0) statPatch[pctKey] = Number((pctPatch * 100).toPrecision(15));
        } else {
            values.set(statId, effective);
        }
        if (includeBreakdown) {
            breakdown.push({
                statId,
                base: baseStat,
                flat,
                rate,
                multiplier,
                override,
                effective,
                sources: sources.map(({ sourceId, sourceKind, operation, value }) => ({ sourceId, sourceKind, operation, value })),
            });
        }
    }

    const attackSpeedRate = values.get('attackSpeed') ?? 0;
    const directInterval = values.get('attackInterval') ?? base.attackInterval;
    const attackInterval = Math.max(0.01, directInterval * Math.max(0.01, 1 - attackSpeedRate));
    const attackDuration = values.get('attackDuration') ?? base.attackDuration;
    return {
        definition: {
            ...base,
            attack: values.get('attack') ?? base.attack,
            maxHp: values.get('maxHp') ?? base.maxHp,
            moveSpeed: values.get('moveSpeed') ?? base.moveSpeed,
            attackRange: values.get('attackRange') ?? base.attackRange,
            attackInterval,
            attackDuration,
            attackHitTime: Math.min(attackDuration, values.get('attackHitTime') ?? base.attackHitTime),
        },
        breakdown,
        statPatch,
    };
}
