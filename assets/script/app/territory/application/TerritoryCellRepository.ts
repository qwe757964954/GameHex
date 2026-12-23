import type { ZCBattleStart } from '../../battle/BattleStartModel';
import { requestBattleStart } from '../../battle/BattleStartService';
import { GameNet } from '../../net/GameNet';
import type { RequestMsg } from '../../../framework/net/RequestMsg';
import {
    decodeCellBitSet,
    emptyCellState,
    ITerritoryCellState,
} from '../model/TerritoryCellBitSet';
import { type ITerritoryGrantedReward, readTerritoryGrantedRewards } from '../model/TerritoryGrantedReward';
import {
    readTerritoryMonsterBox,
    readTerritoryMonsterBoxes,
    withTerritoryMonsterBox,
    type ITerritoryMonsterBox,
} from '../model/TerritoryMonsterBox';
import { normalizeTerritoryChapter } from '../model/TerritoryProgress';
import { TERRITORY_REQUEST_STATUS, type TerritoryRequestFailure, type TerritoryRequestTransportFailure } from '../model/TerritoryRequestStatus';
import type { TerritorySendStatus } from './TerritoryModel';
import {
    RequestTerritoryCellInfo,
    RequestTerritoryIdleReward,
    RequestTerritoryPassCell,
    RequestTerritorySweep,
    RequestTerritoryUnlockCell,
    RequestTerritoryUpMonsterBoxLv,
} from './RequestTerritoryCellInfoMsg';

import { NetRequestStatus } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';

const TERRITORY_SEND_WARN_MS = 8;

export type TerritoryCellFetchResult =
    | { readonly ok: true; readonly state: ITerritoryCellState }
    | { readonly ok: false; readonly reason: TerritoryRequestTransportFailure; readonly state: ITerritoryCellState };

export type TerritoryWriteResult =
    | { readonly ok: true; readonly unlockedCellIds?: readonly number[]; readonly rewards?: readonly ITerritoryGrantedReward[] }
    | { readonly ok: false; readonly reason: TerritoryRequestFailure };

export type TerritoryStartBattleResult =
    | { readonly ok: true; readonly battle: ZCBattleStart }
    | { readonly ok: false; readonly reason: TerritoryRequestFailure };

export type TerritoryMonsterBoxUpgradeResult =
    | { readonly ok: true; readonly monsterBox: ITerritoryMonsterBox | null }
    | { readonly ok: false; readonly reason: TerritoryRequestFailure };

export type TerritoryIdleRewardResult =
    | {
        readonly ok: true;
        readonly rewards: readonly ITerritoryGrantedReward[];
        readonly idleTimeSeconds: number;
    }
    | { readonly ok: false; readonly reason: TerritoryRequestFailure };



function readCellIdArray(rsp: unknown): number[] {
    const raw = (rsp as { cellId?: unknown } | null)?.cellId;
    if (!Array.isArray(raw)) return [];
    const out: number[] = [];
    for (const item of raw) {
        const cell = Number(item);
        if (Number.isInteger(cell) && cell >= 0) out.push(cell);
    }
    return out;
}

