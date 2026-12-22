/**
 * 「阵容战力变了就弹横幅」的监听器（2026-12-10 第 181 批）。
 *
 * 用户口径：养成 / 卡牌升级 / 上下阵容**影响到**阵容战力时，屏幕中间弹一条缎带提示。
 * 已确认（同日）「只监测战力真值」——所以本监听器不判业务，只做三件事：
 *
 * ```
 * 养成类操作成功（装备 / 宝石 / 天赋 / 卡牌升级 / 阵型保存）
 *   → 打一个「可能要播」的标（连点合并到同一轮）
 *   → 重算一次阵容战力（`CardRepository.refreshLineupPower`，读缓存数据、不发协议）
 *   → 与上一次落定值比较：变了就播横幅，并派发 `CardLineupEvent.LineupPowerChanged` 让顶栏 / 角色页同步
 * ```
 *
 * 🔴 两条边界：
 * 1. **首帧只建基线不播** —— 进游戏时缓存里可能还是本地快照值，真值一到位必然「变」，
 *    那不是玩家操作造成的，弹一条横幅会莫名其妙。
 * 2. **重算期间又来事件不许叠算**：置 `pending`，本轮结束再补一次（连点升级 3 次只播一条，
 *    数字从旧值直接滚到最终值）。
 *
 * 依赖用参数传入（不是直接 import 单例）：这样单测能塞假时钟 / 假仓库，不用起引擎。
 */

import { EventMgr } from '../../framework/event/EventMgr';
import { CardLineupEvent } from '../card/CardLineupEvents';
import { RoleEvent } from '../role/RoleEvents';

/** 需要监听的「可能会动战力」的业务事件。 */
export const LINEUP_POWER_EVENTS: readonly string[] = Object.freeze([
    // 上下阵容（保存 / 切阵型）
    CardLineupEvent.DeckSaved,
    // 卡牌升级（等级变了 ⇒ 单卡攻击变了）
    CardLineupEvent.HeroUpgraded,
    // 装备升级 / 强化 / 分解
    RoleEvent.EquipChanged,
    // 宝石镶嵌 / 替换 / 合成
    RoleEvent.GemChanged,
    // 天赋激活
    RoleEvent.TalentChanged,
] as const);

export interface ILineupPowerWatchDeps {
    /** 强制重算并返回最新阵容战力。 */
    readonly refresh: () => Promise<number>;
    /** 同步取「当前已知的战力」，用来建初始基线（`null` = 还没有可用值）。 */
    readonly baseline: () => number | null;
    /** 播一条变化：`from` 旧值、`to` 新值（都已取整、且不相等）。 */
    readonly show: (from: number, to: number) => void;
    /** 事件总线（默认 `EventMgr.instance`，测试可注入）。 */
    readonly events?: {
        on(event: string, handler: () => void, target?: unknown): void;
        off(event: string, handler: () => void, target?: unknown): void;
        emit?: (event: string, payload?: unknown) => void;
    };
}

export interface ILineupPowerWatch {
    /** 退订；进行中的那一轮结束后不再播。 */
    dispose(): void;
}

/**
 * 建监听器并立即开始监听。
 *
 * 返回的对象只负责退订，生命周期跟着装配方（`ProcedureBootstrap`）走。
 */
export function createLineupPowerWatch(deps: ILineupPowerWatchDeps): ILineupPowerWatch {
    const events = deps.events ?? EventMgr.instance;
    let settled: number | null = deps.baseline();
    let disposed = false;
    let busy = false;
    let pending = false;

    const run = async (): Promise<void> => {
        if (disposed) {
            pending = false;
            return;
        }
        busy = true;
        try {
            do {
                pending = false;
                const to = Math.round(await deps.refresh());
                if (disposed) return;
                if (!Number.isFinite(to) || to <= 0) continue;
                const from = settled;
                settled = to;
                // 顶栏 / 角色页等展示方靠这个事件在养成、换阵后取到新战力（首帧也算，用于占位换真值）。
                if (from !== to) events.emit?.(CardLineupEvent.LineupPowerChanged, { from, to });
                // 首帧只建基线；0 是合法战力（空阵容），但「0 → N」属于阵容就绪，不是玩家操作。
                if (from === null || from <= 0 || from === to) continue;
                deps.show(from, to);
            } while (pending && !disposed);
        } catch (error) {
            console.warn('[LineupPowerWatch] 战力重算失败，跳过本条横幅', error);
        } finally {
            busy = false;
        }
    };

    const onChange = (): void => {
        if (disposed) return;
        if (busy) {
            pending = true;
            return;
        }
        void run();
    };

    for (const name of LINEUP_POWER_EVENTS) events.on(name, onChange);

    return {
        dispose(): void {
            if (disposed) return;
            disposed = true;
            pending = false;
            for (const name of LINEUP_POWER_EVENTS) events.off(name, onChange);
        },
    };
}
