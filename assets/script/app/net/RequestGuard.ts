/**
 * 网络请求的通用守卫工具，纯函数、零引擎依赖，Node 单测可直接 import。
 */
import { ResourceScope } from '../../core/asset/ResourceScope';
import { NetRequestStatus } from '../../core/types/NetResult';
import { toCount, toIdString, toPositiveInt } from '../../core/value/Coerce';
import { WRITE_TIMEOUT_MS } from './Timeouts';

export { NetRequestStatus, toCount, toIdString, toPositiveInt };

/** 网络发送端口（不依赖 GameNet，便于 Node 单测注入）。 */
export interface IGameSendPort {
    readonly isConnected: boolean;
    send(message: unknown, cache: boolean): Promise<boolean>;
}

/** 支持按宿主统一注销的网络端口（供会话级发送器使用）。 */
export interface IScopedNetPort extends IGameSendPort {
    removeCaller(caller: object): void;
}

/** 网络请求三态；与 `core/types/NetResult` 同口径。 */
export type GameRequestStatus = NetRequestStatus;
export type CancellableRequest<T> = Promise<T> & { cancel(): void };

/** 会话级请求四态：明确区分服务端 `CmdTips` 拒单（`rejected`）与未发/未确认。 */
export enum ScopedRequestStatus {
    Ok = 'ok',
    Rejected = 'rejected',
    Offline = 'offline',
    Unconfirmed = 'unconfirmed',
}

export type ScopedRequestOutcome<TResponse = unknown> =
    | { readonly status: ScopedRequestStatus.Ok; readonly response: TResponse }
    | { readonly status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok> };

export interface IScopedRequestMessage {
    allowRetry: boolean;
    canSend: (() => boolean) | null;
    fErrorCallback: Function;
}

export interface IScopedRequestOptions {
    readonly timeoutMs?: number;
    readonly expiresMs?: number;
    readonly tag?: string;
    readonly allowRetry?: boolean;
    /** 单次请求结束后立即注销宿主（如串行榜单查询在超时的情况下立即释放底层挂起项）。 */
    readonly releaseCallerOnSettled?: boolean;
    readonly onBlock?: (status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok>, failure: string | null) => void;
}

export interface IScopedNetSenderOptions {
    readonly name?: string;
    readonly scope?: ResourceScope;
    readonly isAlive?: () => boolean;
}

/**
 * 绑定会话作用域的网络请求发送器。
 *
 * 将宿主存活检查、`canSend` 有效期、`fErrorCallback` 四态归类与释放时唯一一次 `removeCaller`
 * 收口到同一处，业务网关只需保留协议构造与入参校验。
 */
export class ScopedNetSender {
    readonly scope: ResourceScope;
    private readonly isAlive: () => boolean;

    constructor(
        private readonly net: () => IScopedNetPort,
        private readonly caller: object,
        options?: IScopedNetSenderOptions,
    ) {
        this.scope = options?.scope ?? new ResourceScope(options?.name ?? 'scoped-net');
        this.isAlive = options?.isAlive ?? (() => true);
        this.scope.defer(() => {
            this.net().removeCaller(this.caller);
        });
    }

    get disposed(): boolean {
        return this.scope.disposed;
    }

    get alive(): boolean {
        return !this.scope.disposed && this.isAlive();
    }

    dispose(): void {
        this.scope.dispose();
    }

