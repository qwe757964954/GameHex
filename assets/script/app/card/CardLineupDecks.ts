import { ZC_RUNTIME_CONFIG } from '../zcds/model/ZCRuntimeConfigStore';
import {
    CARD_LEVEL_UP_TABLE, MINE_LEVEL_UP_TABLE, PVP_ATTR_MAP_TABLE, PVP_BOND_TABLE, PVP_CARD_TABLE,
    PVP_SKILL_ATTR_MODIFIER_TABLE,
} from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRows } from '../common/TableRead';
import { parseZCModifierCatalogs } from '../zcds/model/ZCModifierRuntime';
import {
    calculateDeckBonuses,
    getBondRules,
    getPlayerDeck,
    ZCCardType,
    ZCDeckBonuses,
    ZCDeckCard,
} from '../zcds/model/ZCCombatCatalog';
import {
    isCaptainCardRow,
    isHqCard,
    normalizeCardRow,
    parseBondRules,
    parseCard,
    parseCardCatalogRow,
} from '../zcds/model/ZCGameRuntimeConfig';
export { parseCardCatalogRow };
import type { PvpHeroInfo } from './PvpHeroService';

/**
 * 阵容页的数据供给。
 *
 * 正常流程由运行时注入卡组；编辑器里战斗流程没跑过，getPlayerDeck() 是空的，
 * 所以这里补一条兜底：deck 为空时读 pvpCard + pvpBond 注进去。
 * 解析复用 ZCGameRuntimeConfig，别再写一套，否则同张表会出现两种口径。
 *
 * 卡库和布阵卡池不是一回事：CardGrid 用全表图鉴，布阵只列玩家已有的卡。
 */

/** 卡组行，只有 enabled 这个本地字段。 */
type ZCDeckRow = ZCDeckCard & { enabled: boolean };

/** 读一张分表；表不存在就当空数组。 */
const readRows = (table: string): Promise<unknown[]> => readRefRows(RefUtil.instance, table);

/** 解析 pvpCard，坏行跳过，别让一行坏数据把整页卡住。 */
function parseDecks(rows: unknown[]): { player: ZCDeckCard[]; enemy: ZCDeckCard[] } {
    // 本地只做编辑器预览：启用的非主城卡都算玩家卡，敌方复制一份。
    const player: ZCDeckCard[] = [];
    for (const row of rows) {
        let card: ZCDeckRow;
        try {
            // normalizeCardRow 不能省：表里 enabled 是 1，parseCard 只认 === true。
            const normalized = normalizeCardRow(row);
            if (isCaptainCardRow(normalized)) continue;
            card = parseCard(normalized);
        } catch (error) {
            console.warn('[CardLineupDecks] pvpCard 有一行解析失败，已跳过', error);
            continue;
        }
        if (!card.enabled) continue;
        if (isHqCard(card)) continue;
        player.push(card);
    }
    return { player, enemy: [...player] };
}

/**
 * 保证卡组和羁绊规则可用，返回玩家八卡。
 * 已经注入过就直接用；没有才读 pvpCard + pvpBond + 羁绊修改器。
 * 表读不到就返回空数组。
 */
export async function ensureLineupDecks(): Promise<readonly ZCDeckCard[]> {
    if (getPlayerDeck().length > 0) return getPlayerDeck();

    const revision = ZC_RUNTIME_CONFIG.revision;
    const [cardRows, bondRows, modifierRows, attrRows] = await Promise.all([
        readRows(PVP_CARD_TABLE),
        readRows(PVP_BOND_TABLE),
        readRows(PVP_SKILL_ATTR_MODIFIER_TABLE),
        readRows(PVP_ATTR_MAP_TABLE),
    ]);
    if (ZC_RUNTIME_CONFIG.revision !== revision) return getPlayerDeck();
    const { player, enemy } = parseDecks(cardRows);
    if (player.length === 0) {
        console.warn('[CardLineupDecks] pvpCard 未读到启用卡牌，页面将保持占位外观');
        return [];
    }
    ZC_RUNTIME_CONFIG.updateCatalogs({
        playerDeck: player,
        enemyDeck: enemy,
        bonds: getBondRules().length === 0 && bondRows.length > 0 ? parseBondRules(bondRows) : getBondRules(),
        //  羁绊效果挂在「J-技能表 / 修改器」上：这张表和词条映射不一起灌进来，
        //  `currentDeckBonuses` 会找不到 `modifierId` 指向的行而抛错。
        modifierCatalogs: parseZCModifierCatalogs(modifierRows, [],
            { pvpAttrMap: attrRows as ReadonlyArray<Record<string, unknown>> }),
    });
    return player;
}

/** 取原始行的卡 id；只用于表级集合核对，主角过滤按 `isCaptainCardRow`（`type === 6`）。 */
const cardRowId = (row: unknown): string => String((row as { readonly id?: unknown } | null)?.id ?? '');

/**
 * 按后端英雄列表组装布阵卡池。顺序以卡表为准，避免服务端顺序一变 UI 就跳。
 * 阵容页的 CardGrid 不用它，那里看全表图鉴。
 *
 * 金矿（`ZCCardType.Mine`）不进卡池：它是编队外自动入场的系统卡，对局构筑会把它
 * 从本地卡池补进牌堆，不占 8 个上阵位；后端即使把它当英雄下发也不能上阵。
 */
