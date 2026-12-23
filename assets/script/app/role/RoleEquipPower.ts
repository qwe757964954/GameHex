import { toCount } from '../../core/value/Coerce';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import {
    equipAttackSummaryOf,
    type IEquipAttackSummary,
    type IEquipLevelRow,
    type IEquipPowerPart,
    type IEquipPowerTables,
    type IEquipRankRow,
} from './RolePowerTable';
import { equipLevelOf } from './RoleTable';
import { ROLE_EQUIP_PART_COUNT } from './RoleTypes';

/**
 * 角色装备提供的攻击力：从穿戴中的 6 格装备（CmdEquipPart）与分页等级（CmdEquipPage.tlCmdEquip）
 * 拼出 `RolePowerTable.equipFightAttrs` 的输入，口径对齐老端 `ModelTeam.GetTotalAtk()` 的装备支。
 */

function recordOf(raw: unknown): Record<string, unknown> | null {
    return raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
}

/** 当前穿戴装备转成战力计算输入；等级跨页取最小非零（与装备栏展示同口径）。 */
export function buildEquipPowerParts(
    parts: readonly unknown[],
    pages: readonly unknown[],
    equipRows: readonly unknown[],
): IEquipPowerPart[] {
    const qualityByResId = new Map<number, number>();
    for (const raw of equipRows) {
        const row = recordOf(raw);
        if (!row) continue;
        const resId = toCount(row.resId);
        const quality = toCount(row.quality);
        if (resId > 0 && quality > 0) qualityByResId.set(resId, quality);
    }
    const levelRows: unknown[] = [];
    for (const rawPage of pages) {
        const page = recordOf(rawPage);
        const rows = Array.isArray(page?.tlCmdEquip) ? page.tlCmdEquip as unknown[] : [];
        for (const row of rows) levelRows.push(row);
    }
    const worn = new Map<number, Record<string, unknown>>();
    for (const raw of parts) {
        const part = recordOf(raw);
        const equip = recordOf(part?.equip);
        if (!part || !equip) continue;
        const partId = toCount(part.equipId);
        if (partId < 1 || partId > ROLE_EQUIP_PART_COUNT) continue;
        if (toCount(equip.resId) <= 0) continue;
        worn.set(partId, equip);
    }
    const out: IEquipPowerPart[] = [];
    for (const equip of worn.values()) {
        const resId = toCount(equip.resId);
        const levelKey = toCount(equip.baseId) || resId;
        const qualityLevel = toCount(equip.curQuality) || qualityByResId.get(resId) || 1;
        const effects = Array.isArray(equip.tlEffects) ? equip.tlEffects.map(value => toCount(value)) : [];
        out.push({
            level: equipLevelOf(levelRows, levelKey),
            rank: toCount(equip.rank),
            qualityLevel,
            effects,
        });
    }
    return out;
}

/** 把 equipLevel / equipRank / equipLib 行转成 `RolePowerTable` 的查表结构。 */
export function buildEquipPowerTables(
    levelRows: readonly unknown[],
    rankRows: readonly unknown[],
    libRows: readonly unknown[],
): IEquipPowerTables {
    const equipLevel = new Map<number, IEquipLevelRow>();
    for (const raw of levelRows) {
        const row = recordOf(raw);
        if (!row) continue;
        const level = toCount(row.equipLevel);
        if (level <= 0) continue;
        equipLevel.set(level, { attack: toCount(row.attack), hpPer: toCount(row.hpPer) });
    }
    const equipRank = new Map<string, IEquipRankRow>();
    for (const raw of rankRows) {
        const row = recordOf(raw);
        if (!row) continue;
        const rank = toCount(row.rank);
        const qualityLevel = toCount(row.qualityLevel);
        if (rank <= 0 || qualityLevel <= 0) continue;
        equipRank.set(`${rank}|${qualityLevel}`, {
            attack: toCount(row.attack),
            hpPer: toCount(row.hpPer),
            add1: toCount(row.add1),
            add2: toCount(row.add2),
            add3: toCount(row.add3),
            add4: toCount(row.add4),
        });
    }
    const equipLib = new Map<number, { readonly attribute: string }>();
    for (const raw of libRows) {
        const row = recordOf(raw);
        if (!row) continue;
        const id = toCount(row.id);
        if (id <= 0) continue;
        equipLib.set(id, { attribute: String(row.attribute ?? '') });
    }
    return { equipLevel, equipRank, equipLib };
}

/** 当前穿戴装备提供的攻击力与词条（读缓存与配置表）。 */
export async function loadEquipPower(): Promise<IEquipAttackSummary> {
    const cache = CacheMgr.instance;
    const parts = cache.getTlCmdEquipPart() ?? [];
    if (parts.length === 0) return { attack: 0, extras: {} };
    const [equipRows, levelRows, rankRows, libRows] = await Promise.all([
        RefUtil.instance.getRefAllAsync('equip'),
        RefUtil.instance.getRefAllAsync('equipLevel'),
        RefUtil.instance.getRefAllAsync('equipRank'),
        RefUtil.instance.getRefAllAsync('equipLib'),
    ]);
    const powerParts = buildEquipPowerParts(parts, cache.getTlCmdEquipPage() ?? [], equipRows ?? []);
    if (powerParts.length === 0) return { attack: 0, extras: {} };
    return equipAttackSummaryOf(powerParts, buildEquipPowerTables(levelRows ?? [], rankRows ?? [], libRows ?? []));
}

/** 当前穿戴装备提供的攻击力（读缓存与配置表）。 */
export async function loadEquipAttack(): Promise<number> {
    return (await loadEquipPower()).attack;
}