export interface NetworkRequest {
    readonly url: string;
    readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly timeoutMs?: number;
}

export interface NetworkTransport {
    requestJson<T = unknown>(request: NetworkRequest): Promise<T>;
}
