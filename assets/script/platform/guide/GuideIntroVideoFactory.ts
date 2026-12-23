import { assetManager, native, sys, VideoClip, view, type SpriteFrame } from 'cc';
import { MAIN_PAGES_BUNDLE } from '../../core/asset/BundleCatalog';
import {
    resolveGuideIntroVideoAsset,
    resolveGuideIntroVideoPlatform,
    resolveGuideIntroVideoUrl,
    type GuideIntroPlatformEnvironment,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroSkipImageUrls,
    type GuideIntroVideoConfig,
    type GuideIntroViewport,
} from '../../core/guide/GuideIntroVideo';
import { createGuideIntroDomPlayer } from './GuideIntroDomPlayer';
import { createGuideIntroDouyinPlayer } from './GuideIntroDouyinPlayer';
import { createGuideIntroNativePlayer, type NativeBridgeLike } from './GuideIntroNativePlayer';
import { createGuideIntroWechatPlayer } from './GuideIntroWechatPlayer';
import { loadAssetBundle } from '../cocos/AssetBundleLoader';

export interface GuideIntroSafeViewport {
    readonly viewport: GuideIntroViewport;
    readonly safeTop: number;
}

interface WechatHost {
    readonly wx?: {
        readonly createVideo?: unknown;
    };
}

interface DouyinHost {
    readonly tt?: {
        readonly createOffscreenVideo?: unknown;
    };
}

interface RawNativeBridge {
    sendToNative: (event: string, data?: string) => void;
    onNative?: ((event: string, data?: string | null) => void) | null;
}

class NativeBridgeAdapter implements NativeBridgeLike {
    private currentOnNative: ((event: string, data?: string | null) => void) | undefined;

    constructor(private readonly raw: RawNativeBridge) {
        this.currentOnNative = raw.onNative ?? undefined;
    }

    sendToNative(event: string, data?: string): void {
        this.raw.sendToNative(event, data);
    }

    get onNative(): ((event: string, data?: string | null) => void) | undefined {
        return this.currentOnNative;
    }

    set onNative(handler: ((event: string, data?: string | null) => void) | undefined) {
        this.currentOnNative = handler;
        this.raw.onNative = handler;
    }
}

export function detectGuideIntroPlatformEnvironment(): GuideIntroPlatformEnvironment {
    const host = globalThis as unknown as WechatHost & DouyinHost;
    const nativeOsText = String(sys?.os ?? '').toLowerCase();
    const isNative = sys?.isNative === true;
    let nativeOs: GuideIntroPlatformEnvironment['nativeOs'] = '';
    if (isNative) {
        if (nativeOsText.includes('android')) nativeOs = 'android';
        else if (nativeOsText.includes('ios')) nativeOs = 'ios';
        else nativeOs = 'other';
    }
    return {
        hasWechatApi: !!host.wx && typeof host.wx.createVideo === 'function',
        hasDouyinApi: !!host.tt && typeof host.tt.createOffscreenVideo === 'function',
        isNative,
        nativeOs,
        isBrowser: typeof document !== 'undefined' && typeof window !== 'undefined',
    };
}

export function resolveGuideIntroSafeViewport(): GuideIntroSafeViewport {
    const visible = view.getVisibleSize();
    const width = Math.max(1, visible.width);
    const height = Math.max(1, visible.height);
    let safeTop = 0;
    try {
        const safe = sys.getSafeAreaRect(false);
        if (safe && Number.isFinite(safe.y) && Number.isFinite(safe.height)) {
            safeTop = Math.max(0, height - safe.y - safe.height);
        }
    } catch (error) {
        console.warn('[GuideIntroVideoFactory] 读取安全区失败，按无安全区处理', error);
    }
    return {
        viewport: { width, height },
        safeTop,
    };
}

export function resolveGuideIntroPlatform(): GuideIntroPlayerCreateOptions['platform'] {
    return resolveGuideIntroVideoPlatform(detectGuideIntroPlatformEnvironment());
}

