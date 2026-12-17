import type { NetworkTransport } from '../network/NetworkTransport';

export const HOT_UPDATE_SCHEMA_VERSION = 1;

export const HOT_UPDATE_NATIVE_SCHEMA_VERSION = 2;

export enum HotUpdatePlatform {
    Web = 'web',
    Wechat = 'wechat',
    Douyin = 'douyin',
    Android = 'android',
    Ios = 'ios',
}

export enum BundleRequiredAt {
    Startup = 'startup',
    Login = 'login',
    Main = 'main',
    Battle = 'battle',
    OnDemand = 'onDemand',
}

export interface IHotUpdateBundleDescriptor {
    readonly url: string;
    readonly version: string;
    readonly requiredAt?: BundleRequiredAt;
    readonly dependencies?: readonly string[];
    readonly size?: number;
}

export interface IHotUpdateManifest {
    readonly schemaVersion: number;
    readonly releaseId: string;
    readonly platform: HotUpdatePlatform;
    readonly channel: string;
    readonly minClientVersion: string;
    readonly createdAt?: string;
    readonly bundles: Readonly<Record<string, IHotUpdateBundleDescriptor>>;
}

export interface IHotUpdateReleasePointer {
    readonly schemaVersion: number;
    readonly releaseId: string;
    readonly manifestUrl: string;
    readonly manifestSha256?: string;
    readonly signature?: string;
    readonly keyId?: string;
    readonly rolloutPercentage?: number;
    readonly rolloutSalt?: string;
}

export interface IHotUpdateConfig {
    readonly enabled: boolean;
    readonly enabledPlatforms: readonly HotUpdatePlatform[];
    readonly channel: string;
    readonly clientVersion: string;
    readonly latestUrlTemplate: string;
    readonly startupBundles: readonly string[];
    readonly requestTimeoutMs: number;
    readonly allowHttpForLocalDebug: boolean;
    readonly allowUnsignedManifests: boolean;
    readonly requireRemoteOnFirstInstall: boolean;
    readonly platformOverride?: HotUpdatePlatform;
    readonly nativeStorageDir?: string;
    readonly nativeMaxConcurrentTask?: number;
    readonly nativeVersionCompare?: NativeVersionCompareMode;
    readonly localManifestPath?: string;
    readonly nativeRestartDelayMs?: number;
}

export enum NativeVersionCompareMode {
    ReleaseStamp = 'release-stamp',
    Strict = 'strict',
}

export interface IHotUpdateStoredState {
    readonly activeManifest?: IHotUpdateManifest;
    readonly previousManifest?: IHotUpdateManifest;
    readonly clientId: string;
}

export enum HotUpdatePhase {
    Idle = 'idle',
    Checking = 'checking',
    Validating = 'validating',
    LoadingBundles = 'loading-bundles',
    Applying = 'applying',
    RollingBack = 'rolling-back',
    Done = 'done',
    Failed = 'failed',
}

export interface IHotUpdateProgress {
    readonly phase: HotUpdatePhase;
    readonly message: string;
    readonly completed?: number;
    readonly total?: number;
    readonly bundle?: string;
}

export enum HotUpdateResultStatus {
    Disabled = 'disabled',
    UpToDate = 'up-to-date',
    Applied = 'applied',
    RolloutDeferred = 'rollout-deferred',
    Degraded = 'degraded',
    MandatoryClientUpdate = 'mandatory-client-update',
    FatalIntegrityError = 'fatal-integrity-error',
}

export interface IHotUpdateResult {
    readonly status: HotUpdateResultStatus;
    readonly canContinue: boolean;
    readonly message: string;
    readonly releaseId?: string;
    readonly error?: unknown;
}

export interface IHotUpdateStore {
    read(): IHotUpdateStoredState;
    commit(manifest: IHotUpdateManifest): IHotUpdateStoredState;
}

export interface IHotUpdateBundleRuntime {
    apply(
        manifest: IHotUpdateManifest,
        startupBundles: readonly string[],
        onProgress?: (progress: IHotUpdateProgress) => void,
    ): Promise<void>;
}

export interface IHotUpdateManifestVerifier {
    verify(pointer: IHotUpdateReleasePointer, manifest: IHotUpdateManifest): Promise<boolean>;
}

export interface IHotUpdateManagerDependencies {
    readonly network: NetworkTransport;
    readonly store: IHotUpdateStore;
    readonly runtime: IHotUpdateBundleRuntime;
    readonly verifier: IHotUpdateManifestVerifier;
    readonly platform: HotUpdatePlatform;
    readonly now?: () => number;
}

export interface IHotUpdateNativePlan {
    readonly schemaVersion: number;
    readonly releaseId: string;
    readonly platform: HotUpdatePlatform;
    readonly channel: string;
    readonly minClientVersion: string;
    readonly packageUrl: string;
    readonly remoteManifestUrl: string;
    readonly remoteVersionUrl?: string;
    readonly projectManifestSha256?: string;
    readonly versionManifestSha256?: string;
    readonly rolloutPercentage?: number;
    readonly rolloutSalt?: string;
    readonly signature?: string;
    readonly keyId?: string;
}

export enum NativeHotUpdateStatus {
    Disabled = 'disabled',
    UpToDate = 'up-to-date',
    RestartRequired = 'restart-required',
    Deferred = 'deferred',
    MandatoryClientUpdate = 'mandatory-client-update',
    Failed = 'failed',
    IntegrityError = 'integrity-error',
}

export interface INativeHotUpdateResult {
    readonly status: NativeHotUpdateStatus;
    readonly canContinue: boolean;
    readonly message: string;
    readonly releaseId?: string;
    readonly error?: unknown;
}

export enum NativeHotUpdatePhase {
    Checking = 'checking',
    Validating = 'validating',
    Downloading = 'downloading',
    Applying = 'applying',
    Done = 'done',
    Failed = 'failed',
}

export interface INativeHotUpdateProgress {
    readonly phase: NativeHotUpdatePhase;
    readonly message: string;
    readonly percent?: number;
    readonly percentByFile?: number;
    readonly downloadedBytes?: number;
    readonly totalBytes?: number;
    readonly downloadedFiles?: number;
    readonly totalFiles?: number;
}
