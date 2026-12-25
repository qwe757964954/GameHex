import { ZCCombatEventType, ZCModifierDomain, ZCSkillProgressionMode, ZCSourceUnit, ZCStatOperation } from '../../generated/refGen/ZCConfigEnums';
import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import type { ZCUnitDefinition } from './ZCCombatCatalog';
import type { IZCBattleRates } from './ZCMatchConfig';
import { missileLog, zcIsMissileWatchUnit } from '../ZCMissileSkillDiagnostics';
import { skillCastLog, zcSkillCastWatched } from '../ZCSkillCastDiagnostics';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import {
    collectZCFormulaModifiers,
    applyZCFormulaModifiers,
    type IZCFormulaModifier,
    indexGeneralStarRows,
    mergeSkillAttrModifierRows,
    type ZCGeneralStarRecord,
    type ZCModifierRecord,
} from './ZCModifierEngine';
import {
    applyZCTypedUnitModifiers,
    findZCModifierOverride,
    findZCTextModifierOverride,
    isZCTextAttackValue,
    ZCModifierSourceKind,
    parseZCModifierAdapterCatalogs,
    readZCSkillMixStats,
    assertZCUnitPatchOperation,
    type ZCModifierAdapterCatalogs,
    type ZCModifierAdapterTables,
    type ZCSkillPlanRecord,
    type ZCStatBreakdown,
    type ZCStatId,
    type ZCTextAttackModifier,
    type ZCTypedModifier,
} from './ZCStatSchema';

export interface ZCGeneralStarSelection {
    generalId: number;
    star: number;
}

export interface IZCServerStatModifier {
    readonly statId: 'attack' | 'maxHp';

    readonly operation: 'add' | 'addRate';
    readonly value: number;
}

export interface ZCCombatBuildSelection {
    unitId: string;

    serverAttributes?: Readonly<Partial<Pick<ZCUnitDefinition, 'attack' | 'maxHp'>>>;

    serverModifiers?: readonly IZCServerStatModifier[];
    level?: number;

    heroLevel?: number;
    generalStar?: ZCGeneralStarSelection;
    equipmentModifierIds?: readonly number[];
    gemModifierIds?: readonly number[];
    skillModifierIds?: readonly number[];
}

export interface ZCUnitStatPatch {
    attackFlat?: number;
    attackPct?: number;
    maxHpFlat?: number;
    maxHpPct?: number;
    moveSpeedFlat?: number;
    moveSpeedPct?: number;
    attackRangeFlat?: number;
    attackRangePct?: number;
    attackIntervalFlat?: number;
    attackSpeedPct?: number;
    attackDurationFlat?: number;
    attackHitTimeFlat?: number;

    damageRatePct?: number;

    /** 技能伤害加成（百分点）：作用于该单位自身产出的技能伤害（含普攻/主动技/弹道），如「疾风箭伤害」词条。 */
    skillDamagePct?: number;

    /** 受到伤害修正（百分点，负=减伤）：与 statusMods.damageTakenPct 同口径相加，如「坦克职业受到伤害减少」。 */
    damageTakenPct?: number;

    highHpDamageRatePct?: number;

    lifestealRate?: number;

    hpRegenPct?: number;

    bulletSizeScale?: number;

    bodySizePct?: number;

    critRatePct?: number;

    critDamagePct?: number;

    counterCamp1Pct?: number;
    counterCamp2Pct?: number;
    counterCamp3Pct?: number;
    counterCamp4Pct?: number;
    counterRole1Pct?: number;
    counterRole2Pct?: number;
    counterRole3Pct?: number;
    counterRole4Pct?: number;
    counteredCamp1Pct?: number;
    counteredCamp2Pct?: number;
    counteredCamp3Pct?: number;
    counteredCamp4Pct?: number;
    counteredRole1Pct?: number;
    counteredRole2Pct?: number;
    counteredRole3Pct?: number;
    counteredRole4Pct?: number;

    bulletNumFlat?: number;

    bulletAngleFlat?: number;

    multiHitFlat?: number;

    recruitCdFlat?: number;

    recruitCdPct?: number;

    singleRecruitNumFlat?: number;

    singleRecruitLegionCountFlat?: number;

    recruitMaxNumFlat?: number;
}

export interface ZCCompiledModifierLoadout {
    sourceKey: string;
    sourceKind: ZCModifierSourceKind;
    generalId?: number;
    star?: number;
    targetUnitId: string;
    appliedModifierIds: readonly number[];
    rawAttributes?: Readonly<Record<string, unknown>>;
    formulaModifiers?: readonly IZCFormulaModifier[];

    statPatch?: Readonly<ZCUnitStatPatch>;
    typedModifiers: readonly ZCTypedModifier[];
    textModifiers?: readonly ZCTextAttackModifier[];

    skillPlans: readonly ZCSkillPlanRecord[];

    empoweredLocked?: boolean;

