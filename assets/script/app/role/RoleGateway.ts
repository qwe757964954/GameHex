import { GameNet } from '../net/GameNet';
import { CacheMgr } from '../cache/CacheMgr';
import { NetRequestStatus, toIdString, type GameRequestStatus } from '../net/RequestGuard';
import { RequestMsg, type ProtoInput } from '../../framework/net/RequestMsg';
import { decomposeMissingIds, normalizeDecomposeIds } from './EquipDecomposeTable';
import type { IRoleDecomposeOptions, IRoleDecomposeResult, IRoleGrowthProtocol, RoleGemChangeEvent } from './RoleTypes';
import { RoleGemChange } from './RoleTypes';

class RoleRequest<TRequest, TResponse> extends RequestMsg<TRequest, TResponse> {
    static readonly __cname = 'RoleRequest';

    constructor(
        private readonly proto: ReqMsgProtoName,
        payload: ProtoInput<TRequest>,
        caller: object,
        receive?: (response: TResponse) => void,
    ) {
        super(payload, caller, receive);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return this.proto;
    }
}

const ROLE_REQUEST_OPTIONS = { timeoutMs: 8000, tag: 'Role' } as const;

export class RoleGateway {
    async requestGrowth<K extends keyof IRoleGrowthProtocol>(
        proto: K,
        payload: ProtoInput<IRoleGrowthProtocol[K][0]>,
        caller: object,
        apply?: (response: IRoleGrowthProtocol[K][1]) => void,
    ): Promise<GameRequestStatus> {
        const isTowerRequest = proto.startsWith('CmdTowerDefence');
        if (isTowerRequest || proto.startsWith('CmdLead')) {
            const net = GameNet.instance;
            if (!net.isConnected) return NetRequestStatus.Offline;
            if (net.protoMgr?.getMessageId(proto) == null) return NetRequestStatus.Failed;
        }
        let received = false;
        const status = await GameNet.sendRequest(() => new RoleRequest<IRoleGrowthProtocol[K][0], IRoleGrowthProtocol[K][1]>(
            proto, payload, caller, response => {
                if ((proto === 'CmdEquipReplaceReqMsg' || proto === 'CmdEquipUpQualityReqMsg' || proto === 'CmdEquipWashReqMsg')
                    && !(response as CmdEquipReplaceRspMsg | CmdEquipUpQualityRspMsg | CmdEquipWashRspMsg).ret) return;
                if (isTowerRequest && proto !== 'CmdTowerDefenceInfoListReqMsg'
                    && (!('ret' in response) || response.ret !== true)) return;
                received = true;
                this.applyGrowthResponse(proto, response);
                apply?.(response);
            }), ROLE_REQUEST_OPTIONS);
        return status === NetRequestStatus.Ok && !received ? NetRequestStatus.Failed : status;
    }

    private applyGrowthResponse(proto: keyof IRoleGrowthProtocol, response: IRoleGrowthProtocol[keyof IRoleGrowthProtocol][1]): void {
        const cache = CacheMgr.instance;
        if ('equipPart' in response && response.equipPart) cache.getCache('CmdEquipPart').addOrUpdate(response.equipPart);
        if (proto === 'CmdEquipReplaceReqMsg') {
            const replace = response as CmdEquipReplaceRspMsg;
            if (replace.uniqueId) cache.getCache('CmdEquipItem').delete(toIdString(replace.uniqueId));
            if (replace.equip) cache.getCache('CmdEquipItem').addOrUpdate(replace.equip);
        } else if (proto === 'CmdEquipDecomposeReqMsg') {
            for (const id of (response as CmdEquipDecomposeRspMsg).tlUniqueIds ?? []) {
                cache.getCache('CmdEquipItem').delete(toIdString(id));
            }
        }
    }

