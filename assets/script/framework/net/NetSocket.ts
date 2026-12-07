import { Container } from "../container/Container";
import { EventProxy } from "../event/EventProxy";
import { FW } from "../FW";
import { TaskQueue } from "../task/TaskQueue";
import { NetSocketBase, NetStateType } from "./NetSocketBase";
import { NetworkRequest } from "./NetworkRequest";
import { ProtoMgr } from "./ProtoMgr";
import { BaseNetState } from "./state/BaseNetState";
import { ConnectedNetState } from "./state/ConnectedNetState";

export class NetSocket extends NetSocketBase {
    public static __cname: string = "NetSocket";
    /**协议事件 */
    private static _msgEventProxy = new EventProxy<string>();
    static get msgEventProxy() {
        return NetSocket._msgEventProxy
    }
    // private _eventProxy: EventProxy<"disconnect" | "error">
    // public get eventProxy() {
    //     return this._eventProxy;
    // }

    static heartbeatMsgName = "CmdSystemSyncTimeReqMsg";
    static heartbeatMsgRspName = "CmdSystemSyncTimeRspMsg";

    /**网络流程任务队列 */
    private _taskQueue: TaskQueue = new TaskQueue();
    get taskQueue(): TaskQueue {
        return this._taskQueue;
    }

    private _protoMgr: ProtoMgr;
    public set protoMgr(protoMgr) {
        this._protoMgr = protoMgr;
    }
    public get protoMgr() {
        return this._protoMgr;
    }
    public businessPaused = false;


    /**成功回调 */
    private resolve: Function
    constructor(socketName: string, container: Container) {
        super(container);
        this._socketName = socketName;
        for (let state of this.tmState.values()) {
            state.socket = this
        }
        NetSocket.msgEventProxy.addListener("reconnectSuccessAndLogin", this, this.sendData)
    }

    destroy() {
        let t = this;
        t._protoMgr = null;
        t._taskQueue = null;
        let resolve = t.resolve;
        if (resolve) {
            resolve(false);
            t.resolve = null;
        }
        NetSocket.msgEventProxy.removeListener("reconnectSuccessAndLogin", this, this.sendData)
        this.ClearAllRequest();
        super.destroy();
    }

    public async connect(): Promise<boolean> {
        let t = this;
        let isOk = await new Promise<boolean>((resolve, reject) => {
            if (t.destroyed) {
                resolve(false);
                return;
            }
            t.resolve = resolve;
            t.switchTo(NetStateType.Connecting);
        })
        return isOk;
    }

    public async reconnect(param?): Promise<boolean> {
        if (this.destroyed || this.resolve) return false;
        return new Promise<boolean>(resolve => {
            this.resolve = resolve;
            void this.switchTo(NetStateType.Reconnect, param).catch(error => {
                this.error('重连状态切换失败', error);
                if (this.resolve === resolve) this.resolve = null;
                resolve(false);
            });
        });
    }

    protected onConnect(e: any): void {
        this.getState().onConnect(e)
    }
    protected onError(e: any): void {
        this.getState().onError()
    }
    protected onClose(e: any): void {
        this.getState().onClose()
    }
    protected onReceiveMessage(mbuffer: Uint8Array): void {
        this.getState().onReceiveMessage(mbuffer)
    }

    protected async onSwitch(from: BaseNetState, to: BaseNetState) {
        if (from == null || to == null) {
            return
        }
        let t = this
        let state = t.getState()
        await state.work()
        if (t.destroyed || t.getState() !== to) return;
        let lastStateType = from.stateName
        let nextStateType = to.stateName

        //连接成功
        if (lastStateType == NetStateType.Connecting && nextStateType == NetStateType.Connected) {
            if (t.resolve != null) {
                t.resolve(true)
                t.resolve = null
            }
        }

        // //连接失败
        if (lastStateType == NetStateType.Connecting && nextStateType == NetStateType.Idle) {
            if (t.resolve != null) {
                t.resolve(false)
                t.resolve = null
                NetSocket.msgEventProxy.execute("connectFail")
            }
        }

        // //连接或者重连中断线
        if (lastStateType == NetStateType.Connected && nextStateType == NetStateType.Reconnect) {
            /**重连 */
            // //广播一个通知
            let tlRequest = t.tlRequest
            if (tlRequest.length > 0) {
                let len = tlRequest.length
                for (let i = len - 1; i >= 0; i--) {
                    let request = tlRequest[i]
                    if (request.messageName === NetSocket.heartbeatMsgName) {
                        tlRequest.splice(i, 1)
                        request.onTimeOut();
                    }
                }
            }
            NetSocket.msgEventProxy.execute("reconnect")
        }


        // //连接或者重连中断线
        if (lastStateType == NetStateType.Connected && nextStateType == NetStateType.Idle) {
            /**重连 */
            // //广播一个通知
            // this.ClearAllRequest()
            NetSocket.msgEventProxy.execute("disconnect")
        }

        if (lastStateType == NetStateType.Reconnect && nextStateType == NetStateType.Idle) {
            // 重连失败
            // this.ClearAllRequest()
            // //广播一个通知
            NetSocket.msgEventProxy.execute("connectFail")
            if (t.resolve != null) {
                t.resolve(false)
                t.resolve = null
            }
        }

        //连接成功
        if (lastStateType == NetStateType.Reconnect && nextStateType == NetStateType.Connected) {
            // 重连成功
            // //广播一个通知
            NetSocket.msgEventProxy.execute("reconnectSuccess")
            if (t.resolve != null) {
                t.resolve(true)
                t.resolve = null
            }
        }
    }