export async function loadPvpHeroCards(infos: readonly PvpHeroInfo[]): Promise<readonly ZCDeckCard[]> {
    const wanted = new Set(infos.map((info) => String(info.heroId)));
    const rows = await readRows(PVP_CARD_TABLE);
    /**
     * 表里存在的 id，包括后面会被筛掉的主城。
     * 告警只关心“后端给了、表里没有”，主城属于表里有但不可上阵，不能算缺配置。
     */
    const known = new Set(rows.map(cardRowId));
    const cards = rows
        .filter((row) => !isCaptainCardRow(row))
        .map((row) => parseCardCatalogRow(row))
        .filter((card) => card.enabled && !isHqCard(card) && card.type !== ZCCardType.Mine && wanted.has(card.id));

    // 别展开 Set，构建器会把它降级成 [].concat(set)，日志内容会变得没法看。
    // 差集用 known，不用已收集卡池。
    const unknown = Array.from(wanted).filter((id) => !known.has(id));
    if (unknown.length > 0) {
        console.warn('[CardLineupDecks] 后端英雄在 pvpCard 中没有对应配置', unknown);
    }
    return cards;
}

/**
 * 卡库数据：pvpCard 全表，不看玩家有没有。
 * 图鉴要能翻到配置里的每张卡，后端英雄列表只负责填等级和标出战中。
 * 主城是场地建筑，不是卡，必须用 isHqCard 摘掉；金矿是能上阵的卡，保留。
 */
export async function loadPvpCatalogCards(): Promise<readonly ZCDeckCard[]> {
    const rows = await readRows(PVP_CARD_TABLE);
    return rows
        .filter((row) => !isCaptainCardRow(row))
        .map((row) => parseCardCatalogRow(row))
        .filter((card) => card.enabled && !isHqCard(card));
}

/** 从 `cardLevelUp` + `mineLevelUp` 取每张卡的最高档位；布阵页按它钳制后端等级。 */
export async function loadPvpHeroLevelCaps(): Promise<ReadonlyMap<string, number>> {
    const caps = new Map<string, number>();
    for (const row of (await readRows(CARD_LEVEL_UP_TABLE)) as readonly IRefcardLevelUp[]) {
        const key = String(row.id);
        caps.set(key, Math.max(caps.get(key) ?? 0, row.level));
    }
    // 金矿不在 cardLevelUp 里，上限（50 级）只配在 mineLevelUp。
    for (const row of await loadMineLevelUpRows()) {
        const key = String(row.id);
        caps.set(key, Math.max(caps.get(key) ?? 0, row.level));
    }
    return caps;
}

/**
 * 读 cardLevelUp 原始行。升级弹窗要用整行（消耗、两种经验），不要只抽等级。
 */
export async function loadCardLevelUpRows(): Promise<readonly unknown[]> {
    return readRows(CARD_LEVEL_UP_TABLE);
}

/**
 * 读 `mineLevelUp` 原始行。金矿升级弹窗要用整行（碎片、金币、产金、耐久），
 * 行按导表类型直读，聚合看 `CardMineUpgrade`（无引擎依赖、可单测）。
 */
export async function loadMineLevelUpRows(): Promise<readonly IRefmineLevelUp[]> {
    return (await readRows(MINE_LEVEL_UP_TABLE)) as readonly IRefmineLevelUp[];
}

/**
 * 卡牌 id → 品级档位（`pvpCard.rarity` 的原始数字 1..4，4 = 金/传说/橙）。
 *
 * 只取数不解析：`parseCardCatalogRow` 会把 rarity 解析为数字档位（1..4），
 * 而「哪些卡算橙卡」是玩法口径（数字档位），调用方要的是数字 —— 别在中途换一套词表。
 * 表行已在导表阶段约束为 `IRefpvpCard`，这里直接按原始数字读取，不再重复做类型/数值兜底。
 */
export async function loadPvpCardRarities(): Promise<ReadonlyMap<string, number>> {
    const rarities = new Map<string, number>();
    for (const row of await readRows(PVP_CARD_TABLE) as readonly IRefpvpCard[]) {
        rarities.set(String(row.id), row.rarity);
    }
    return rarities;
}

/**
 * 读 `armySkillLevelUp` 的原始行（技能级的等级/解锁/描述都在这一张表里）。
 *
 * 与 `loadCardLevelUpRows` 同口径：只负责取数，聚合与判定在 `CardSkillList`（无引擎依赖、可单测）。
 */
export async function loadArmySkillLevelUpRows(): Promise<readonly IRefarmySkillLevelUp[]> {
    return (await readRows('armySkillLevelUp')) as readonly IRefarmySkillLevelUp[];
}

/**
 * 读 `pvpCard` 里指定卡（按 id）的原始行；没有返回 `null`。
 *
 * 详情页的六维属性要用 `unitMaxHp` / `unitAttack` 等未进 `ZCDeckCard` 的列，
 * 与 `loadCardLevelUpRows` 同一条「原始行」口径，不另写一套解析。
 */
export async function loadPvpCardRawRow(cardId: string): Promise<IRefpvpCard | null> {
    for (const row of await readRows(PVP_CARD_TABLE)) {
        const record = row as IRefpvpCard;
        if (String(record.id) === String(cardId)) return record;
    }
    return null;
}

/** 读 `pvpUnitGrowth` 的原始行（详情页兵种成长）。 */
export async function loadPvpUnitGrowthRows(): Promise<readonly IRefpvpUnitGrowth[]> {
    return (await readRows('pvpUnitGrowth')) as readonly IRefpvpUnitGrowth[];
}

/**
 * 一次读回 pvpCard 全部原始行，调用方按 id 自己查。
 * 战力要连算 8 张，逐张走 loadPvpCardRawRow 会反复读整表。
 */
export async function loadPvpCardRawRows(): Promise<readonly IRefpvpCard[]> {
    return (await readRows(PVP_CARD_TABLE)) as readonly IRefpvpCard[];
}

/** 当前阵容的羁绊加成（供加成条展示）。deck 为空时返回中性值。 */
export function currentDeckBonuses(deck: readonly ZCDeckCard[]): ZCDeckBonuses {
    return calculateDeckBonuses(deck);
}
