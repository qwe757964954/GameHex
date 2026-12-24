import { NetFailureReason, NetRequestStatus } from '../../core/types/NetResult';
import { isUInt32, toCount, toIdString, toPositiveInt } from '../../core/value/Coerce';
import { WRITE_TIMEOUT_MS } from './Timeouts';

export { isUInt32, NetFailureReason, NetRequestStatus, toCount, toIdString, toPositiveInt };

export interface IGameSendPort {
    readonly isConnected: boolean;
    send(message: unknown, needLoading: boolean): Promise<boolean>;
}

export type GameRequestStatus = NetRequestStatus;
export type CancellableRequest<T> = Promise<T> & { cancel(): void };

export interface IGameRequestOptions {
    readonly timeoutMs?: number;
    readonly tag?: string;
}

export interface IGameRequestResultOptions<TResponse, TResult> extends IGameRequestOptions {
    readonly event: string;
    readonly caller?: object;
    readonly decode: (response: TResponse) => TResult | null;
    readonly onFailure?: (failure: NetFailureReason | null) => void;
}

interface IErrorNotifiable {
    fErrorCallback?: (reason: NetFailureReason | null) => void;
}

export function sendGameRequestResult<TResponse, TResult>(
    net: IGameSendPort,
    make: ((receive: (response: TResponse) => void) => unknown) | null,
    options: IGameRequestResultOptions<TResponse, TResult>,
    publish: (event: string, result: TResult | null) => void,
): CancellableRequest<TResult | null> {
    let cancelled = false;
    let response: TResponse | null = null;
    let failure: NetFailureReason | null = null;
    const status: Promise<GameRequestStatus> & { cancel?: () => void } = make
        ? sendGameRequest(net, () => {
            const message = make(value => { response = value; });
            if (message !== null && typeof message === 'object') {
                (message as IErrorNotifiable).fErrorCallback = (reason) => {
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

export function sendGameRequest(
    net: IGameSendPort,
    make: () => unknown,
    options?: IGameRequestOptions,
): Promise<GameRequestStatus> & { cancel?: () => void } {
    if (!net.isConnected) return Promise.resolve(NetRequestStatus.Offline);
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