    private tlRequest: NetworkRequest<any, any>[] = []
    addNetworkRequest(request: NetworkRequest<any, any>, sendNow: boolean = false, recoveryLogin: boolean = false) {
        if (request.cancelled) { request.returnToPool(); return false; }
        if (this.businessPaused && !recoveryLogin) {
            request.onReject('offline');
            return false;
        }
        if (sendNow) {
            let state = this.getState()
            if (state instanceof ConnectedNetState) {
                return state.addNetworkRequest(request, true)
            }
            request.onReject('offline');
            return false;
        } else {
            let tlRequest = this.tlRequest
            tlRequest.push(request)
            this.sendData()
        }
        return true
        // let state = this.getState()
        // if (state != null) {
        //     return state.addNetworkRequest(request)
        // }
        // return false
    }

    /**发送数据 */
    async sendData(): Promise<boolean> {
        let t = this
        if (!t.tlRequest || t.tlRequest.length <= 0) {
            return false
        }

        let state = this.getState()
        if (t.isSending || t.businessPaused || !(state instanceof ConnectedNetState)) {
            return false
        }
        t.isSending = true
        while (true) {
            let request = t.tlRequest.shift()
            if (!request) {
                break
            }
            if (request.cancelled) { request.returnToPool(); continue; }
            if (!request.data) {
                console.error("sendData request.data null:", request?.messageName)
                continue
            }
            if (request.canSend && !request.canSend()) {
                request.onReject('cancelled');
                continue;
            }
            state = this.getState()
            if (t.businessPaused || !(state instanceof ConnectedNetState)) {
                t.tlRequest.unshift(request)
                break
            }
            let isOk = state.addNetworkRequest(request)
            if (!isOk) {
                if (!request.data || request.isInUse === false) continue;
                if (request?.messageName == NetSocket.heartbeatMsgName) {
                    request.onReject("send fail")
                } else {
                    t.tlRequest.unshift(request)
                }
                break
            }
            if (t.tlRequest.length > 0) {
                await FW.Task.delay(0);
            } else {
                break;
            }
        }
        t.isSending = false
        return true
    }

    receiveMsgAfterSend() {
        let t = this
        t.sendData()
    }

    sendRequest(request: NetworkRequest<any, any>): boolean {
        if (!request?.data) {
            this.error("sendRequest fail request.data null: " + (request?.messageName || "") + " " + (request.index ?? ""));
            return false
        }
        let isOK = this.sendMessage(request.data)
        if (isOK) {
            // if (request.messageName != NetSocket.heartbeatMsgName) {
            //     this.log("send: ", request.messageName, request.index);
            // }
        } else {
            this.error("send fail: ", request.messageName, request.index);
        }
        return isOK;
    }


    async switchTo(type: NetStateType, p1?: any, p2?: any, p3?: any) {
        await super.switchTo(type, p1 || type, p2, p3);
    }

    private isSending = false;
    hasUnconfirmedRequests = false;

    pauseBusiness(): void {
        this.businessPaused = true;
        const dropped = this.tlRequest.filter(request => request.allowRetry === false);
        this.tlRequest = this.tlRequest.filter(request => request.allowRetry !== false);
        for (const request of dropped) request.onReject('offline');
    }

    ReconnectNetStateToRestoreRequest(request: NetworkRequest<any, any>) {
        if (request.cancelled) { request.returnToPool(); return; }
        if (!request?.data) {
            return
        }
        for (let r of this.tlRequest) {
            if (r === request) {
                return
            }
        }
        this.tlRequest.unshift(request)
    }

    ClearAllRequest() {
        const pending = this.tlRequest;
        this.tlRequest = [];
        this.hasUnconfirmedRequests = false;
        for (const request of pending) {
            request.cancel();
            request.returnToPool();
        }
    }

}
