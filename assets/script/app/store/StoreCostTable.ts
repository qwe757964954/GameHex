import { MS_PER_SECOND } from '../../core/time/TimeMs';
import { asRow } from '../../core/table/RowParse';
import { toCount } from '../../core/value/Coerce';

export interface IGemBoxCostRow {
    readonly id: number;
    readonly priceType: number;
    readonly cost: number;
    readonly priceType3: number;
    readonly cost3: number;
    readonly cost2: number;
    readonly quality: number;
    readonly quality2: number;
}

export interface IShopCostRow {
    readonly id: number;
    readonly cost: number;
    readonly priceType: number;
    readonly freeTimes: number;
    readonly adTimes: number;
    readonly limit: number;
}

export interface IDrawCost {
    readonly resId: number;
    readonly number: number;
    readonly fallback: boolean;
}

function toNonNegativeInt(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function resolveDrawCost(
    row: IGemBoxCostRow,
    heldOf: (resId: number) => number,
    ten: boolean,
): IDrawCost {
    const baseType = toNonNegativeInt(row.priceType);
    const baseNumber = ten ? toNonNegativeInt(row.cost) * 10 : toNonNegativeInt(row.cost);
    if (baseType > 0 && baseNumber > 0 && heldOf(baseType) >= baseNumber) {
        return { resId: baseType, number: baseNumber, fallback: false };
    }
    const altType = toNonNegativeInt(row.priceType3);
    const altNumber = ten ? toNonNegativeInt(row.cost2) : toNonNegativeInt(row.cost3);
    return { resId: altType, number: altNumber, fallback: true };
}

export enum StoreCoinBranch {
    Free = 'free',
    Ad = 'ad',
    Paid = 'paid',
}

export function resolveCoinBranch(freeTimes: unknown, adTimes: unknown, buyTimes: unknown): StoreCoinBranch {
    const free = toNonNegativeInt(freeTimes);
    const ad = toNonNegativeInt(adTimes);
    const times = Math.max(0, Number(buyTimes) || 0);
    if (times < free) return StoreCoinBranch.Free;
    if (times < free + ad) return StoreCoinBranch.Ad;
    return StoreCoinBranch.Paid;
}

export function canBuyWithLimit(limit: unknown, buyTimes: unknown): boolean {
    const cap = toNonNegativeInt(limit);
    if (cap <= 0) return true;
    return Math.max(0, Number(buyTimes) || 0) < cap;
}

export function nextBuyTimeSeconds(nextBuyTimeMs: unknown): number {
    const next = Math.floor(toCount(nextBuyTimeMs, 0) / MS_PER_SECOND);
    return next > 0 ? next : 0;
}

export function isCooldownOver(nextBuyTime: unknown, nowSeconds: number): boolean {
    const next = Number(nextBuyTime) || 0;
    if (next <= 0) return true;
    return nowSeconds >= next;
}

export interface IGemBoxRewardRow {
    readonly resId: number;
    readonly number: number;
    readonly pro?: number;
}

export function parseGemBoxRewardRows(raw: unknown): readonly IGemBoxRewardRow[] {
    if (!Array.isArray(raw)) return [];
    const out: IGemBoxRewardRow[] = [];
    for (const entry of raw) {
        const row = asRow(entry);
        if (!row) continue;
        const resId = Number(row.resId) || 0;
        if (resId <= 0) continue;
        const pro = row.pro == null ? undefined : Number(row.pro) || 0;
        const number = Math.max(0, Math.floor(toCount(row.number ?? row.num, 0)));
        out.push({ resId, number, ...(pro === undefined ? {} : { pro }) });
    }
    return out;
}

export interface IStoreProbabilitySection {
    readonly heading: string;
    readonly lines: readonly string[];
}

export function buildProbabilitySections(
    rewards: readonly IGemBoxRewardRow[],
    rareRewards: readonly IGemBoxRewardRow[],
    nameOf: (resId: number) => string,
    guarantee?: { readonly rest: number; readonly qualityName: string },
): IStoreProbabilitySection[] {
    const sections: IStoreProbabilitySection[] = [];

    if (guarantee && guarantee.rest > 0) {
        sections.push({
            heading: '保底',
            lines: [`剩余 ${guarantee.rest} 次必得「${guarantee.qualityName}」`],
        });
    }

    if (rewards.length > 0) {
        sections.push({
            heading: '必得奖励',
            lines: rewards.map((r) => `${nameOf(r.resId)} x${r.number}`),
        });
    }

    if (rareRewards.length > 0) {
        sections.push({
            heading: '稀有奖励（权重取自 gemBox 表 pro 字段）',
            lines: rareRewards.map((r) => `${nameOf(r.resId)} x${r.number}    权重 ${r.pro ?? 0}`),
        });
    }

    if (sections.length === 0) {
        sections.push({ heading: '概率说明', lines: ['该宝箱未配置奖励'] });
    }
    return sections;
}

export function formatProbabilityText(sections: readonly IStoreProbabilitySection[]): string {
    return sections
        .map((s) => [`【${s.heading}】`, ...s.lines].join('\n'))
        .join('\n\n');
}

export interface IStoreCostRowX {
    readonly iconX: number;
    readonly textX: number;
}

export const STORE_COST_ICON_GAP = 2.5;

export function storeCostRowX(
    iconWidth: number,
    textWidth: number,
    iconAnchorX = 0.5,
    textAnchorX = 0.5,
    gap = STORE_COST_ICON_GAP,
): IStoreCostRowX | null {
    if (!(Number.isFinite(iconWidth) && iconWidth > 0)) return null;
    if (!(Number.isFinite(textWidth) && textWidth > 0)) return null;
    const left = -(iconWidth + gap + textWidth) / 2;
    return {
        iconX: left + iconWidth * iconAnchorX,
        textX: left + iconWidth + gap + textWidth * textAnchorX,
    };
}