    empoweredBagKey?: string;
    unsupportedAttributes: readonly string[];
    configHash: string;
}

export interface ZCModifierCatalogs {
    modifiers: ReadonlyMap<number, ZCModifierRecord>;
    generalStars: ReadonlyMap<string, ZCGeneralStarRecord>;
    adapters: ZCModifierAdapterCatalogs;
    readonly wallSkinEquipModifierIds?: ReadonlySet<number>;
}

type PackedRows = { k?: unknown; v?: unknown };

function normalizeRows(value: unknown): Record<string, unknown>[] {
    if (Array.isArray(value)) return value.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object');
    if (!value || typeof value !== 'object') return [];
    const packed = value as PackedRows;
    if (!Array.isArray(packed.k) || !Array.isArray(packed.v)) return [];
    const keys = packed.k.map(String);
    return packed.v.flatMap((values) => Array.isArray(values)
        ? [Object.fromEntries(keys.map((key, index) => [key, values[index]]))]
        : []);
}

const EMPTY_ADAPTERS = parseZCModifierAdapterCatalogs({});
const EMPTY_CATALOGS: ZCModifierCatalogs = {
    modifiers: new Map(),
    generalStars: new Map(),
    adapters: EMPTY_ADAPTERS,
};

export function parseZCModifierCatalogs(
    modifierRows: unknown,
    generalStarRows: unknown,
    adapterTables: ZCModifierAdapterTables = {},
): ZCModifierCatalogs {
    const modifiers = mergeSkillAttrModifierRows(normalizeRows(modifierRows));
    return {
        modifiers,
        generalStars: indexGeneralStarRows(normalizeRows(generalStarRows)),
        adapters: parseZCModifierAdapterCatalogs(adapterTables, modifiers),
    };
}

export function getZCModifierCatalogs(): ZCModifierCatalogs {
    return ZC_RUNTIME_CONFIG.snapshot.modifierCatalogs ?? EMPTY_CATALOGS;
}

function compileTypedModifiers(
    modifierIds: readonly number[],
    targetUnitId: string,
    sourceKind: ZCModifierSourceKind,
    catalogs: ZCModifierCatalogs,
    mode: 'strict' | 'text' | 'campGem' = 'strict',
): { modifiers: ZCTypedModifier[]; textModifiers: ZCTextAttackModifier[]; unsupported: string[] } {
    const result: ZCTypedModifier[] = [];
    const textModifiers: ZCTextAttackModifier[] = [];
    const unsupported = new Set<string>();
    const campGem = mode === 'campGem';
    for (const modifierId of modifierIds) {
        const record = catalogs.modifiers.get(modifierId);
        if (!record) throw new Error(`[ZCModifierRuntime] 找不到修改器 ${modifierId}`);

        if (campGem && record.modify.some((operation) => operation.type !== '修改属性' && operation.type !== '替换属性')) {
            continue;
        }
        const reportUnsupported = (key: string) => {
            unsupported.add(campGem ? `${modifierId}:${key}` : key);
        };
        for (const operation of record.modify) {
            if (operation.type !== '修改属性' && operation.type !== '替换属性') {
                continue;
            }
            if (!operation.data || typeof operation.data !== 'object' || Array.isArray(operation.data)) continue;
            for (const [legacyKey, rawValue] of Object.entries(operation.data as Record<string, unknown>)) {
                const textMapping = catalogs.adapters.textAttrMap.get(legacyKey);
                if (!campGem && textMapping?.enabled) {
                    const override = findZCTextModifierOverride(
                        catalogs.adapters, modifierId, legacyKey, targetUnitId, sourceKind,
                    );
                    const value = override?.enabled ? override.value : rawValue;

                    if (!isZCTextAttackValue(textMapping.statId, value)) continue;
                    const bindings = catalogs.adapters.skillBindings.filter((binding) => binding.enabled
                        && binding.targetUnitId === targetUnitId && binding.parameterKey === legacyKey);
                    if (!bindings.length) throw new Error(`[ZCModifierRuntime] 技能属性缺少技能映射：${targetUnitId}:${legacyKey}`);
                    for (const binding of bindings) textModifiers.push({
                        sourceId: modifierId, targetUnitId, skillId: binding.pvpSkillId,
                        statId: textMapping.statId, value, priority: textMapping.priority,
                    });
                    continue;
                }
                if (mode === 'text') continue;

                const mapping = catalogs.adapters.attrMap.get(legacyKey)
                    ?? (campGem && legacyKey === '暴击率' && catalogs.wallSkinEquipModifierIds?.has(modifierId)
                        ? catalogs.adapters.attrMap.get('宝石暴击率') : undefined);
                if (!mapping?.enabled || (campGem && mapping.domain !== ZCModifierDomain.Unit)) {
                    reportUnsupported(legacyKey);
                    continue;
                }
                let normalizedRawValue: number;
                if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
                    normalizedRawValue = rawValue;
                } else if (mapping.sourceUnit === ZCSourceUnit.Text && mapping.handlerKey === 'banner_crit_name' && typeof rawValue === 'string') {
                    const matched = /([135])星$/.exec(rawValue);
                    normalizedRawValue = matched?.[1] === '5' ? 50 : matched?.[1] === '3' ? 40 : matched?.[1] === '1' ? 30 : NaN;
                    if (!Number.isFinite(normalizedRawValue)) {
                        reportUnsupported(legacyKey);
                        continue;
                    }
                } else {
                    reportUnsupported(legacyKey);
                    continue;
                }
                if (mapping.domain === ZCModifierDomain.Skill && !catalogs.adapters.skillBindings.some((binding) => (
                    binding.enabled && binding.targetUnitId === targetUnitId && binding.parameterKey === legacyKey
                ))) {
                    throw new Error(`[ZCModifierRuntime] 技能属性缺少技能映射：${targetUnitId}:${legacyKey}`);
                }
                const override = findZCModifierOverride(catalogs.adapters, modifierId, legacyKey, targetUnitId, sourceKind);
                if (campGem && override?.enabled && override.domain !== ZCModifierDomain.Unit) {
                    reportUnsupported(legacyKey);
                    continue;
                }
                let value = override?.enabled ? override.value : normalizedRawValue * mapping.scale;
                const min = mapping.min;
                const max = mapping.max;
                if (min != null) value = Math.max(min, value);
                if (max != null) value = Math.min(max, value);
                const domain = override?.enabled ? override.domain : mapping.domain;
                const statId = override?.enabled ? override.statId : mapping.statId;
                const statOperation = override?.enabled ? override.operation
                    : (operation.type === '替换属性' ? ZCStatOperation.Override : mapping.operation);
                if (domain === ZCModifierDomain.Unit) {
                    assertZCUnitPatchOperation(statId, statOperation, `修改器 ${modifierId}:${legacyKey}`);
                }
                result.push({
                    sourceId: modifierId,
                    sourceKind,
                    targetUnitId,
                    domain,
                    statId,
                    operation: statOperation,
                    value,
                    priority: mapping.priority,
                    legacyKey,
                    handlerKey: mapping.handlerKey,
                });
            }
        }
    }
    return { modifiers: result, textModifiers, unsupported: [...unsupported] };
}

