/** 对局与养成面板共用耐久的向上取整口径。 */
export function wallDurability(baseHp: number, hpPct: number): number {
    return Math.ceil(baseHp * (100 + hpPct) / 100);
}