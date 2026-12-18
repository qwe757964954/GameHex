import { devLog } from '../../framework/log/DevLog';
import { RefUtil } from '../../framework/ref/RefUtil';
import { LocalCache } from '../../framework/localstorage/LocalCache';
import { isLevelPassed } from '../main/BattleLevelPassed';
import { readSelfIdentity } from '../matching/MatchSelfProfile';
import { PopupManager } from '../../framework/ui/PopupManager';
import { PopupLayer } from '../../framework/ui/PopupDef';
import { FirstRechargePage } from './FirstRechargePage';
import { deriveMaxChallengeLevel, EMPTY_BATTLE_RESULT, isNewDay, parseGuankaLevelRow, resolveFirstRechargeTrigger, shouldMarkNewDay, startOfDayMs, FirstRechargeTriggerReason, type IFirstRechargeBattleResult } from './FirstRechargeTrigger';

const GUANKA_REWARD_TABLE = 'guankaReward';

const LOCAL_SAVE_KEY_PREFIX = 'LocalRoleData';

const UNKNOWN_ROLE_ID = 'unknown';

interface IFirstRechargeLocalSave {
    lastLoginDayTime?: number;
}

let lastBattleResult: IFirstRechargeBattleResult = EMPTY_BATTLE_RESULT;

export function notifyLevelBattleResult(level: number, result: number, star: number): void {
    lastBattleResult = {
        level: Number.isFinite(level) ? level : 0,
        result: Number.isFinite(result) ? result : 0,
        star: Number.isFinite(star) ? star : 0,
    };
}

function clearLevelBattleResult(): void {
    lastBattleResult = EMPTY_BATTLE_RESULT;
}

export async function getMaxChallengeLevel(): Promise<number> {
    let rows: unknown[];
    try {
        rows = (await RefUtil.instance.getRefAllAsync(GUANKA_REWARD_TABLE)) ?? [];
    } catch (error) {
        console.warn('[FirstRecharge] 读 guankaReward 表失败', error);
        return 1;
    }

    const allRows: { level: number; instanceType: number }[] = [];
    for (const raw of rows) {
        const row = parseGuankaLevelRow(raw);
        if (row) allRows.push(row);
    }
    if (allRows.length === 0) return 1;

    return deriveMaxChallengeLevel(allRows, isLevelPassed);
}

function currentRoleId(): string {
    try {
        return readSelfIdentity()?.roleId || UNKNOWN_ROLE_ID;
    } catch (error) {
        console.warn('[FirstRecharge] 读本机 roleId 失败', error);
        return UNKNOWN_ROLE_ID;
    }
}

function localSaveKey(roleId: string): string {
    return [LOCAL_SAVE_KEY_PREFIX, roleId].join('-');
}

function readSavedDayStart(roleId: string): number {
    const cache = new LocalCache<IFirstRechargeLocalSave>(localSaveKey(roleId));
    try {
        cache.Load();
        const data = cache.Get();
        const saved = data == null ? 0 : Number(data.lastLoginDayTime);
        return Number.isFinite(saved) ? saved : 0;
    } catch (error) {
        console.warn('[FirstRecharge] 读本地跨天戳失败', error);
        return 0;
    }
}

function saveToday(roleId: string, nowMs: number): void {
    const cache = new LocalCache<IFirstRechargeLocalSave>(localSaveKey(roleId));
    try {
        cache.Load();
        const data = cache.Get();
        if (data == null) {
            cache.Set({ lastLoginDayTime: startOfDayMs(nowMs) });
        } else {
            data.lastLoginDayTime = startOfDayMs(nowMs);
        }
        cache.Save();
    } catch (error) {
        console.warn('[FirstRecharge] 写本地跨天戳失败', error);
    }
}

export interface IFirstRechargeCheckOutcome {
    readonly reason: FirstRechargeTriggerReason;
    readonly maxChallengeLevel: number;
    readonly opened: boolean;
}

export async function checkFirstRechargeOnEnterMain(caller?: object): Promise<IFirstRechargeCheckOutcome> {
    try {
        const roleId = currentRoleId();
        const nowMs = Date.now();
        const savedDayStart = readSavedDayStart(roleId);
        const maxChallengeLevel = await getMaxChallengeLevel();

        const reason = resolveFirstRechargeTrigger({
            lastBattleResult,
            isNewDay: isNewDay(savedDayStart, nowMs),
            maxChallengeLevel,
        });

        let opened = false;
        if (reason !== FirstRechargeTriggerReason.None) {
            if (shouldMarkNewDay(reason)) saveToday(roleId, nowMs);
            opened = await openFirstRecharge(caller);
            devLog(
                `[FirstRecharge] 自动弹出：原因=${reason}，关卡进度=${maxChallengeLevel}，结果=${opened ? '已打开' : '未打开'}`,
            );
        }
        return { reason, maxChallengeLevel, opened };
    } catch (error) {
        console.warn('[FirstRecharge] 自动弹出检查失败', error);
        return { reason: FirstRechargeTriggerReason.None, maxChallengeLevel: 1, opened: false };
    } finally {
        clearLevelBattleResult();
    }
}

async function openFirstRecharge(caller?: object): Promise<boolean> {
    try {
        const popup = await PopupManager.inst.openAsync(FirstRechargePage, { layer: PopupLayer.Normal, userData: caller });
        return popup != null;
    } catch (error) {
        console.warn('[FirstRecharge] 打开首充弹窗失败', error);
        return false;
    }
}
