import { GameNet } from '../../net/GameNet';
import { NetRequestStatus } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { decodeCellBitSet } from '../model/TerritoryCellBitSet';
import type { ITerritoryChapterCellSnapshot } from '../model/TerritoryChapterCellProgress';
import { RequestTerritoryCellInfo } from './RequestTerritoryCellInfoMsg';

export type TerritoryChapterCellUpdate =
    | { readonly kind: 'snapshot'; readonly levelChapter: number; readonly snapshot: ITerritoryChapterCellSnapshot }
    | { readonly kind: 'unlock'; readonly levelChapter: number; readonly cellIds: readonly number[] }
    | { readonly kind: 'pass'; readonly levelChapter: number; readonly cellIds: readonly number[] };

export interface ITerritoryChapterCellGateway {
    fetchCells(levelChapter: number): Promise<ITerritoryChapterCellSnapshot | null>;
    subscribe(listener: (update: TerritoryChapterCellUpdate) => void): () => void;
}

function normalizeChapter(value: unknown): number {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= 1 ? n : 0;
}

function readCellIds(raw: unknown): number[] {
    const out: number[] = [];
    if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i++) {
            const cell = Math.floor(Number(raw[i]));
            if (Number.isFinite(cell) && cell >= 0) out.push(cell);
        }
        return out;
    }
    if (raw == null) return out;
    const cell = Math.floor(Number(raw));
    if (Number.isFinite(cell) && cell >= 0) out.push(cell);
    return out;
}

/** `CmdCityChapterCellInfoRspMsg` → `{ unlockCells, passCells }`（二进制位图解码为格子 id）。 */
export function readChapterCellSnapshot(msg: unknown): ITerritoryChapterCellSnapshot | null {
    if (!msg || typeof msg !== 'object') return null;
    const record = msg as { unlockCells?: unknown; passCells?: unknown };
    const unlock = decodeCellBitSet(record.unlockCells);
    const pass = decodeCellBitSet(record.passCells);
    if (!unlock.cells || !pass.cells) {
        console.warn('[TerritoryChapterCellState] 格子 bitSet 解析失败：', unlock.reason ?? pass.reason);
        return null;
    }
    return { unlockCells: unlock.cells, passCells: pass.cells };
}

export class GameNetTerritoryChapterCellStateGateway implements ITerritoryChapterCellGateway {
    async fetchCells(levelChapter: number): Promise<ITerritoryChapterCellSnapshot | null> {
        const chapter = normalizeChapter(levelChapter);
        if (chapter <= 0) return null;
        let resolved: ITerritoryChapterCellSnapshot | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestTerritoryCellInfo({ levelChapter: chapter }, this, (rsp) => {
                resolved = readChapterCellSnapshot(rsp);
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'TerritoryChapterCellState' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }

    subscribe(listener: (update: TerritoryChapterCellUpdate) => void): () => void {
        const onCellInfo = (msg: unknown): void => {
            if (!msg || typeof msg !== 'object') return;
            const chapter = normalizeChapter((msg as { levelChapter?: unknown }).levelChapter);
            if (chapter <= 0) return;
            const snapshot = readChapterCellSnapshot(msg);
            if (snapshot) listener({ kind: 'snapshot', levelChapter: chapter, snapshot });
        };
        const onUnlockRsp = (msg: unknown): void => {
            if (!msg || typeof msg !== 'object') return;
            const record = msg as { levelChapter?: unknown; cellId?: unknown; succ?: unknown };
            if (Number(record.succ) !== 1) return;
            const chapter = normalizeChapter(record.levelChapter);
            const cellIds = readCellIds(record.cellId);
            if (chapter > 0 && cellIds.length > 0) listener({ kind: 'unlock', levelChapter: chapter, cellIds });
        };
        const onPassRsp = (msg: unknown): void => {
            if (!msg || typeof msg !== 'object') return;
            const record = msg as { levelChapter?: unknown; cellId?: unknown; succ?: unknown };
            if (Number(record.succ) !== 1) return;
            const chapter = normalizeChapter(record.levelChapter);
            const cellIds = readCellIds(record.cellId);
            if (chapter > 0 && cellIds.length > 0) listener({ kind: 'pass', levelChapter: chapter, cellIds });
        };
        const onPassCellsBro = (msg: unknown): void => {
            if (!msg || typeof msg !== 'object') return;
            const record = msg as { levelChapter?: unknown; cellId?: unknown };
            const chapter = normalizeChapter(record.levelChapter);
            const cellIds = readCellIds(record.cellId);
            if (chapter > 0 && cellIds.length > 0) listener({ kind: 'pass', levelChapter: chapter, cellIds });
        };
        GameNet.instance.addEvent('CmdCityChapterCellInfoRspMsg', this, onCellInfo);
        GameNet.instance.addEvent('CmdCityChapterUnlockCellRspMsg', this, onUnlockRsp);
        GameNet.instance.addEvent('CmdCityChapterPassCellRspMsg', this, onPassRsp);
        GameNet.instance.addEvent('CmdCityChapterPassCellBroMsg', this, onPassCellsBro);
        return () => {
            GameNet.instance.removeEvent('CmdCityChapterCellInfoRspMsg', this, onCellInfo);
            GameNet.instance.removeEvent('CmdCityChapterUnlockCellRspMsg', this, onUnlockRsp);
            GameNet.instance.removeEvent('CmdCityChapterPassCellRspMsg', this, onPassRsp);
            GameNet.instance.removeEvent('CmdCityChapterPassCellBroMsg', this, onPassCellsBro);
        };
    }
}