    async send<TResponse = unknown>(
        make: (receive: (response: TResponse) => void) => IScopedRequestMessage,
        options?: IScopedRequestOptions,
    ): Promise<ScopedRequestOutcome<TResponse>> {
        if (this.scope.disposed) {
            options?.onBlock?.(ScopedRequestStatus.Offline, 'disposed');
            return { status: ScopedRequestStatus.Offline };
        }
        if (!this.isAlive()) {
            options?.onBlock?.(ScopedRequestStatus.Offline, 'owner_switched');
            return { status: ScopedRequestStatus.Offline };
        }
        let response: TResponse | null = null;
        let hasResponse = false;
        let failure: string | null = null;
        const request = make((rsp) => {
            response = rsp;
            hasResponse = true;
        });
        const timeoutMs = options?.timeoutMs ?? WRITE_TIMEOUT_MS;
        const expiresMs = options?.expiresMs;
        if (expiresMs !== undefined) {
            const expiresAt = Date.now() + expiresMs;
            request.canSend = () => !this.scope.disposed && this.isAlive() && Date.now() < expiresAt;
        } else {
            request.canSend = () => !this.scope.disposed && this.isAlive();
        }
        if (options?.allowRetry !== undefined) {
            request.allowRetry = options.allowRetry;
        }
        // 传输层失败原因（server_error / timeout / cancelled / send fail）在 onReject 时先回填再 resolve(false)。
        request.fErrorCallback = (reason: string | null): void => {
            failure = reason;
        };
        const net = this.net();
        let status: GameRequestStatus;
        try {
            status = await sendGameRequest(net, () => request, { timeoutMs, tag: options?.tag });
        } finally {
            if (options?.releaseCallerOnSettled) {
                net.removeCaller(this.caller);
            }
        }
        if (status === NetRequestStatus.Offline) {
            options?.onBlock?.(ScopedRequestStatus.Offline, 'offline');
            return { status: ScopedRequestStatus.Offline };
        }
        if (this.scope.disposed || !this.isAlive()) {
            if (failure === 'cancelled' || failure === 'send fail') {
                options?.onBlock?.(ScopedRequestStatus.Offline, failure);
                return { status: ScopedRequestStatus.Offline };
            }
            options?.onBlock?.(ScopedRequestStatus.Unconfirmed, failure ?? 'owner_changed');
            return { status: ScopedRequestStatus.Unconfirmed };
        }
        if (failure === 'server_error') {
            options?.onBlock?.(ScopedRequestStatus.Rejected, failure);
            return { status: ScopedRequestStatus.Rejected };
        }
        if (status !== NetRequestStatus.Ok) {
            if (failure === 'cancelled' || failure === 'send fail') {
                options?.onBlock?.(ScopedRequestStatus.Offline, failure);
                return { status: ScopedRequestStatus.Offline };
            }
            options?.onBlock?.(ScopedRequestStatus.Unconfirmed, failure);
            return { status: ScopedRequestStatus.Unconfirmed };
        }
        if (!hasResponse) {
            options?.onBlock?.(ScopedRequestStatus.Unconfirmed, 'missing_response');
            return { status: ScopedRequestStatus.Unconfirmed };
        }
        return { status: ScopedRequestStatus.Ok, response: response as TResponse };
    }
}

export interface IGameRequestOptions {
    readonly timeoutMs?: number;
    readonly tag?: string;
}

export interface IGameRequestResultOptions<TResponse, TResult> extends IGameRequestOptions {
    readonly event: string;
    readonly decode: (response: TResponse) => TResult | null;
    /**
     * 结果发布前的传输层结论：`server_error` 表示服务端已用 `CmdTips` 提示过原因。
     *
     * 业务层据此区分「服务端拒绝」与「超时 / 离线」——前者不再补客户端失败文案。
     * 与 `publish` 同一次同步调用栈，回调里写入的状态在事件处理器里立即可读。
     */
    readonly onFailure?: (failure: string | null) => void;
}

