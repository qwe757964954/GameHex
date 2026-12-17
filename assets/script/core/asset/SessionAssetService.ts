import type { AssetService } from './AssetService';

export interface SessionLoadProgress {
    readonly completed: number;
    readonly total: number;
    readonly ratio: number;
    readonly message: string;
}

export interface ISessionWarmupProgress {
    readonly completed: number;
    readonly total: number;
    readonly parsed: number;
    readonly cached: number;
    readonly pinned?: number;
}

export interface ISessionWarmupPlanResult {
    readonly downloads: readonly string[];
    readonly parsePaths: ReadonlySet<string>;
}

export interface ISessionWarmupPlan {
    resolve(): Promise<ISessionWarmupPlanResult>;
    isPinned(path: string): boolean;
}

export interface SessionAssetService {
    readonly ready: boolean;
    readonly warmupProgress?: ISessionWarmupProgress;
    readonly reusableAssets?: AssetService;
    warmupBattle?(): Promise<void>;
    prepare(onProgress?: (progress: SessionLoadProgress) => void): Promise<void>;
    warmup?(): Promise<void>;
    pauseWarmup?(): void;
    clear(): void;
}
