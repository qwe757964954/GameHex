import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import { ZCCardRarity, ZCCardType, ZCDeckCard } from './ZCCombatCatalog';
import { ZCPvpTileType } from '../../generated/refGen/ZCConfigEnums';
import { zcNumericEnumValues } from './ZCEnumValues';
import { type ZCHexState, ZCBuildingType } from './ZCGameTypes';
import type { ZCMatchConfig } from './ZCMatchConfig';
import {
    ZC_PVP_QUALITY_BONUS_RARITIES,
    type ZCPvpQualityBonusRates,
    type ZCPvpQualityBonusRule,
} from './ZCPvpQualityBonus';

const ZC_PVP_TILE_TYPES: readonly ZCPvpTileType[] = zcNumericEnumValues<ZCPvpTileType>(ZCPvpTileType);
export { ZCPvpTileType, ZC_PVP_TILE_TYPES };

export function tileTypeFromLegacyHex(hex: Pick<ZCHexState, 'building' | 'developmentCost'>): ZCPvpTileType {
    if (hex.building === ZCBuildingType.Mine) return ZCPvpTileType.Mine;
    if (hex.developmentCost >= 250) return ZCPvpTileType.BarracksAdvanced;
    if (hex.developmentCost >= 100) return ZCPvpTileType.BarracksMedium;
    if (hex.developmentCost >= 50) return ZCPvpTileType.BarracksCommon;
    return ZCPvpTileType.AllRandom;
}

export const ZC_PVP_TILE_SET_SIZE = 20;

export type ZCPvpDrawRarity = 0 | ZCCardRarity;

export const ZC_PVP_RARITY_KEYS: readonly ZCCardRarity[] = Object.freeze([
    ZCCardRarity.Green, ZCCardRarity.Blue, ZCCardRarity.Purple, ZCCardRarity.Gold,
]);

export type ZCPvpRarityModifier = Readonly<Partial<Record<ZCCardRarity, number>>>;

export interface ZCPvpSeatDrawRules {

    rarityModifier?: ZCPvpRarityModifier | null;

    goldPity?: boolean;

    rarityFallback?: boolean;

    /** 玩家上阵品质加成率（`{ 3: 0.5 }` = 紫色概率 +50%），NPC 不传。 */
    qualityBonusRates?: ZCPvpQualityBonusRates | null;
}

export interface ZCPvpTileConfig {
    type: ZCPvpTileType;
    name: string;
    price: number;
    rarityWeights: Readonly<Record<ZCPvpDrawRarity, number>>;

    eligibleCardTypes?: readonly ZCCardType[];

    weight: number;

    initialCountLimit: number;

    setCountLimit: number;
}

const EMPTY_TILE_CONFIGS: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>> =
    {} as Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;

export function getPvpTileConfigs(): Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>> {
    return ZC_RUNTIME_CONFIG.snapshot.tileConfigs ?? EMPTY_TILE_CONFIGS;
}

export function getAllRandomGoldPity(): number {
    return ZC_RUNTIME_CONFIG.snapshot.goldPity ?? 0;
}

/** 品质加成档位配置（`pvpQualityBonus`），按品质、上阵数量升序。 */
export function getPvpQualityBonuses(): readonly ZCPvpQualityBonusRule[] {
    return ZC_RUNTIME_CONFIG.snapshot.qualityBonuses ?? [];
}

export interface ZCPvpTileTypeWeight {
    type: ZCPvpTileType;
    weight: number;

    initialCountLimit: number;

    setCountLimit: number;
}

export function getPvpTileTypeWeights(): readonly ZCPvpTileTypeWeight[] {
    return ZC_RUNTIME_CONFIG.snapshot.tileWeights ?? [];
}

export interface ZCPvpDrawResult {
    card: ZCDeckCard | null;
    rarity: ZCPvpDrawRarity;
    pityTriggered: boolean;
    nextAllRandomNonGoldDraws: number;
}

function clampRandom(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(0.999999999999, value));
}

