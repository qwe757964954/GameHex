import { TERRITORY_CONDITION_BUBBLE_SECONDS, TERRITORY_RESCUE_BUBBLE_SECONDS } from './TerritoryConditionBubble';


export const MONSTER_BOX_RESCUE_TABLE = 'monsterBoxRescue';

export const TERRITORY_CHEST_RESCUE_FOCUS = {
    rewards: 'ChestPanel/Rewards',
    guards: 'ChestPanel/Guards',
    upgrade: 'ChestPanel/Upgrade',
} as const;

export interface ITerritoryChestRescueRule {
    readonly id: number;
    readonly cellId: number;
    readonly monsterBoxId: number;
    readonly bubbleText: string;
    readonly bubbleSeconds: number;
    readonly conditionSeconds: number;
    readonly dialogId: string;
    readonly afterDialogId: string;
    readonly heroCardId: number;
    readonly addRewards: readonly { readonly resId: number; readonly amount: number; readonly pro: number }[];
    readonly unlockFeature: string;
}

export const TERRITORY_CHEST_UNLOCK_FEATURE_HERO = 'hero';

export const TERRITORY_CHEST_UNLOCK_FEATURE_ICONS: Readonly<Record<string, string>> = Object.freeze({
    [TERRITORY_CHEST_UNLOCK_FEATURE_HERO]: 'image/matching/tx_01',
});

export function chestRescueUnlockIcon(feature: string): string {
    const key = typeof feature === 'string' ? feature.trim() : '';
    if (!key) return '';
    return TERRITORY_CHEST_UNLOCK_FEATURE_ICONS[key] ?? '';
}

function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

function readText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function readSeconds(value: unknown, fallback: number): number {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : fallback;
}

function readRewardPool(raw: unknown): ITerritoryChestRescueRule['addRewards'] {
    if (!Array.isArray(raw)) return [];
    const out: { resId: number; amount: number; pro: number }[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const resId = readInt(record.resId, -1);
        if (resId <= 0) continue;
        out.push({
            resId,
            amount: Math.max(0, readInt(record.number, 0)),
            pro: Math.max(0, readInt(record.pro, 10000)),
        });
    }
    return out;
}

export function readTerritoryChestRescueRules(input: unknown): Map<number, ITerritoryChestRescueRule> {
    const rules = new Map<number, ITerritoryChestRescueRule>();
    if (!Array.isArray(input)) return rules;
    for (let index = 0; index < input.length; index += 1) {
        const row = input[index];
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        const cellId = readInt(record.cellId);
        if (cellId <= 0 || rules.has(cellId)) continue;
        const rule: ITerritoryChestRescueRule = {
            id: readInt(record.id, index + 1),
            cellId,
            monsterBoxId: Math.max(0, readInt(record.monsterBoxId)),
            bubbleText: readText(record.bubbleText),
            bubbleSeconds: readSeconds(record.bubbleSeconds, TERRITORY_RESCUE_BUBBLE_SECONDS),
            conditionSeconds: readSeconds(record.conditionSeconds, TERRITORY_CONDITION_BUBBLE_SECONDS),
            dialogId: readText(record.dialogId),
            afterDialogId: readText(record.afterDialogId),
            heroCardId: Math.max(0, readInt(record.heroCardId)),
            addRewards: readRewardPool(record.addReward),
            unlockFeature: readText(record.unlockFeature),
        };
        if (!rule.bubbleText && !rule.dialogId && !rule.afterDialogId
            && rule.heroCardId <= 0 && rule.addRewards.length === 0 && !rule.unlockFeature) {
            continue;
        }
        rules.set(cellId, rule);
    }
    return rules;
}

export function rescueRuleOfCell(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    cellId: number,
): ITerritoryChestRescueRule | null {
    if (!rules || !Number.isFinite(cellId)) return null;
    return rules.get(cellId) ?? null;
}

export const EMPTY_CHEST_RESCUE_RULES: ReadonlyMap<number, ITerritoryChestRescueRule> = new Map();
