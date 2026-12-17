import { RequestMsg } from '../../../framework/net/RequestMsg';
import { GameNet } from '../../net/GameNet';
import { NetRequestStatus } from '../../net/RequestGuard';
import { GuideUpdateResult } from './GuideEvents';

export { GuideUpdateResult };

const GUIDE_FUNCTION_ID = 1;

/**
 * 账号会话级远端游标缓存（ownerKey → 最近一次服务端确认的游标，null = 0/0 尚未开始）。
 * 同一登录会话内只需查一次 CmdFunctionGuideInfoReqMsg，切 Tab / 战后回城不再重复请求；
 * 登出、切号或断线重连时通过 resetGuideSessionSync() 清空。
 */
const syncedGuideCursors = new Map<string, CmdFunctionGuideInfo | null>();

export function resetGuideSessionSync(): void {
    syncedGuideCursors.clear();
}

export interface IGuideGatewayOptions {
    /** 非空时启用登录会话级查询去重（serverId:roleId）。 */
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

/** 请求按顺序发送，避免快速推进时较旧的进度最后抵达服务端。 */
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
        console.info('[GuideProto] 查询请求', JSON.stringify(payload));
        let response: CmdFunctionGuideInfoRspMsg | null = null;
        try {
            const request = new RequestFunctionGuideInfo(payload, this, rsp => {
                response = rsp;
                console.info('[GuideProto] 查询原始回包（是否校正由 GuideController 判定）', JSON.stringify(rsp));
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
                // 0/0 = 建号后尚未开始（契约待后端确认）。不要当成第 0 步交给校正逻辑。
                console.info('[GuideProto] 服务端无引导进度');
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
        // 按刚完成的 stepId 拆分上报；远端游标按「最后已完成步」解释，待后端确认语义。
        const payload: CmdFunctionGuideUpdateReqMsg = { info: { funcId: GUIDE_FUNCTION_ID, step1, step2 } };
        console.info(`[GuideProto] 更新请求 localCompletedStep=${completedStepId}`, JSON.stringify(payload));
        let response: CmdFunctionGuideUpdateRspMsg | null = null;
        try {
            const request = new RequestFunctionGuideUpdate(payload, this, rsp => {
                response = rsp;
                console.info('[GuideProto] 更新原始回包', JSON.stringify(rsp));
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
