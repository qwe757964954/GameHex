export function clamp01(value: number): number {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function clamp01Finite(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function isUint32(value: unknown): value is number {
    return typeof value === 'number'
        && Number.isInteger(value)
        && value >= 0
        && value <= 0xffffffff;
}

export function clampUint32(value: number): number {
    return Math.min(0xffffffff, Math.max(0, Math.floor(value)));
}
