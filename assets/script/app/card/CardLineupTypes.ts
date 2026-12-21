import { ZCCardType, ZC_CARD_RARITIES } from '../zcds/model/ZCCombatCatalog';
import type {
    ZCAttackTrait, ZCBondRule, ZCCampTrait, ZCCardRarity, ZCCardRarityMeta, ZCCardTraits, ZCDeckBonuses, ZCDeckCard,
} from '../zcds/model/ZCCombatCatalog';
import type { ICardLineupCatalog } from './CardArtConfig';
import { type ZCCritDamageGainTable, critDamageTotalAt } from './CardDetailCritDamage';
import { ZC_ATTACK_TRAIT_ART_KEYS, ZC_CAMP_TRAIT_ART_KEYS } from '../generated/refGen/ZCConfigEnumMeta';

export { ZCCardType };
export type {
    ZCAttackTrait, ZCBondRule, ZCCampTrait, ZCCardRarity, ZCCardRarityMeta, ZCCardTraits, ZCDeckBonuses, ZCDeckCard,
};

/**
 * 阵容页的视图契约和美术名映射。
 * 数据来自 pvpCard/pvpBond，维度名称和排序权重来自 PVP-卡牌美术.xlsx 的 name/sort 列。
 */

/**
 * 职业白名单：表 cardUiArtClass 必须和它对上，少一行或多一行都报错。
 */
export enum ZCCardClass {
    Warrior = 'warrior',
    Mage = 'mage',
    Archer = 'archer',
    Tank = 'tank',
}

export const ZC_CARD_CLASSES: readonly ZCCardClass[] = Object.freeze(Object.values(ZCCardClass));

/**
 * 品级：唯一字面量在 `ZCCombatCatalog`（档位与展示名都在那儿，对局层也在用），
 * 这里只 re-export 保持卡牌侧的引用面，不再存第二份数组。
 */
export { ZC_CARD_RARITIES };

/** 无 traits 的卡（金矿）与未知 traits 值的兜底职业。 */
const FALLBACK_CARD_CLASS: ZCCardClass = ZCCardClass.Tank;

export interface ZCCardFragmentProgress {
    readonly owned: number;
    readonly need: number;
    readonly maxed: boolean;
    /** 与升级弹窗共用材料、等级与配置的可升级判定。 */
    readonly upgradeable: boolean;
    /**
     * 未解锁（0 级）但**解锁条件已满足**（卡牌碎片与经验同时够）。
     *
     * 与 `upgradeable` 分开存：两者共用 `canUpgrade` 这同一个判定，
     * 但只有 0 级才叫「可解锁」—— 有等级的那张卡是「可升级」。
     * 0 级不能直接复用 `upgradeable`，否则 `render` / 排序各自再判一次等级，
     * 就有了两处口径（`upgradeable` 在这层已经是「按钮激活」的原始含义）。
     */
    readonly unlockReady: boolean;
}

/** `traits.attack` 的数字 id → 职业美术键；无 traits 或未知值返回 null。 */
export function cardClassOfTrait(trait: ZCAttackTrait | undefined): ZCCardClass | null {
    return trait ? (ZC_ATTACK_TRAIT_ART_KEYS[trait] as ZCCardClass | undefined) ?? null : null;
}

/** `traits.attack` 的数字 id → 职业；映射来自 `cardUiArtClass.class` 同源英文键。 */
export function resolveCardClass(card: ZCDeckCard): ZCCardClass {
    return cardClassOfTrait(card.traits?.attack) ?? FALLBACK_CARD_CLASS;
}

/**
 * 可上阵的卡：金矿是编队外自动入场的系统卡 —— 对局构筑（`ZCClientCombatConfig.buildBattleDeck`）
 * 会把它从本地卡池补进牌堆，占的是英雄位之外的那一格。所以 8 个上阵位都不收金矿：
 * 阵容页站台不摆、布阵卡池不列；卡库也不列（金矿有独立入口，`CardRepository.catalogOf` 同口径摘掉）。
 *
 * 阵容页展示也走这一份口径，不再另包一层同义函数。
 */
export function deployableLineupCards(cards: readonly ZCDeckCard[]): ZCDeckCard[] {
    return cards.filter(card => card.type !== ZCCardType.Mine);
}

/**
 * 解析卡牌在 UI 呈现时的展示等级：
 * - 优先从 heroLevels 查询已确认等级；
 * - 查询不到时：若服务端英雄列表已知（heroListKnown=true），代表未拥有，按 0 级展示；
 * - 若英雄列表未知（离线或编辑器预览），使用 fallbackLevel 兜底。
 */
