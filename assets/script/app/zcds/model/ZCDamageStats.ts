import type { ZCCardRarity } from './ZCCombatCatalog';
import { ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
import type { RankSeatProfiles } from './ZCRankBoard';

export enum ZCDamageStatsMetric {
    Damage = 'damage',
    Taken = 'taken',
}

export interface IZCDamageStatsUnit {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;

    readonly iconKey: string;

    readonly rarity: ZCCardRarity;
    readonly damage: number;
    readonly damageTaken: number;

    readonly deckOrder?: number;
}

export interface IZCDamageStatsColumns {
    readonly own: readonly IZCDamageStatsUnit[];
    readonly enemy: readonly IZCDamageStatsUnit[];

    readonly totalOwn: number;

    readonly totalEnemy: number;
}

export interface IZCDamageStatsSeats {

    readonly owners: readonly ZCOwner[];
    readonly profiles: RankSeatProfiles;

    readonly enemyOrder?: readonly ZCOwner[];
}

const ZC_DAMAGE_STATS_MIN_BAR_RATIO = 0.02;

export function damageStatsBarRatio(value: number, total: number): number {
    const sum = normalize(total);
    const current = normalize(value);
    if (sum <= 0 || current <= 0) return 0;
    return Math.min(1, Math.max(ZC_DAMAGE_STATS_MIN_BAR_RATIO, current / sum));
}

export function damageValueOf(unit: IZCDamageStatsUnit, metric: ZCDamageStatsMetric): number {
    return normalize(metric === ZCDamageStatsMetric.Damage ? unit.damage : unit.damageTaken);
}

export function isDeckStatsUnit(unit: IZCDamageStatsUnit): boolean {
    return deckOrderOf(unit) >= 0;
}

export function compareDamageStatsRows(
    metric: ZCDamageStatsMetric,
): (a: IZCDamageStatsUnit, b: IZCDamageStatsUnit) => number {
    return (a, b) => {
        const value = damageValueOf(b, metric) - damageValueOf(a, metric);
        if (value !== 0) return value;
        const deck = deckRankOf(a) - deckRankOf(b);
        if (deck !== 0) return deck;
        const seat = seatRankOf(a.owner) - seatRankOf(b.owner);
        if (seat !== 0) return seat;
        return a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0;
    };
}

export function buildDamageStatsColumns(
    units: readonly IZCDamageStatsUnit[],
    metric: ZCDamageStatsMetric,
    enemyOwner: ZCOwner | null = null,
): IZCDamageStatsColumns {
    const own: IZCDamageStatsUnit[] = [];
    const enemy: IZCDamageStatsUnit[] = [];
    let totalOwn = 0;
    let totalEnemy = 0;
    for (const unit of units) {
        const value = damageValueOf(unit, metric);
        if (value <= 0 && !isDeckStatsUnit(unit)) continue;
        if (unit.owner === ZCOwner.Player) {
            own.push(unit);
            totalOwn += value;
        } else if (!enemyOwner || unit.owner === enemyOwner) {
            enemy.push(unit);
            totalEnemy += value;
        }
    }
    const compare = compareDamageStatsRows(metric);
    own.sort(compare);
    enemy.sort(compare);
    return { own, enemy, totalOwn, totalEnemy };
}

export function buildEnemySeatOrder(
    enemies: readonly ZCOwner[],
    ranks: ReadonlyMap<ZCOwner, number>,
    defeatOrder: readonly ZCOwner[] = [],
): ZCOwner[] {
    const rankOf = (owner: ZCOwner): number => {
        const rank = ranks.get(owner);
        return rank !== undefined && Number.isFinite(rank) && rank > 0 ? Math.floor(rank) : Number.MAX_SAFE_INTEGER;
    };
    const deathOf = (owner: ZCOwner): number => {
        const index = defeatOrder.indexOf(owner);
        return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    return enemies.slice().sort((a, b) =>
        rankOf(a) - rankOf(b) || deathOf(a) - deathOf(b) || seatRankOf(a) - seatRankOf(b));
}

export function enemyOwnersOf(
    units: readonly IZCDamageStatsUnit[],
    owners?: readonly ZCOwner[],
    order?: readonly ZCOwner[],
): ZCOwner[] {
    const source = owners && owners.length ? owners : units.map(unit => unit.owner);
    const result: ZCOwner[] = [];
    for (const owner of source) {
        if (owner === ZCOwner.Player || result.indexOf(owner) >= 0) continue;
        result.push(owner);
    }
    if (order && order.length) {
        const positions = new Map<ZCOwner, number>();
        order.forEach((owner, index) => {
            if (!positions.has(owner)) positions.set(owner, index);
        });
        const tail = order.length;
        result.sort((a, b) =>
            (positions.get(a) ?? tail) - (positions.get(b) ?? tail) || seatRankOf(a) - seatRankOf(b));
        return result;
    }
    result.sort((a, b) => seatRankOf(a) - seatRankOf(b));
    return result;
}

export function defaultEnemyOwner(
    units: readonly IZCDamageStatsUnit[],
    owners?: readonly ZCOwner[],
    order?: readonly ZCOwner[],
): ZCOwner | null {
    return enemyOwnersOf(units, owners, order)[0] ?? null;
}

function deckOrderOf(unit: IZCDamageStatsUnit): number {
    const order = Number(unit.deckOrder);
    return Number.isFinite(order) ? Math.floor(order) : -1;
}

function deckRankOf(unit: IZCDamageStatsUnit): number {
    const order = deckOrderOf(unit);
    return order < 0 ? Number.MAX_SAFE_INTEGER : order;
}

function seatRankOf(owner: ZCOwner): number {
    const index = ZC_OWNER_ORDER.indexOf(owner);
    return index < 0 ? ZC_OWNER_ORDER.length : index;
}

function normalize(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
