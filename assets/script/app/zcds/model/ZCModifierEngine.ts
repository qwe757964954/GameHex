/* 旧表索引与技能公式属性包。 */

export interface ZCModifierOperation {
    type: string;
    /** 多数条目为对象结构；添加兵种 buff 列表等类型直接传数组。*/
    data: unknown;
}

export interface ZCModifierRecord {
    id: number;
    modify: readonly ZCModifierOperation[];
    name?: string;
    desc?: string;
}

export interface ZCGeneralStarRecord {
    id: number;
    star: number;
    modify: readonly number[];
    impactData: readonly number[];
}

/**
 * 城墙修正的旧表属性键（`skillAttrModifier.modify[].data`）。
 * `pvpWallSkillLevel` 的 `modify` 列在新版导出中已移除，识别城墙来源不能再依赖该列。
*/
export const ZC_WALL_MODIFIER_ATTRIBUTES = {
    hpPct: '城墙生命值提升百分比',
    damageReductionPct: '城墙受到伤害降低',
    burstPct: '死亡爆炸伤害百分比',
    reflectChancePct: '城墙反伤概率',
    reflectDamagePct: '城墙反弹伤害百分比',
} as const;

function asObject(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function asNumberArray(value: unknown): number[] {
    return Array.isArray(value)
        ? value.map(Number).filter((item) => Number.isFinite(item))
        : [];
}

function asOperations(value: unknown): ZCModifierOperation[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        const raw = asObject(item);
        if (typeof raw.type !== 'string' || !raw.type) return [];
        return [{ type: raw.type, data: raw.data }];
    });
}

/** 合并 J 表中相同 id 的多行，保持首次出现的 id 顺序和每行 modify 顺序。*/
export function mergeSkillAttrModifierRows(rows: readonly Record<string, unknown>[]): Map<number, ZCModifierRecord> {
    const result = new Map<number, ZCModifierRecord>();
    for (const row of rows) {
        const id = Number(row.id);
        if (!Number.isFinite(id)) continue;
        const operations = asOperations(row.modify);
        const existing = result.get(id);
        if (existing) {
            result.set(id, { ...existing, modify: [...existing.modify, ...operations] });
        } else {
            result.set(id, {
                id,
                modify: operations,
                name: typeof row.name === 'string' ? row.name : undefined,
                desc: typeof row.desc === 'string' ? row.desc : undefined,
            });
        }
    }
    return result;
}

export function indexGeneralStarRows(rows: readonly Record<string, unknown>[]): Map<string, ZCGeneralStarRecord> {
    const result = new Map<string, ZCGeneralStarRecord>();
    for (const row of rows) {
        const id = Number(row.id);
        const star = Number(row.star);
        if (!Number.isFinite(id) || !Number.isFinite(star)) continue;
        result.set(`${id}:${star}`, {
            id,
            star,
            modify: asNumberArray(row.modify),
            impactData: asNumberArray(row.impactData),
        });
    }
    return result;
}

export interface IZCFormulaModifier {
    readonly replace: boolean;
    readonly values: Readonly<Record<string, unknown>>;
}

/** 保留旧技能公式所用的属性操作顺序。 */
export function collectZCFormulaModifiers(
    modifierIds: readonly number[],
    catalog: ReadonlyMap<number, ZCModifierRecord>,
): readonly IZCFormulaModifier[] {
    const modifiers: IZCFormulaModifier[] = [];
    for (const modifierId of modifierIds) {
        const record = catalog.get(modifierId);
        if (!record) throw new Error(`[ZCModifierEngine] 找不到修改器 ${modifierId}`);
        for (const operation of record.modify) {
            if (operation.type === '修改属性' || operation.type === '替换属性') {
                modifiers.push({ replace: operation.type === '替换属性', values: asObject(operation.data) });
            }
        }
    }
    return modifiers;
}

/** 同名属性在多个构筑来源之间继续按加法和替换规则处理。 */
export function applyZCFormulaModifiers(
    attributes: Record<string, unknown>,
    modifiers: readonly IZCFormulaModifier[],
): void {
    for (const { replace, values } of modifiers) {
        for (const [key, value] of Object.entries(values)) {
            const previous = attributes[key];
            attributes[key] = !replace && typeof value === 'number' && typeof previous === 'number'
                ? previous + value : value;
        }
    }
}
