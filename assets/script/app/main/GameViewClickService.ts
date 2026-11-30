/**
 * 「玩家点击界面」上报（CmdGameViewClickReq/Rsp）：mark 用服务端编号（世界 = 2，其余 = 1），
 * 与 MainTab 下标无关；单向埋点不阻塞界面、关重试，失败返回 false 且不 reject。
 */

import { RequestGameViewClick } from '../generated/requestMsg/RequestSystemMsg';
import { GameNet } from '../net/GameNet';
import { toCount, withTimeout } from '../net/RequestGuard';
import { READ_TIMEOUT_MS_SLOW } from '../net/Timeouts';

/** 界面编号 —— 协议 mark 的服务端口径，不要用 MainTab 下标；其他入口统一 = 1。 */
export const GAME_VIEW_MARK = {
    /** 其他底栏入口。 */
    Other: 1,
    /** 世界（大地图）。 */
    World: 2,
} as const;

export type GameViewMark = (typeof GAME_VIEW_MARK)[keyof typeof GAME_VIEW_MARK];

/** 上报硬超时（毫秒）。埋点卡住不该拖住调用方，也不该让请求在队列里飘着。 */
export const GAME_VIEW_CLICK_TIMEOUT_MS = READ_TIMEOUT_MS_SLOW;

/**
 * 上报一次界面点击。
 *
 * @param caller 归属对象；随它销毁，迟到回包与排队请求一起失效
 * @returns true = 服务端回 succ === 1；未连接 / 超时 / 失败一律 false
 */
export function reportGameViewClick(mark: GameViewMark, caller?: object): Promise<boolean> {
    return withTimeout(sendGameViewClick(mark, caller), GAME_VIEW_CLICK_TIMEOUT_MS, () => {
        console.warn(`[GameViewClick] 界面点击上报 ${GAME_VIEW_CLICK_TIMEOUT_MS}ms 无响应（mark=${mark}）`);
        return false;
    });
}

async function sendGameViewClick(mark: GameViewMark, caller?: object): Promise<boolean> {
    let succ = 0;
    try {
        const request = new RequestGameViewClick(
            { mark },
            caller,
            (rsp) => { succ = toCount(rsp.succ); },
        );
        // 埋点重发等于多记一次点击。
        request.allowRetry = false;
        // 埋点绝不能弹转圈。
        const status = await GameNet.sendRequest(() => request, { timeoutMs: GAME_VIEW_CLICK_TIMEOUT_MS, tag: 'GameViewClick' });
        if (status !== 'ok') return false;
    } catch (error) {
        console.warn('[GameViewClick] 界面点击上报失败', error);
        return false;
    }
    return succ === 1;
}