function attackModeFromText(value: string): ZCCombatEventType {
    if (value === 'melee') return ZCCombatEventType.Melee;
    if (value === 'projectile') return ZCCombatEventType.Projectile;
    if (value === 'area') return ZCCombatEventType.Area;
    const numeric = Number(value);
    if (numeric === ZCCombatEventType.Melee || numeric === ZCCombatEventType.Projectile
        || numeric === ZCCombatEventType.Area) {
        return numeric as ZCCombatEventType;
    }
    throw new Error(`[ZCModifierRuntime] 未知普攻类型：${value}`);
}

function assertUnit(targetUnitId: string, units: readonly ZCUnitDefinition[]): ZCUnitDefinition {
    const unit = units.find((item) => item.unitId === targetUnitId);
    if (!unit) throw new Error(`[ZCModifierRuntime] 单位 ${targetUnitId} 不在本局单位表中`);
    return unit;
}

function compileIdsLoadout(
    targetUnitId: string,
    modifierIds: readonly number[],
    sourceKind: ZCModifierSourceKind,
    sourceKey: string,
    units: readonly ZCUnitDefinition[],
    catalogs: ZCModifierCatalogs,
    metadata: Pick<ZCCompiledModifierLoadout, 'generalId' | 'star'> = {},
): ZCCompiledModifierLoadout {
    assertUnit(targetUnitId, units);
    const formulaModifiers = collectZCFormulaModifiers(modifierIds, catalogs.modifiers);

    if (!catalogs.adapters.attrMap.size && !catalogs.adapters.textAttrMap.size) {
        const attributes: Record<string, unknown> = {};
        applyZCFormulaModifiers(attributes, formulaModifiers);
        const unsupportedAttributes: string[] = [];
        const numericAttributes: string[] = [];
        for (const [name, value] of Object.entries(attributes)) {
            if (typeof value === 'number' && Number.isFinite(value)) numericAttributes.push(name);
            else unsupportedAttributes.push(name);
        }

        if (numericAttributes.length) {
            throw new Error(`[ZCModifierRuntime] pvpAttrMap 未加载，无法编译 ${sourceKey} 的数值属性：`
                + numericAttributes.join(', '));
        }
        return {
            sourceKey,
            sourceKind,
            ...metadata,
            targetUnitId,
            appliedModifierIds: [...modifierIds],
            formulaModifiers,
            typedModifiers: [],
            skillPlans: [],
            unsupportedAttributes,
            configHash: catalogs.adapters.configHash,
        };
    }

    const typed = compileTypedModifiers(modifierIds, targetUnitId, sourceKind, catalogs);
    if (typed.unsupported.length) {
        throw new Error(`[ZCModifierRuntime] ${sourceKey} 存在未映射属性：${typed.unsupported.join(', ')}`);
    }
    return {
        sourceKey,
        sourceKind,
        ...metadata,
        targetUnitId,
        appliedModifierIds: [...modifierIds],
        formulaModifiers,
        typedModifiers: typed.modifiers,
        textModifiers: typed.textModifiers,
        skillPlans: [],
        unsupportedAttributes: typed.unsupported,
        configHash: catalogs.adapters.configHash,
    };
}

