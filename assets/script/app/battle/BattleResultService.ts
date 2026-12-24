import { devLog } from '../../framework/log/DevLog';
import { ProtoMgr } from '../../framework/net/ProtoMgr';
import { GameNet } from '../net/GameNet';
import { toCount } from '../net/RequestGuard';
import { BATTLE_RESULT_WAIT_MS, battleResultOf, battleResultMessageName, type IZCChapterBattleResult } from './BattleResultTable';
import { ZC_BATTLE_TYPE_CHAPTER, ZC_BATTLE_TYPE_RANK_MATCH, ZC_BATTLE_TYPE_SLG_PLAYER } from './BattleStartModel';

export interface IZCChapterBattleOutcome extends IZCChapterBattleResult {
    readonly code: 1 | 2;
}

const BATTLE_RESULT_BRO = 'CmdBattleResultBroMsg';
const RECONNECT_RESULT_WAIT_MS = 20000;

class BattleResultServiceClass {
    private listening = false;

    private waiter: ((result: IZCChapterBattleOutcome | null) => void) | null = null;
    private waiterBattleType: number | null = null;
    private waiterOwner: object | null = null;

    private timer: ReturnType<typeof setTimeout> | null = null;
    private waitingForReconnect = false;

    ensureListening(): void {
        if (this.listening) return;
        this.listening = true;
        GameNet.instance.addEvent(BATTLE_RESULT_BRO, this, this.onBroadcast);
        GameNet.instance.addEvent('trtReconnect', this, this.onDisconnect);
    }

    waitForChapterResult(timeoutMs: number = BATTLE_RESULT_WAIT_MS): Promise<IZCChapterBattleOutcome | null> {
        return this.waitForBattleResult(ZC_BATTLE_TYPE_CHAPTER, timeoutMs);
    }

    waitForBattleResult(battleType: number, timeoutMs: number = BATTLE_RESULT_WAIT_MS, caller?: object): Promise<IZCChapterBattleOutcome | null> {
        this.ensureListening();
        this.finish(null);
        if (battleType !== ZC_BATTLE_TYPE_SLG_PLAYER && !battleResultMessageName(battleType)) return Promise.resolve(null);
        this.waiterBattleType = battleType;
        this.waiterOwner = caller ?? null;
        return new Promise<IZCChapterBattleOutcome | null>((resolve) => {
            this.waiter = resolve;
            if (!GameNet.instance.isConnected) this.onDisconnect();
            else this.startTimer(timeoutMs);
        });
    }

    private onDisconnect(): void {
        if (!this.waiter || this.waitingForReconnect) return;
        this.waitingForReconnect = true;
        this.startTimer(RECONNECT_RESULT_WAIT_MS);
    }

    private startTimer(timeoutMs: number): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = setTimeout(() => this.finish(null), Math.max(0, timeoutMs));
    }

    cancelWait(caller: object): void {
        if (this.waiterOwner === caller) this.finish(null);
    }

    reset(): void {
        this.finish(null);
        if (!this.listening) return;
        this.listening = false;
        GameNet.instance.removeEvent(BATTLE_RESULT_BRO, this, this.onBroadcast);
        GameNet.instance.removeEvent('trtReconnect', this, this.onDisconnect);
    }

    private onBroadcast(msg: unknown): void {
        const row = (msg ?? {}) as { battleType?: unknown; code?: unknown; dataBytes?: unknown };
        const battleType = toCount(row.battleType);
        if (!this.waiter || battleType !== this.waiterBattleType) return;
        const messageName = battleResultMessageName(battleType);
        const code = toCount(row.code);
        if (code !== 1 && code !== 2) return;

        const result = battleResultOf(battleType, messageName ? this.decodeResultData(messageName, row.dataBytes) : null);
        if (battleType === ZC_BATTLE_TYPE_RANK_MATCH && !result.rankMatch) return;
        devLog(`[BattleResult] ${battleType} 结算广播到达：奖励 ${result.goods.length} 条`);
        this.finish({ ...result, code });
    }

    private decodeResultData(messageName: string, data: unknown): unknown {
        const bytes = data as Uint8Array | null | undefined;
        if (!bytes || typeof bytes.length !== 'number' || bytes.length === 0) return null;
        try {
            return ProtoMgr.get().decodeDataByName(messageName, bytes);
        } catch (error) {
            console.warn(`[BattleResult] ${messageName} dataBytes 解码失败`, error);
            return null;
        }
    }

    private finish(result: IZCChapterBattleOutcome | null): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        const waiter = this.waiter;
        this.waiter = null;
        this.waiterBattleType = null;
        this.waiterOwner = null;
        this.waitingForReconnect = false;
        if (waiter) waiter(result);
    }
}

export const BattleResultService = new BattleResultServiceClass();
