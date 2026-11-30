/**
 * 卡牌升级消耗解析与判定。不 import cc，可单测。
 *
 * 数据源 cardLevelUp.json：一行 = 一张卡的一个目标等级。
 * 升级条件：① 消耗卡牌数量够；② 通用经验 + 兵种经验合计够。
 * 从 level 升到 level+1 读的是 level+1 那一行。
 *
 * 金矿走 `mineLevelUp`：同一套行结构，但第二条材料是**金币**（`costCoinID/costCoinNum`）
 * 而不是经验 —— 行里带了金币配置时，判定出 `[card, coin]` 两行，不再读经验列。
 * 见 `CardMineUpgrade`（它负责把 mineLevelUp 翻译成这里的行）。
 *
 * 解锁（level 0 → 1）也走同一套判定：按钮叫「解锁」只是说法（`upgradeButtonText()`），
 * 经验照样按 `costArmyLevelNum` 判 —— 表里 level=1 那行配了多少经验就得有多少。
 */

import { CARD_LINEUP_TEXTS } from './CardLineupTexts';

function resolveUpgradeRow(
    levels: ReadonlyMap<number, ZCCardLevelUpRow> | undefined,
    currentLevel: number,
): ZCCardLevelUpRow | undefined {
    return levels?.get(currentLevel + 1);
}

/** `cardLevelUp.attrList` 的一条：属性键 + 该等级的绝对值（不是增量）。 */
export interface ZCCardAttrEntry {
    readonly statId: string;
    readonly value: number;
}

/**
 * 解析一行里的 `attrList`：`[{"statId":"maxHp","value":40}, …]`。
 *
 * 坏条目（缺 statId / value 非数字）逐条跳过，整列不是数组就给空数组 ——
 * 空数组代表「这张卡还没配等级属性」，调用方回落 `pvpUnitGrowth`，不在这里兜底数值。
 */
export function parseCardAttrList(value: unknown): readonly ZCCardAttrEntry[] {
    const list: ZCCardAttrEntry[] = [];
    if (!Array.isArray(value)) return list;
    for (const raw of value) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const entry = raw as Record<string, unknown>;
        const statId = typeof entry.statId === 'string' ? entry.statId.trim() : '';
        const num = entry.value;
        if (statId.length === 0 || typeof num !== 'number' || !Number.isFinite(num)) continue;
        list.push({ statId, value: num });
    }
    return list;
}

/** cardLevelUp / mineLevelUp 一行（已归一化）。 */
export interface ZCCardLevelUpRow {
    id: string;
    /**
     * 卡牌名（K-卡牌升级表 B 列，已按 pvpCard 对齐）。
     * 界面材料位直接显示它；老卡 / mineLevelUp（没有名称列）为空串，由调用方回退到卡名或通用文案。
     */
    name: string;
    /** 目标等级。 */
    level: number;
    costCardID: string;
    costCardNum: number;
    /**
     * 经验消耗列。`cardLevelUp` 行必有；金矿（`mineLevelUp`）行没有，改由 `costCoinID/costCoinNum` 出材料。
     */
    costArmyLevelID?: string;
    costGeneralLevelID?: string;
    /** 经验消耗（通用 + 兵种合计）。 */
    costArmyLevelNum?: number;
    /**
     * 金币消耗列（`mineLevelUp`）。配了就说明第二条件用金币，不用经验。
     * 两个字段必须成对出现，只有一半的行按坏行丢弃。
     */
    costCoinID?: string;
    costCoinNum?: number;
    /**
     * 该等级的绝对属性（`cardLevelUp.attrList`）。
     *
     * 没有配时这个键不出现（不是空数组）—— 这样 `parseCardLevelUpRow` 对老行的
     * 返回结构与引入本字段之前逐字相同，`deepEqual` 类断言不受影响。
     * 调用方判 `row.attrList?.length` 即可：缺键 / 空数组都按「没配」处理 ⇒
     * 回落 `pvpUnitGrowth` 的百分比成长。
     */
    attrList?: readonly ZCCardAttrEntry[];
}

export type ZCCardLevelUpTable = ReadonlyMap<string, ReadonlyMap<number, ZCCardLevelUpRow>>;

