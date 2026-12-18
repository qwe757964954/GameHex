export interface ITerritoryMonsterInfo {
    readonly monsterId: number;
    readonly name: string;
    readonly stats: readonly string[];
    readonly attackName: string;
    readonly attackDescription: string;
}

export const TERRITORY_MONSTER_ATTACK_NAME = '普通攻击';

export const TERRITORY_MONSTER_NAME_FALLBACK = '守护怪';

export function territoryMonsterAttackDescription(name: string): string {
    const trimmed = name.trim();
    return `${trimmed || TERRITORY_MONSTER_NAME_FALLBACK}普攻`;
}

export const TERRITORY_MONSTER_INFO_ROW_COUNT = 5;

export interface ITerritoryMonsterInfoSource {
    readonly monsterId: number;
    readonly name: string;
    readonly unitMaxHp: number;
    readonly unitAttack: number;
    readonly unitAttackInterval: number;
    readonly unitAttackRange: number;
    readonly unitMoveSpeed: number;
    readonly attackDescription?: string;
}

function trimNumber(value: number, digits = 0): string {
    if (!Number.isFinite(value)) return '0';
    return value.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function buildTerritoryMonsterInfo(source: ITerritoryMonsterInfoSource): ITerritoryMonsterInfo {
    const positive = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
    return {
        monsterId: source.monsterId,
        name: source.name,
        stats: [
            trimNumber(Math.round(positive(source.unitMaxHp))),
            trimNumber(Math.round(positive(source.unitAttack))),
            trimNumber(positive(source.unitAttackInterval), 2),
            trimNumber(Math.round(positive(source.unitAttackRange))),
            trimNumber(Math.round(positive(source.unitMoveSpeed))),
        ],
        attackName: TERRITORY_MONSTER_ATTACK_NAME,
        attackDescription: (source.attackDescription ?? '').trim() || territoryMonsterAttackDescription(source.name ?? ''),
    };
}
