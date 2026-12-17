export function wallDurability(baseHp: number, hpPct: number): number {
    return Math.ceil(baseHp * (100 + hpPct) / 100);
}