export function compileZCCampGemLoadouts(
    modifierIds: readonly number[],
    targetUnitIds: ReadonlySet<string>,
    units: readonly ZCUnitDefinition[],
    catalogs: ZCModifierCatalogs,
): readonly ZCCompiledModifierLoadout[] {
    const missing = new Set<number>();
    const knownIds = modifierIds.filter((id) => {
        if (catalogs.modifiers.has(id)) return true;
        missing.add(id);
        return false;
    });
    const unsupported = new Set<string>();
    const loadouts: ZCCompiledModifierLoadout[] = [];
    for (const unit of units) {
        if (!targetUnitIds.has(unit.unitId)) continue;
        const typed = compileTypedModifiers(knownIds, unit.unitId, ZCModifierSourceKind.Gem, catalogs, 'campGem');
        for (const key of typed.unsupported) unsupported.add(key);
        if (!typed.modifiers.length) continue;
        const appliedIds = new Set(typed.modifiers.map((item) => item.sourceId));
        loadouts.push({
            sourceKey: `gem:${unit.unitId}`,
            sourceKind: ZCModifierSourceKind.Gem,
            targetUnitId: unit.unitId,
            appliedModifierIds: knownIds.filter((id) => appliedIds.has(id)),
            typedModifiers: typed.modifiers,
            skillPlans: [],
            unsupportedAttributes: typed.unsupported,
            configHash: catalogs.adapters.configHash,
        });
    }
    if (missing.size || unsupported.size) {
        if (ZCDC_LOG_WARNINGS) console.warn('[ZCModifierRuntime] 阵营宝石存在缺失 ID 或未适配词条', [...missing], [...unsupported]);
    }
    return loadouts;
}

export function compileZCGeneralStarLoadout(
    selection: ZCGeneralStarSelection,
    units: readonly ZCUnitDefinition[],
    catalogs: ZCModifierCatalogs = getZCModifierCatalogs(),
): ZCCompiledModifierLoadout {
    const key = `${selection.generalId}:${selection.star}`;
    const row = catalogs.generalStars.get(key);
    if (!row) throw new Error(`[ZCModifierRuntime] generalStar 不存在：${key}`);
    const targetUnitId = String(selection.generalId);
    return compileIdsLoadout(
        targetUnitId,
        [...row.modify, ...row.impactData],
        ZCModifierSourceKind.GeneralStar,
        `generalStar:${key}`,
        units,
        catalogs,
        { generalId: selection.generalId, star: selection.star },
    );
}

function compileGrowthLoadout(
    unitId: string,
    level: number,
    catalogs: ZCModifierCatalogs,
): ZCCompiledModifierLoadout {
    const row = catalogs.adapters.growth.get(`${unitId}:${level}`);
    if (!row || !row.enabled) throw new Error(`[ZCModifierRuntime] PVP 成长不存在或未启用：${unitId}:${level}`);
    const values: Array<[ZCStatId, ZCStatOperation, number]> = [
        ['attack', ZCStatOperation.Add, row.attackFlat],
        ['attack', ZCStatOperation.AddRate, row.attackRate],
        ['maxHp', ZCStatOperation.Add, row.maxHpFlat],
        ['maxHp', ZCStatOperation.AddRate, row.maxHpRate],
        ['moveSpeed', ZCStatOperation.AddRate, row.moveSpeedRate],
        ['attackRange', ZCStatOperation.Add, row.attackRangeFlat],
    ];
    const typedModifiers: ZCTypedModifier[] = values
        .filter(([, , value]) => value !== 0)
        .map(([statId, operation, value]) => ({
            sourceId: `${unitId}:${level}`,
            sourceKind: ZCModifierSourceKind.Growth,
            targetUnitId: unitId,
            domain: ZCModifierDomain.Unit,
            statId,
            operation,
            value,
            priority: 50,
        }));
    return {
        sourceKey: `growth:${unitId}:${level}`,
        sourceKind: ZCModifierSourceKind.Growth,
        targetUnitId: unitId,
        appliedModifierIds: [],
        typedModifiers,
        skillPlans: [],
        unsupportedAttributes: [],
        configHash: catalogs.adapters.configHash,
    };
}

function foldSelectedSkillPlans<
    T extends Pick<ZCSkillPlanRecord, 'skillChainId' | 'skillLevel' | 'progressionMode'>,
