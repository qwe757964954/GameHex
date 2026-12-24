import { RequestFinishBattle, RequestStartBattle } from '../generated/requestMsg/RequestBattleMsg';
import { GameNet } from '../net/GameNet';
import { NetFailureReason, toCount, type CancellableRequest, NetRequestStatus } from '../net/RequestGuard';
import type { ZCBattleStart } from './BattleStartModel';
import {
    BATTLE_START_SETTLED, ZC_BATTLE_TYPE_ITEM_BATTLE, ZC_BATTLE_TYPE_PVP, ZC_BATTLE_TYPE_RANK_MATCH, ZC_BATTLE_TYPE_SLG_CAMP,
    ZC_BATTLE_TYPE_SLG_MONSTER, ZC_BATTLE_TYPE_SLG_PLAYER, normalizeBattleStart,
} from './BattleStartModel';

export const BATTLE_START_TIMEOUT_MS = 10000;
const BATTLE_START_PROTOCOL_VERSION = '1.0.1';
const RANK_MATCH_START_SETTLED = 'rank-match:battle-start-settled';
const ITEM_BATTLE_START_SETTLED = 'item-battle:battle-start-settled';

let lastResult: ZCBattleStart | null = null;

export interface IBattleStartRequest extends CancellableRequest<ZCBattleStart | null> {
    readonly failure: NetFailureReason | null;
}

let pending: {
    readonly key: string;
    readonly caller?: object;
    readonly result: IBattleStartRequest;
} | null = null;

export function requestBattleStart(
    battleType: number = ZC_BATTLE_TYPE_PVP,
    battleParams: readonly string[] = [],
    caller?: object,
): IBattleStartRequest {
    const key = JSON.stringify([battleType, battleParams]);
    if (pending?.key === key && pending.caller === caller) return pending.result;

    if (pending !== null) {
        console.warn('[BattleStartService] 有开战请求尚未结束');
        const rejected = Promise.resolve<ZCBattleStart | null>(null) as IBattleStartRequest;
        rejected.cancel = () => {};
        Object.defineProperty(rejected, 'failure', { get: (): NetFailureReason | null => null, configurable: true });
        return rejected;
    }

    const isSlg = battleType === ZC_BATTLE_TYPE_SLG_CAMP || battleType === ZC_BATTLE_TYPE_SLG_MONSTER
        || battleType === ZC_BATTLE_TYPE_SLG_PLAYER;
    const isRankMatch = battleType === ZC_BATTLE_TYPE_RANK_MATCH;
    const isItemBattle = battleType === ZC_BATTLE_TYPE_ITEM_BATTLE;
    const isScoped = isSlg || isRankMatch || isItemBattle;
    let failure: NetFailureReason | null = null;
    const settled = GameNet.requestResult<CmdStartBattleRspMsg, ZCBattleStart>(receive => {
        const request = new RequestStartBattle(
            { startBattleInfo: { battleType, battleParams: Array.from(battleParams) }, version: BATTLE_START_PROTOCOL_VERSION },
            caller,
            receive,
        );
        if (isScoped) request.allowRetry = false;
        return request;
    }, {
        event: isRankMatch ? RANK_MATCH_START_SETTLED : isItemBattle ? ITEM_BATTLE_START_SETTLED : BATTLE_START_SETTLED,
        caller,
        timeoutMs: BATTLE_START_TIMEOUT_MS,
        tag: 'BattleStartService',
        onFailure(reason) { failure = reason; },
        decode(response) {
            if (isScoped) {
                const info = response.startBattleInfo;
                if (!info || info.battleType !== battleType || JSON.stringify(info.battleParams) !== JSON.stringify(battleParams)) return null;
            }
            const battle = normalizeBattleStart(response);
            if (battle && !isScoped) lastResult = battle;
            return battle;
        },
    });
    const result = settled as IBattleStartRequest;
    Object.defineProperty(result, 'failure', { get: (): NetFailureReason | null => failure, configurable: true });
    const release = (): void => {
        if (pending?.result === result) pending = null;
    };
    const cancel = result.cancel;
    result.cancel = () => {
        release();
        cancel();
    };
    pending = { key, caller, result };
    void result.then(release, release);
    return result;
}

export function getLastBattleStart(): ZCBattleStart | null {
    return lastResult;
}

export function clearLastBattleStart(): void {
    lastResult = null;
}

export const BATTLE_RESULT_WIN = 1;
export const BATTLE_RESULT_LOSE = 2;

const BATTLE_FINISH_TIMEOUT_MS = 3000;

export interface ZCBattleFinish {
    readonly code: number;
}

export function finishBattle(
    clientTickCount: number,
    result: number,
    commands: ReadonlyArray<CmdBattleFrameInfo> = [],
    statisticsInfos: ReadonlyArray<CmdBattleStatisticsInfo> = [],
    caller?: object,
): Promise<ZCBattleFinish | null> {
    return sendFinishBattle(clientTickCount, result, commands, statisticsInfos, caller);
}

async function sendFinishBattle(
    clientTickCount: number,
    result: number,
    commands: ReadonlyArray<CmdBattleFrameInfo>,
    statisticsInfos: ReadonlyArray<CmdBattleStatisticsInfo>,
    caller?: object,
): Promise<ZCBattleFinish | null> {
    let response: CmdFinishBattleRspMsg | null = null;
    try {
        const status = await GameNet.sendRequest(() => new RequestFinishBattle(
            {
                clientTickCount: Math.max(0, Math.floor(clientTickCount)),
                result,
                commands: commands.map((c) => ({ ...c })),
                statisticsInfos: statisticsInfos.map((s) => ({ ...s })),
            },
            caller,
            (rsp) => { response = rsp; },
        ), { timeoutMs: BATTLE_FINISH_TIMEOUT_MS, tag: 'BattleStartService' });
        if (status !== NetRequestStatus.Ok || !response) {
            if (status !== NetRequestStatus.Offline) {
                console.warn('[BattleStartService] 完成战斗上报未确认，按失败处理');
            }
            return null;
        }
    } catch (error) {
        console.warn('[BattleStartService] 完成战斗上报失败', error);
        return null;
    }
    return {
        code: toCount(response.code),
    };
}
