/**
 * 引导完成判定的上报通道。
 * 业务侧不持有 GuideController，统一通过 EventMgr 广播，由 Controller 判断是否当前步。
 * 用法：reportGuideComplete('tileFlipped') 或 reportGuideComplete('cardLevelUp', 68001)。
 */

import { EventMgr } from '../../../framework/event/EventMgr';
import type { GuideMaskType, GuideRequireAction } from '../model/GuideStepConfig';

/**
 * 上报结果：`ok` 业务确认；`retry` 网络/服务端暂时失败，保留待发；
 * `invalid` 参数永远不可能成功（如 stepId 不是 `数字-数字`），丢弃避免队头阻塞。
 */
export enum GuideUpdateResult {
    Ok = 'ok',
    Retry = 'retry',
    Invalid = 'invalid',
}

/** 某一步的台词断点（当前页 / 跨页恢复用）：播到第几句、对话条是否已收起。 */
export interface IGuideDialogProgress {
    readonly index: number;
    readonly dialogClosed: boolean;
}

/** 交给 View 的只读状态。View 按它建遮罩 / 定位焦点 / 播台词，不反向问 Controller。 */
export interface IGuideViewState {
    /** 当前步 id；空串 = 引导已结束。 */
    readonly stepId: string;
    readonly flowName: string;
    readonly maskType: GuideMaskType;
    /** 焦点锚点名；空串 = 本步无焦点。业务侧按名解析 Node，不要当路径 `cc.find`。 */
    readonly focusNode: string;
    readonly dialogId: string;
    readonly requireAction: GuideRequireAction;
    /**
     * 完成判定 guideStep.completeCond。View 决定能否点对话条推进时必须用它，
     * 不能用 requireAction；requireAction 只表示玩家要做一个动作，不代表点对话条算完成。
     */
    readonly completeCond: string;
    /** 当前步已经播到哪儿（存档里的断点）；没有记录时省略，View 从第一句开始。 */
    readonly dialogProgress?: IGuideDialogProgress;
    /** 本次是否首次进入（`firstLogin` 触发判据）。 */
    readonly isFirstRun: boolean;
    /** 是否已结束（走完或被跳过）。 */
    readonly finished: boolean;
    /** 是否是「跳过」结束的。 */
    readonly skipped: boolean;
}

export const GuideEvent = {
    /** 业务侧上报「某步的完成判定达成了」。payload = `IGuideCompletePayload`。 */
    Complete: 'guide:complete',
    /** 对话组播放完后点击；stepId 限定当前展示步骤。 */
    Advance: 'guide:advance',
    /**
     * 视图侧推进了台词（翻下一句 / 收起对话条 / 收层）。payload = `IGuideDialogProgressPayload`。
     * 控制器记进步骤机存档：切 Tab 会重建页面与视图，不落盘就会从第一句重念。
     */
    DialogProgress: 'guide:dialog-progress',
    /** 控制器输出状态与失败事件，由组合层订阅并驱动视图与 HUD。 */
    Output: 'guide:output',
    /**
     * 业务侧请求播一个**旁支步**（`guideStep.triggerType = event`）。
     * payload = `IGuideEventStepRequest`；按台词组反查步骤，业务侧不用知道步骤号。
     */
    PlayEventStep: 'guide:play-event-step',
} as const;
/** GuideOutput 的 kind 取值。 */
export enum GuideOutput {
    Render = 'render',
    Failed = 'failed',
}



export type GuideOutputEvent =
    | {
        readonly kind: GuideOutput.Render;
        readonly state: IGuideViewState;
        readonly completedStepId?: string;
        /**
         * 这一步是**旁支步播完**（`triggerType=event`）。
         *
         * 组合层据此只收层、不重画：旁支收尾后主链游标原地不动，照着 state 重画会把
         * 玩家正在看的主链那一步台词再弹一遍。
         */
        readonly detachedEnded?: boolean;
    }
    | { readonly kind: GuideOutput.Failed; readonly error: unknown };

export interface IGuideAdvancePayload {
    readonly stepId: string;
}

export interface IGuideDialogProgressPayload extends IGuideDialogProgress {
    readonly stepId: string;
}

/** 请求播旁支步：只给台词组，步骤号由组合层按 `guideStep.dialogId` 反查。 */
export interface IGuideEventStepRequest {
    /** `guideDialog.group`，如 `D19`（巡逻宝箱救援）。 */
    readonly dialogId: string;
}

export const GuideDebugEvent = {
    ForceSkip: 'guide:debug-force-skip',
} as const;

