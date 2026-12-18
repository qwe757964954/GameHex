import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { NetFailureReason } from '../../../core/types/NetResult';
import type { RequestMsg } from '../../../framework/net/RequestMsg';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../../net/ScopedNetSender';
import { bigMapServerInstanceId, bigMapServerUint, BigMapSlgRequestName } from '../model/BigMapServerState';
import type {
    IBigMapSlgGateway, IBigMapSlgRequestBody, IBigMapSlgRequestName, IBigMapSlgRequestOutcome,
} from './BigMapSlgRepository';
import {
    RequestSlgActionUpdate,
    RequestSlgBuild,
    RequestSlgBuildCancel,
    RequestSlgBuildCollect,
    RequestSlgBuildInfo,
    RequestSlgBuildMove,
    RequestSlgBuildUnlockQueue,
    RequestSlgBuildUpgrade,
    RequestSlgGameInfo,
} from './RequestBigMapSlgMsg';

const warnedOnce = new Set<string>();
function warnOnce(reason: string): void {
    if (warnedOnce.has(reason)) return;
    warnedOnce.add(reason);
    console.warn(`[BigMap] SLG ${reason}`);
}

export class GameNetBigMapSlgGateway implements IBigMapSlgGateway {
    private readonly sender: ScopedNetSender;

    constructor(isOwnerCurrent: () => boolean = () => true, scope?: ResourceScope) {
        this.sender = new ScopedNetSender(() => GameNet.instance, this, {
            name: 'bigmap-slg-gateway',
            scope,
            isAlive: isOwnerCurrent,
        });
    }

    dispose(): void {
        this.sender.dispose();
    }

    request(name: IBigMapSlgRequestName, body: IBigMapSlgRequestBody): Promise<IBigMapSlgRequestOutcome> {
        const allowRetry = name === BigMapSlgRequestName.CmdSlgGameInfoReqMsg || name === BigMapSlgRequestName.CmdSlgActionUpdateReqMsg
            || name === BigMapSlgRequestName.CmdSlgBuildInfoReqMsg;
        return this.sender.send(
            (receive) => this.buildRequest(name, body, receive),
            {
                timeoutMs: 5000,
                expiresMs: 5000,
                tag: 'SLG',
                allowRetry,
                onBlock: (status, failure) => {
                    this.reportBlock(name, status, failure);
                },
            },
        );
    }

    private buildRequest(
        name: IBigMapSlgRequestName,
        body: IBigMapSlgRequestBody,
        receive: (rsp: unknown) => void,
    ): RequestMsg<unknown, unknown> {
        const uint = (key: string): number => {
            const value = bigMapServerUint(body[key]);
            if (value === null) throw new Error(`[SLG] 非法请求字段 ${key}`);
            return value;
        };
        const id = (): number => {
            const value = bigMapServerInstanceId(body.buildInstId);
            if (!value) throw new Error('[SLG] 非法建筑实例 ID');
            return value;
        };

        const ids = (): number[] => {
            const raw = body.buildInstIds;
            if (!Array.isArray(raw) || raw.length === 0) throw new Error('[SLG] 非法建筑实例 ID');
            return raw.map((value) => {
                const instanceId = bigMapServerInstanceId(value);
                if (!instanceId) throw new Error('[SLG] 非法建筑实例 ID');
                return instanceId;
            });
        };
        switch (name) {
            case BigMapSlgRequestName.CmdSlgActionUpdateReqMsg: return new RequestSlgActionUpdate({}, this, receive);
            case BigMapSlgRequestName.CmdSlgGameInfoReqMsg: return new RequestSlgGameInfo({}, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildInfoReqMsg: return new RequestSlgBuildInfo({}, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildReqMsg:
                return new RequestSlgBuild({
                    buildingId: uint('buildingId'), position: uint('position'), instant: uint('instant'),
                }, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildUpgradeReqMsg:
                return new RequestSlgBuildUpgrade({ buildInstId: id(), instant: uint('instant') }, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildCancelReqMsg: return new RequestSlgBuildCancel({ buildInstId: id() }, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildMoveReqMsg: return new RequestSlgBuildMove({ buildInstId: id(), position: uint('position') }, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildCollectReqMsg: return new RequestSlgBuildCollect({ buildInstIds: ids() }, this, receive);
            case BigMapSlgRequestName.CmdSlgBuildUnlockQueueReqMsg: return new RequestSlgBuildUnlockQueue({ queueId: uint('queueId') }, this, receive);
        }
    }

    private reportBlock(
        name: IBigMapSlgRequestName,
        status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok>,
        failure: NetFailureReason | null,
    ): void {
        if (status === ScopedRequestStatus.Rejected) {
            console.warn(`[BigMap] SLG ${name} 被服务端拒绝：CmdTips 已提示原因，基地快照不变`);
            return;
        }
        if (failure === NetFailureReason.Disposed) {
            return;
        }
        if (failure === NetFailureReason.OwnerSwitched) {
            warnOnce('存档已切换 / 页面已关闭：请求没有发出');
            return;
        }
        if (failure === NetFailureReason.Offline) {
            warnOnce('网络未连接：请求没有发出');
            return;
        }
        if (failure === NetFailureReason.Cancelled || failure === NetFailureReason.SendFail) {
            warnOnce(`发送失败 ${name}（${failure}）：请求没有发出`);
            return;
        }
        if (failure === NetFailureReason.OwnerChanged) {
            warnOnce('存档已切换 / 页面已关闭：回包不交付');
            return;
        }
        warnOnce(`未确认 ${name}（${failure ?? '超时 / 无回包'}）：回包没到，服务端可能已执行`);
    }
}
