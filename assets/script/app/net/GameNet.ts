import { director, Director, game, Game } from 'cc';
import { MS_PER_SECOND } from '../../core/time/TimeMs';
import { ScriptObject } from '../../framework/base/ScriptObject';
import { Container } from '../../framework/container/Container';
import { FW } from '../../framework/FW';
import { NetSocket } from '../../framework/net/NetSocket';
import { NetworkRequest } from '../../framework/net/NetworkRequest';
import { ProtoMgr } from '../../framework/net/ProtoMgr';
import { RequestMsg } from '../../framework/net/RequestMsg';
import { CacheMgr } from '../cache/CacheMgr';
import { RequestHeartbeat } from './HeartbeatMsg';
import { type CancellableRequest, type GameRequestStatus, type IGameRequestOptions, type IGameRequestResultOptions, sendGameRequest, sendGameRequestResult } from './RequestGuard';
import { NetStateType } from '../../framework/net/NetSocketBase';

export interface ReconnectLoginResult {
    ok: boolean;
    reason?: string;
    requiresLogin?: boolean;
}

export type ReconnectLoginHandler = () => Promise<ReconnectLoginResult>;
export type ReconnectRecoveryState = 'reconnecting' | ReconnectLoginResult;

export interface IReconnectRecoveryPresenter {
    present(state: ReconnectRecoveryState | null): void;
    notifyRecovered(hasUnconfirmedRequests: boolean): void;
    dispose(): void;
}

const ROLE_LOGIN_MESSAGE = 'CmdRoleLoginReqMsg';

const RETRYABLE_MESSAGES = new Set([
    'CmdSystemSyncTimeReqMsg',
    'CmdMailListReqMsg',
    'CmdMallGetDataReqMsg',
    'CmdRoleInfoViewReqMsg',
    'CmdCityChapterInfoReqMsg',
    'CmdCityChapterCellInfoReqMsg',
    'CmdSlgGameInfoReqMsg',
    'CmdSlgCampSimpleInfoReqMsg',
    'CmdSlgCampInfoReqMsg',
    'CmdSlgCampRoleInfosReqMsg',
    'CmdSlgBuildInfoReqMsg',
    'CmdPvpWallInfoListReqMsg',
]);

export class GameNet extends ScriptObject {
    public static __cname: string = 'GameNet';

    private static _instance: GameNet | null = null;
    static get instance(): GameNet {
        if (GameNet._instance == null) {
            GameNet._instance = new GameNet();
        }
        return GameNet._instance;
    }

    private static readonly CONNECT_TIMEOUT_MS: number = 15000;

    private static readonly HEARTBEAT_INTERVAL_MS: number = 5000;

    private _netSocket: NetSocket | null = null;
    private _protoMgr: ProtoMgr | null = null;
    private _clientIndex: number = 0;
    private _prepareTask: Promise<void> | null = null;
    private _ticking: boolean = false;
    private _tickHandler: (() => void) | null = null;
    private _reconnectLoginHandler: ReconnectLoginHandler | null = null;
    private _sessionTeardownHandler: (() => void) | null = null;
    private _recovery: ReconnectRecoveryState | null = null;
    private _sessionVersion = 0;
    private _recoveryPresenter: IReconnectRecoveryPresenter | null = null;
    private _reconnectEventsBound: boolean = false;
    private _heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
    private _heartbeatPending: boolean = false;

    get netSocket(): NetSocket | null {
        return this._netSocket;
    }

    get protoMgr(): ProtoMgr | null {
        return this._protoMgr;
    }

    get isConnected(): boolean {
        const netSocket = this._netSocket;
        return netSocket != null && !netSocket.businessPaused && netSocket.isSocketConnected;
    }

    get connectUrl(): string {
        const netSocket = this._netSocket;
        return netSocket != null ? netSocket.connectUrl : '';
    }

    get recovery(): ReconnectRecoveryState | null {
        return this._recovery;
    }

    prepare(): Promise<void> {
        if (this._prepareTask == null) {
            this._prepareTask = this.doPrepare().catch((error) => {
                this._prepareTask = null;
                throw error;
            });
        }
        return this._prepareTask;
    }

    private async doPrepare(): Promise<void> {
        let netSocket = this._netSocket;
        if (netSocket == null) {
            netSocket = new NetSocket('main', Container.inst());
            netSocket.protoMgr = ProtoMgr.get();
            this._netSocket = netSocket;
        }
        const protoMgr = netSocket.protoMgr;
        if (protoMgr == null) {
            throw new Error('ProtoMgr 未装配');
        }
        this._protoMgr = protoMgr;
        await protoMgr.protoCoder.init();
        FW.CacheMgr = CacheMgr.instance;
        await FW.CacheMgr.init();
        this.bindReconnectEvents();
        this.startTick();
        this.startHeartbeat();
    }