export interface IGuideCompletePayload {
    /** 与 `guideStep.completeCond` 冒号前半段对齐。 */
    readonly cond: string;
    /** 带参判据的参数；省略则只比 `cond`。 */
    readonly arg?: string | number;
}

/** 业务侧上报入口。不要手拼事件名字符串，统一走这里。 */
export function reportGuideComplete(cond: string, arg?: string | number): void {
    const payload: IGuideCompletePayload = arg === undefined ? { cond } : { cond, arg };
    EventMgr.instance.emit(GuideEvent.Complete, payload);
}

/**
 * 业务侧请求播一个旁支步（如巡逻宝箱救援的 `D19`）。
 *
 * 只传台词组：谁是旁支步、遮罩多强、焦点在哪、点几下推进，全在 `guideStep` 表里；
 * 业务侧负责的是「什么时候该播」（点了哪一格、演出结束了没）。
 * 播过一次就不再播，判据在 `GuideProgress.playedEvents`。
 */
export function requestGuideEventStep(dialogId: string): void {
    const group = (dialogId ?? '').trim();
    if (!group) return;
    EventMgr.instance.emit(GuideEvent.PlayEventStep, { dialogId: group } satisfies IGuideEventStepRequest);
}

/**
 * 「这一组旁支步播过没有」的同步查询口。
 *
 * 业务侧必须**在动镜头之前**就知道答案。已经播过还照着原样推镜，就只能等请求被
 * `enterEvent`（`playedEvents` 命中）挡回来再回位 —— 玩家看到的是「镜头被拽到 BOSS 格
 * 晃一下又弹回来」，而且每次登录都来一次（用户 12-09）。
 *
 * 由 `GuideComposition` 在引导启动成功后绑定；未绑定时一律 `false`，宁可照常尝试播，
 * 也不要凭空把第一次抑制掉。
 */
let eventStepPlayedQuery: ((dialogId: string) => boolean) | null = null;

/** 绑定查询实现；传 `null` 解绑（组合层 dispose 时用）。 */
export function bindGuideEventPlayedQuery(query: ((dialogId: string) => boolean) | null): void {
    eventStepPlayedQuery = query;
}

/** 这一组旁支步是否已经播过（未绑定 / 查不到都按「没播过」）。 */
export function isGuideEventStepPlayed(dialogId: string): boolean {
    const group = (dialogId ?? '').trim();
    if (!group || !eventStepPlayedQuery) return false;
    return eventStepPlayedQuery(group);
}

/**
 * 对局内那几步的完成判定，**按 `guideStep` 表序**排列。
 *
 * `4-2 battleEntered` → `4-3 battleZoomed` → `4-4 click` → `4-5 cardRevealFinished` → `4-6 backToMap`
 * 全都在对局内完成，而玩家可能压根走不到某一拍：战斗中「跳过战斗 / 提前返回」一两秒就进结算，
 * 抽到的那张卡还没消失、`cardRevealFinished` 永远不会上报 ⇒ 引导长期停在 `4-5`，
 * 回主界面后焦点 `Battle/DrawnCard` 解析不出来、整层让位 —— 玩家看到的就是
 * 「打完 1-1 出来没有升级卡牌的引导」（用户 2026-11-24）。
 *
 * ⚠️ `battleZoomed`（4-3 缩放教学）与 `click`（4-4 规则播报）也必须在这一串里：
 * 玩家完全可能在全屏教学还没点完时就退场，那两步的判据不会再有第二次上报机会。
 */
export const GUIDE_BATTLE_SETTLED_CONDS = ['battleEntered', 'battleZoomed', 'click', 'cardRevealFinished', 'backToMap'] as const;

/**
 * 离开对局时把战斗步**一次性了结**（按 {@link GUIDE_BATTLE_SETTLED_CONDS} 的表序）。
 *
 * `notify` 是严格相等匹配，所以这一串只会有「命中当前步」的那条生效、其余天然是 no-op：
 * · 停在 `5-2` ⇒ 三条依次推进到 `6-1`；
 * · 停在 `5-3`（卡在抽卡演出上）⇒ `cardRevealFinished` 补齐，再 `backToMap` 到 `6-1`；
 * · 停在 `5-4` ⇒ 只有最后一条命中；
 * · 已经 `6-1` 或更后 ⇒ 三条全落空，不把进度往回带。
 *
 * 语义上这些步「对局已经结束了还教玩家看战场」没有意义，属于**被对局终结而作废**，
 * 不是玩家走了捷径 —— 表里 `skipAble = 0` 拦的是「玩家自己点跳过」，拦不住这个。
 */
export function reportBattleGuideSettled(): void {
    for (const cond of GUIDE_BATTLE_SETTLED_CONDS) reportGuideComplete(cond);
}