export function selectPvpTileType(
    random: () => number = Math.random,
    weights?: readonly ZCPvpTileTypeWeight[],
    excludedTypes?: ReadonlySet<ZCPvpTileType>,
): ZCPvpTileType {
    const source = weights ?? getPvpTileTypeWeights();
    const weighted = source.filter((entry) => entry.weight > 0 && Number.isFinite(entry.weight));
    const usable = weighted.filter((entry) => !(excludedTypes?.has(entry.type)));
    const pool = usable.length ? usable : weighted;
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    if (total <= 0) return ZCPvpTileType.AllRandom;
    let roll = clampRandom(random()) * total;
    for (const entry of pool) {
        if (roll < entry.weight) return entry.type;
        roll -= entry.weight;
    }
    return pool[pool.length - 1].type;
}

export function createPvpTileTypes(random: () => number, config: ZCMatchConfig): ZCPvpTileType[] {
    const hexes = config.map.hexes;
    const playerHomeId = config.map.playerHomeId;
    const enemyHomeId = config.map.enemyHomeId;
    const homeIds = config.map.homes?.length ? config.map.homes : [playerHomeId, enemyHomeId];
    const homeSet = new Set(homeIds);
    const result = Array<ZCPvpTileType>(hexes.length);
    const rules = config.rules;
    const weights = config.tileWeights;

    const processIdOf = (hexId: number): number => (
        hexId <= hexes[hexId].mirrorId ? hexId : hexes[hexId].mirrorId
    );
    const initialProcessIds = new Set<number>();
    for (const homeId of homeIds) {
        const home = hexes[homeId];
        if (!home) continue;
        for (const neighborId of home.neighbors) initialProcessIds.add(processIdOf(neighborId));
    }

    const setIdOf = new Map<number, number>();
    const orderedProcessIds = hexes
        .filter((hex) => hex.playable && hex.id <= hex.mirrorId
            && !(homeSet.has(hex.id) && homeSet.has(hex.mirrorId)))
        .map((hex) => hex.id)
        .sort((left, right) => left - right);
    orderedProcessIds.forEach((processId, index) => {
        setIdOf.set(processId, Math.floor(index / ZC_PVP_TILE_SET_SIZE));
    });

    const setCounts = new Map<number, Map<ZCPvpTileType, number>>();
    const countsOf = (processId: number): Map<ZCPvpTileType, number> => {
        const setId = setIdOf.get(processId) ?? 0;
        let counts = setCounts.get(setId);
        if (!counts) {
            counts = new Map<ZCPvpTileType, number>();
            setCounts.set(setId, counts);
        }
        return counts;
    };

    const initialCounts = new Map<ZCPvpTileType, number>();
    const bump = (counts: Map<ZCPvpTileType, number>, type: ZCPvpTileType): void => {
        counts.set(type, (counts.get(type) ?? 0) + 1);
    };

    const place = (processId: number, type: ZCPvpTileType): void => {
        result[processId] = type;
        result[hexes[processId].mirrorId] = type;
    };

    const excludedFor = (processId: number, initial: boolean): Set<ZCPvpTileType> => {
        const counts = countsOf(processId);
        const excluded = new Set<ZCPvpTileType>();
        for (const entry of weights) {
            const setLimit = entry.setCountLimit;
            if (setLimit > 0 && (counts.get(entry.type) ?? 0) >= setLimit) {
                excluded.add(entry.type);
                continue;
            }
            if (!initial) continue;
            const initialLimit = entry.initialCountLimit;
            if (initialLimit > 0 && (initialCounts.get(entry.type) ?? 0) >= initialLimit) {
                excluded.add(entry.type);
            }
        }
        return excluded;
    };

    const hasRoom = (excluded: ReadonlySet<ZCPvpTileType>): boolean => weights.some((entry) => (
        entry.weight > 0 && Number.isFinite(entry.weight) && !excluded.has(entry.type)
    ));

    const guaranteedPerHome = Math.max(0, Math.floor(rules.initialGuaranteedMine));
    const claimed = new Set<number>();
    for (const homeId of homeIds) {
        const home = hexes[homeId];
        if (!home) continue;
        const candidates: number[] = [];
        let existing = 0;
        for (const neighborId of home.neighbors) {
            if (result[neighborId] === ZCPvpTileType.Mine) existing += 1;
            const processId = processIdOf(neighborId);
            if (!claimed.has(processId)) candidates.push(processId);
        }
        for (let index = existing; index < guaranteedPerHome && candidates.length > 0; index += 1) {
            const pick = Math.floor(clampRandom(random()) * candidates.length);
            const processId = candidates.splice(pick, 1)[0];
            claimed.add(processId);
            place(processId, ZCPvpTileType.Mine);
        }
    }

    for (const processId of Array.from(initialProcessIds)) {
        if (result[processId] !== undefined) continue;
        const excluded = excludedFor(processId, true);
        if (!hasRoom(excluded)) continue;
        const type = selectPvpTileType(random, weights, excluded);
        place(processId, type);
        bump(countsOf(processId), type);
        bump(initialCounts, type);
    }

    for (const hex of hexes) {
        if (!hex.playable) continue;
        if (hex.id > hex.mirrorId) continue;

        if (homeSet.has(hex.id) && homeSet.has(hex.mirrorId)) continue;
        if (result[hex.id] !== undefined) continue;
        const type = selectPvpTileType(random, weights, excludedFor(hex.id, false));
        place(hex.id, type);
        bump(countsOf(hex.id), type);
    }

    return result;
}

