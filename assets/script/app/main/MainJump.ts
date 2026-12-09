import { EventMgr } from '../../framework/event/EventMgr';
import { TaskType } from '../generated/refGen/RefEnum';
import { MainTab } from './MainTabModel';

/** 配表 goto / viewtype.resId 沿用源工程的编号。 */
export enum JumpType {
    None = 0,
    Hero = 1,
    Fight = 2,
    EquipBuild = 3,
    MilitiaAttr = 4,
    Army = 5,
    EquipUplv = 6,
    FastFight = 7,
    Shop = 8,
    Hang = 9,
    League = 10,
    LeagueShop = 11,
    LeagueDonate = 12,
    DayChallenge = 13,
    ShenYuan = 14,
    EquipDestroy = 15,
    EquipInstance = 16,
    CityBuild = 17,
    General = 18,
    Advisor = 19,
    GuardJianGe = 20,
    PleasGod = 21,
    Rank = 22,
    FirstCharge = 23,
    BattleToken = 24,
    Guards = 25,
    SpinActivity = 26,
}

export enum MainJumpKind {
    Tab = 'tab',
    Popup = 'popup',
}

type PopupTarget = 'activity' | 'battleToken' | 'equipDestroy' | 'firstRecharge' | 'gift' | 'hang'
    | 'leagueDonate' | 'leagueShop' | 'militiaTalent' | 'wall';

/**
 * 切到领地后要不要补一次镜头聚焦。
 *
 * - `focusLevel`：快速寻敌（`goto 7` / 发起战斗类任务）—— 落到关卡链上「推进到的那一关」并开详情；
 * - `focusUnlock`：翻开地块类任务 —— 落到七档选出的「待解锁的那一格」（⓪ 待激活关卡优先），
 *   只挪镜头 + 抖一下，不替玩家点开任何面板。
 */
export type MainJumpRoute =
    | {
        readonly kind: MainJumpKind.Tab;
        readonly tab: MainTab;
        readonly focusLevel?: boolean;
        readonly focusUnlock?: boolean;
    }
    | { readonly kind: MainJumpKind.Popup; readonly target: PopupTarget };

const ROUTES: Readonly<Partial<Record<JumpType, MainJumpRoute>>> = Object.freeze({
    [JumpType.Hero]: { kind: MainJumpKind.Tab, tab: MainTab.Role },
    [JumpType.Fight]: { kind: MainJumpKind.Tab, tab: MainTab.Territory },
    [JumpType.EquipBuild]: { kind: MainJumpKind.Tab, tab: MainTab.Role },
    [JumpType.MilitiaAttr]: { kind: MainJumpKind.Popup, target: 'militiaTalent' },
    [JumpType.Army]: { kind: MainJumpKind.Tab, tab: MainTab.Hero },
    [JumpType.EquipUplv]: { kind: MainJumpKind.Tab, tab: MainTab.Role },
    [JumpType.FastFight]: { kind: MainJumpKind.Tab, tab: MainTab.Territory, focusLevel: true },
    [JumpType.Shop]: { kind: MainJumpKind.Tab, tab: MainTab.Shop },
    [JumpType.Hang]: { kind: MainJumpKind.Popup, target: 'hang' },
    [JumpType.LeagueShop]: { kind: MainJumpKind.Popup, target: 'leagueShop' },
    [JumpType.LeagueDonate]: { kind: MainJumpKind.Popup, target: 'leagueDonate' },
    [JumpType.DayChallenge]: { kind: MainJumpKind.Popup, target: 'activity' },
    [JumpType.EquipDestroy]: { kind: MainJumpKind.Popup, target: 'equipDestroy' },
    [JumpType.CityBuild]: { kind: MainJumpKind.Popup, target: 'wall' },
    [JumpType.General]: { kind: MainJumpKind.Tab, tab: MainTab.Hero },
    [JumpType.FirstCharge]: { kind: MainJumpKind.Popup, target: 'firstRecharge' },
    [JumpType.BattleToken]: { kind: MainJumpKind.Popup, target: 'battleToken' },
});

export type MainJumpIntent =
    | { readonly goto: number }
    | { readonly mainTaskType: number; readonly goto: number }
    | { readonly limitTimeTaskType: number };

export const MAIN_JUMP_EVENT = 'main:jump';

export const MAIN_JUMP_TEXTS = {
    unavailable: '该功能暂未开放',
    failed: '前往失败，请重试',
} as const;

export function requestMainJump(source: object, intent: MainJumpIntent): void {
    EventMgr.instance.emit(MAIN_JUMP_EVENT, intent, source);
}

export function resolveMainJump(intent: MainJumpIntent): MainJumpRoute | null {
    if ('limitTimeTaskType' in intent) return resolveLimitTimeTaskJump(intent.limitTimeTaskType);
    if ('mainTaskType' in intent) {
        // taskMain.targetType 47=翻开地块，48=发起领地战斗。旧 goto 在这些任务中混用了其他系统的编号。
        // 翻开地块的 `goto` 在表里从 1/2/4/7 混着填，一律忽略：落到领地并聚焦「待解锁的那一格」。
        if (intent.mainTaskType === 47) return { kind: MainJumpKind.Tab, tab: MainTab.Territory, focusUnlock: true };
        if (intent.mainTaskType === 48) return ROUTES[JumpType.FastFight];
        if (intent.mainTaskType === TaskType.task9) return ROUTES[JumpType.Fight];
        if (intent.mainTaskType === TaskType.task6) return null;
    }
    return Number.isInteger(intent.goto) ? ROUTES[intent.goto] ?? null : null;
}

function resolveLimitTimeTaskJump(type: number): MainJumpRoute | null {
    // 源端 ModelTask.GetGotoSystemId 将任务类型映射为系统入口。
    switch (type) {
        case TaskType.task1:
        case TaskType.task14: return ROUTES[JumpType.Shop];
        case TaskType.task3:
        case TaskType.task11: return ROUTES[JumpType.Hero];
        case TaskType.task2:
        case TaskType.task4:
        case TaskType.task8:
        case TaskType.task9:
        case TaskType.task16: return ROUTES[JumpType.Fight];
        case TaskType.task15: return { kind: MainJumpKind.Popup, target: 'gift' };
        default: return null;
    }
}