    configureReconnectLogin(handler: ReconnectLoginHandler | null): void {
        this._reconnectLoginHandler = handler;
    }

    configureSessionTeardown(handler: (() => void) | null): void {
        this._sessionTeardownHandler = handler;
    }

    private clearSessionSideEffects(): void {
        const handler = this._sessionTeardownHandler;
        if (handler != null) handler();
    }

    configureRecoveryPresenter(presenter: IReconnectRecoveryPresenter | null): void {
        const current = this._recoveryPresenter;
        if (current === presenter) return;
        this._recoveryPresenter = presenter;
        if (current != null) current.dispose();
        if (presenter != null) presenter.present(this._recovery);
    }

    private bindReconnectEvents(): void {
        if (this._reconnectEventsBound) return;
        this._reconnectEventsBound = true;
        NetSocket.msgEventProxy.addListener('trtReconnect', this, this.onTransportDisconnected);
        game.on(Game.EVENT_SHOW, this.onForeground, this);
    }

    private onTransportDisconnected(): void {
        if (this._recovery == null) void this.reconnectAndLogin();
    }

    private onForeground(): void {
        if (this._reconnectLoginHandler == null) return;
        if (!this.isConnected) this.onTransportDisconnected();
        else void this.sendHeartbeat();
    }

    retryReconnect(): void {
        void this.reconnectAndLogin();
    }

    async abandonSessionForLogin(): Promise<boolean> {
        const sessionVersion = this._sessionVersion + 1;
        await this.resetNetState();
        return this._sessionVersion === sessionVersion && !this.destroyed;
    }

    private setRecovery(recovery: ReconnectRecoveryState | null): void {
        this._recovery = recovery;
        const presenter = this._recoveryPresenter;
        if (presenter != null) presenter.present(recovery);
    }

    private async reconnectAndLogin(): Promise<void> {
        const recovery = this._recovery;
        if (recovery === 'reconnecting') return;
        if (recovery != null && recovery.requiresLogin) return;
        const netSocket = this._netSocket;
        const login = this._reconnectLoginHandler;
        if (netSocket == null || login == null) return;
        const sessionVersion = this._sessionVersion;
        const startedAt = Date.now();
        netSocket.pauseBusiness();
        this.setRecovery('reconnecting');
        let result: ReconnectLoginResult = { ok: false };
        let connectedAt: number | null = null;
        try {
            const connected = await netSocket.reconnect();
            if (this._sessionVersion !== sessionVersion) return;
            if (connected) {
                connectedAt = Date.now();
                const reply = await login();
                if (!reply.ok || (netSocket.isSocketConnected && !netSocket.isDisconnect)) result = reply;
            }
        } catch (error) {
            this.error('断线重连失败', error);
        }
        if (this._sessionVersion !== sessionVersion) return;
        const finishedAt = Date.now();
        this.log('断线恢复', {
            connectedMs: (connectedAt ?? finishedAt) - startedAt,
            loginMs: connectedAt == null ? null : finishedAt - connectedAt,
            ok: result.ok,
        });
        if (!result.ok) {
            await netSocket.switchTo(NetStateType.Idle);
            if (this._sessionVersion !== sessionVersion) return;
            this.setRecovery(result);
            return;
        }
        this.setRecovery(null);
        this._heartbeatPending = false;
        netSocket.resumeBusiness();
        const presenter = this._recoveryPresenter;
        if (netSocket.hasUnconfirmedRequests) {
            netSocket.hasUnconfirmedRequests = false;
            if (presenter != null) presenter.notifyRecovered(true);
        }
        NetSocket.msgEventProxy.execute('reconnectSuccessAndLogin');
    }

