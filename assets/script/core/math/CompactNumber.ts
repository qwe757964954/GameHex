type CompactUnit = readonly [divisor: number, suffix: string, threshold?: number];

const K = [1e3, 'K'] as const;
const M = [1e6, 'M'] as const;
const K_ONLY = [K] as const;
const KM = [M, K] as const;
const KMBT = [[1e12, 'T'], [1e9, 'B'], ...KM] as const;
const DAMAGE_STATS = [M, [K[0], K[1], 1e5]] as const;
const RANKING = [[1e9, 'G', 1e10], [M[0], M[1], 1e7], [K[0], 'k', 1e4]] as const;
const CHINESE = [[1e8, '亿'], [1e4, '万']] as const;

function formatCompact(
    value: number,
    units: readonly CompactUnit[],
    formatScaled: (value: number, divisor: number) => number | string,
    plainValue: number | string = Math.floor(value),
    magnitude = value,
): string {
    for (const [divisor, suffix, threshold = divisor] of units) {
        if (magnitude >= threshold) return `${formatScaled(value, divisor)}${suffix}`;
    }
    return String(plainValue);
}

function floorScaled(value: number, divisor: number): number {
    return Math.floor(value / divisor);
}

function floorScaledTenth(value: number, divisor: number): number {
    return Math.floor(value / (divisor / 10)) / 10;
}

function fixedScaledTenth(value: number, divisor: number): string {
    return (value / divisor).toFixed(1);
}

function roundScaledTenth(value: number, divisor: number): string {
    return fixedScaledTenth(value, divisor).replace(/\.0$/, '');
}

function roundScaledHundredth(value: number, divisor: number): string {
    return (value / divisor).toFixed(2).replace(/\.?0+$/, '');
}

function roundBattleScaled(value: number, divisor: number): number | string {
    const scaled = value / divisor;
    return scaled >= 100 ? Math.round(scaled) : roundScaledTenth(value, divisor);
}

function finiteOrZero(value: number): number {
    return Number.isFinite(value) ? value : 0;
}

export function formatDamageStatsValue(value: number): string {
    const amount = Math.max(0, Math.floor(finiteOrZero(value)));
    return formatCompact(amount, DAMAGE_STATS, roundScaledTenth);
}

export function formatSettlementAmount(value: number): string {
    const amount = Math.max(0, finiteOrZero(value));
    return formatCompact(amount, KM, roundScaledTenth, Math.round(amount));
}

export function formatPowerText(value: number): string {
    const amount = Math.max(0, Math.floor(finiteOrZero(value)));
    return amount < 1e4 ? String(amount) : formatCompact(amount, KM, roundScaledHundredth);
}

export function formatBattleFloatAmount(value: number): string {
    const amount = Math.max(0, Math.ceil(value));
    if (Number.isNaN(amount)) return 'NaNT';
    return formatCompact(amount, KMBT, roundBattleScaled);
}

export function formatBigMapResourceAmount(value: number): string {
    return formatCompact(Math.floor(finiteOrZero(value)), K_ONLY, fixedScaledTenth);
}

export function formatCityScore(score: string): string {
    return formatCompact(Number(score), K_ONLY, floorScaled, score);
}

export function formatNumberToZH(value: number): string {
    return formatCompact(value, CHINESE, floorScaledTenth, undefined, Number.isNaN(value) ? Infinity : value);
}

export function formatNumberToKMBT(value: number): string {
    return value < 1e4 ? String(Math.floor(value)) : formatCompact(value, KMBT, floorScaled);
}

export function formatResourceAmount(value: number): string {
    const amount = Math.max(0, finiteOrZero(value));
    return amount < 1e4 ? String(Math.floor(amount)) : formatCompact(amount, KMBT, floorScaledTenth);
}

export function formatLegacyRankAmount(value: number): string {
    return formatCompact(value, RANKING, floorScaled, undefined, Math.abs(value));
}

export function formatCelebrationRankAmount(value: number): string {
    return formatLegacyRankAmount(finiteOrZero(value));
}