function readSeconds(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export class TerritoryCellRepository {
    private battleRequest: ReturnType<typeof requestBattleStart> | null = null;
    constructor(private readonly caller: object | null = null) {}

    private state: ITerritoryCellState | null = null;
    private readonly fetchInFlight = new Map<number, Promise<TerritoryCellFetchResult>>();

    onWriteError: ((requestName: string, reason: string) => void) | null = null;

    private readonly fetchedResponses = new WeakSet<object>();

    readCellInfo(msg: unknown, maxCell?: number): ITerritoryCellState | null {
        if (msg && typeof msg === 'object' && this.fetchedResponses.has(msg)) {
            this.fetchedResponses.delete(msg);
            return null;
        }
        const record = msg as { levelChapter?: unknown } | null;
        const chapter = normalizeTerritoryChapter(Number(record?.levelChapter));
        const state = this.readState(msg, chapter, maxCell, true);
        if (state) this.state = state;
        return state;
    }

    readPassCellsBro(msg: unknown): { readonly levelChapter: number; readonly cellIds: readonly number[] } | null {
        const record = msg as { levelChapter?: unknown; cellId?: unknown } | null;
        if (!record || typeof record !== 'object') return null;
        const raw = record.cellId;
        const cellIds: number[] = [];
        if (Array.isArray(raw)) {
            for (let i = 0; i < raw.length; i++) {
                const cell = Number(raw[i]);
                if (Number.isInteger(cell) && cell >= 0) cellIds.push(cell);
            }
        } else if (raw !== undefined && raw !== null) {
            const cell = Number(raw);
            if (Number.isInteger(cell) && cell >= 0) cellIds.push(cell);
        }
        if (cellIds.length === 0) return null;
        return { levelChapter: normalizeTerritoryChapter(Number(record.levelChapter)), cellIds };
    }

    async fetchChapterCells(
        levelChapter: number,
        maxCell: number,
        caller: object | null = this.caller,
    ): Promise<TerritoryCellFetchResult> {
        const chapter = normalizeTerritoryChapter(levelChapter);
        const pending = this.fetchInFlight.get(chapter);
        if (pending) return pending;
        const task = this.requestChapterCells(chapter, maxCell, caller).then((result) => {
            if (this.fetchInFlight.get(chapter) === task) this.fetchInFlight.delete(chapter);
            return result;
        });
        this.fetchInFlight.set(chapter, task);
        return task;
    }

    private async requestChapterCells(
        chapter: number,
        maxCell: number,
        caller: object | null,
    ): Promise<TerritoryCellFetchResult> {
        let resolved: ITerritoryCellState | null = null;
        const sent = await this.send(
            () => new RequestTerritoryCellInfo({ levelChapter: chapter }, caller, (rsp) => {
                if (rsp && typeof rsp === 'object') this.fetchedResponses.add(rsp);
                resolved = this.readState(rsp, chapter, maxCell);
            }),
            '[TerritoryCell] 拉取章节格子信息失败',
        );
        if (sent !== TERRITORY_REQUEST_STATUS.ok) return this.failFetch(sent, chapter);
        if (!resolved) return this.failFetch(TERRITORY_REQUEST_STATUS.invalid, chapter);
        this.state = resolved;
        return { ok: true, state: resolved };
    }


    sendUnlockCell(levelChapter: number, cellId: number, caller: object | null = this.caller): TerritorySendStatus {
        return this.dispatch(() => new RequestTerritoryUnlockCell(
            { levelChapter: normalizeTerritoryChapter(levelChapter), cellId }, caller,
        ), '解锁格子');
    }

    sendPassCell(levelChapter: number, cellId: number, caller: object | null = this.caller): TerritorySendStatus {
        return this.dispatch(() => new RequestTerritoryPassCell(
            { levelChapter: normalizeTerritoryChapter(levelChapter), cellId }, caller,
        ), '通关格子');
    }

    sendSweep(levelChapter: number, cellId: number, times: number = 1,
        caller: object | null = this.caller): TerritorySendStatus {
        const sweepTimes = Number.isSafeInteger(times) && times > 0 ? times : 1;
        return this.dispatch(() => new RequestTerritorySweep(
            { levelChapter: normalizeTerritoryChapter(levelChapter), cellId, times: sweepTimes }, caller,
        ), '章节扫荡');
    }

    sendIdleReward(caller: object | null = this.caller): TerritorySendStatus {
        return this.dispatch(() => new RequestTerritoryIdleReward({}, caller), '领挂机奖励');
    }

    sendUpMonsterBoxLv(levelChapter: number, cellId: number,
        caller: object | null = this.caller): TerritorySendStatus {
        return this.dispatch(() => new RequestTerritoryUpMonsterBoxLv(
            { levelChapter: normalizeTerritoryChapter(levelChapter), cellId }, caller,
        ), '升级怪物宝箱');
    }

    async startBattle(
        battleType: number,
        battleParams: readonly string[],
    ): Promise<TerritoryStartBattleResult> {
        const request = requestBattleStart(battleType, battleParams);
        this.battleRequest = request;
        const started = await request;
        if (this.battleRequest === request) this.battleRequest = null;
        if (!started) return { ok: false, reason: TERRITORY_REQUEST_STATUS.failed };
        return { ok: true, battle: started };
    }

    cancelBattleStart(): void {
        this.battleRequest?.cancel();
        this.battleRequest = null;
    }


    readUnlockRsp(msg: unknown): TerritoryWriteResult {
        const record = msg as { succ?: unknown; tlCmdGoods?: unknown } | null;
        if (Number(record?.succ) !== 1) return { ok: false, reason: TERRITORY_REQUEST_STATUS.rejected };
        return { ok: true, unlockedCellIds: readCellIdArray(msg), rewards: readTerritoryGrantedRewards(record?.tlCmdGoods) };
    }

    readPassRsp(msg: unknown): TerritoryWriteResult {
        const record = msg as { succ?: unknown; tlCmdGoods?: unknown } | null;
        if (Number(record?.succ) !== 1) return { ok: false, reason: TERRITORY_REQUEST_STATUS.rejected };
        return { ok: true, rewards: readTerritoryGrantedRewards(record?.tlCmdGoods) };
    }

    readSweepRsp(msg: unknown): TerritoryWriteResult {
        const record = msg as { succ?: unknown; tlCmdGoods?: unknown } | null;
        if (Number(record?.succ) !== 1) return { ok: false, reason: TERRITORY_REQUEST_STATUS.rejected };
        return { ok: true, rewards: readTerritoryGrantedRewards(record?.tlCmdGoods) };
    }

    readIdleRewardRsp(msg: unknown): TerritoryIdleRewardResult {
        const record = msg as { idleTime?: unknown; tlCmdGoods?: unknown } | null;
        const idleTimeSeconds = readSeconds(record?.idleTime);
        this.lastIdleTime = idleTimeSeconds;
        return { ok: true, rewards: readTerritoryGrantedRewards(record?.tlCmdGoods), idleTimeSeconds };
    }

    readMonsterBoxRsp(msg: unknown): TerritoryMonsterBoxUpgradeResult {
        const record = msg as { succ?: unknown; monsterBoxInfo?: unknown } | null;
        if (Number(record?.succ) !== 1) return { ok: false, reason: TERRITORY_REQUEST_STATUS.rejected };
        const box = readTerritoryMonsterBox(record?.monsterBoxInfo);
        if (box && this.state) {
            this.state = { ...this.state, monsterBoxes: withTerritoryMonsterBox(this.state.monsterBoxes, box) };
        }
        return { ok: true, monsterBox: box };
    }

    get lastIdleTimeSeconds(): number {
        return this.lastIdleTime;
    }

    clear(): void {
        this.state = null;
        this.fetchInFlight.clear();
        this.lastIdleTime = 0;
    }

    private lastIdleTime = 0;


    private async send(build: () => unknown, label: string): Promise<TerritorySendStatus> {
        const status = await GameNet.sendRequest(build, { timeoutMs: READ_TIMEOUT_MS, tag: label });
        if (status === NetRequestStatus.Ok) return TERRITORY_REQUEST_STATUS.ok;
        return status === NetRequestStatus.Offline ? TERRITORY_REQUEST_STATUS.offline : TERRITORY_REQUEST_STATUS.failed;
    }

    private dispatch(build: () => RequestMsg<unknown, unknown>, label: string): TerritorySendStatus {
        if (!GameNet.instance.isConnected) return TERRITORY_REQUEST_STATUS.offline;
        let request: RequestMsg<unknown, unknown>;
        const buildStartedAt = Date.now();
        try {
            request = build();
        } catch (error) {
            console.warn(`[TerritoryCell] ${label}：组包失败`, error);
            return TERRITORY_REQUEST_STATUS.failed;
        }
        const builtAt = Date.now();
        const messageName = request.getReqMsgProtoName();
        request.fErrorCallback = (reason: string): void => {
            console.warn(`[TerritoryCell] ${messageName} 未确认（${reason}），回灌业务按失败收尾`);
            this.onWriteError?.(messageName, reason);
        };
        try {
            const pending = GameNet.instance.send(request, false);
            const enqueuedAt = Date.now();
            if (enqueuedAt - buildStartedAt >= TERRITORY_SEND_WARN_MS) {
                console.warn(`[TerritoryCell] ${messageName} 发送偏慢：`
                    + `组包 ${builtAt - buildStartedAt}ms / 入队 ${enqueuedAt - builtAt}ms`);
            }
            void pending.catch((error: unknown) => {
                console.warn(`[TerritoryCell] ${messageName} 发送异常`, error);
            });
            return TERRITORY_REQUEST_STATUS.ok;
        } catch (error) {
            console.warn(`[TerritoryCell] ${label}：请求未发出`, error);
            return TERRITORY_REQUEST_STATUS.failed;
        }
    }


    private failFetch(reason: TerritoryRequestTransportFailure, chapter: number): TerritoryCellFetchResult {
        return {
            ok: false,
            reason,
            state: this.state ?? emptyCellState(chapter),
        };
    }

    private readState(
        rsp: unknown,
        chapter: number,
        maxCell: number | undefined,
        quiet: boolean = false,
    ): ITerritoryCellState | null {
        if (!rsp || typeof rsp !== 'object') return null;
        const record = rsp as {
            levelChapter?: unknown;
            rewardState?: unknown;
            unlockCells?: unknown;
            passCells?: unknown;
            monsterBoxInfos?: unknown;
        };
        const unlock = decodeCellBitSet(record.unlockCells, maxCell);
        const pass = decodeCellBitSet(record.passCells, maxCell);
        if (!unlock.cells || !pass.cells) {
            if (!quiet) {
                console.warn(
                    `[TerritoryCell] 第 ${chapter} 章格子 bitSet 解析失败：`,
                    unlock.reason ?? pass.reason,
                );
            }
            return null;
        }
        return {
            levelChapter: chapter,
            rewardState: Number(record.rewardState) || 0,
            unlockCells: unlock.cells,
            passCells: pass.cells,
            monsterBoxes: readTerritoryMonsterBoxes(record.monsterBoxInfos, maxCell),
        };
    }
}

export type { ITerritoryCellState };

