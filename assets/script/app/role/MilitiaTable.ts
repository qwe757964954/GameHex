import { type IMilitiaLevelRow, type IMilitiaModifierEntry, type IMilitiaModifierRow, type IMilitiaTalentCell, type IMilitiaTalentDetail, type IMilitiaTalentSnapshot, MilitiaTalentState, MILITIA_ARMY_ID, MILITIA_DEFAULT_LEVEL } from './MilitiaTypes';

function numOf(value: unknown, fallback = 0): number {
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value === 'string') {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }
    if (value && typeof (value as { toNumber?: unknown }).toNumber === 'function') {
        const n = Number((value as { toNumber(): unknown }).toNumber());
        return Number.isFinite(n) ? n : fallback;
    }
    return fallback;
}

function strOf(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function numsOf(value: unknown): readonly number[] {
    let raw: unknown = value;
    if (typeof raw === 'string') {
        try {
            raw = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(raw)) return [];
    const out: number[] = [];
    for (const item of raw) {
        const n = numOf(item, Number.NaN);
        if (Number.isFinite(n)) out.push(n);
    }
    return out;
}

export function parseMilitiaLevelRows(raw: readonly unknown[]): IMilitiaLevelRow[] {
    const out: IMilitiaLevelRow[] = [];
    for (const row of raw ?? []) {
        const r = row as Record<string, unknown> | null;
        if (!r) continue;
        if (numOf(r.id, 0) !== MILITIA_ARMY_ID) continue;
        out.push({
            id: MILITIA_ARMY_ID,
            level: numOf(r.level, 0),
            costGoldCnt: numOf(r.costGoldCnt, 0),
            costItemID: numOf(r.costItemID, 0),
            costItemNum: numOf(r.costItemNum, 0),
            modifyDesc: strOf(r.modifyDesc),
            attrList: numsOf(r.attrList),
            icon: strOf(r.icon),
            modify: numsOf(r.modify),
        });
    }
    out.sort((a, b) => a.level - b.level);
    return out;
}

export function parseMilitiaModifiers(raw: readonly unknown[]): Map<number, IMilitiaModifierRow> {
    const out = new Map<number, IMilitiaModifierRow>();
    for (const row of raw ?? []) {
        const r = row as Record<string, unknown> | null;
        if (!r) continue;
        const id = numOf(r.id, 0);
        if (id <= 0) continue;
        out.set(id, {
            id,
            name: strOf(r.name),
            desc: strOf(r.desc),
            modify: parseModifierEntries(r.modify),
            armyTalent: parseStringMap(r.armyTalent),
        });
    }
    return out;
}

function parseModifierEntries(raw: unknown): IMilitiaModifierEntry[] {
    let value: unknown = raw;
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(value)) return [];
    const out: IMilitiaModifierEntry[] = [];
    for (const item of value) {
        const e = item as { type?: unknown; data?: unknown } | null;
        if (!e) continue;
        out.push({
            type: strOf(e.type),
            data: (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, number>,
        });
    }
    return out;
}

function parseStringMap(raw: unknown): Record<string, string> {
    let value: unknown = raw;
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return {};
        }
    }
    if (!value || typeof value !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
    }
    return out;
}

export function talentStateOf(level: number, currentLevel: number): MilitiaTalentState {
    if (currentLevel === level) return MilitiaTalentState.Current;
    return currentLevel >= level ? MilitiaTalentState.Unlocked : MilitiaTalentState.Locked;
}

function effectOf(
    row: IMilitiaLevelRow,
    modifiers: ReadonlyMap<number, IMilitiaModifierRow>,
): { name: string; desc: string; hasEffect: boolean } {
    const ids = row.modify.length ? row.modify : row.attrList;
    const first = ids.length ? modifiers.get(ids[0]) : undefined;
    if (!first) {
        return { name: '', desc: row.modifyDesc, hasEffect: false };
    }
    return { name: first.name, desc: row.modifyDesc || first.desc, hasEffect: true };
}

export function talentIconKeyOf(row: IMilitiaLevelRow, currentLevel: number): string {
    if (!row.icon) return '';
    return `${row.icon}${currentLevel >= row.level ? '_1' : '_0'}`;
}

