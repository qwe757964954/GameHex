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

/**
 * 只负责喊「救救我！」的规则行：只有 `bubbleText`，不携带开箱 / 救援对话 / 奖励 / 主角卡。
 *
 * 2026-12-21：第一章救援宝箱挪到 247（`dialogId / afterDialogId / heroCardId / addReward /
 * unlockFeature` 全在 247），267 只摆女主、头顶出气泡 ⇒ `monsterBoxRescue` 第 2 行是气泡专用行。
 * 这类行不是「可点的救援宝箱」：6-1 引导候选（`territoryRescueChestCells`）要跳过它，
 * 否则宝箱开完后手指还指着不会动的 267。老夹具里的 `{}`（字段缺省）按宝箱行处理，保持兼容。
 */
export function isTerritoryRescueBubbleOnlyRule(
    rule: Partial<Pick<ITerritoryChestRescueRule,
        'bubbleText' | 'dialogId' | 'afterDialogId' | 'heroCardId' | 'addRewards' | 'unlockFeature'>> | null | undefined,
): boolean {
    if (!rule) return false;
    if (typeof rule.bubbleText !== 'string' || rule.bubbleText.trim() === '') return false;
    if (typeof rule.dialogId === 'string' && rule.dialogId.trim() !== '') return false;
    if (typeof rule.afterDialogId === 'string' && rule.afterDialogId.trim() !== '') return false;
    if (typeof rule.unlockFeature === 'string' && rule.unlockFeature.trim() !== '') return false;
    if (Number(rule.heroCardId) > 0) return false;
    if (Array.isArray(rule.addRewards) && rule.addRewards.length > 0) return false;
    return true;
}

export function rescueRuleOfCell(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    cellId: number,
): ITerritoryChestRescueRule | null {
    if (!rules || !Number.isFinite(cellId)) return null;
    return rules.get(cellId) ?? null;
}

export const EMPTY_CHEST_RESCUE_RULES: ReadonlyMap<number, ITerritoryChestRescueRule> = new Map();