function rarityFactor(value: number | undefined): number {
    const factor = Number(value);
    return Number.isFinite(factor) && factor > 0 ? factor : 1;
}

export function applyPvpRarityModifier(
    weights: Readonly<Record<ZCPvpDrawRarity, number>>,
    modifier?: ZCPvpRarityModifier | null,
): Readonly<Record<ZCPvpDrawRarity, number>> {
    if (!modifier) return weights;
    let base = 0;
    let scaled = 0;
    let adjusted = false;
    for (const rarity of ZC_PVP_RARITY_KEYS) {
        const weight = weights[rarity] > 0 ? weights[rarity] : 0;
        const factor = rarityFactor(modifier[rarity]);
        if (factor !== 1) adjusted = true;
        base += weight;
        scaled += weight * factor;
    }
    if (!adjusted || !(base > 0) || !(scaled > 0)) return weights;
    const normalize = base / scaled;
    return {
        0: weights[0],
        1: (weights[1] > 0 ? weights[1] : 0) * rarityFactor(modifier[ZCCardRarity.Green]) * normalize,
        2: (weights[2] > 0 ? weights[2] : 0) * rarityFactor(modifier[ZCCardRarity.Blue]) * normalize,
        3: (weights[3] > 0 ? weights[3] : 0) * rarityFactor(modifier[ZCCardRarity.Purple]) * normalize,
        4: (weights[4] > 0 ? weights[4] : 0) * rarityFactor(modifier[ZCCardRarity.Gold]) * normalize,
    };
}

/**
 * 应用玩家上阵品质加成（2026-12-21）。
 *
 * 对每个触发档位的品质：新权重 = 原权重 × (1 + bonusRate)，增量从低档池扣：
 *   - 地块有空档（0）：先只扣空；空不够时顺延扣绿（1）；绿也不够的部分作废（不扣蓝）；
 *   - 地块无空档：扣绿（1），同样扣到 0 为止、剩余作废；
 *   - 地块既无空也无绿（如 10004 高级兵营 紫/金）：紫提升从金扣、金提升从紫扣，
 *     各自以原权重算可转移量、来源扣到 0 为止；同时触发时两边转移相抵。
 *
 * 总权重保持不变（不会为负）；未触发任何档位或目标品质权重为 0 时原样返回。
 */