>(rows: Iterable<T>): readonly T[] {
    const groups = new Map<number, T[]>();
    for (const row of rows) {
        const group = groups.get(row.skillChainId) ?? [];
        group.push(row);
        groups.set(row.skillChainId, group);
    }
    const selected: T[] = [];
    for (const group of groups.values()) {
        group.sort((left, right) => left.skillLevel - right.skillLevel);
        const current = group[group.length - 1];
        if (current.progressionMode === ZCSkillProgressionMode.Accumulate) selected.push(...group);
        else selected.push(current);
    }
    return selected.sort((left, right) => left.skillChainId - right.skillChainId || left.skillLevel - right.skillLevel);
}

export function selectZCSkillPlans(
    unitId: string,
    heroLevel: number,
    catalogs: ZCModifierCatalogs = getZCModifierCatalogs(),
): readonly ZCSkillPlanRecord[] {
    if (!Number.isSafeInteger(heroLevel) || heroLevel < 1) return [];
    return foldSelectedSkillPlans(catalogs.adapters.skillPlans.filter((row) =>
        row.enabled && row.unitId === unitId && row.unlockHeroLevel <= heroLevel));
}

export interface IZCTowerPassivePlan {
    readonly modifierId: number;
    readonly skillChainId: number;
    readonly skillLevel: number;
    readonly unlockHeroLevel: number;
    readonly progressionMode: ZCSkillProgressionMode;
    readonly statId: ZCStatId;
    readonly operation: ZCStatOperation;
    readonly value: number;
}

export interface IZCTowerPassiveBonuses {
    readonly maxHpFlat: number;
    readonly maxHpRate: number;
    readonly maxHpMultiplier: number;
    readonly attackFlat: number;
    readonly attackRate: number;
    readonly attackMultiplier: number;
    readonly damageRate: number;
}

export const EMPTY_ZC_TOWER_PASSIVE_BONUSES: IZCTowerPassiveBonuses = Object.freeze({
    maxHpFlat: 0,
    maxHpRate: 0,
    maxHpMultiplier: 1,
    attackFlat: 0,
    attackRate: 0,
    attackMultiplier: 1,
    damageRate: 0,
});

export function compileZCTowerPassivePlans(
    towerId: number,
    skillPlans: readonly ZCSkillPlanRecord[],
): readonly IZCTowerPassivePlan[] {
    const unitId = String(towerId);
    const compiled: IZCTowerPassivePlan[] = [];
    for (const row of skillPlans) {
        if (!row.enabled || row.unitId !== unitId || row.statId == null || row.operation == null || row.value == null) continue;
        compiled.push(Object.freeze({
            modifierId: row.modifierId,
            skillChainId: row.skillChainId,
            skillLevel: row.skillLevel,
            unlockHeroLevel: row.unlockHeroLevel,
            progressionMode: row.progressionMode,
            statId: row.statId,
            operation: row.operation,
            value: row.value,
        }));
    }
    compiled.sort((left, right) => left.skillChainId - right.skillChainId || left.skillLevel - right.skillLevel);
    return Object.freeze(compiled);
}

export function selectZCTowerPassivePlans(
    plans: readonly IZCTowerPassivePlan[],
    options?: { readonly unitSkillIds?: readonly number[]; readonly level?: number },
): readonly IZCTowerPassivePlan[] {
    if (!plans.length) return [];
    const skillIds = options?.unitSkillIds;
    if (skillIds?.length) {
        const wanted = new Set(skillIds);
        const matched = plans.filter((plan) => wanted.has(plan.modifierId));
        if (matched.length) return foldSelectedSkillPlans(matched);
    }
    const level = options?.level;
    if (level !== undefined && Number.isSafeInteger(level) && level >= 1) {
        return foldSelectedSkillPlans(plans.filter((plan) => plan.unlockHeroLevel <= level));
    }
    return [];
}

export function resolveZCTowerPassiveBonuses(
    plans: readonly IZCTowerPassivePlan[],
): IZCTowerPassiveBonuses {
    if (!plans.length) return EMPTY_ZC_TOWER_PASSIVE_BONUSES;
    let maxHpFlat = 0;
    let maxHpRate = 0;
    let maxHpMultiplier = 1;
    let attackFlat = 0;
    let attackRate = 0;
    let attackMultiplier = 1;
    let damageRate = 0;
    for (const plan of plans) {
        if (plan.statId === 'maxHp') {
            if (plan.operation === ZCStatOperation.Add) maxHpFlat += plan.value;
            else if (plan.operation === ZCStatOperation.AddRate) maxHpRate += plan.value;
            else if (plan.operation === ZCStatOperation.Multiply) maxHpMultiplier *= plan.value;
        } else if (plan.statId === 'attack') {
            if (plan.operation === ZCStatOperation.Add) attackFlat += plan.value;
            else if (plan.operation === ZCStatOperation.AddRate) attackRate += plan.value;
            else if (plan.operation === ZCStatOperation.Multiply) attackMultiplier *= plan.value;
        } else if (plan.statId === 'damageRate' && plan.operation === ZCStatOperation.AddRate) {
            damageRate += plan.value;
        }
    }
    return Object.freeze({
        maxHpFlat,
        maxHpRate,
        maxHpMultiplier,
        attackFlat,
        attackRate,
        attackMultiplier,
        damageRate,
    });
}

