export interface ConfigService {
    initialize(): Promise<void>;
    getTable<T = unknown>(name: string): Promise<readonly T[]>;
}
