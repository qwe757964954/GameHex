import { ResourceScope } from '../../core/asset/ResourceScope';
import { NetFailureReason, NetRequestStatus } from '../../core/types/NetResult';
import { sendGameRequest, type IGameSendPort } from './RequestGuard';
import { WRITE_TIMEOUT_MS } from './Timeouts';

export { NetFailureReason, NetRequestStatus };

export interface IScopedNetPort extends IGameSendPort {
    removeCaller(caller: object): void;
}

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
    fErrorCallback: (reason: NetFailureReason | null) => void;
}

export interface IScopedRequestOptions {
    readonly timeoutMs?: number;
    readonly expiresMs?: number;
    readonly tag?: string;
    readonly allowRetry?: boolean;
    readonly releaseCallerOnSettled?: boolean;
    readonly onBlock?: (status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok>, failure: NetFailureReason | null) => void;
}

export interface IScopedNetSenderOptions {
    readonly name?: string;
    readonly scope?: ResourceScope;
    readonly isAlive?: () => boolean;
}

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
            options?.onBlock?.(ScopedRequestStatus.Offline, NetFailureReason.Disposed);
            return { status: ScopedRequestStatus.Offline };
        }
        const net = this.net();
        let response: TResponse | null = null;
        let hasResponse = false;
        let failure: NetFailureReason | null = null;
        try {
            if (!this.isAlive()) {
                options?.onBlock?.(ScopedRequestStatus.Offline, NetFailureReason.OwnerSwitched);
                return { status: ScopedRequestStatus.Offline };
            }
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
            request.fErrorCallback = (reason: NetFailureReason | null): void => {
                failure = reason;
            };
            if (!net.isConnected) {
                options?.onBlock?.(ScopedRequestStatus.Offline, NetFailureReason.Offline);
                return { status: ScopedRequestStatus.Offline };
            }
            const status = await sendGameRequest(net, () => request, { timeoutMs, tag: options?.tag });
            if (status === NetRequestStatus.Offline) {
                options?.onBlock?.(ScopedRequestStatus.Offline, NetFailureReason.Offline);
                return { status: ScopedRequestStatus.Offline };
            }
            if (this.scope.disposed || !this.isAlive()) {
                if (failure === NetFailureReason.Cancelled || failure === NetFailureReason.SendFail) {
                    options?.onBlock?.(ScopedRequestStatus.Offline, failure);
                    return { status: ScopedRequestStatus.Offline };
                }
                options?.onBlock?.(ScopedRequestStatus.Unconfirmed, failure ?? NetFailureReason.OwnerChanged);
                return { status: ScopedRequestStatus.Unconfirmed };
            }
            if (failure === NetFailureReason.ServerError) {
                options?.onBlock?.(ScopedRequestStatus.Rejected, failure);
                return { status: ScopedRequestStatus.Rejected };
            }
            if (status !== NetRequestStatus.Ok) {
                if (failure === NetFailureReason.Cancelled || failure === NetFailureReason.SendFail) {
                    options?.onBlock?.(ScopedRequestStatus.Offline, failure);
                    return { status: ScopedRequestStatus.Offline };
                }
                options?.onBlock?.(ScopedRequestStatus.Unconfirmed, failure);
                return { status: ScopedRequestStatus.Unconfirmed };
            }
            if (!hasResponse) {
                options?.onBlock?.(ScopedRequestStatus.Unconfirmed, NetFailureReason.MissingResponse);
                return { status: ScopedRequestStatus.Unconfirmed };
            }
            return { status: ScopedRequestStatus.Ok, response: response as TResponse };
        } finally {
            if (options?.releaseCallerOnSettled && !this.scope.disposed) {
                net.removeCaller(this.caller);
            }
        }
    }
}