import { devLog } from '../../../framework/log/DevLog';
import { RequestMsg } from '../../../framework/net/RequestMsg';
import { GameNet } from '../../net/GameNet';
import { NetRequestStatus } from '../../net/RequestGuard';
import { resetGuideClickProbe } from './GuideClickProbe';
import { GuideUpdateResult } from './GuideEvents';

export { GuideUpdateResult };

const GUIDE_FUNCTION_ID = 1;

const syncedGuideCursors = new Map<string, CmdFunctionGuideInfo | null>();

export function resetGuideSessionSync(): void {
    syncedGuideCursors.clear();
    resetGuideClickProbe();
}

export interface IGuideGatewayOptions {
    readonly sessionOwnerKey?: string;
}

export interface IGuideGateway {
    load(): Promise<CmdFunctionGuideInfo | null>;
    update(completedStepId: string): Promise<GuideUpdateResult>;
    dispose(): void;
}

export class RequestFunctionGuideInfo extends RequestMsg<CmdFunctionGuideInfoReqMsg, CmdFunctionGuideInfoRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdFunctionGuideInfoReqMsg'; }
}

export class RequestFunctionGuideUpdate extends RequestMsg<CmdFunctionGuideUpdateReqMsg, CmdFunctionGuideUpdateRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdFunctionGuideUpdateReqMsg'; }
}

export class GameNetGuideGateway implements IGuideGateway {
    private disposed = false;
    private pending: Promise<unknown> = Promise.resolve();
    private readonly sessionOwnerKey: string;

    constructor(options: IGuideGatewayOptions = {}) {
        this.sessionOwnerKey = options.sessionOwnerKey ?? '';
    }

    load(): Promise<CmdFunctionGuideInfo | null> {
        if (this.sessionOwnerKey && syncedGuideCursors.has(this.sessionOwnerKey)) {
            return Promise.resolve(syncedGuideCursors.get(this.sessionOwnerKey) ?? null);
        }
        const result = this.read();
        this.pending = result;
        return result;
    }

    update(completedStepId: string): Promise<GuideUpdateResult> {
        const result = this.pending.then(() => this.write(completedStepId));
        this.pending = result;
        return result;
    }

    dispose(): void {
        this.disposed = true;
        GameNet.instance.removeCaller(this);
    }

    private async read(): Promise<CmdFunctionGuideInfo | null> {
        if (this.disposed) return null;
        const payload: CmdFunctionGuideInfoReqMsg = { funcId: GUIDE_FUNCTION_ID };
        devLog('[GuideProto] 查询请求', JSON.stringify(payload));
        let response: CmdFunctionGuideInfoRspMsg | null = null;
        try {
            const request = new RequestFunctionGuideInfo(payload, this, rsp => {
                response = rsp;
                devLog('[GuideProto] 查询原始回包（是否校正由 GuideController 判定）', JSON.stringify(rsp));
            });
            request.canSend = () => !this.disposed;
            const status = await GameNet.instance.request(request, { tag: 'GuideProto' });
            if (this.disposed) return null;
            const info = response?.infos;
            if (status !== NetRequestStatus.Ok || !info || info.funcId !== GUIDE_FUNCTION_ID) {
                console.warn('[GuideProto] 查询失败或回包字段非法');
                return null;
            }
            if (info.step1 === 0 && info.step2 === 0) {
                devLog('[GuideProto] 服务端无引导进度');
                if (this.sessionOwnerKey) syncedGuideCursors.set(this.sessionOwnerKey, null);
                return null;
            }
            const cursor = { funcId: info.funcId, step1: info.step1, step2: info.step2 };
            if (this.sessionOwnerKey) syncedGuideCursors.set(this.sessionOwnerKey, cursor);
            return cursor;
        } catch (error) {
            if (!this.disposed) console.warn('[GuideProto] 查询异常', error);
            return null;
        }
    }

    private async write(completedStepId: string): Promise<GuideUpdateResult> {
        if (this.disposed) return GuideUpdateResult.Retry;
        const parts = /^(\d+)-(\d+)$/.exec(completedStepId);
        if (!parts) return GuideUpdateResult.Invalid;
        const step1 = Number(parts[1]);
        const step2 = Number(parts[2]);
        if (step1 === 0 || step2 === 0 || Math.max(step1, step2) > 0xffffffff) return GuideUpdateResult.Invalid;
        const payload: CmdFunctionGuideUpdateReqMsg = { info: { funcId: GUIDE_FUNCTION_ID, step1, step2 } };
        devLog(`[GuideProto] 更新请求 localCompletedStep=${completedStepId}`, JSON.stringify(payload));
        let response: CmdFunctionGuideUpdateRspMsg | null = null;
        try {
            const request = new RequestFunctionGuideUpdate(payload, this, rsp => {
                response = rsp;
                devLog('[GuideProto] 更新原始回包', JSON.stringify(rsp));
            });
            request.allowRetry = false;
            request.canSend = () => !this.disposed;
            const status = await GameNet.instance.request(request, { tag: 'GuideProto' });
            if (this.disposed) return GuideUpdateResult.Retry;
            const succeeded = status === NetRequestStatus.Ok && response?.succ === 1;
            if (succeeded && this.sessionOwnerKey) {
                syncedGuideCursors.set(this.sessionOwnerKey, { funcId: GUIDE_FUNCTION_ID, step1, step2 });
            }
            if (!succeeded) console.warn(`[GuideProto] 更新未确认 localCompletedStep=${completedStepId}`);
            return succeeded ? GuideUpdateResult.Ok : GuideUpdateResult.Retry;
        } catch (error) {
            if (!this.disposed) console.warn('[GuideProto] 更新异常', error);
            return GuideUpdateResult.Retry;
        }
    }
}
