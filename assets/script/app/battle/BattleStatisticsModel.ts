export enum ZC_BATTLE_STAT_EVENT_TYPE {
    Wave = 1,
    Damage = 2,
}
export const ZC_BATTLE_STAT_DAMAGE_KEY = 'harm';

export interface IZCBattleStatInfo {
    unitId: number;
    eventType: number;
    frameId: number;
    kv: string[];
}

export interface IZCBattleStatDamage {
    readonly unitId: number;
    readonly harm: number;
}

function toUint32(value: unknown): number {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(0xffffffff, Math.floor(num));
}

export function normalizeStatUnitId(value: unknown): number {
    return toUint32(value);
}

export function normalizeStatHarm(value: unknown): number {
    return toUint32(value);
}

export function buildDamageStatistics(rows: readonly IZCBattleStatDamage[]): IZCBattleStatInfo[] {
    const result: IZCBattleStatInfo[] = [];
    for (const row of rows) {
        if (!row) continue;
        result.push({
            unitId: normalizeStatUnitId(row.unitId),
            eventType: ZC_BATTLE_STAT_EVENT_TYPE.Damage,
            frameId: 0,
            kv: [ZC_BATTLE_STAT_DAMAGE_KEY, String(normalizeStatHarm(row.harm))],
        });
    }
    return result;
}
