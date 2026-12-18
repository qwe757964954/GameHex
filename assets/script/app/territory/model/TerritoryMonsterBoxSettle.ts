
export const TERRITORY_MONSTER_BOX_SETTLE = {
    basePro: 10000,
    luckyPercent: 100,
    emperorPercent: 251,
    superPercent: 351,
    readSeconds: 1.1,
} as const;

export enum TERRITORY_MONSTER_BOX_SETTLE_TIER {
    Good = 'good',
    Lucky = 'lucky',
    Emperor = 'emperor',
    Super = 'super',
}

export const TERRITORY_MONSTER_BOX_SETTLE_LABEL: Readonly<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, string>> = Object.freeze({
    good: '不错',
    lucky: '运气爆棚',
    emperor: '欧皇',
    super: '超级大奖',
});

export const TERRITORY_MONSTER_BOX_SETTLE_RGB: Readonly<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, readonly [number, number, number]>> = Object.freeze({
    good: Object.freeze([148, 240, 76] as const),
    lucky: Object.freeze([255, 199, 61] as const),
    emperor: Object.freeze([186, 120, 255] as const),
    super: Object.freeze([255, 92, 84] as const),
});

export const TERRITORY_MONSTER_BOX_SETTLE_TIER_ART: Readonly<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, string>> = Object.freeze({
    good: 'image/territory/word_fx/word_fx_bucuo',
    lucky: 'image/territory/word_fx/word_fx_yunqibaopeng',
    emperor: 'image/territory/word_fx/word_fx_ouhuang',
    super: 'image/territory/word_fx/word_fx_chaojidajiang',
});

export const TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT: Readonly<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, number>> = Object.freeze({
    good: 32,
    lucky: 44,
    emperor: 42,
    super: 58,
});

export const TERRITORY_MONSTER_BOX_SETTLE_TRACK_ART = 'image/main/chest/chest_time_bg';

export interface ITerritoryMonsterBoxSettleEntry {
    readonly resId: number;
    readonly amount: number;
    readonly pro: number;
}

export type TerritoryMonsterBoxItemCountOf = (resId: number) => number;

function readCount(value: unknown): number {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.floor(num);
}

export function readTerritoryItemBoxItemCounts(raw: unknown): Map<number, number> {
    const rows = Array.isArray(raw) ? raw : [];
    const counts = new Map<number, number>();
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as { boxResId?: unknown } | null;
        const boxResId = readCount(row?.boxResId);
        if (boxResId <= 0) continue;
        counts.set(boxResId, (counts.get(boxResId) ?? 0) + 1);
    }
    return counts;
}

export function territoryMonsterBoxItemCountsMapper(
    counts: ReadonlyMap<number, number> | null | undefined,
): TerritoryMonsterBoxItemCountOf {
    if (!counts) return () => 1;
    return (resId: number): number => {
        const value = counts.get(resId);
        return value !== undefined && value > 0 ? value : 1;
    };
}

function tierPoolOf(
    pool: readonly ITerritoryMonsterBoxSettleEntry[],
    pro: number,
    countOf: TerritoryMonsterBoxItemCountOf,
): number {
    let best = 0;
    for (let i = 0; i < pool.length; i++) {
        const entry = pool[i];
        if (entry.pro !== pro) continue;
        const value = Math.max(0, entry.amount) * countOf(entry.resId);
        if (value > best) best = value;
    }
    return best;
}

export function territoryMonsterBoxSettleBaseline(
    pool: readonly ITerritoryMonsterBoxSettleEntry[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): number {
    if (!pool || pool.length === 0) return 0;
    const pros: number[] = [];
    for (let i = 0; i < pool.length; i++) {
        const pro = pool[i].pro;
        if (pro > 0 && !pros.includes(pro)) pros.push(pro);
    }
    if (pros.length === 0) return 0;
    pros.sort((a, b) => b - a);
    const basePro = pros.includes(TERRITORY_MONSTER_BOX_SETTLE.basePro) ? TERRITORY_MONSTER_BOX_SETTLE.basePro : pros[0];
    const restPros = pros.filter((pro) => pro !== basePro);
    const secondPro = restPros.length > 0 ? restPros[0] : 0;
    return tierPoolOf(pool, basePro, countOf) + (secondPro > 0 ? tierPoolOf(pool, secondPro, countOf) : 0);
}

export function territoryMonsterBoxSettleAmount(
    gained: readonly { readonly resId?: unknown; readonly amount?: unknown }[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): number {
    if (!gained || gained.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < gained.length; i++) {
        const row = gained[i];
        const resId = Number(row?.resId);
        const amount = Number(row?.amount);
        if (!Number.isFinite(resId) || resId <= 0) continue;
        if (!Number.isFinite(amount) || amount <= 0) continue;
        total += Math.floor(amount) * countOf(resId);
    }
    return total;
}

export function territoryMonsterBoxSettlePercent(gained: number, baseline: number): number {
    if (!Number.isFinite(gained) || !Number.isFinite(baseline) || baseline <= 0) return 0;
    return Math.round((Math.max(0, gained) / baseline) * 100);
}

export function territoryMonsterBoxSettleTierOf(percent: number): TERRITORY_MONSTER_BOX_SETTLE_TIER {
    const value = Number.isFinite(percent) ? percent : 0;
    if (value >= TERRITORY_MONSTER_BOX_SETTLE.superPercent) return TERRITORY_MONSTER_BOX_SETTLE_TIER.Super;
    if (value >= TERRITORY_MONSTER_BOX_SETTLE.emperorPercent) return TERRITORY_MONSTER_BOX_SETTLE_TIER.Emperor;
    if (value >= TERRITORY_MONSTER_BOX_SETTLE.luckyPercent) return TERRITORY_MONSTER_BOX_SETTLE_TIER.Lucky;
    return TERRITORY_MONSTER_BOX_SETTLE_TIER.Good;
}

export interface ITerritoryMonsterBoxSettleReadout {
    readonly percent: number;
    readonly text: string;
    readonly tier: TERRITORY_MONSTER_BOX_SETTLE_TIER;
    readonly label: string;
    readonly rgb: readonly [number, number, number];
    readonly fill: number;
}

export function territoryMonsterBoxSettleReadoutOf(
    gained: readonly { readonly resId?: unknown; readonly amount?: unknown }[] | null | undefined,
    pool: readonly ITerritoryMonsterBoxSettleEntry[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): ITerritoryMonsterBoxSettleReadout | null {
    const baseline = territoryMonsterBoxSettleBaseline(pool, countOf);
    if (baseline <= 0) return null;
    const amount = territoryMonsterBoxSettleAmount(gained, countOf);
    const percent = territoryMonsterBoxSettlePercent(amount, baseline);
    const tier = territoryMonsterBoxSettleTierOf(percent);
    return {
        percent,
        text: `${percent}%`,
        tier,
        label: TERRITORY_MONSTER_BOX_SETTLE_LABEL[tier],
        rgb: TERRITORY_MONSTER_BOX_SETTLE_RGB[tier],
        fill: Math.min(1, Math.max(0, percent / 100)),
    };
}