export async function resolveGuideIntroVideoSource(config: GuideIntroVideoConfig): Promise<string> {
    const assetPath = resolveGuideIntroVideoAsset(config);
    if (!assetPath) return resolveGuideIntroVideoUrl(config);
    try {
        const bundle = await loadAssetBundle(MAIN_PAGES_BUNDLE);
        const info = bundle.getInfoWithPath(assetPath, VideoClip);
        if (!info) {
            console.warn(`[GuideIntroVideoFactory] Bundle 中不存在开场视频：${MAIN_PAGES_BUNDLE}://${assetPath}`);
            return '';
        }
        const url = assetManager.utils.getUrlWithUuid(info.uuid, {
            isNative: true,
            nativeExt: '.mp4',
            bundle: bundle.name,
        });
        if (!sys.isNative || /^https?:\/\/[^/\s]+\//i.test(url)) return url;
        if (/^(?:file:\/\/)?\/(?:[A-Za-z0-9_@-]+(?:[.][A-Za-z0-9_@-]+)*\/)*[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*[.]mp4$/.test(url)) return url;
        if (!/^(?:assets|remote)\/main-pages\/native\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*[.]mp4$/.test(url)) return '';
        // 远程 Bundle 的 base 已含版本目录，保留引擎生成的 nativeVer 文件名。
        if (/^https?:\/\/[^/\s]+\//i.test(bundle.base)) {
            return bundle.base.replace(/\/?$/, '/') + url.slice(url.indexOf('native/'));
        }
        return url;
    } catch (error) {
        console.warn(`[GuideIntroVideoFactory] 解析 Bundle 开场视频失败：${MAIN_PAGES_BUNDLE}://${assetPath}`, error);
        return '';
    }
}

export function resolveGuideIntroSkipImageUrls(
    frames: { readonly normal: SpriteFrame | null; readonly pressed: SpriteFrame | null } | null,
): GuideIntroSkipImageUrls | undefined {
    if (!frames) return undefined;
    const normal = resolveSpriteFrameUrl(frames.normal);
    const pressed = resolveSpriteFrameUrl(frames.pressed);
    if (!normal && !pressed) return undefined;
    return {
        ...(normal ? { normal } : {}),
        ...(pressed ? { pressed } : {}),
    };
}

export function createGuideIntroPlayer(options: GuideIntroPlayerCreateOptions): GuideIntroPlayerHandle | null {
    try {
        switch (options.platform) {
            case 'wechatgame':
                return createGuideIntroWechatPlayer(options);
            case 'bytedance':
                return createGuideIntroDouyinPlayer(options);
            case 'android':
            case 'ios':
                return createGuideIntroNativePlayer(options, resolveNativeBridge());
            case 'web':
                return createGuideIntroDomPlayer(options);
            default:
                return null;
        }
    } catch (error) {
        console.warn(`[GuideIntroVideoFactory] 创建开场视频播放器失败（${options.platform}）`, error);
        return null;
    }
}

function resolveNativeBridge(): NativeBridgeLike | null {
    const raw = (native as unknown as { bridge?: RawNativeBridge } | undefined)?.bridge;
    if (!raw || typeof raw.sendToNative !== 'function') return null;
    return new NativeBridgeAdapter(raw);
}

function resolveSpriteFrameUrl(frame: SpriteFrame | null): string | undefined {
    if (!frame) return undefined;
    try {
        const texture = frame.texture as unknown as { image?: unknown } | null;
        const image = texture?.image as {
            nativeUrl?: unknown;
            url?: unknown;
            _nativeAsset?: { src?: unknown };
        } | null;
        const candidates: unknown[] = [
            image?.nativeUrl,
            image?.url,
            image?._nativeAsset?.src,
            (frame as unknown as { nativeUrl?: unknown }).nativeUrl,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && candidate.trim()) return candidate;
        }
    } catch (error) {
        console.warn('[GuideIntroVideoFactory] 读取跳过按钮切图地址失败', error);
    }
    return undefined;
}