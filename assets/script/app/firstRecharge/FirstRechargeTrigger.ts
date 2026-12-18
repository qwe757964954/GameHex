import { startOfDayMs } from '../../core/time/TimeMs';

export { startOfDayMs };

export const FIRST_RECHARGE_CHALLENGE_LEVEL_THRESHOLD = 3;

export const GUANKA_INSTANCE_TYPE_NORMAL = 0;

export interface IFirstRechargeBattleResult {
    readonly level: number;
    readonly result: number;
    readonly star: number;
}

export const EMPTY_BATTLE_RESULT: IFirstRechargeBattleResult = Object.freeze({ level: 0, result: 0, star: 0 });

export enum FirstRechargeTriggerReason {
    Level = 'level',
    NewDay = 'newDay',
    None = 'none',
}

export interface IFirstRechargeTriggerInput {
    readonly lastBattleResult: IFirstRechargeBattleResult;
    readonly isNewDay: boolean;
    readonly maxChallengeLevel: number;
}

export function resolveFirstRechargeTrigger(input: IFirstRechargeTriggerInput): FirstRechargeTriggerReason {
    const level = input.lastBattleResult.level;
    const result = input.lastBattleResult.result;

    if (level === 1 && result === 0) return FirstRechargeTriggerReason.None;
    if (result === 1 && level === 3) return FirstRechargeTriggerReason.Level;
    if (input.isNewDay && input.maxChallengeLevel > FIRST_RECHARGE_CHALLENGE_LEVEL_THRESHOLD) return FirstRechargeTriggerReason.NewDay;
    return FirstRechargeTriggerReason.None;
}

export function shouldMarkNewDay(reason: FirstRechargeTriggerReason): boolean {
    return reason === FirstRechargeTriggerReason.NewDay;
}

export interface IGuankaLevelRow {
    readonly level: number;
    readonly instanceType: number;
}

export function parseGuankaLevelRow(value: unknown): IGuankaLevelRow | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const level = Number(row.level);
    if (!Number.isSafeInteger(level) || level <= 0) return null;
    const instanceType = Number(row.instanceType);
    return {
        level,
        instanceType: Number.isFinite(instanceType) ? instanceType : -1,
    };
}

export function deriveMaxChallengeLevel(
    rows: readonly IGuankaLevelRow[],
    isPassed: (level: number) => boolean,
): number {
    const normalLevels: number[] = [];
    for (const row of rows) {
        if (row.instanceType === GUANKA_INSTANCE_TYPE_NORMAL) normalLevels.push(row.level);
    }

    let maxLevel = 1;
    for (const level of normalLevels) {
        if (isPassed(level)) maxLevel += 1;
        else break;
    }

    return Math.min(maxLevel, normalLevels.length);
}

export function isNewDay(savedDayStartMs: number, nowMs: number): boolean {
    const today = startOfDayMs(nowMs);
    return today !== savedDayStartMs;
}