    changeGem(change: RoleGemChangeEvent, caller: object): Promise<GameRequestStatus> {
        switch (change.kind) {
            case RoleGemChange.On:
                return GameNet.sendRequest(() => new RoleRequest<CmdGemOnReqMsg, CmdGemOnRspMsg>(
                    'CmdGemOnReqMsg', change.payload, caller), ROLE_REQUEST_OPTIONS);
            case RoleGemChange.Down:
                return GameNet.sendRequest(() => new RoleRequest<CmdGemDownReqMsg, CmdGemDownRspMsg>(
                    'CmdGemDownReqMsg', change.payload, caller), ROLE_REQUEST_OPTIONS);
            case RoleGemChange.Replace:
                return GameNet.sendRequest(() => new RoleRequest<CmdGemReplaceReqMsg, CmdGemReplaceRspMsg>(
                    'CmdGemReplaceReqMsg', change.payload, caller), ROLE_REQUEST_OPTIONS);
        }
    }

    async previewGemCompose(caller: object): Promise<{ status: GameRequestStatus; materials: readonly CmdGemPreview[] }> {
        let materials: readonly CmdGemPreview[] = [];
        const status = await GameNet.sendRequest(() => new RoleRequest<CmdGemComposePreviewReqMsg, CmdGemComposePreviewRspMsg>(
            'CmdGemComposePreviewReqMsg', {}, caller, response => {
                materials = response.tlCmdGemPreview ?? [];
            }),
            ROLE_REQUEST_OPTIONS);
        return { status, materials };
    }

    async composeGems(caller: object): Promise<{ status: GameRequestStatus; rewards: CmdGoods[] }> {
        let rewards: CmdGoods[] = [];
        const status = await GameNet.sendRequest(() => new RoleRequest<CmdGemComposeReqMsg, CmdGemComposeRspMsg>(
            'CmdGemComposeReqMsg', {}, caller, response => {
                rewards = response.tlCmdGoods ?? [];
            }),
            ROLE_REQUEST_OPTIONS);
        return { status, rewards };
    }

    async decomposeEquips(
        ids: readonly (string | number)[],
        caller: object,
        options: IRoleDecomposeOptions = {},
    ): Promise<IRoleDecomposeResult> {
        const uniqueIds = normalizeDecomposeIds(ids);
        if (!uniqueIds.length) return { status: NetRequestStatus.Failed, removedIds: [], rewards: [] };
        if (options.mode === 'sequential') {
            return this.decomposeSequentially(uniqueIds, caller, uniqueIds.length, options.onProgress);
        }
        const batch = await this.sendDecompose(uniqueIds, caller);
        const removedIds = new Set(batch.removedIds);
        const missing = decomposeMissingIds(uniqueIds, batch.removedIds);
        options.onProgress?.(removedIds.size, uniqueIds.length);
        if (batch.status !== NetRequestStatus.Ok || missing.length === 0) return batch;
        return this.decomposeSequentially(missing, caller, uniqueIds.length, options.onProgress, batch);
    }

    private async sendDecompose(
        uniqueIds: readonly string[],
        caller: object,
    ): Promise<IRoleDecomposeResult> {
        const removedIds: string[] = [];
        const rewards: CmdGoods[] = [];
        const status = await this.requestGrowth('CmdEquipDecomposeReqMsg', { tlUniqueIds: [...uniqueIds] }, caller, response => {
            for (const id of response.tlUniqueIds ?? []) removedIds.push(toIdString(id));
            for (const goods of response.tlCmdGoods ?? []) rewards.push(goods);
        });
        return { status, removedIds, rewards };
    }

    private async decomposeSequentially(
        ids: readonly string[],
        caller: object,
        total: number,
        onProgress?: (completed: number, total: number) => void,
        seed?: IRoleDecomposeResult,
    ): Promise<IRoleDecomposeResult> {
        const removedIds = [...(seed?.removedIds ?? [])];
        const rewards = [...(seed?.rewards ?? [])];
        let status: GameRequestStatus = seed?.status ?? NetRequestStatus.Failed;
        for (const id of ids) {
            const one = await this.sendDecompose([id], caller);
            if (one.status !== NetRequestStatus.Ok) {
                return { status: status === NetRequestStatus.Ok ? NetRequestStatus.Ok : NetRequestStatus.Failed, removedIds, rewards };
            }
            if (one.removedIds.length > 0) {
                removedIds.push(...one.removedIds);
                rewards.push(...one.rewards);
                status = NetRequestStatus.Ok;
            }
            onProgress?.(removedIds.length, total);
        }
        return { status: removedIds.length > 0 ? NetRequestStatus.Ok : NetRequestStatus.Failed, removedIds, rewards };
    }
}