/** 主动取消会结束等待，并阻止该请求发布结果。 */
export function sendGameRequestResult<TResponse, TResult>(
    net: IGameSendPort,
    make: ((receive: (response: TResponse) => void) => unknown) | null,
    options: IGameRequestResultOptions<TResponse, TResult>,
    publish: (event: string, result: TResult | null) => void,
): CancellableRequest<TResult | null> {
    let cancelled = false;
    let response: TResponse | null = null;
    let failure: string | null = null;
    const status: Promise<GameRequestStatus> & { cancel?: () => void } = make
        ? sendGameRequest(net, () => {
            const message = make(value => { response = value; });
            // 传输层失败原因（server_error / timeout / cancelled / send fail）在 onReject 时先回填再 resolve(false)。
            if (message !== null && typeof message === 'object') {
                (message as { fErrorCallback?: (reason: string | null) => void }).fErrorCallback = (reason) => {
                    failure = reason;
                };
            }
            return message;
        }, options)
        : Promise.resolve(NetRequestStatus.Failed);
    const result = status.then(outcome => {
        if (cancelled) return null;
        let value: TResult | null = null;
        try {
            if (outcome === NetRequestStatus.Ok && response !== null) value = options.decode(response);
        } catch (error) {
            console.warn(`[${options.tag ?? 'Request'}] 响应解析失败`, error);
        }
        try {
            options.onFailure?.(failure);
        } catch (error) {
            console.error(`[${options.tag ?? 'Request'}] 失败原因处理异常`, error);
        }
        try {
            publish(options.event, value);
        } catch (error) {
            console.error(`[${options.tag ?? 'Request'}] 响应事件处理失败`, error);
        }
        return value;
    });
    return Object.assign(result, { cancel() {
        cancelled = true;
        status.cancel?.();
    } });
}

/**
 * 统一「离线判定 → 发送 → 硬超时 → 三态」壳；响应回调仍由 `make()` 创建的消息对象持有。
 * 超时默认 5000ms（写请求口径）；读请求传 `timeoutMs`。
 */
export function sendGameRequest(
    net: IGameSendPort,
    make: () => unknown,
    options?: IGameRequestOptions,
): Promise<GameRequestStatus> & { cancel?: () => void } {
    // strict 关闭、运行时仍可能被 JS 侧传进空值，这里的 `?.` 是运行期防御，不是类型兜底。
    if (!net?.isConnected) return Promise.resolve(NetRequestStatus.Offline);
    try {
        const sent = withTimeout(
            net.send(make(), false),
            options?.timeoutMs ?? WRITE_TIMEOUT_MS,
            () => false,
        );
        return Object.assign(sent.then((ok): GameRequestStatus => ok === true ? NetRequestStatus.Ok : NetRequestStatus.Failed), { cancel: sent.cancel });
    } catch (error) {
        console.warn(`[${options?.tag ?? 'Request'}] 请求失败`, error);
        return Promise.resolve(NetRequestStatus.Failed);
    }
}

/**
 * 给一个 Promise 兜**硬超时**：`ms` 内没兑现就用 `fallback()` 顶上，**保证一定兑现**。
 *
 * 为什么必须有它：`GameNet.send` 只在「收到回包」或「断线」时兑现
 * （断线或退出时，网络层也会清理在途或排队请求），
 * **没有按请求的超时** —— 服务端不认识某条消息、干脆不回应时，那个 Promise 会**永远悬着**。
 * 更常见的一种是：协议只加了 message 定义、**没登记 MessageId**，`GameNet` 虽然会 reject，
 * 但 reject 之前已经打过日志；调用方若不是每个分支都 catch，整条流程就卡住。
 *
 * 超时会取消支持 cancel 的请求，释放业务回调；普通 Promise 只结束等待。
 */
export function withTimeout<T>(promise: Promise<T> & { cancel?: () => void }, ms: number, fallback: () => T): CancellableRequest<T> {
    let cancel: () => void;
    const result = new Promise<T>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = (value: T): void => {
            if (settled) return;
            settled = true;
            if (timer !== null) clearTimeout(timer);
            resolve(value);
        };
        cancel = (): void => {
            if (settled) return;
            promise.cancel?.();
            finish(fallback());
        };
        timer = setTimeout(cancel, Math.max(0, ms));
        void promise.then(finish, cancel);
    });
    return Object.assign(result, { cancel });
}