export function applyZCTowerStatBonus(
    base: number,
    flat: number,
    rate: number,
    multiplier: number,
    min: number,
    roundInt: boolean,
): number {
    if (flat === 0 && rate === 0 && multiplier === 1) return base;
    const value = Math.max(min, (base + flat) * Math.max(0, 1 + rate) * multiplier);
    return roundInt ? Math.max(min, Math.round(value)) : value;
}

const ZC_MAIN_CHAIN_MIN = 100000;
const ZC_MAIN_CHAIN_MAX = 110000;

function isZCEmpoweredLocked(
    unitId: string,
    skillPlans: readonly ZCSkillPlanRecord[],
    catalogs: ZCModifierCatalogs,
): boolean {
    const unlocked = new Set(skillPlans.map((row) => row.skillChainId));
    for (const row of catalogs.adapters.skillPlans) {
        if (!row.enabled || row.unitId !== unitId) continue;
        if (row.skillChainId < ZC_MAIN_CHAIN_MIN || row.skillChainId >= ZC_MAIN_CHAIN_MAX) continue;
        if (!unlocked.has(row.skillChainId)) return true;
    }
    return false;
}

function zcEmpoweredBagKey(
    unitId: string,
    skillPlans: readonly ZCSkillPlanRecord[],
    catalogs: ZCModifierCatalogs,
): string | undefined {
    const selected = skillPlans[0]?.pvpSkillId;
    if (selected) return `${unitId}:${selected}`;
    const row = catalogs.adapters.skillPlans.find((item) => item.enabled && item.unitId === unitId);
    return row ? `${unitId}:${row.pvpSkillId}` : undefined;
}

function compileSkillPlanLoadout(
    unitId: string,
    heroLevel: number,
    catalogs: ZCModifierCatalogs,
): ZCCompiledModifierLoadout | null {
    const isMissileUnit = zcIsMissileWatchUnit(unitId);
    const skillPlans = selectZCSkillPlans(unitId, heroLevel, catalogs);
    if (isMissileUnit) {
        missileLog('配表', `导弹监视单位 ${unitId} heroLevel=${heroLevel}`
            + ` | 命中技能链 ${skillPlans.map(row => `${row.skillChainId}@Lv${row.skillLevel}`).join(' ') || '（空）'}`
            + ` | 含 101003 追踪导弹？${skillPlans.some(row => row.skillChainId === 101003)}`);
    }

    if (zcSkillCastWatched(unitId)) {
        const locked = catalogs.adapters.skillPlans
            .filter(row => row.enabled && row.unitId === unitId && row.unlockHeroLevel > heroLevel)
            .map(row => `${row.skillChainId}@${row.unlockHeroLevel}级`);
        skillCastLog('构筑', `${unitId} heroLevel=${heroLevel}`
            + ` | 选中 ${skillPlans.map(row => `${row.skillChainId}/Lv${row.skillLevel}`).join(' ') || '（空）'}`
            + ` | 因等级未解锁 ${locked.join(' ') || '无'}`);
    }
    if (!skillPlans.length) return null;
    const modifierIds = skillPlans.map((row) => row.modifierId);

    const legacyModifierIds = modifierIds.filter((id) => catalogs.modifiers.has(id));
    const formulaModifiers = collectZCFormulaModifiers(legacyModifierIds, catalogs.modifiers);
    const typedModifiers: ZCTypedModifier[] = skillPlans.flatMap((row) => {
        const main: ZCTypedModifier[] = row.statId && row.operation && row.value != null
            ? [{
                sourceId: row.modifierId,
                sourceKind: ZCModifierSourceKind.Skill,
                targetUnitId: unitId,
                domain: ZCModifierDomain.Unit,
                statId: row.statId,
                operation: row.operation,
                value: row.value,
                priority: 100,
            }]
            : [];

        const mix = readZCSkillMixStats(row.skillParams).map((entry) => ({
            sourceId: row.modifierId,
            sourceKind: ZCModifierSourceKind.Skill,
            targetUnitId: unitId,
                domain: ZCModifierDomain.Unit,
            statId: entry.statId,
            operation: entry.operation,
            value: entry.value,
            priority: 100,
        }));
        return [...main, ...mix];
    });
    const textModifiers = legacyModifierIds.length
        ? compileTypedModifiers(legacyModifierIds, unitId, ZCModifierSourceKind.Skill, catalogs, 'text').textModifiers
        : [];
    return {
        sourceKey: `skillPlan:${unitId}:${heroLevel}`,
        sourceKind: ZCModifierSourceKind.Skill,
        targetUnitId: unitId,
        appliedModifierIds: modifierIds,
        formulaModifiers,
        typedModifiers,
        textModifiers,
        skillPlans,

        empoweredLocked: isZCEmpoweredLocked(unitId, skillPlans, catalogs) || undefined,
        empoweredBagKey: zcEmpoweredBagKey(unitId, skillPlans, catalogs),
        unsupportedAttributes: [],
        configHash: catalogs.adapters.configHash,
    };
}

