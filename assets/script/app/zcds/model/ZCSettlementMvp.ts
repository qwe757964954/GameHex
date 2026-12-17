import { formatSettlementAmount } from '../../../core/math/CompactNumber';
import { ZCOwner } from './ZCMapConfig';

export interface IZCSettlementMvpCard {
    readonly owner: ZCOwner;

    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;

    readonly prefabPath: string;

    readonly prefabSize: number;

    readonly rarity: number;
    readonly damage: number;
    readonly damageTaken: number;

    readonly level: number;
}

export interface IZCSettlementMvp {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;
    readonly prefabPath: string;

    readonly prefabSize: number;

    readonly levelText: string;
    readonly dealtText: string;
    readonly dealtRate: number;
    readonly dealtRateText: string;
    readonly takenText: string;
    readonly takenRate: number;
    readonly takenRateText: string;
}

export { formatSettlementAmount } from '../../../core/math/CompactNumber';

function rateOf(part: number, total: number): number {
    if (total <= 0) return 0;
    return Math.max(0, Math.min(1, part / total));
}

function percentText(rate: number): string {
    return `${Math.round(rate * 100)}%`;
}

function unitIdWeight(unitId: string): number {
    const value = Number(unitId);
    return unitId.trim() !== '' && Number.isFinite(value) ? value : -Infinity;
}

export function compareNoRecordMvpCards(a: IZCSettlementMvpCard, b: IZCSettlementMvpCard): number {
    const rarity = (b.rarity || 0) - (a.rarity || 0);
    if (rarity !== 0) return rarity;
    const level = (b.level || 0) - (a.level || 0);
    if (level !== 0) return level;
    const weightA = unitIdWeight(a.unitId);
    const weightB = unitIdWeight(b.unitId);
    if (weightA !== weightB) {
        if (weightA === -Infinity) return 1;
        if (weightB === -Infinity) return -1;
        return weightB - weightA;
    }
    if (a.unitId === b.unitId) return 0;
    return a.unitId < b.unitId ? 1 : -1;
}

export function pickNoRecordMvpCard(
    cards: readonly IZCSettlementMvpCard[],
): IZCSettlementMvpCard | null {
    let best: IZCSettlementMvpCard | null = null;
    for (const card of cards) {
        if (!best || compareNoRecordMvpCards(card, best) < 0) best = card;
    }
    return best;
}

export function buildSettlementMvp(
    cards: readonly IZCSettlementMvpCard[],
    fallbackCard?: IZCSettlementMvpCard | null,
): IZCSettlementMvp | null {
    let totalDealt = 0;
    let totalTaken = 0;
    for (const card of cards) {
        totalDealt += Math.max(0, card.damage);
        totalTaken += Math.max(0, card.damageTaken);
    }

    let best: IZCSettlementMvpCard | null = null;
    const candidates: IZCSettlementMvpCard[] = [];
    for (const card of cards) {
        if (card.owner !== ZCOwner.Player) continue;
        candidates.push(card);

        if (!best || card.damage > best.damage) best = card;
    }

    const noRecord = candidates.length > 0
        && candidates.every(card => Math.max(0, card.damage) <= 0 && Math.max(0, card.damageTaken) <= 0);
    if (noRecord) best = pickNoRecordMvpCard(candidates) ?? best;

    if (!best) best = fallbackCard ?? null;
    if (!best) return null;

    const dealt = Math.max(0, best.damage);
    const taken = Math.max(0, best.damageTaken);
    const dealtRate = rateOf(dealt, totalDealt);
    const takenRate = rateOf(taken, totalTaken);
    return {
        owner: best.owner,
        unitId: best.unitId,
        cardId: best.cardId,
        name: best.name || best.cardId,
        prefabPath: best.prefabPath,
        prefabSize: best.prefabSize > 0 ? best.prefabSize : 1,
        levelText: best.level >= 1 ? `Lv.${Math.floor(best.level)}` : '',
        dealtText: formatSettlementAmount(dealt),
        dealtRate,
        dealtRateText: percentText(dealtRate),
        takenText: formatSettlementAmount(taken),
        takenRate,
        takenRateText: percentText(takenRate),
    };
}