/** 一行待满足材料。 */
export interface ZCUpgradeRequirement {
    key: 'card' | 'exp' | 'coin';
    /** card=消耗卡牌id；exp=通用经验id；coin=货币 resId。 */
    itemId: string;
    /** card=卡牌名（表里没配则为空串）；exp / coin 行恒为空串。 */
    name: string;
    owned: number;
    need: number;
    enough: boolean;
}

/** 一次升级判定结果。 */
export interface ZCUpgradeStatus {
    cardId: string;
    configured: boolean;
    level: number;
    targetLevel: number;
    maxLevel: number;
    maxed: boolean;
    armyExpItemId: string;
    generalExpItemId: string;
    armyExpOwned: number;
    generalExpOwned: number;
    /** 金币材料（`mineLevelUp` 行）；走经验的行恒为空串 / 0。 */
    coinItemId: string;
    coinOwned: number;
    requirements: readonly ZCUpgradeRequirement[];
    canUpgrade: boolean;
    blockedReason: string;
}

/** 校验非负安全整数，不转换类型或取整；非法值返回 null。 */
function toCount(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function toId(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text.length === 0 ? null : text;
}

/** 解析一行；坏行返回 null。 */
export function parseCardLevelUpRow(value: unknown): ZCCardLevelUpRow | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;

    const id = toId(row.id);
    const name = toId(row.name) ?? '';
    const level = toCount(row.level);
    const costCardID = toId(row.costCardID);
    const costCardNum = toCount(row.costCardNum);
    if (id === null || level === null || costCardID === null || costCardNum === null) return null;

    const attrList = parseCardAttrList(row.attrList);
    const coinId = toId(row.costCoinID);
    const coinNum = toCount(row.costCoinNum);
    // 金币模式：两个字段必须成对；配了就说明这张卡的第二材料是货币，经验列不参与。
    if (coinId !== null || coinNum !== null) {
        if (coinId === null || coinNum === null) return null;
        return {
            id, name, level, costCardID, costCardNum,
            costCoinID: coinId, costCoinNum: coinNum,
            ...(attrList.length > 0 ? { attrList } : {}),
        };
    }

    const armyId = toId(row.costArmyLevelID);
    const generalId = toId(row.costGeneralLevelID);
    const costArmyLevelNum = toCount(row.costArmyLevelNum);
    if (armyId === null || generalId === null || costArmyLevelNum === null) return null;

    return {
        id, name, level, costCardID, costCardNum,
        costArmyLevelID: armyId, costGeneralLevelID: generalId, costArmyLevelNum,
        // 只有真配了才带上这个键，老行返回结构保持不变。
        ...(attrList.length > 0 ? { attrList } : {}),
    };
}

/** 将已解析行索引为「卡牌 → (等级 → 行)」两级表；重复行后值覆盖。 */
export function indexCardLevelUpRows(rows: readonly ZCCardLevelUpRow[]): ZCCardLevelUpTable {
    const table = new Map<string, Map<number, ZCCardLevelUpRow>>();
    for (const row of rows) {
        let levels = table.get(row.id);
        if (!levels) {
            levels = new Map<number, ZCCardLevelUpRow>();
            table.set(row.id, levels);
        }
        levels.set(row.level, row);
    }
    return table;
}

/** 建「卡牌 → (等级 → 行)」两级表。重复行后值覆盖。 */
export function buildCardLevelUpTable(rows: readonly unknown[]): ZCCardLevelUpTable {
    const parsed: ZCCardLevelUpRow[] = [];
    for (const raw of rows) {
        const row = parseCardLevelUpRow(raw);
        if (row) parsed.push(row);
    }
    return indexCardLevelUpRows(parsed);
}

/** 等级上限（表里最大 level）；无配置返回 0。 */
export function resolveMaxLevel(table: ZCCardLevelUpTable, cardId: string): number {
    const levels = table.get(cardId);
    if (!levels) return 0;
    let max = 0;
    for (const level of levels.keys()) {
        if (level > max) max = level;
    }
    return max;
}

export type ZCItemCounter = (itemId: string) => number;

/**
 * 算「cardId 从 currentLevel 升一级」的完整判定。不缓存，每次重读。
 *
 * 行里带金币配置（`mineLevelUp`）⇒ 材料是 [卡牌, 金币]；否则是 [卡牌, 经验]。
 */
