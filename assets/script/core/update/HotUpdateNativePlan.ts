import { HOT_UPDATE_NATIVE_SCHEMA_VERSION, HotUpdatePlatform, type IHotUpdateNativePlan } from './HotUpdateTypes';
import {
    assertRemoteUrl, compareVersion, RELEASE_ID_PATTERN, SUPPORTED_PLATFORMS,
    requireObject, requireString as requireUntrimmedString,
} from './HotUpdateManifest';

export function isNativeHotUpdatePlatform(platform: HotUpdatePlatform): boolean {
    return platform === HotUpdatePlatform.Android || platform === HotUpdatePlatform.Ios;
}

function requireString(value: unknown, name: string): string {
    return requireUntrimmedString(value, name).trim();
}

function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function normalizeBaseUrl(value: string): string {
    return value.replace(/\/+$/, '') + '/';
}

export function parseNativeHotUpdatePlan(
    value: unknown,
    expectedPlatform: HotUpdatePlatform,
    expectedChannel: string,
    allowHttpForLocalDebug = false,
): IHotUpdateNativePlan {
    const input = requireObject(value, 'latest.json');
    if (input.schemaVersion !== HOT_UPDATE_NATIVE_SCHEMA_VERSION) {
        throw new Error(
            `latest.json schemaVersion 不支持原生热更：期望 ${HOT_UPDATE_NATIVE_SCHEMA_VERSION}，实际 ${String(input.schemaVersion)}`,
        );
    }
    const releaseId = requireString(input.releaseId, 'latest.releaseId');
    if (!RELEASE_ID_PATTERN.test(releaseId)) throw new Error('latest.releaseId 格式非法');

    const platform = requireString(input.platform, 'latest.platform') as HotUpdatePlatform;
    if (!SUPPORTED_PLATFORMS.has(platform) || platform !== expectedPlatform) {
        throw new Error(`latest 平台不匹配：期望 ${expectedPlatform}，实际 ${platform}`);
    }
    const channel = requireString(input.channel, 'latest.channel');
    if (channel !== expectedChannel) throw new Error(`latest 渠道不匹配：期望 ${expectedChannel}，实际 ${channel}`);

    const packageUrl = normalizeBaseUrl(requireString(input.packageUrl, 'latest.packageUrl'));
    assertRemoteUrl(packageUrl, 'latest.packageUrl', allowHttpForLocalDebug);

    const remoteManifestUrl = requireString(input.remoteManifestUrl, 'latest.remoteManifestUrl');
    assertRemoteUrl(remoteManifestUrl, 'latest.remoteManifestUrl', allowHttpForLocalDebug);
    const remoteVersionUrl = optionalString(input.remoteVersionUrl);
    if (remoteVersionUrl) assertRemoteUrl(remoteVersionUrl, 'latest.remoteVersionUrl', allowHttpForLocalDebug);

    const rolloutPercentage = input.rolloutPercentage == null ? undefined : Number(input.rolloutPercentage);
    if (rolloutPercentage != null && (!Number.isFinite(rolloutPercentage) || rolloutPercentage < 0 || rolloutPercentage > 100)) {
        throw new Error('latest.rolloutPercentage 必须在 0 到 100 之间');
    }

    return {
        schemaVersion: HOT_UPDATE_NATIVE_SCHEMA_VERSION,
        releaseId,
        platform,
        channel,
        minClientVersion: requireString(input.minClientVersion, 'latest.minClientVersion'),
        packageUrl,
        remoteManifestUrl,
        remoteVersionUrl,
        projectManifestSha256: optionalString(input.projectManifestSha256),
        versionManifestSha256: optionalString(input.versionManifestSha256),
        rolloutPercentage,
        rolloutSalt: optionalString(input.rolloutSalt),
        signature: optionalString(input.signature),
        keyId: optionalString(input.keyId),
    };
}

export function parseReleaseStamp(value: string): number | null {
    const match = /^(\d{8})-(\d{6})/.exec(value.trim());
    if (!match) return null;
    const stamp = Number(`${match[1]}${match[2]}`);
    return Number.isSafeInteger(stamp) ? stamp : null;
}

export function compareReleaseVersion(left: string, right: string): number {
    if (left === right) return 0;
    const leftStamp = parseReleaseStamp(left);
    const rightStamp = parseReleaseStamp(right);
    if (leftStamp !== null && rightStamp !== null) {
        return leftStamp === rightStamp ? 0 : leftStamp > rightStamp ? 1 : -1;
    }
    const numeric = compareVersion(left, right);
    if (numeric !== 0) return numeric;
    if (DOTTED_VERSION_PATTERN.test(left) && DOTTED_VERSION_PATTERN.test(right)) return 0;
    return left > right ? 1 : -1;
}

const DOTTED_VERSION_PATTERN = /^\d+(?:\.\d+)*$/;

export function prependSearchPaths(current: readonly string[], prepend: readonly string[]): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    const append = (path: string) => {
        if (!path || seen.has(path)) return;
        seen.add(path);
        result.push(path);
    };
    for (let index = 0; index < prepend.length; index += 1) append(prepend[index]);
    for (let index = 0; index < current.length; index += 1) append(current[index]);
    return result;
}

export function resolveNativeStorageDirName(config: {
    nativeStorageDir?: string;
    channel: string;
}): string {
    const explicit = config.nativeStorageDir?.trim();
    if (explicit) return explicit;
    const channel = config.channel.trim() || 'dev';
    return `hotupdate-${channel}`;
}
