export type AttrBag = Record<string, number>;

export const ATK_ATTR = '攻击力';

export const EQUIP_ATK_ATTR = '装备攻击力';

export const EQUIP_EXTRA_ATTR_KEYS: readonly string[] = Object.freeze(['add1', 'add2', 'add3', 'add4']);

export interface IEquipLevelRow {
    readonly attack: number;
    readonly hpPer: number;
}

export interface IEquipRankRow {
    readonly attack: number;
    readonly hpPer: number;
    readonly [key: string]: number;
}

export interface ISkillAttrModify {
    readonly type: string;
    readonly data: Record<string, number>;
}

export interface ISkillAttrModifierRow {
    readonly modify: readonly ISkillAttrModify[];
}

export interface IEquipPowerPart {
    readonly level: number;
    readonly rank: number;
    readonly qualityLevel: number;
    readonly effects: readonly number[];
}

export interface IEquipPowerTables {
    readonly equipLevel: ReadonlyMap<number, IEquipLevelRow>;
    readonly equipRank: ReadonlyMap<string, IEquipRankRow>;
    readonly equipLib: ReadonlyMap<number, { readonly attribute: string }>;
}

export interface IPowerTables extends IEquipPowerTables {
    readonly skillAttrModifier: ReadonlyMap<number, ISkillAttrModifierRow>;
    readonly roleDefaultAtk: number;
}

export function equipRankOf(
    tables: IEquipPowerTables,
    rank: number,
    qualityLevel: number,
): IEquipRankRow | null {
    return tables.equipRank.get(`${rank}|${qualityLevel}`)
        ?? tables.equipRank.get(`${rank}|${qualityLevel - 1}`)
        ?? null;
}

export function equipFightAttrs(parts: readonly IEquipPowerPart[], tables: IEquipPowerTables): AttrBag {
    const attrs: AttrBag = {};
    attrs[EQUIP_ATK_ATTR] = 0;
    for (const part of parts) {
        const lv = tables.equipLevel.get(part.level);
        const rank = equipRankOf(tables, part.rank, part.qualityLevel);
        if (lv) attrs[EQUIP_ATK_ATTR] += lv.attack;
        if (rank) attrs[EQUIP_ATK_ATTR] += rank.attack;
        if (lv || rank) {
            attrs['生命百分比'] = (attrs['生命百分比'] ?? 0) + ((lv?.hpPer ?? 0) + (rank?.hpPer ?? 0)) / 100;
        }
        if (!rank) continue;
        part.effects.forEach((attrId, index) => {
            const name = tables.equipLib.get(attrId)?.attribute;
            if (!name) return;
            const key = EQUIP_EXTRA_ATTR_KEYS[index];
            const value = key === undefined ? 0 : Number(rank[key] ?? 0) || 0;
            attrs[name] = (attrs[name] ?? 0) + value;
        });
    }
    return attrs;
}

export interface IEquipAttackSummary {
    readonly attack: number;
    readonly extras: Readonly<Record<string, number>>;
}

/** 装备攻击 = 全局攻击力（等级 + 阶 + 攻击力词条），另带出职业 / 阵营 / 主角攻击等词条供逐卡计算。 */
export function equipAttackSummaryOf(parts: readonly IEquipPowerPart[], tables: IEquipPowerTables): IEquipAttackSummary {
    const attrs = equipFightAttrs(parts, tables);
    const atk = (attrs[ATK_ATTR] ?? 0) + (attrs[EQUIP_ATK_ATTR] ?? 0);
    return {
        attack: Number.isFinite(atk) ? Math.round(atk) : 0,
        extras: attrs,
    };
}

/** 装备提供的攻击力（等级攻击 + 阶攻击 + 装备附加的「攻击力」效果），不含默认值与技能修饰。 */
export function equipAttackOf(parts: readonly IEquipPowerPart[], tables: IEquipPowerTables): number {
    return equipAttackSummaryOf(parts, tables).attack;
}

export function modifyAttackOf(modifyIds: readonly number[], tables: IPowerTables): number {
    let sum = 0;
    for (const id of modifyIds) {
        const row = tables.skillAttrModifier.get(id);
        if (!row) continue;
        for (const modify of row.modify ?? []) {
            if (modify.type !== '修改属性') continue;
            sum += Number(modify.data?.[ATK_ATTR] ?? 0) || 0;
        }
    }
    return sum;
}

export function totalAttackOf(
    parts: readonly IEquipPowerPart[],
    modifyIds: readonly number[],
    tables: IPowerTables,
): number {
    const atk = equipAttackOf(parts, tables) + modifyAttackOf(modifyIds, tables) + (tables.roleDefaultAtk ?? 0);
    return Number.isFinite(atk) ? Math.round(atk) : 0;
}