export function applyPvpQualityBonus(
    weights: Readonly<Record<ZCPvpDrawRarity, number>>,
    rates?: ZCPvpQualityBonusRates | null,
): Readonly<Record<ZCPvpDrawRarity, number>> {
    if (!rates) return weights;
    const targets = ZC_PVP_QUALITY_BONUS_RARITIES.filter((rarity) => {
        const rate = rates[rarity];
        return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 && weights[rarity] > 0;
    });
    if (targets.length === 0) return weights;
    const result: Record<ZCPvpDrawRarity, number> = {
        0: weights[0], 1: weights[1], 2: weights[2], 3: weights[3], 4: weights[4],
    };
    if (weights[0] > 0 || weights[1] > 0) {
        let empty = weights[0];
        let green = weights[1];
        for (const rarity of targets) {
            const delta = weights[rarity] * (rates[rarity] as number);
            let need = delta;
            const fromEmpty = Math.min(empty, need);
            empty -= fromEmpty;
            need -= fromEmpty;
            if (need > 0) {
                const fromGreen = Math.min(green, need);
                green -= fromGreen;
                need -= fromGreen;
            }
            result[rarity] = weights[rarity] + (delta - need);
        }
        result[0] = empty;
        result[1] = green;
        return result;
    }
    const purple = weights[3];
    const gold = weights[4];
    const purpleRate = targets.includes(ZCCardRarity.Purple) ? rates[ZCCardRarity.Purple] as number : 0;
    const goldRate = targets.includes(ZCCardRarity.Gold) ? rates[ZCCardRarity.Gold] as number : 0;
    const goldToPurple = Math.min(purple * purpleRate, gold);
    const purpleToGold = Math.min(gold * goldRate, purple);
    result[3] = purple + goldToPurple - purpleToGold;
    result[4] = gold + purpleToGold - goldToPurple;
    return result;
}

function closestLowerRarity(
    rarityWeights: Readonly<Record<ZCPvpDrawRarity, number>>,
    cardsByRarity: ReadonlyMap<ZCCardRarity, ZCDeckCard[]>,
    rarities: readonly ZCCardRarity[],
): { rarity: ZCCardRarity } | null {
    let highest = -1;
    for (let index = 0; index < rarities.length; index += 1) {
        if (rarityWeights[rarities[index]] > 0) highest = index;
    }

    for (let index = highest - 1; index >= 0; index -= 1) {
        const rarity = rarities[index];
        if ((cardsByRarity.get(rarity)?.length ?? 0) > 0) return { rarity };
    }
    return null;
}