export function resolveCardDisplayLevel(
    cardId: string | number,
    heroLevels: ReadonlyMap<string, number> | undefined | null,
    heroListKnown: boolean,
    fallbackLevel = 1,
): number {
    const key = String(cardId);
    const level = heroLevels?.get(key);
    if (level !== undefined && Number.isSafeInteger(level) && level >= 0) {
        return level;
    }
    return heroListKnown ? 0 : fallbackLevel;
}

/**
 * 阵容页「暴击伤害加成」：上阵卡按各自英雄等级累计 109001 链的增量后求和。
 * 只算可上阵卡；金矿这类没有该链的卡（`unitId` 为空）天然贡献 0。
 */
export function lineupCritDamageBonus(
    deck: readonly ZCDeckCard[],
    heroLevels: ReadonlyMap<string, number> | undefined | null,
    heroListKnown: boolean,
    fallbackLevel: number,
    table: ZCCritDamageGainTable,
): number {
    let total = 0;
    for (const card of deployableLineupCards(deck)) {
        if (!card.unitId) continue;
        const level = resolveCardDisplayLevel(card.id, heroLevels, heroListKnown, fallbackLevel);
        total += critDamageTotalAt(table, String(card.unitId), level);
    }
    return total;
}

const catalogRankCache = new WeakMap<ICardLineupCatalog, {
    readonly rarityRank: ReadonlyMap<ZCCardRarity, number>;
    readonly classRank: ReadonlyMap<ZCCardClass, number>;
}>();

function getCatalogRanks(lineup: ICardLineupCatalog) {
    let cached = catalogRankCache.get(lineup);
    if (!cached) {
        cached = {
            rarityRank: new Map(lineup.rarities.map((meta) => [meta.id, meta.sort])),
            classRank: new Map(lineup.classes.map((meta) => [meta.id, meta.sort])),
        };
        catalogRankCache.set(lineup, cached);
    }
    return cached;
}

/**
 * 排序分组：**可解锁 > 可升级 > 已上阵 > 已解锁 > 解锁中（未解锁但有碎片）> 未获得**；
 * 同组依次比较品质、等级、职业。
 *
 * 「可解锁」置顶（用户 2026-12-08）：「可解锁>上阵」—— 攒够碎片的 0 级卡要压过
 * 正在出战的卡。它们本来就是「下一步就要做的事」，排在出战卡之后会被挤到第二屏。
 * 「可升级」判据必须与条目上的升级箭头同源：已解锁 + `upgradeable`
 * （碎片与种族经验同时够）。不能只看 `owned >= need` —— 差经验时是灰按钮，
 * 不该排到最前（用户 2026-11-20 口径）；可升级组紧随可解锁、仍在已上阵之前。
 *
 * 「可解锁」= 0 级 + `unlockReady`（同一次 `canUpgrade`，只是还没升上去）。
 * 🔴 它不能借用 `upgradeable` 占同一组 —— 那一组内部按等级降序，0 级会被压到组尾。
 */
export interface ILineupSortOptions {
    readonly cards: readonly ZCDeckCard[];
    readonly deployedIds: ReadonlySet<string>;
    readonly heroLevels: ReadonlyMap<string, number>;
    readonly fragments: ReadonlyMap<string, ZCCardSortFragment>;
    readonly lineup: ICardLineupCatalog;
    readonly fallbackLevel?: number;
}

/** 排序只消费「已拥有碎片数」和两个按钮状态，不复制完整进度结构。 */
export interface ZCCardSortFragment {
    readonly owned: number;
    readonly upgradeable?: boolean;
    /** 0 级且解锁条件已满足（卡面保持压暗，右上角锁换成「可解锁」；解锁后遮暗才消失）。 */
    readonly unlockReady?: boolean;
}

export function sortLineupCards(options: ILineupSortOptions): ZCDeckCard[] {
    const { cards, deployedIds, heroLevels, fragments, lineup } = options;
    const fallbackLevel = options.fallbackLevel ?? 0;
    // 权重来自表 `sort` 列；缓存避免每次排序重构 Map
    const { rarityRank, classRank } = getCatalogRanks(lineup);
    const rankOf = (ranks: ReadonlyMap<ZCCardRarity | ZCCardClass, number>, key: ZCCardRarity | ZCCardClass): number =>
        ranks.get(key) ?? Number.MAX_SAFE_INTEGER;
    const decorated = cards.map((card) => {
        const level = heroLevels.get(card.id) ?? fallbackLevel;
        const owned = fragments.get(card.id)?.owned ?? 0;
        const upgradable = level > 0 && fragments.get(card.id)?.upgradeable === true;
        // 「可解锁」置顶（2026-12-08）：0 级且条件已满足的卡排在所有出战卡之前 ——
        // 它是最该被点的那张，排在可升级之后会被上阵的可升级卡挡住（用户截图）。
        const unlockReady = level <= 0 && fragments.get(card.id)?.unlockReady === true;
        const group = unlockReady ? 0 : upgradable ? 1
            : deployedIds.has(card.id) ? 2 : level > 0 ? 3 : owned > 0 ? 4 : 5;
        return {
            card,
            group,
            rarityRank: rankOf(rarityRank, card.rarity),
            level,
            classRank: rankOf(classRank, resolveCardClass(card)),
        };
    });
    decorated.sort((a, b) => a.group - b.group
        || a.rarityRank - b.rarityRank
        || b.level - a.level
        || a.classRank - b.classRank);
    return decorated.map((entry) => entry.card);
}

