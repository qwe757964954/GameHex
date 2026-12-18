import { RequestMsg } from '../../../framework/net/RequestMsg';
import { EventType } from '../../../framework/cache/GameCache';
import { CacheMgr } from '../../cache/CacheMgr';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender } from '../../net/ScopedNetSender';
import { confirmedHarvestIds } from '../model/StaminaHarvest';
import type { IStaminaHarvestClaimResult, IStaminaHarvestRepository } from './StaminaHarvestController';

const CACHE = 'CmdGranary';
const CACHE_EVENTS = [EventType.OnAdd, EventType.OnUpdate, EventType.OnRemove, EventType.OnChange] as const;
const CLAIM_OPTIONS = { tag: 'StaminaHarvest', allowRetry: false };

class RequestGranaryGet extends RequestMsg<CmdGranaryGetReqMsg, CmdGranaryGetRspMsg> {
    static readonly __cname = 'RequestGranaryGet';

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdGranaryGetReqMsg';
    }
}

class RequestGranaryGetOneKey extends RequestMsg<CmdGranaryGetOneKeyReqMsg, CmdGranaryGetOneKeyRspMsg> {
    static readonly __cname = 'RequestGranaryGetOneKey';

    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdGranaryGetOneKeyReqMsg';
    }
}

export function applyGranaryHarvestPush(msg: CmdGranaryUpdateBroMsg): void {
    if (!msg?.granarys) return;
    CacheMgr.instance.getCache(CACHE).addOrUpdate(msg.granarys);
}

export class StaminaHarvestRepository implements IStaminaHarvestRepository {
    private readonly sender: ScopedNetSender;

    constructor(private readonly caller: object) {
        this.sender = new ScopedNetSender(() => GameNet.instance, caller);
    }

    getBatches(): readonly CmdGranary[] {
        return CacheMgr.instance.getTlCmdGranary();
    }

    subscribe(listener: () => void): () => void {
        const cache = CacheMgr.instance;
        for (const event of CACHE_EVENTS) cache.setEvent(CACHE, event, this.caller, listener);
        return () => {
            for (const event of CACHE_EVENTS) cache.removeEvent(CACHE, event, this.caller, listener);
        };
    }

    async claim(id: string | null): Promise<IStaminaHarvestClaimResult> {
        const remove = (ids: readonly unknown[]): number => {
            const confirmed = confirmedHarvestIds(ids);
            CacheMgr.instance.getCache(CACHE).deleteMany(confirmed);
            return confirmed.length;
        };
        let count = 0;
        if (id !== null) {
            const result = await this.sender.send<CmdGranaryGetRspMsg>(receive => new RequestGranaryGet({ id }, this.caller, response => {
                if (response.ret) count = remove([response.id]);
                receive(response);
            }), CLAIM_OPTIONS);
            return { status: result.status, count };
        }
        const result = await this.sender.send<CmdGranaryGetOneKeyRspMsg>(receive => new RequestGranaryGetOneKey({}, this.caller, response => {
            count = remove(response.id ?? []);
            receive(response);
        }), CLAIM_OPTIONS);
        return { status: result.status, count };
    }

    dispose(): void {
        this.sender.dispose();
    }
}
