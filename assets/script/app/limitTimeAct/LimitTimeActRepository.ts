import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import {
    findLimitTimeMeta,
    parseActBundle,
    parseActData,
} from './LimitTimeActTable';
import type {
    ILimitTimeActConfig,
    ILimitTimeActData,
    ILimitTimeActMeta,
    ILimitTimeActSnapshot,
} from './LimitTimeActTypes';
import {
    RequestActivityJson,
    RequestActivityLimitTimeInfo,
    RequestActivityLimitTimeTake,
} from './RequestLimitTimeActMsg';

import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';

export type LimitTimeRequestResult = INetRequestStatus;

export enum LimitTimeRefreshResult {
    Ok = 'ok',
    NotOpen = 'notOpen',
    Offline = 'offline',
    Failed = 'failed',
}

export interface ILimitTimeActRepository {
    load(): ILimitTimeActSnapshot | null;
    refresh(caller?: object): Promise<LimitTimeRefreshResult>;
    claimTask(taskResId: number, caller?: object): Promise<LimitTimeRequestResult>;
    buyGoods(type: number, goodsResId: number, caller?: object): Promise<LimitTimeRequestResult>;
    reset(): void;
}

function refreshFailureOf(status: NetRequestStatus): LimitTimeRefreshResult {
    return status === NetRequestStatus.Offline ? LimitTimeRefreshResult.Offline : LimitTimeRefreshResult.Failed;
}

export class RuntimeLimitTimeActRepository implements ILimitTimeActRepository {
    private config: ILimitTimeActConfig | null = null;
    private data: ILimitTimeActData | null = null;
    private meta: ILimitTimeActMeta | null = null;

    private readActivitySimples(): readonly unknown[] {
        try {
            return CacheMgr.instance.getTlCmdActivitySimple() ?? [];
        } catch (error) {
            console.warn('[LimitTimeAct] 读 CmdActivitySimple 缓存失败', error);
            return [];
        }
    }

    reset(): void {
        this.config = null;
        this.data = null;
        this.meta = null;
    }

    load(): ILimitTimeActSnapshot | null {
        const meta = this.meta;
        const config = this.config;
        const data = this.data;
        if (!meta || !config || !data) return null;
        const current = findLimitTimeMeta(this.readActivitySimples());
        if (!current || current.id !== meta.id) return null;
        return { meta, config, data };
    }

    async refresh(caller?: object): Promise<LimitTimeRefreshResult> {
        const meta = findLimitTimeMeta(this.readActivitySimples());
        if (!meta) {
            this.reset();
            return LimitTimeRefreshResult.NotOpen;
        }
        const json = await this.fetchJson(meta, caller);
        if (json.status !== NetRequestStatus.Ok || json.content === null) {
            return refreshFailureOf(json.status);
        }
        const info = await this.fetchInfo(caller);
        if (info.status !== NetRequestStatus.Ok || !info.data) {
            return refreshFailureOf(info.status);
        }
        const bundle = parseActBundle(json.content);
        this.meta = { ...meta, title: bundle.title, icon: bundle.icon };
        this.config = bundle.config;
        this.data = info.data;
        return LimitTimeRefreshResult.Ok;
    }

    private async fetchJson(
        meta: ILimitTimeActMeta,
        caller?: object,
    ): Promise<{ status: NetRequestStatus; content: string | null }> {
        let content: string | null = null;
        let status = await GameNet.sendRequest(
            () => new RequestActivityJson(
                { activityId: meta.id, tlJsonName: [...meta.jsonNames] },
                caller,
                (rsp) => { content = rsp ? rsp.content : null; },
            ),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'LimitTimeAct' },
        );
        if (status !== NetRequestStatus.Ok) return { status, content: null };
        if (content === null) {
            status = NetRequestStatus.Failed;
            return { status, content: null };
        }
        return { status: NetRequestStatus.Ok, content };
    }

    private async fetchInfo(
        caller?: object,
    ): Promise<{ status: NetRequestStatus; data: ILimitTimeActData | null }> {
        let rsp: CmdActivityLimitTimeInfoRspMsg | null = null;
        const status = await GameNet.sendRequest(
            () => new RequestActivityLimitTimeInfo({}, caller, (r) => { rsp = r; }),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'LimitTimeAct' },
        );
        if (status !== NetRequestStatus.Ok) return { status, data: null };
        if (!rsp) return { status: NetRequestStatus.Failed, data: null };
        return { status: NetRequestStatus.Ok, data: parseActData(rsp) };
    }

    async claimTask(taskResId: number, caller?: object): Promise<LimitTimeRequestResult> {
        return this.take(1, taskResId, caller);
    }

    async buyGoods(type: number, goodsResId: number, caller?: object): Promise<LimitTimeRequestResult> {
        return this.take(type, goodsResId, caller);
    }

    private async take(type: number, resId: number, caller?: object): Promise<LimitTimeRequestResult> {
        let rsp: CmdActivityLimitTimeTakeRspMsg | null = null;
        const status = await GameNet.sendRequest(
            () => new RequestActivityLimitTimeTake(
                { resId, type },
                caller,
                (r) => {
                    rsp = r;
                    if (r) FW.ShowReward(r.tlCmdGoods ?? []);
                },
            ),
            { timeoutMs: WRITE_TIMEOUT_MS, tag: 'LimitTimeAct' },
        );
        if (status !== NetRequestStatus.Ok) return status;
        if (!rsp) return NetRequestStatus.Failed;
        const takeRsp: CmdActivityLimitTimeTakeRspMsg = rsp;
        this.data = parseActData(takeRsp, this.data);
        return NetRequestStatus.Ok;
    }
}

export const limitTimeActRepository: ILimitTimeActRepository = new RuntimeLimitTimeActRepository();