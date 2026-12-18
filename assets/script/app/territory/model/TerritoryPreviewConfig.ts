
export const TERRITORY_PREVIEW_TABLE = 'territoryPreview';

export const TERRITORY_PREVIEW_TYPE = {
    Level: 1,
    Cell: 2,
} as const;

export interface ITerritoryPreviewRule {
    readonly id: number;
    readonly type: number;
    readonly target: number;
    readonly requireId: number;
    readonly cardId: number;
}

function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

export function readTerritoryPreviewRules(input: unknown): ITerritoryPreviewRule[] {
    if (!Array.isArray(input)) return [];
    const byId = new Map<number, ITerritoryPreviewRule>();
    for (let i = 0; i < input.length; i++) {
        const row = input[i];
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        const id = readInt(record.previewId);
        const target = readInt(record.previewTarget);
        const type = readInt(record.previewType);
        if (id <= 0 || target <= 0) continue;
        if (type !== TERRITORY_PREVIEW_TYPE.Level && type !== TERRITORY_PREVIEW_TYPE.Cell) continue;
        if (byId.has(id)) continue;
        byId.set(id, {
            id,
            type,
            target,
            requireId: Math.max(0, readInt(record.requirePreviewId)),
            cardId: type === TERRITORY_PREVIEW_TYPE.Cell ? Math.max(0, readInt(record.previewCardId)) : 0,
        });
    }
    if (byId.size === 0) return [];
    const rules: ITerritoryPreviewRule[] = [];
    for (const rule of byId.values()) {
        const requireId = rule.requireId === rule.id || !byId.has(rule.requireId) ? 0 : rule.requireId;
        rules.push({ ...rule, requireId });
    }
    rules.sort((a, b) => a.id - b.id);
    return rules;
}
