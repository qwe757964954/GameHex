import { GameNet } from '../../net/GameNet';
import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { NetRequestStatus } from '../../net/RequestGuard';
import {
    normalizeChapterInfo,
    type ITerritoryChapterInfo,
    type ITerritoryChapterInfoGateway,
} from '../model/TerritoryChapterInfo';
import { RequestCityChapterInfo } from './RequestTerritoryChapterInfoMsg';

function readInfoField(msg: unknown): unknown {
    if (!msg || typeof msg !== 'object') return null;
    return (msg as { readonly info?: unknown }).info ?? null;
}

export class GameNetTerritoryChapterInfoGateway implements ITerritoryChapterInfoGateway {
    async request(): Promise<ITerritoryChapterInfo | null> {
        let resolved: ITerritoryChapterInfo | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestCityChapterInfo({}, this, (rsp) => {
                resolved = normalizeChapterInfo(readInfoField(rsp));
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'TerritoryChapterInfo' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }

    subscribe(listener: (info: ITerritoryChapterInfo) => void): () => void {
        const handler = (msg: unknown): void => {
            const normalized = normalizeChapterInfo(readInfoField(msg));
            if (normalized) listener(normalized);
        };
        GameNet.instance.addEvent('CmdCityChapterInfoBroMsg', this, handler);
        return () => GameNet.instance.removeEvent('CmdCityChapterInfoBroMsg', this, handler);
    }
}