/**
 * 阵营白名单，和职业是两个维度；表 cardUiArtCamp 必须对得上。
 */
export enum ZCCardCamp {
    Huaguo = 'huaguo',
    Mogu = 'mogu',
    Penzai = 'penzai',
    Jiangshi = 'jiangshi',
}

export const ZC_CARD_CAMPS: readonly ZCCardCamp[] = Object.freeze(Object.values(ZCCardCamp));

/** `traits.camp` 的数字 id → 阵营；映射来自 `cardUiArtCamp.camp` 同源英文键。 */
export function resolveCardCamp(card: ZCDeckCard): ZCCardCamp | null {
    const trait = card.traits?.camp;
    return trait ? (ZC_CAMP_TRAIT_ART_KEYS[trait] as ZCCardCamp | undefined) ?? null : null;
}

/** 职业的中文显示名（表 `cardUiArtClass.name`）。 */
export function cardClassName(cardClass: ZCCardClass, lineup: ICardLineupCatalog): string {
    return lineup.classes.find((meta) => meta.id === cardClass)?.name ?? '';
}

/** 阵营的中文显示名（表 `cardUiArtCamp.name`）。 */
export function cardCampName(camp: ZCCardCamp, lineup: ICardLineupCatalog): string {
    return lineup.camps.find((meta) => meta.id === camp)?.name ?? '';
}

/** 中栏一项：某职业在阵容里的卡数。 */
export interface ZCClassTally {
    cardClass: ZCCardClass;
    count: number;
    reached: boolean;
}

/** 遍历顺序即表行序（`lineup.classes`）。 */
export function tallyDeckClasses(deck: readonly ZCDeckCard[], lineup: ICardLineupCatalog): ZCClassTally[] {
    return lineup.classes.map((meta) => {
        const count = deck.filter((card) => resolveCardClass(card) === meta.id).length;
        return { cardClass: meta.id, count, reached: count > 0 };
    });
}

/**
 * 阵容是否完整：上阵数够，且每个品级至少一张。
 * 只看 pvpCard.rarity，不看美术表，表缺行不该影响这个判断。
 */
export function isCompleteLineup(deck: readonly ZCDeckCard[], slotLimit: number): boolean {
    if (deck.length < Math.max(1, Math.round(slotLimit))) return false;
    const present = new Set(deck.map((card) => card.rarity));
    return ZC_CARD_RARITIES.every((rarity) => present.has(rarity));
}
/** ZCCardTally 的 kind 取值。 */
export enum ZCCardTallyKind {
    Class = 'class',
    Camp = 'camp',
}

/** 图标行一项：某维度取值在阵容里的卡数。职业和阵营共用条目预制体。 */
export interface ZCCardTally {
    kind: ZCCardTallyKind.Class | ZCCardTallyKind.Camp;
    key: string;
    name: string;
    count: number;
    reached: boolean;
}

/** 图标行全部条目：先职业、再阵营（顺序取表行序）。卡数之和不等于 8（一张卡同时贡献两类）。 */
export function tallyDeckIcons(deck: readonly ZCDeckCard[], lineup: ICardLineupCatalog): ZCCardTally[] {
    const classItems: ZCCardTally[] = tallyDeckClasses(deck, lineup).map(({ cardClass, count, reached }) => ({
        kind: ZCCardTallyKind.Class, key: cardClass, name: cardClassName(cardClass, lineup), count, reached,
    }));
    const campItems: ZCCardTally[] = lineup.camps.map((meta) => {
        const count = deck.filter((card) => resolveCardCamp(card) === meta.id).length;
        return { kind: ZCCardTallyKind.Camp, key: meta.id, name: meta.name, count, reached: count > 0 };
    });
    return classItems.concat(campItems);
}

/** 列表实际显示条目：滤掉卡数为 0 的。条目数跟着阵容变，不能写死。 */
export function visibleIconTallies(deck: readonly ZCDeckCard[], lineup: ICardLineupCatalog): ZCCardTally[] {
    return tallyDeckIcons(deck, lineup).filter((item) => item.count > 0);
}
