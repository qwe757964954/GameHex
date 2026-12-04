import type { ZCUnitDefinition } from './ZCCombatCatalog';
import { compileZCCombatBuild, type ZCCombatBuildSelection, type ZCModifierCatalogs } from './ZCModifierRuntime';

export interface ZCConfigValidationReport {
    ok: boolean;
    errors: readonly string[];
    warnings: readonly string[];
}

const IGNORED_LEGACY_MODIFIER_TYPES = new Set([
    '卡牌进卡池', '使用卡牌', '替换初始卡牌', '添加兵种', '添加武将', '添加近卫', '添加召唤物',
    '修改兵种', '添加技能', '添加主公技', '开局招募', '修改出兵', '添加兵种buff', '增加buff',
    '添加兵种buff列表', '修改皮肤', '添加拒马buff', '出场携带', '修改射程', '',
]);

/** 导表 / 启动期自检：引用完整性、修改器 type 覆盖，以及指定构筑能不能编出来。*/
export function validateZCModifierConfiguration(
    catalogs: ZCModifierCatalogs,
    units: readonly ZCUnitDefinition[],
    builds: readonly ZCCombatBuildSelection[] = [],
): ZCConfigValidationReport {
    const errors: string[] = [];
    const warnings: string[] = [];

    for (const row of catalogs.generalStars.values()) {
        for (const modifierId of [...row.modify, ...row.impactData]) {
            if (!catalogs.modifiers.has(modifierId)) {
                errors.push(`generalStar ${row.id}:${row.star} 引用缺失修改器 ${modifierId}`);
            }
        }
    }

    const modifierTypes = new Set<string>();
    for (const row of catalogs.modifiers.values()) {
        for (const item of row.modify) modifierTypes.add(item.type);
    }
    for (const type of modifierTypes) {
        if (type === '修改属性' || type === '替换属性') continue;
        if (IGNORED_LEGACY_MODIFIER_TYPES.has(type)) warnings.push(`显式忽略修改器类型：${type || '(empty)'}`);
        else errors.push(`未覆盖修改器类型：${type}`);
    }

    for (const build of builds) {
        try {
            compileZCCombatBuild(build, units, catalogs);
        } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
        }
    }
    return { ok: errors.length === 0, errors, warnings };
}