export function compileZCCombatBuild(
    selection: ZCCombatBuildSelection,
    units: readonly ZCUnitDefinition[],
    catalogs: ZCModifierCatalogs = getZCModifierCatalogs(),
): readonly ZCCompiledModifierLoadout[] {
    assertUnit(selection.unitId, units);
    const result: ZCCompiledModifierLoadout[] = [];
    if (selection.level != null) result.push(compileGrowthLoadout(selection.unitId, selection.level, catalogs));
    if (selection.heroLevel != null) {
        const skillPlan = compileSkillPlanLoadout(selection.unitId, selection.heroLevel, catalogs);
        if (skillPlan) result.push(skillPlan);
    }
    if (selection.generalStar) {
        if (String(selection.generalStar.generalId) !== selection.unitId) {
            throw new Error(`[ZCModifierRuntime] generalId ${selection.generalStar.generalId} 与 unitId ${selection.unitId} 不一致`);
        }
        result.push(compileZCGeneralStarLoadout(selection.generalStar, units, catalogs));
    }
    const append = (ids: readonly number[] | undefined, kind: ZCModifierSourceKind) => {
        if (!ids?.length) return;
        result.push(compileIdsLoadout(selection.unitId, ids, kind, `${kind}:${selection.unitId}`, units, catalogs));
    };
    append(selection.equipmentModifierIds, ZCModifierSourceKind.Equipment);
    append(selection.gemModifierIds, ZCModifierSourceKind.Gem);
    append(selection.skillModifierIds, ZCModifierSourceKind.Skill);
    if (selection.serverAttributes || selection.serverModifiers?.length) {
        const typedModifiers: ZCTypedModifier[] = [];
        for (const statId of ['attack', 'maxHp'] as const) {
            const value = selection.serverAttributes?.[statId];
            if (value === undefined) continue;
            if (!Number.isFinite(value) || (statId === 'maxHp' && value === 0)) {
                throw new Error(`[ZCModifierRuntime] 服务端英雄属性无效：${selection.unitId}:${statId}=${value}`);
            }
            typedModifiers.push({
                sourceId: selection.unitId, sourceKind: ZCModifierSourceKind.Server, targetUnitId: selection.unitId,
                domain: ZCModifierDomain.Unit, statId, operation: ZCStatOperation.Override, value, priority: 1000,
            });
        }
        for (const modifier of selection.serverModifiers ?? []) {
            if (!Number.isFinite(modifier.value)) {
                throw new Error(`[ZCModifierRuntime] 服务端英雄增量属性无效：`
                    + `${selection.unitId}:${modifier.statId}.${modifier.operation}=${modifier.value}`);
            }
            typedModifiers.push({
                sourceId: selection.unitId, sourceKind: ZCModifierSourceKind.Server, targetUnitId: selection.unitId,
                domain: ZCModifierDomain.Unit, statId: modifier.statId,
                operation: modifier.operation === 'add' ? ZCStatOperation.Add : ZCStatOperation.AddRate,
                value: modifier.value,

                priority: 900,
            });
        }
        if (typedModifiers.length) result.push({
            sourceKey: `serverAttrs:${selection.unitId}`, sourceKind: ZCModifierSourceKind.Server, targetUnitId: selection.unitId,
            appliedModifierIds: [], typedModifiers,
            skillPlans: [], unsupportedAttributes: [], configHash: catalogs.adapters.configHash,
        });
    }
    return result;
}

function resolveLegacyPatch(base: ZCUnitDefinition, loadouts: readonly ZCCompiledModifierLoadout[]): ZCUnitDefinition {
    const patches = loadouts.flatMap((loadout) => loadout.statPatch ? [loadout.statPatch] : []);
    const sum = (key: keyof ZCUnitStatPatch): number => patches.reduce((total, patch) => total + (patch[key] ?? 0), 0);
    const scaled = (value: number, flatKey: keyof ZCUnitStatPatch, pctKey: keyof ZCUnitStatPatch): number => (
        (value + sum(flatKey)) * Math.max(0, 1 + sum(pctKey) / 100)
    );
    const attackDuration = Math.max(0.01, base.attackDuration + sum('attackDurationFlat'));
    return {
        ...base,
        attack: Math.max(0, scaled(base.attack, 'attackFlat', 'attackPct')),
        maxHp: Math.max(1, scaled(base.maxHp, 'maxHpFlat', 'maxHpPct')),
        moveSpeed: Math.max(0, scaled(base.moveSpeed, 'moveSpeedFlat', 'moveSpeedPct')),
        attackRange: Math.max(0, scaled(base.attackRange, 'attackRangeFlat', 'attackRangePct')),
        attackInterval: Math.max(0.01, (base.attackInterval + sum('attackIntervalFlat')) * Math.max(0.01, 1 - sum('attackSpeedPct') / 100)),
        attackDuration,
        attackHitTime: Math.min(attackDuration, Math.max(0, base.attackHitTime + sum('attackHitTimeFlat'))),
    };
}