export function evaluateUpgrade(
    table: ZCCardLevelUpTable,
    cardId: string,
    currentLevel: number,
    countOf: ZCItemCounter,
): ZCUpgradeStatus {
    const id = cardId;
    const level = Math.max(0, Math.floor(currentLevel || 0));

    const empty: ZCUpgradeStatus = {
        cardId: id,
        configured: false,
        level,
        targetLevel: level,
        maxLevel: 0,
        maxed: false,
        armyExpItemId: '',
        generalExpItemId: '',
        armyExpOwned: 0,
        generalExpOwned: 0,
        coinItemId: '',
        coinOwned: 0,
        requirements: [],
        canUpgrade: false,
        blockedReason: '',
    };

    const levels = table.get(id);
    if (!levels || levels.size === 0) {
        return { ...empty, blockedReason: '该卡没有升级配置' };
    }

    const maxLevel = resolveMaxLevel(table, id);
    const row = resolveUpgradeRow(levels, level);
    if (!row) {
        return { ...empty, configured: true, maxLevel, maxed: true, blockedReason: '已满级' };
    }

    const cardOwned = Math.max(0, Math.floor(countOf(row.costCardID) || 0));
    const cardEnough = cardOwned >= row.costCardNum;
    const cardRequirement: ZCUpgradeRequirement = {
        key: 'card', itemId: row.costCardID, name: row.name, owned: cardOwned, need: row.costCardNum, enough: cardEnough,
    };

    // 金币模式（金矿）：第二条件是货币余额，不是经验。
    if (row.costCoinID) {
        const coinId = row.costCoinID;
        const coinNeed = row.costCoinNum ?? 0;
        const coinOwned = Math.max(0, Math.floor(countOf(coinId) || 0));
        const coinEnough = coinOwned >= coinNeed;
        const coinRequirement: ZCUpgradeRequirement = {
            key: 'coin', itemId: coinId, name: '', owned: coinOwned, need: coinNeed, enough: coinEnough,
        };
        const missing: string[] = [];
        if (!cardEnough) missing.push(`卡牌不足（${cardOwned}/${row.costCardNum}）`);
        if (!coinEnough) missing.push(`金币不足（${coinOwned}/${coinNeed}）`);
        return {
            ...empty,
            configured: true,
            targetLevel: level + 1,
            maxLevel,
            coinItemId: coinId,
            coinOwned,
            requirements: [cardRequirement, coinRequirement],
            canUpgrade: cardEnough && coinEnough,
            blockedReason: missing.join('，'),
        };
    }

    const armyExpItemId = row.costArmyLevelID ?? '';
    const generalExpItemId = row.costGeneralLevelID ?? '';
    const expNeed = row.costArmyLevelNum ?? 0;

    const armyExpOwned = Math.max(0, Math.floor(countOf(armyExpItemId) || 0));
    const generalExpOwned = Math.max(0, Math.floor(countOf(generalExpItemId) || 0));
    const expOwned = generalExpOwned + armyExpOwned;
    const expEnough = expOwned >= expNeed;

    const requirements: ZCUpgradeRequirement[] = [
        cardRequirement,
        { key: 'exp', itemId: generalExpItemId, name: '', owned: expOwned, need: expNeed, enough: expEnough },
    ];

    const missing: string[] = [];
    if (!cardEnough) missing.push(`卡牌不足（${cardOwned}/${row.costCardNum}）`);
    if (!expEnough) missing.push(`经验不足（${expOwned}/${expNeed}）`);

    return {
        cardId: id,
        configured: true,
        level,
        targetLevel: level + 1,
        maxLevel,
        maxed: false,
        armyExpItemId,
        generalExpItemId,
        armyExpOwned,
        generalExpOwned,
        coinItemId: '',
        coinOwned: 0,
        requirements,
        canUpgrade: cardEnough && expEnough,
        blockedReason: missing.join('，'),
    };
}

/**
 * 升级按钮文案。等级 0 → 1 是解锁，叫「解锁」；只换文案，判定与请求不变。
 */
export function upgradeButtonText(level: number, sending: boolean): string {
    const texts = CARD_LINEUP_TEXTS;
    const current = Math.max(0, Math.floor(level || 0));
    if (current === 0) return sending ? texts.upgradeUnlocking : texts.upgradeUnlock;
    return sending ? texts.upgradeSending : texts.upgradeConfirm;
}
