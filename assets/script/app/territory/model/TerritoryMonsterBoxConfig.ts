
export interface ITerritoryMonsterBoxRewardEntry {
    readonly resId: number;
    readonly amount: number;
    readonly pro: number;
}

export interface ITerritoryMonsterBoxGrade {
    readonly grade: number;
    readonly levelId: number;
    readonly upCostCoins: number;
    readonly upCostDiamond: number;
    readonly upPro: number;
    readonly maxFailTimes: number;
    readonly rewards: readonly ITerritoryMonsterBoxRewardEntry[];
}

export interface ITerritoryMonsterBoxGroup {
    readonly name: string;
    readonly grades: readonly ITerritoryMonsterBoxGrade[];
}

interface IMonsterBoxRow {
    readonly monsterBoxId?: unknown;
    readonly monsterBoxName?: unknown;
    readonly monsterBoxGrade?: unknown;
    readonly monsterBoxLevel?: unknown;
    readonly monsterBoxUpCostCoins?: unknown;
    readonly monsterBoxUpCostDiamond?: unknown;
    readonly monsterBoxUpPro?: unknown;
    readonly maxUpFailTimes?: unknown;
    readonly monsterBoxVictoryRwrad?: unknown;
}

function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isInteger(num) ? num : fallback;
}

function readRewardPool(raw: unknown): ITerritoryMonsterBoxRewardEntry[] {
    if (!Array.isArray(raw)) return [];
    const out: ITerritoryMonsterBoxRewardEntry[] = [];
    for (const item of raw) {
        const record = item as { resId?: unknown; number?: unknown; pro?: unknown };
        const resId = readInt(record?.resId, -1);
        if (resId < 0) continue;
        out.push({
            resId,
            amount: Math.max(0, readInt(record?.number, 0)),
            pro: Math.max(0, readInt(record?.pro, 0)),
        });
    }
    return out;
}

export function readTerritoryMonsterBoxGroups(raw: unknown): Map<number, ITerritoryMonsterBoxGroup> {
    const rows = Array.isArray(raw) ? (raw as IMonsterBoxRow[]) : [];
    const byId = new Map<number, ITerritoryMonsterBoxGrade[]>();
    const nameById = new Map<number, string>();
    for (const row of rows) {
        const id = readInt(row?.monsterBoxId, -1);
        const grade = readInt(row?.monsterBoxGrade, 0);
        if (id < 0 || grade <= 0) continue;
        if (!nameById.get(id)) {
            const rawName = row?.monsterBoxName;
            const name = typeof rawName === 'string' ? rawName.trim() : '';
            if (name) nameById.set(id, name);
        }
        const list = byId.get(id) ?? [];
        list.push({
            grade,
            levelId: readInt(row?.monsterBoxLevel, 0),
            upCostCoins: Math.max(0, readInt(row?.monsterBoxUpCostCoins, 0)),
            upCostDiamond: Math.max(0, readInt(row?.monsterBoxUpCostDiamond, 0)),
            upPro: Math.max(0, readInt(row?.monsterBoxUpPro, 0)),
            maxFailTimes: Math.max(0, readInt(row?.maxUpFailTimes, 0)),
            rewards: readRewardPool(row?.monsterBoxVictoryRwrad),
        });
        byId.set(id, list);
    }
    const groups = new Map<number, ITerritoryMonsterBoxGroup>();
    for (const [id, list] of byId) {
        const seen = new Set<number>();
        const sortedList = list.slice().sort((a, b) => a.grade - b.grade);
        const grades: ITerritoryMonsterBoxGrade[] = [];
        for (let i = 0; i < sortedList.length; i++) {
            const item = sortedList[i];
            if (!seen.has(item.grade)) {
                seen.add(item.grade);
                grades.push(item);
            }
        }
        groups.set(id, { name: nameById.get(id) ?? '', grades });
    }
    return groups;
}

export function lowestGradeOf(group: ITerritoryMonsterBoxGroup | undefined): ITerritoryMonsterBoxGrade | null {
    if (!group || group.grades.length === 0) return null;
    return group.grades[0];
}

export function maxGradeOf(group: ITerritoryMonsterBoxGroup | undefined): number {
    if (!group || group.grades.length === 0) return 0;
    return group.grades[group.grades.length - 1].grade;
}

export function gradeOf(group: ITerritoryMonsterBoxGroup | undefined, targetGrade: number): ITerritoryMonsterBoxGrade | null {
    if (!group) return null;
    for (const item of group.grades) {
        if (item.grade === targetGrade) return item;
    }
    return null;
}

export function gradeByLevelIdOf(
    group: ITerritoryMonsterBoxGroup | undefined,
    levelId: number,
): ITerritoryMonsterBoxGrade | null {
    if (!group || !Number.isFinite(levelId) || levelId <= 0) return null;
    for (const item of group.grades) {
        if (item.levelId === levelId) return item;
    }
    return null;
}
