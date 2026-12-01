export function roarDebuffStatusId(attackPct: number, seconds: number): string {
    return `__roar:${attackPct.toFixed(4)}:${seconds.toFixed(2)}__`;
}