export function drawPvpTile(
    deck: readonly ZCDeckCard[],
    tileType: ZCPvpTileType,
    allRandomNonGoldDraws: number,
    random: () => number = Math.random,
    configs = getPvpTileConfigs(),
    goldPity = getAllRandomGoldPity(),
    seatRules?: ZCPvpSeatDrawRules | null,
): ZCPvpDrawResult {
    const config = configs[tileType];
    if (!config) throw new Error(`地块配置未加载：${tileType}`);
    const baseWeights = applyPvpRarityModifier(config.rarityWeights, seatRules?.rarityModifier ?? null);
    const rarityWeights = applyPvpQualityBonus(baseWeights, seatRules?.qualityBonusRates ?? null);
    const eligibleTypes: ReadonlySet<ZCCardType> = config.eligibleCardTypes?.length
        ? new Set(config.eligibleCardTypes)
        : new Set<ZCCardType>(tileType === ZCPvpTileType.Mine
            ? [ZCCardType.Mine]
            : tileType === ZCPvpTileType.AllRandom
                ? [ZCCardType.Mine, ZCCardType.Barracks, ZCCardType.Tower]
                : [ZCCardType.Barracks]);
    const eligibleCards = deck.filter((card) => eligibleTypes.has(card.type));
    const goldCards = eligibleCards.filter((card) => card.rarity === ZCCardRarity.Gold);
    const pityTriggered = seatRules?.goldPity !== false
        && tileType === ZCPvpTileType.AllRandom
        && allRandomNonGoldDraws >= goldPity - 1
        && goldCards.length > 0;
    if (pityTriggered) {
        const card = goldCards[Math.floor(clampRandom(random()) * goldCards.length)];
        return { card, rarity: ZCCardRarity.Gold, pityTriggered: true, nextAllRandomNonGoldDraws: 0 };
    }

    const cardsByRarity = new Map<ZCCardRarity, ZCDeckCard[]>();
    for (const card of eligibleCards) {
        const cards = cardsByRarity.get(card.rarity) ?? [];
        cards.push(card);
        cardsByRarity.set(card.rarity, cards);
    }
    const rarities = ZC_PVP_RARITY_KEYS;
    const configuredTotal = rarityWeights[0]
        + rarities.reduce((sum, rarity) => sum + rarityWeights[rarity], 0);
    if (configuredTotal <= 0) {
        const next = tileType === ZCPvpTileType.AllRandom ? allRandomNonGoldDraws + 1 : allRandomNonGoldDraws;
        return { card: null, rarity: 0, pityTriggered: false, nextAllRandomNonGoldDraws: next };
    }

    const roll = clampRandom(random()) * configuredTotal;
    if (roll < rarityWeights[0]) {
        const next = tileType === ZCPvpTileType.AllRandom ? allRandomNonGoldDraws + 1 : allRandomNonGoldDraws;
        return { card: null, rarity: 0, pityTriggered: false, nextAllRandomNonGoldDraws: next };
    }

    const availableRarities = rarities.filter((rarity) => (
        rarityWeights[rarity] > 0 && (cardsByRarity.get(rarity)?.length ?? 0) > 0
    ));
    const availableTotal = availableRarities.reduce((sum, rarity) => sum + rarityWeights[rarity], 0);
    if (availableTotal <= 0) {

        const fallback = seatRules?.rarityFallback ? closestLowerRarity(rarityWeights, cardsByRarity, rarities) : null;
        if (fallback) {
            const fallbackCards = cardsByRarity.get(fallback.rarity) ?? [];
            const picked = fallbackCards[Math.floor(clampRandom(random()) * fallbackCards.length)];
            if (picked) {
                return {
                    card: picked,
                    rarity: fallback.rarity,
                    pityTriggered: false,
                    nextAllRandomNonGoldDraws: tileType !== ZCPvpTileType.AllRandom
                        ? allRandomNonGoldDraws
                        : fallback.rarity === ZCCardRarity.Gold ? 0 : allRandomNonGoldDraws + 1,
                };
            }
        }
        const next = tileType === ZCPvpTileType.AllRandom ? allRandomNonGoldDraws + 1 : allRandomNonGoldDraws;
        return { card: null, rarity: 0, pityTriggered: false, nextAllRandomNonGoldDraws: next };
    }
    const configuredNonEmptyTotal = configuredTotal - rarityWeights[0];
    let rarityRoll = clampRandom((roll - rarityWeights[0]) / configuredNonEmptyTotal) * availableTotal;
    let selectedRarity = availableRarities[availableRarities.length - 1];
    for (const rarity of availableRarities) {
        if (rarityRoll < rarityWeights[rarity]) {
            selectedRarity = rarity;
            break;
        }
        rarityRoll -= rarityWeights[rarity];
    }
    const rarityCards = cardsByRarity.get(selectedRarity) ?? [];
    const selectedCard = rarityCards[Math.floor(clampRandom(random()) * rarityCards.length)];
    if (!selectedCard) {
        const next = tileType === ZCPvpTileType.AllRandom ? allRandomNonGoldDraws + 1 : allRandomNonGoldDraws;
        return { card: null, rarity: 0, pityTriggered: false, nextAllRandomNonGoldDraws: next };
    }
    const next = tileType !== ZCPvpTileType.AllRandom
        ? allRandomNonGoldDraws
        : selectedRarity === ZCCardRarity.Gold ? 0 : allRandomNonGoldDraws + 1;
    return {
        card: selectedCard,
        rarity: selectedRarity,
        pityTriggered: false,
        nextAllRandomNonGoldDraws: next,
    };
}
