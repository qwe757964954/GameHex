import { RequestGameViewClick } from '../generated/requestMsg/RequestSystemMsg';
import { GameNet } from '../net/GameNet';
import { toCount, withTimeout, NetRequestStatus } from '../net/RequestGuard';
import { READ_TIMEOUT_MS_SLOW } from '../net/Timeouts';

export enum GAME_VIEW_MARK {
    Other = 1,
    World = 2,
}

export type GameViewMark = GAME_VIEW_MARK;

export const GAME_VIEW_CLICK_TIMEOUT_MS = READ_TIMEOUT_MS_SLOW;

const reportedMarks = new Set<GameViewMark>();

export function resetGameViewClickSession(): void {
    reportedMarks.clear();
}

export function reportGameViewClick(mark: GameViewMark, caller?: object): Promise<boolean> {
    if (reportedMarks.has(mark)) return Promise.resolve(true);
    reportedMarks.add(mark);
    return withTimeout(sendGameViewClick(mark, caller), GAME_VIEW_CLICK_TIMEOUT_MS, () => {
        console.warn(`[GameViewClick] 界面点击上报 ${GAME_VIEW_CLICK_TIMEOUT_MS}ms 无响应（mark=${mark}）`);
        return false;
    }).then((ok) => {
        if (!ok) reportedMarks.delete(mark);
        return ok;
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
        request.allowRetry = false;
        const status = await GameNet.sendRequest(() => request, { timeoutMs: GAME_VIEW_CLICK_TIMEOUT_MS, tag: 'GameViewClick' });
        if (status !== NetRequestStatus.Ok) return false;
    } catch (error) {
        console.warn('[GameViewClick] 界面点击上报失败', error);
        return false;
    }
    return succ === 1;
}
