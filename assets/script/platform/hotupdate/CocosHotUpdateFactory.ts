import type { NetworkTransport } from '../../core/network/NetworkTransport';
import { HotUpdatePlatform } from '../../core/update/HotUpdateTypes';
import type { IHotUpdateConfig, IHotUpdateManagerDependencies, IHotUpdateNativePlan } from '../../core/update/HotUpdateTypes';
import { EngineMain } from '../../engine/EngineMain';
import { CocosBundleRuntime } from './CocosBundleRuntime';
import { CocosHotUpdateStore } from './CocosHotUpdateStore';
import { CocosManifestVerifier } from './CocosManifestVerifier';
import { CocosNativeHotUpdateHost } from './NativeHotUpdateHost';
import { NativeHotUpdateRuntime } from './NativeHotUpdateRuntime';

/** 产出热更编排器所需的平台适配器集合，不装配编排器本身；编排器属 app 层，platform 只实现 core 端口。 */
export function createCocosHotUpdateDependencies(
    network: NetworkTransport,
    config: IHotUpdateConfig,
): IHotUpdateManagerDependencies {
    return {
        network,
        store: new CocosHotUpdateStore(),
        runtime: new CocosBundleRuntime(),
        verifier: new CocosManifestVerifier(config.allowUnsignedManifests),
        platform: config.platformOverride ?? detectHotUpdatePlatform(),
    };
}

/**
 * 原生全构建目录热更（官方 native.AssetsManager 方案），只在 Android/iOS 生效。
 * Web 与小游戏走上一条远程 Bundle 路径，解决的是包体而非脚本热更。
 */
export function createNativeHotUpdateRuntime(
    network: NetworkTransport,
    config: IHotUpdateConfig,
): NativeHotUpdateRuntime {
    const store = new CocosHotUpdateStore();
    return new NativeHotUpdateRuntime({
        network,
        host: new CocosNativeHotUpdateHost(),
        platform: config.platformOverride ?? detectHotUpdatePlatform(),
        clientId: () => store.read().clientId,
        verifySignature: createSignatureVerifier(config),
    });
}

/** 原生路径验签改为只校验 latest.json：v1 校验 pointer+manifest 两份，project.manifest 由引擎自己拉。 */
function createSignatureVerifier(
    config: IHotUpdateConfig,
): ((plan: IHotUpdateNativePlan) => Promise<boolean>) | undefined {
    type VerifyHook = (payload: string, signature: string, keyId?: string) => boolean | Promise<boolean>;
    const hook = (globalThis as { __CITY1001_VERIFY_HOT_UPDATE__?: VerifyHook }).__CITY1001_VERIFY_HOT_UPDATE__;
    if (!hook) return undefined;
    return async (plan) => {
        if (!plan.signature) return config.allowUnsignedManifests;
        const payload = JSON.stringify({
            schemaVersion: plan.schemaVersion,
            releaseId: plan.releaseId,
            platform: plan.platform,
            channel: plan.channel,
            minClientVersion: plan.minClientVersion,
            packageUrl: plan.packageUrl,
            remoteManifestUrl: plan.remoteManifestUrl,
            projectManifestSha256: plan.projectManifestSha256,
            versionManifestSha256: plan.versionManifestSha256,
            rolloutPercentage: plan.rolloutPercentage,
            rolloutSalt: plan.rolloutSalt,
            keyId: plan.keyId,
        });
        return await hook(payload, plan.signature, plan.keyId);
    };
}

export function detectHotUpdatePlatform(): HotUpdatePlatform {
    if (EngineMain.isMiniGameWeiXin) return HotUpdatePlatform.Wechat;
    if (EngineMain.isMiniGameDouyin) return HotUpdatePlatform.Douyin;
    if (EngineMain.isAndroid) return HotUpdatePlatform.Android;
    if (EngineMain.isIOS) return HotUpdatePlatform.Ios;
    return HotUpdatePlatform.Web;
}
