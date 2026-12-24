import { RequestPvpInfo } from '../generated/requestMsg/RequestPvpMsg';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import { type ZCPvpInfo, normalizePvpInfo } from './PvpInfoModel';

const PVP_INFO_TIMEOUT_MS = 10000;

let lastResult: ZCPvpInfo | null = null;
let sessionVersion = 0;

const pendingByCaller = new Map<object | undefined, Promise<ZCPvpInfo | null>>();
const activeCancels = new Set<() => void>();

export function fetchPvpInfo(caller?: object): Promise<ZCPvpInfo | null> {
    const existing = pendingByCaller.get(caller);
    if (existing) return existing;
    const version = sessionVersion;
    const task = sendPvpInfo(caller, version).finally(() => {
        if (pendingByCaller.get(caller) === task) pendingByCaller.delete(caller);
    });
    pendingByCaller.set(caller, task);
    return task;
}

export function getLastPvpInfo(): ZCPvpInfo | null {
    return lastResult;
}

export function clearLastPvpInfo(): void {
    sessionVersion += 1;
    lastResult = null;
    pendingByCaller.clear();
    const cancels = Array.from(activeCancels);
    activeCancels.clear();
    for (const cancel of cancels) cancel();
}

async function sendPvpInfo(caller: object | undefined, version: number): Promise<ZCPvpInfo | null> {
    let response: CmdPvpInfoRspMsg | null = null;
    const request = GameNet.sendRequest(() => new RequestPvpInfo(
        {},
        caller,
        (rsp) => { response = rsp; },
    ), { timeoutMs: PVP_INFO_TIMEOUT_MS, tag: 'PvpInfoService' });
    const cancel = request.cancel;
    if (cancel) activeCancels.add(cancel);
    try {
        const status = await request;
        if (version !== sessionVersion) return null;
        if (status !== NetRequestStatus.Ok || !response) {
            if (status !== NetRequestStatus.Offline) {
                console.warn(`[PvpInfoService] PVP 信息请求未确认 (${status})，保留缓存`);
            }
            return lastResult;
        }
    } catch (error) {
        if (version !== sessionVersion) return null;
        console.warn('[PvpInfoService] PVP 信息请求失败', error);
        return lastResult;
    } finally {
        if (cancel) activeCancels.delete(cancel);
    }
    const info = normalizePvpInfo(response);
    if (info) lastResult = info;
    return info;
}
