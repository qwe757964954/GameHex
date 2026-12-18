import { DEBUG } from 'cc/env';
import type { NetFailureReason } from '../../core/types/NetResult';
import { RequestMsg } from '../../framework/net/RequestMsg';
import { GameNet } from '../net/GameNet';
import { toReqProtoName } from './GameSocketProtocol';

declare global {
    interface Window {
        GameSocket?: GameSocketDebugApi;
    }
}

class RawRequestMsg<CmdReqMsg, CmdRspMsg> extends RequestMsg<CmdReqMsg, CmdRspMsg> {
    constructor(
        private readonly protoName: string,
        cmdReqMsg: CmdReqMsg,
        fCallback?: (rsp: CmdRspMsg) => void,
        fErrorCallback?: (reason: NetFailureReason | null) => void,
    ) {
        super(cmdReqMsg, undefined, fCallback, fErrorCallback);
    }

    getReqMsgProtoName(): string {
        return this.protoName;
    }
}

export interface GameSocketDebugApi {
    send(protoName: string, json?: unknown): Promise<boolean>;
    readonly protocols: string[];
    onResponse: ((name: string, data: unknown) => void) | null;
    onTips: ((tips: string) => void) | null;
    isConnected(): boolean;
}

export class GameSocketBridge {
    private static installed = false;

    private constructor() {}

    static install(): void {
        if (!DEBUG || GameSocketBridge.installed || typeof window === 'undefined') {
            return;
        }
        GameSocketBridge.installed = true;
        window.GameSocket = GameSocketBridge.createApi();
    }

    private static createApi(): GameSocketDebugApi {
        const api: GameSocketDebugApi = {
            send: (protoName, json) => GameSocketBridge.sendProto(api, protoName, json),
            get protocols(): string[] {
                return GameNet.instance.protoMgr?.listReqMsgNames() ?? [];
            },
            onResponse: null,
            onTips: null,
            isConnected: () => GameNet.instance.isConnected,
        };
        return api;
    }

    private static async sendProto(
        api: GameSocketDebugApi,
        protoName: string,
        json?: unknown,
    ): Promise<boolean> {
        const protoMgr = GameNet.instance.protoMgr;
        if (protoMgr == null) {
            console.warn('[GameSocket] 网络未初始化：登录流程尚未建立 ProtoMgr，暂不能发送');
            return false;
        }
        const reqName = toReqProtoName(protoName);
        if (protoMgr.getMessageId(reqName) == null) {
            console.warn(`[GameSocket] 不存在协议 ${protoName}（换算为 ${reqName} 后未在 MessageId 定义）`);
            return false;
        }
        const msg = new RawRequestMsg<unknown, unknown>(reqName, json ?? {}, (rsp) => {
            api.onResponse?.(reqName, rsp);
        }, (errMsg) => {
            console.warn(`[GameSocket] ${reqName} 请求失败：`, errMsg);
            api.onTips?.(String(errMsg));
        });
        return GameNet.instance.send(msg, false);
    }
}