    async connectServer(host: string, port: number, isWss: boolean = false): Promise<boolean> {
        if (!host || !port) {
            this.error('connectServer 参数非法', host, port);
            return false;
        }
        await this.prepare();
        const netSocket = this._netSocket;
        if (netSocket == null) {
            this.error('connectServer 失败：NetSocket 未创建');
            return false;
        }
        const sessionVersion = this._sessionVersion + 1;
        await this.resetNetState();
        if (this._sessionVersion !== sessionVersion || this.destroyed) return false;
        netSocket.resumeBusiness();
        netSocket.setConnectInfo(host, port, isWss);

        let timer: ReturnType<typeof setTimeout> | null = null;
        const guard = new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), GameNet.CONNECT_TIMEOUT_MS);
        });
        let ok = false;
        try {
            ok = await Promise.race([netSocket.connect(), guard]);
        } finally {
            if (timer != null) {
                clearTimeout(timer);
                timer = null;
            }
        }
        if (this._sessionVersion !== sessionVersion || this.destroyed) return false;
        if (!ok) {
            this.error('连接游戏服失败：' + netSocket.connectUrl);
            await netSocket.switchTo(NetStateType.Idle);
        }
        return ok;
    }

    closeSocket(): void {
        const netSocket = this._netSocket;
        if (netSocket != null) {
            netSocket.closeSocket();
        }
    }

    async resetNetState(): Promise<void> {
        this._sessionVersion += 1;
        this.clearSessionSideEffects();
        this._reconnectLoginHandler = null;
        this._heartbeatPending = false;
        this.setRecovery(null);
        const netSocket = this._netSocket;
        if (netSocket != null) {
            netSocket.pauseBusiness(false);
            netSocket.ClearAllRequest();
            await netSocket.switchTo(NetStateType.Idle);
        }
        CacheMgr.instance.clearAll();
    }

    static sendRequest(
        make: () => unknown,
        options?: IGameRequestOptions,
    ): Promise<GameRequestStatus> & { cancel?: () => void } {
        return sendGameRequest(this.instance, make, options);
    }

    static requestResult<TResponse, TResult>(
        make: ((receive: (response: TResponse) => void) => unknown) | null,
        options: IGameRequestResultOptions<TResponse, TResult>,
    ): CancellableRequest<TResult | null> {
        const events = NetSocket.msgEventProxy;
        const caller = options.caller ?? events.uniqueCaller(options.event);
        const request = sendGameRequestResult(this.instance, make, options, (event, result) => events.execute(event, result));
        if (caller) {
            const unlink = events.addCallerCleanup(caller, () => request.cancel());
            void request.then(unlink, unlink);
        }
        return request;
    }

    request<CmdReqMsg, CmdRspMsg>(
        reqMsg: RequestMsg<CmdReqMsg, CmdRspMsg>,
        options?: IGameRequestOptions,
    ): Promise<GameRequestStatus>;
    request<CmdReqMsg, CmdRspMsg>(
        make: () => RequestMsg<CmdReqMsg, CmdRspMsg>,
        options?: IGameRequestOptions,
    ): Promise<GameRequestStatus>;
    request<CmdReqMsg, CmdRspMsg>(
        reqMsgOrMake: RequestMsg<CmdReqMsg, CmdRspMsg> | (() => RequestMsg<CmdReqMsg, CmdRspMsg>),
        options?: IGameRequestOptions,
    ): Promise<GameRequestStatus> {
        const make = typeof reqMsgOrMake === 'function' ? reqMsgOrMake : () => reqMsgOrMake;
        return sendGameRequest(this, make, options);
    }

    send<CmdReqMsg, CmdRspMsg>(reqMsg: RequestMsg<CmdReqMsg, CmdRspMsg>, needLoading: boolean = true): Promise<boolean> & { cancel?: () => void } {
        return this.pushRequest(reqMsg, needLoading, false);
    }

    sendNow<CmdReqMsg, CmdRspMsg>(reqMsg: RequestMsg<CmdReqMsg, CmdRspMsg>, needLoading: boolean = true): Promise<boolean> & { cancel?: () => void } {
        return this.pushRequest(reqMsg, needLoading, true);
    }

    private pushRequest<CmdReqMsg, CmdRspMsg>(
        reqMsg: RequestMsg<CmdReqMsg, CmdRspMsg>,
        needLoading: boolean,
        sendNow: boolean,
    ): Promise<boolean> & { cancel?: () => void } {
        const netSocket = this._netSocket;
        const protoMgr = this._protoMgr;
        if (netSocket == null || protoMgr == null) {
            this.error('send 失败：网络未初始化');
            return Promise.resolve(false);
        }

        const messageName = reqMsg.getReqMsgProtoName();
        const recoveryLogin = sendNow && this._recovery === 'reconnecting' && messageName === ROLE_LOGIN_MESSAGE;
        if (netSocket.businessPaused && !recoveryLogin) return Promise.resolve(false);
        if (messageName !== NetSocket.heartbeatMsgName && messageName !== ROLE_LOGIN_MESSAGE) {
            this.log('sending: ', messageName, reqMsg.cmdReqMsg, 'loading', needLoading);
        }
        if (FW.ignoreShowloadingNet.indexOf(messageName) !== -1) {
            needLoading = false;
        }

        let request: NetworkRequest<CmdReqMsg, CmdRspMsg> | null = null;
        try {
            const data = this.createCmdClientData(messageName, reqMsg.cmdReqMsg);
            if (data == null) {
                this.error('协议编码失败：' + messageName);
                return Promise.resolve(false);
            }
            request = new NetworkRequest<CmdReqMsg, CmdRspMsg>();
            request.packageRequest(this._clientIndex, data, reqMsg, needLoading, this.callbackOwners);
            request.allowRetry = request.allowRetry && RETRYABLE_MESSAGES.has(messageName);
            const pending = request.promise;
            const isOK = netSocket.addNetworkRequest(request, sendNow, recoveryLogin);
            if (!isOK) {
                this.error('send add fail: ' + request.messageName + ' ' + request.index);
            }
            return pending;
        } catch (error) {
            request?.cancel();
            this.error('发送异常：' + messageName, error);
            return Promise.resolve(false);
        }
    }

    private createCmdClientData(messageName: string, param: unknown): Uint8Array | null {
        const protoMgr = this._protoMgr;
        if (protoMgr == null) {
            return null;
        }
        const messageId = protoMgr.getMessageId(messageName);
        if (!messageId) {
            this.error('不存在协议 ' + messageName + '：MessageId 中没定义');
            return null;
        }
        const data = protoMgr.encode(messageName, param == null ? {} : param);
        this._clientIndex = this._clientIndex + 1;
        const clientCmdData: ClientCmdData = {
            messageId: messageId,
            clientIndex: this._clientIndex,
            data: data,
            appendData: null,
        };
        return protoMgr.encode('ClientCmdData', clientCmdData);
    }

    addEvent(name: string, caller: object, listener: Function): void {
        NetSocket.msgEventProxy.addListener(name, caller, listener);
    }

    removeEvent(name: string, caller: object, listener: Function): void {
        NetSocket.msgEventProxy.removeListener(name, caller, listener);
    }

    removeCallerEvent(caller: object): void {
        this.removeCaller(caller);
    }

    removeCaller(caller: object): void {
        NetSocket.msgEventProxy.removeCallerListener(caller);
    }

    get callbackOwners() {
        return NetSocket.msgEventProxy;
    }

    update(deltaSeconds: number): void {
        const netSocket = this._netSocket;
        if (netSocket != null) {
            netSocket.update(deltaSeconds * MS_PER_SECOND);
        }
    }

    private startTick(): void {
        if (this._ticking) return;
        this._ticking = true;
        const handler = () => {
            this.update(game.deltaTime);
        };
        this._tickHandler = handler;
        director.on(Director.EVENT_AFTER_UPDATE, handler);
    }

    private stopTick(): void {
        const handler = this._tickHandler;
        if (!this._ticking || handler == null) return;
        director.off(Director.EVENT_AFTER_UPDATE, handler);
        this._tickHandler = null;
        this._ticking = false;
    }

    private startHeartbeat(): void {
        if (this._heartbeatTimer != null) return;
        NetSocket.msgEventProxy.addListener(
            NetSocket.heartbeatMsgRspName, this, this.onHeartbeatRsp);
        const loop = (): void => {
            this._heartbeatTimer = setTimeout(loop, GameNet.HEARTBEAT_INTERVAL_MS);
            void this.sendHeartbeat();
        };
        this._heartbeatTimer = setTimeout(loop, GameNet.HEARTBEAT_INTERVAL_MS);
    }

    private onHeartbeatRsp(): void {
        this._heartbeatPending = false;
    }

    private async sendHeartbeat(): Promise<void> {
        if (this._heartbeatPending || !this.isConnected) return;
        this._heartbeatPending = true;
        try {
            const ok = await this.sendNow(new RequestHeartbeat({}), false);
            if (!ok) this._heartbeatPending = false;
        } catch {
            this._heartbeatPending = false;
        }
    }

    private stopHeartbeat(): void {
        if (this._heartbeatTimer != null) {
            clearTimeout(this._heartbeatTimer);
            this._heartbeatTimer = null;
        }
        NetSocket.msgEventProxy.removeListener(
            NetSocket.heartbeatMsgRspName, this, this.onHeartbeatRsp);
        this._heartbeatPending = false;
    }

    destroy(): void {
        this._sessionVersion += 1;
        this.clearSessionSideEffects();
        this._recovery = null;
        const presenter = this._recoveryPresenter;
        this._recoveryPresenter = null;
        if (presenter != null) presenter.dispose();
        this.stopTick();
        this.stopHeartbeat();
        if (this._reconnectEventsBound) {
            NetSocket.msgEventProxy.removeListener('trtReconnect', this, this.onTransportDisconnected);
            game.off(Game.EVENT_SHOW, this.onForeground, this);
            this._reconnectEventsBound = false;
        }
        const netSocket = this._netSocket;
        if (netSocket != null) {
            netSocket.destroy();
            this._netSocket = null;
        }
        this._reconnectLoginHandler = null;
        this._protoMgr = null;
        this._prepareTask = null;
        this._clientIndex = 0;
        if (GameNet._instance === this) GameNet._instance = null;
        super.destroy();
    }
}