import type { ICardArtConfig } from './CardArtConfig';
import type { ICardBondCardView, ICardBondDetail, ICardBondTierView } from './CardLineupEvents';
import {
    resolveCardCamp,
    resolveCardClass,
    resolveCardDisplayLevel,
    type ZCCardFragmentProgress,
    type ZCCardTally,
    ZCCardTallyKind,
    type ZCDeckCard,
} from './CardLineupTypes';
import { ZC_ATTACK_TRAIT_ART_KEYS, ZC_CAMP_TRAIT_ART_KEYS } from '../generated/refGen/ZCConfigEnumMeta';
import type { ZCBond } from '../zcds/model/ZCCombatCatalog';

/**
 * 羁绊详情面板的取数：把「图标行一项 + 全卡目录 + 已排好序的卡库」拼成面板数据。
 *
 * 两个计数口径必须与阵容页一致：
 * - `deployed`：上阵八卡里带该标签的张数（职业无 traits 的卡按 `resolveCardClass` 的坦克兜底计）；
 * - `total`：全卡目录里带该标签的张数（面板标题的 `已上阵/总数`）。
 *
 * 面板先展示出战卡，再展示已解锁和未解锁的卡；组内沿用卡库排序。
 */
export interface IBuildBondDetailOptions {
    readonly tally: ZCCardTally;
    readonly deck: readonly ZCDeckCard[];
    readonly catalog: readonly ZCDeckCard[];
    /** 已排序的卡库（`ICardLineupPool.cards`）。 */
    readonly sortedCards: readonly ZCDeckCard[];
    readonly fragments: ReadonlyMap<string, ZCCardFragmentProgress>;
    readonly heroLevels: ReadonlyMap<string, number> | undefined | null;
    readonly heroListKnown: boolean;
    readonly fallbackLevel: number;
    readonly bonds: readonly ZCBond[];
    readonly art: ICardArtConfig;
}

/** 图标签的英文资源键 → 表里的数字 id（职业 1-4 / 阵营 1-4）。 */
export function tallyNumericId(tally: ZCCardTally): number | null {
    const table: Readonly<Record<number, string>> = tally.kind === ZCCardTallyKind.Class
        ? ZC_ATTACK_TRAIT_ART_KEYS
        : ZC_CAMP_TRAIT_ART_KEYS;
    for (const [id, key] of Object.entries(table)) {
        if (key === tally.key) return Number(id);
    }
    return null;
}

/** 卡是否属于该条目：职业按兜底口径（无 traits 卡算坦克），阵营必须有 traits。 */
export function cardMatchesTally(card: ZCDeckCard, tally: ZCCardTally): boolean {
    return tally.kind === ZCCardTallyKind.Class
        ? resolveCardClass(card) === tally.key
        : resolveCardCamp(card) === tally.key;
}

/** 该图标项对应的羁绊（维度 + 数字标签都对齐才算）。 */
export function bondOfTally(tally: ZCCardTally, bonds: readonly ZCBond[]): ZCBond | null {
    const numeric = tallyNumericId(tally);
    if (numeric === null) return null;
    const trait = tally.kind === ZCCardTallyKind.Class ? 'attack' : 'camp';
    return bonds.find((bond) => bond.trait === trait && bond.target === numeric) ?? null;
}

/** 面板三档：已达成亮色、未达成灰字；门槛与文案都取表里的档位。 */
function tiersOf(bond: ZCBond | null, deployed: number): ICardBondTierView[] {
    if (!bond) return [];
    return bond.tiers.map((tier) => ({
        threshold: tier.threshold,
        text: tier.text,
        reached: deployed >= tier.threshold,
    }));
}

function bondCardRank(item: ICardBondCardView): number {
    return item.onField ? 0 : item.level > 0 ? 1 : 2;
}

export function buildBondDetail(options: IBuildBondDetailOptions): ICardBondDetail {
    const { tally, deck, catalog, sortedCards, fragments, heroLevels, heroListKnown, fallbackLevel, bonds, art } = options;
    const deployed = deck.filter((card) => cardMatchesTally(card, tally)).length;
    const total = catalog.filter((card) => cardMatchesTally(card, tally)).length;
    const onField = new Set(deck.map((card) => card.id));
    const cards: ICardBondCardView[] = sortedCards
        .filter((card) => cardMatchesTally(card, tally))
        .map((card) => ({
            card,
            level: resolveCardDisplayLevel(card.id, heroLevels, heroListKnown, fallbackLevel),
            progress: fragments.get(card.id),
            onField: onField.has(card.id),
        }))
        .sort((a, b) => bondCardRank(a) - bondCardRank(b));
    return {
        kind: tally.kind,
        key: tally.key,
        name: tally.name,
        deployed,
        total,
        tiers: tiersOf(bondOfTally(tally, bonds), deployed),
        cards,
        art,
    };
}
