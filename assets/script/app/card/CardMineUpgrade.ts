/**
 * 金矿升级（`mineLevelUp`）解析。不 import cc，可单测。
 *
 * `mineLevelUp` 与 `cardLevelUp` 同键（`id` = `pvpCard.id`，当前只有 2001 金矿），
 * 但列不同构：
 *   - 消耗 = 金矿卡（`costCardID/costCardNum`）+ 金币（`costCoinID/costCoinNum`），没有经验；
 *   - 产出 = 每次产金（`digGoldNum`）+ 建筑耐久（`buildHp`），是绝对值。
 *
 * 本模块把每一行翻译成 {@link ZCCardLevelUpRow}（`costCoin*` + `attrList.buildingHp`），
 * 交给 `CardUpgradeCost.evaluateUpgrade` 出「卡牌 + 金币」两行材料，不另写一套判定。
 *
 * 金矿是常驻系统卡：1 级行就是基础值（消耗 0）。后端没下发 2001 的等级时按
 * {@link MINE_MIN_LEVEL} 兜底，见 `CardRepository`。
 */

import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ZCCardAttrEntry, ZCCardLevelUpRow, ZCCardLevelUpTable } from './CardUpgradeCost';

/** 金矿最低等级（1 级 = 表里的基础档，1→2 才第一次扣材料）。 */
export const MINE_MIN_LEVEL = 1;

/** `mineLevelUp` 一行（已归一化）。 */
export interface ZCMineLevelUpRow {
    readonly id: string;
    readonly level: number;
    readonly costCardID: string;
    readonly costCardNum: number;
    readonly costCoinID: string;
    readonly costCoinNum: number;
    /** 每次产金数量（绝对值，不随卡牌品级叠加）。 */
    readonly digGoldNum: number;
    /** 建筑耐久（绝对值，对局里由服务端按等级下发 buildingHp）。 */
    readonly buildHp: number;
}

export type ZCMineLevelUpTable = ReadonlyMap<string, ReadonlyMap<number, ZCMineLevelUpRow>>;

/** 校验非负安全整数；非法值返回 null（与 `CardUpgradeCost` 同口径）。 */
function toCount(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function toId(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text.length === 0 ? null : text;
}

/** 解析一行；坏行返回 null。等级必须 ≥ 1（0 级不在这张表里）。 */
export function parseMineLevelUpRow(value: unknown): ZCMineLevelUpRow | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;

    const id = toId(row.id);
    const level = toCount(row.level);
    const costCardID = toId(row.costCardID);
    const costCardNum = toCount(row.costCardNum);
    const costCoinID = toId(row.costCoinID);
    const costCoinNum = toCount(row.costCoinNum);
    const digGoldNum = toCount(row.digGoldNum);
    const buildHp = toCount(row.buildHp);
    if (id === null || level === null || level < MINE_MIN_LEVEL || costCardID === null || costCardNum === null
        || costCoinID === null || costCoinNum === null || digGoldNum === null || buildHp === null) {
        return null;
    }
    return { id, level, costCardID, costCardNum, costCoinID, costCoinNum, digGoldNum, buildHp };
}

/** 建「卡牌 → (等级 → 行)」两级表；重复行后值覆盖。 */
export function buildMineLevelUpTable(rows: readonly unknown[]): ZCMineLevelUpTable {
    const table = new Map<string, Map<number, ZCMineLevelUpRow>>();
    for (const raw of rows) {
        const row = parseMineLevelUpRow(raw);
        if (!row) continue;
        let levels = table.get(row.id);
        if (!levels) {
            levels = new Map<number, ZCMineLevelUpRow>();
            table.set(row.id, levels);
        }
        levels.set(row.level, row);
    }
    return table;
}

/** 取某张卡某等级的行（精确命中；没有返回 null）。 */
export function mineRowAt(
    table: ZCMineLevelUpTable,
    cardId: string,
    level: number,
): ZCMineLevelUpRow | null {
    const lv = Math.max(MINE_MIN_LEVEL, Math.floor(Number(level) || 0));
    return table.get(String(cardId))?.get(lv) ?? null;
}

/** 金矿等级下限：后端 0 / 非法值都当 1 级（常驻系统卡，不存在「未拥有」）。 */
export function normalizeMineLevel(level: number): number {
    return Math.max(MINE_MIN_LEVEL, Math.floor(Number(level) || 0));
}

/**
 * `mineLevelUp` → 通用升级表。
 *
 * 属性列只落 `buildingHp`：`CardLevelAttr` 的 `maxHp/attack` 是兵种三维，
 * 金矿没有兵种（unitId 为空），配 0 即可；产金数走 {@link mineUpgradeRewardText}。
 */
export function buildMineCardLevelUpTable(table: ZCMineLevelUpTable): ZCCardLevelUpTable {
    const result = new Map<string, Map<number, ZCCardLevelUpRow>>();
    for (const [id, levels] of table) {
        const rows = new Map<number, ZCCardLevelUpRow>();
        for (const row of levels.values()) {
            const attrList: readonly ZCCardAttrEntry[] = [{ statId: 'buildingHp', value: row.buildHp }];
            rows.set(row.level, {
                id,
                // mineLevelUp 没有名称列；材料位回退到卡名（见 CardUpgradePage）。
                name: '',
                level: row.level,
                costCardID: row.costCardID,
                costCardNum: row.costCardNum,
                costCoinID: row.costCoinID,
                costCoinNum: row.costCoinNum,
                attrList,
            });
        }
        result.set(id, rows);
    }
    return result;
}

/**
 * 升级奖励条文案：本级 → 下一级的「每次产金」。满级 / 下一级没涨（或没配）返回空串。
 */
export function mineUpgradeRewardText(
    table: ZCMineLevelUpTable,
    cardId: string,
    level: number,
): string {
    const current = mineRowAt(table, cardId, level);
    const next = mineRowAt(table, cardId, normalizeMineLevel(level) + 1);
    if (!current || !next || next.digGoldNum <= current.digGoldNum) return '';
    return `${CARD_LINEUP_TEXTS.upgradeDigGoldPrefix}${current.digGoldNum}`
        + `${CARD_LINEUP_TEXTS.upgradeLevelArrow}${next.digGoldNum}`;
}