function applyZCTextModifiers(
    definition: ZCUnitDefinition,
    matched: readonly ZCCompiledModifierLoadout[],
): ZCUnitDefinition {
    const textModifiers = matched.flatMap((loadout) => loadout.textModifiers ?? [])
        .sort((left, right) => left.priority - right.priority);
    if (!textModifiers.length) return definition;
    let attackProfile = definition.attackProfile;
    let empoweredProfile = definition.empoweredProfile;
    for (const modifier of textModifiers) {
        const isNormal = attackProfile.skillId === modifier.skillId;
        const profile = isNormal ? attackProfile
            : empoweredProfile?.skillId === modifier.skillId ? empoweredProfile : null;
        if (!profile) {
            throw new Error(`[ZCModifierRuntime] 文本覆盖找不到技能档案：${definition.unitId}:${modifier.skillId}`);
        }
        const updated = modifier.statId === 'model'
            ? { ...profile, effectPrefabPath: modifier.value }
            : { ...profile, mode: attackModeFromText(modifier.value) };
        if (isNormal) attackProfile = updated;
        else empoweredProfile = updated;
    }
    return { ...definition, attackProfile, empoweredProfile };
}

export function resolveZCUnitCombatStats(
    base: ZCUnitDefinition,
    loadouts: readonly ZCCompiledModifierLoadout[],
    rates?: IZCBattleRates,
    unitRates?: IZCBattleRates,
): { definition: ZCUnitDefinition; statPatch: ZCUnitStatPatch } {
    const matched = loadouts.filter((loadout) => loadout.targetUnitId === base.unitId);
    const legacy = matched.filter((loadout) => !loadout.typedModifiers.length && loadout.statPatch);
    const typed = matched.flatMap((loadout) => loadout.typedModifiers);
    const afterLegacy = legacy.length ? resolveLegacyPatch(base, legacy) : base;
    const resolved = typed.length
        ? applyZCTypedUnitModifiers(afterLegacy, typed, false)
        : { definition: afterLegacy, statPatch: {} };
    const definition = applyZCTextModifiers(resolved.definition, matched);
    if (!rates && !unitRates) return { definition, statPatch: resolved.statPatch };
    const serverOverrides = typed.filter((modifier) => modifier.sourceKind === ZCModifierSourceKind.Server
        && modifier.domain === ZCModifierDomain.Unit && modifier.operation === ZCStatOperation.Override);
    const attackRate = unitRates?.attackRate
        ?? (serverOverrides.some((modifier) => modifier.statId === 'attack') ? undefined : rates?.attackRate);
    const hpRate = unitRates?.hpRate
        ?? (serverOverrides.some((modifier) => modifier.statId === 'maxHp') ? undefined : rates?.hpRate);
    return {
        definition: {
            ...definition,
            attack: attackRate === undefined ? definition.attack : definition.attack * attackRate,
            maxHp: hpRate === undefined ? definition.maxHp : definition.maxHp * hpRate,
        },
        statPatch: resolved.statPatch,
    };
}

export function resolveZCUnitDefinition(
    base: ZCUnitDefinition,
    loadouts: readonly ZCCompiledModifierLoadout[],
    rates?: IZCBattleRates,
    unitRates?: IZCBattleRates,
): ZCUnitDefinition {
    return resolveZCUnitCombatStats(base, loadouts, rates, unitRates).definition;
}

export function shareLineupCritDamage(
    patches: ReadonlyMap<string, ZCUnitStatPatch>,
): ReadonlyMap<string, ZCUnitStatPatch> {
    let total = 0;
    for (const patch of patches.values()) total += patch.critDamagePct ?? 0;
    if (total <= 0) return patches;
    const shared = new Map<string, ZCUnitStatPatch>();
    for (const [unitId, patch] of patches) {
        shared.set(unitId, patch.critDamagePct === total ? patch : { ...patch, critDamagePct: total });
    }
    return shared;
}

export function getZCUnitStatBreakdown(
    base: ZCUnitDefinition,
    loadouts: readonly ZCCompiledModifierLoadout[],
): readonly ZCStatBreakdown[] {
    const typed = loadouts
        .filter((loadout) => loadout.targetUnitId === base.unitId)
        .flatMap((loadout) => loadout.typedModifiers);
    return applyZCTypedUnitModifiers(base, typed).breakdown;
}