export function talentCellsOf(
    rows: readonly IMilitiaLevelRow[],
    currentLevel: number,
    modifiers: ReadonlyMap<number, IMilitiaModifierRow>,
): IMilitiaTalentCell[] {
    const out: IMilitiaTalentCell[] = [];
    for (const row of rows) {
        const effect = effectOf(row, modifiers);
        out.push({
            level: row.level,
            state: talentStateOf(row.level, currentLevel),
            iconKey: talentIconKeyOf(row, currentLevel),
            effectName: effect.name,
            effectDesc: effect.desc,
            hasEffect: effect.hasEffect,
            isNext: row.level === currentLevel + 1,
        });
    }
    return out.reverse();
}

export function focusIndexOf(cells: readonly IMilitiaTalentCell[], currentLevel: number): number {
    const next = cells.findIndex((c) => c.level === currentLevel + 1);
    if (next >= 0) return next;
    return cells.findIndex((c) => c.level === currentLevel);
}

export function rowOfLevel(
    rows: readonly IMilitiaLevelRow[],
    level: number,
): IMilitiaLevelRow | null {
    return rows.find((r) => r.level === level) ?? null;
}

export function canAffordOf(
    row: IMilitiaLevelRow | null,
    goldOwned: number,
    itemOwned: number,
): boolean {
    if (!row) return false;
    return goldOwned >= row.costGoldCnt && itemOwned >= row.costItemNum;
}

export function talentDetailOf(
    rows: readonly IMilitiaLevelRow[],
    currentLevel: number,
    level: number,
    goldOwned: number,
    itemOwned: number,
    modifiers: ReadonlyMap<number, IMilitiaModifierRow>,
): IMilitiaTalentDetail | null {
    const cfg = rowOfLevel(rows, level);
    if (!cfg) return null;
    const cfgPre = rowOfLevel(rows, level - 1) ?? cfg;
    const effect = effectOf(cfg, modifiers);
    const unlocked = currentLevel >= level;

    return {
        level,
        iconKey: cfg.icon ? `${cfg.icon}${unlocked ? '_1' : '_0'}` : '',
        effectName: effect.name,
        effectDesc: effect.desc,
        goldNeed: cfgPre.costGoldCnt,
        goldOwned,
        itemId: cfgPre.costItemID,
        itemNeed: cfgPre.costItemNum,
        itemOwned,
        goldEnough: goldOwned >= cfgPre.costGoldCnt,
        itemEnough: itemOwned >= cfgPre.costItemNum,
        activatable: level === currentLevel + 1,
        canAfford: goldOwned >= cfgPre.costGoldCnt && itemOwned >= cfgPre.costItemNum,
    };
}

export function talentAttrsOf(
    rows: readonly IMilitiaLevelRow[],
    currentLevel: number,
    modifiers: ReadonlyMap<number, IMilitiaModifierRow>,
): string[] {
    const acc = new Map<string, number>();
    for (const row of rows) {
        if (row.level > currentLevel) continue;
        const id = row.attrList[0];
        if (id === undefined) continue;
        const ref = modifiers.get(id);
        const entry: IMilitiaModifierEntry | undefined = ref?.modify[0];
        if (!entry || entry.type !== '修改属性') continue;
        for (const [key, value] of Object.entries(entry.data)) {
            const shown = ref?.armyTalent?.[key] || key;
            acc.set(shown, (acc.get(shown) ?? 0) + numOf(value, 0));
        }
    }
    const out: string[] = [];
    for (const [key, value] of acc) out.push(`${key}+${value.toFixed(1)}%`);
    return out;
}

export function talentDescsOf(rows: readonly IMilitiaLevelRow[], currentLevel: number): string[] {
    const out: string[] = [];
    for (const row of rows) {
        if (row.level > currentLevel) continue;
        if (!row.modify.length) continue;
        out.push(row.modifyDesc);
    }
    return out;
}

export function buildMilitiaSnapshot(
    rows: readonly IMilitiaLevelRow[],
    level: number,
    modifiers: ReadonlyMap<number, IMilitiaModifierRow>,
    goldOwned: number,
    itemOwned: number,
): IMilitiaTalentSnapshot {
    const currentLevel = level > 0 ? level : MILITIA_DEFAULT_LEVEL;
    return {
        level: currentLevel,
        cells: talentCellsOf(rows, currentLevel, modifiers),
        focusIndex: focusIndexOf(talentCellsOf(rows, currentLevel, modifiers), currentLevel),
        redDot: canAffordOf(rowOfLevel(rows, currentLevel), goldOwned, itemOwned) ? 1 : 0,
    };
}
