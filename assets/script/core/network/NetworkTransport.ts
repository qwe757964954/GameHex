export interface NetworkRequest {
    readonly url: string;
    readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly timeoutMs?: number;
    /** 有副作用的旧 GET 接口不能在直连结果未知时通过代理重放。 */
    readonly allowProxyFallback?: boolean;
}

export interface NetworkTransport {
    requestJson<T = unknown>(request: NetworkRequest): Promise<T>;
}
