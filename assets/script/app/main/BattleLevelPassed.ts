import { CacheMgr } from '../net/CacheMgr';
import { toCount } from '../net/RequestGuard';

/**
 * 关卡是否通关：CmdBattleLevel.star >= 1，主界面入口与宝箱闸门共用的唯一口径。
 * 读缓存失败按未通关，宁可不显示入口。
 */
export function isLevelPassed(level: number): boolean {
    try {
        const row = CacheMgr.instance.getCmdBattleLevel(level);
        return row != null && toCount(row.star) >= 1;
    } catch (error) {
        console.warn('[BattleLevelPassed] 读 CmdBattleLevel 失败', error);
        return false;
    }
}

/** 排障用：输出该关在 CmdBattleLevel 的原始行，区分「没这一关」与「有但 0 星」。 */
export function battleLevelPassDetail(level: number): string {
    try {
        const row = CacheMgr.instance.getCmdBattleLevel(level);
        if (row == null) return `CmdBattleLevel 里没有 level=${level} 这一行`;
        return `CmdBattleLevel(${level}).star=${toCount(row.star)}`;
    } catch (error) {
        return `读 CmdBattleLevel(${level}) 抛错：${String(error)}`;
    }
}
