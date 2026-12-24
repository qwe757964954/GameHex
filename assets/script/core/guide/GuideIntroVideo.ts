export const GUIDE_INTRO_FIRST_STEP_ID = '1-1';
export const GUIDE_INTRO_DEFAULT_ASPECT_RATIO = 9 / 16;
export const GUIDE_INTRO_DEFAULT_TIMEOUT_MS = 36000;
export const GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS = 4500;
export const GUIDE_INTRO_SKIP_BUTTON_WIDTH = 132;
export const GUIDE_INTRO_SKIP_BUTTON_HEIGHT = 56;
export const GUIDE_INTRO_SKIP_EDGE_MARGIN = 16;
export const GUIDE_INTRO_SKIP_LONG_SCREEN_INSET = 115;
export const GUIDE_INTRO_DESIGN_WIDTH = 720;
export const GUIDE_INTRO_DESIGN_HEIGHT = 1280;
export const GUIDE_INTRO_SKIP_NORMAL_RESOURCE = 'guide_skip_normal';
export const GUIDE_INTRO_SKIP_PRESSED_RESOURCE = 'guide_skip_pressed';

export type GuideIntroVideoPlatform = 'wechatgame' | 'bytedance' | 'android' | 'ios' | 'web';
export type GuideIntroVideoResult = 'ended' | 'skipped' | 'error';
export type GuideIntroVideoSurface = 'cocos' | 'dom' | 'native';

export interface GuideIntroVideoConfig {
    readonly enabled: boolean;
    readonly videoAsset: string;
    readonly videoUrl: string;
    readonly videoVersion: string;
    readonly videoHash: string;
    readonly aspectRatio: number;
    readonly durationMs: number;
    readonly timeoutMs: number;
    readonly prefetchEnabled: boolean;
    readonly skipEnabled: boolean;
}

export interface GuideIntroViewport {
    readonly width: number;
    readonly height: number;
}

export interface GuideIntroNormalizedRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface GuideIntroPixelRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface GuideIntroSkipLayout {
    readonly top: number;
    readonly right: number;
    readonly width: number;
    readonly height: number;
    readonly normalized: GuideIntroNormalizedRect;
}

export interface GuideIntroCoverRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface GuideIntroSaveSnapshot {
    readonly currentStepId: string;
    readonly completedSteps: readonly string[];
    readonly grantedSteps?: readonly string[];
    readonly skipped: boolean;
    readonly playedEventSteps: readonly string[];
    readonly pendingEventStepId: string;
    readonly dialogProgress: readonly unknown[];
    readonly introVideoSeen?: boolean;
}

export interface GuideIntroStepSnapshot {
    readonly stepId: string;
    readonly triggerType?: string;
}

export interface GuideIntroEligibilityInput {
    readonly config: GuideIntroVideoConfig;
    readonly saved: GuideIntroSaveSnapshot | null;
    readonly steps: readonly GuideIntroStepSnapshot[];
    readonly remoteProgressed?: boolean;
}

export interface GuideIntroSkipFrameNames {
    readonly normalResource: string;
    readonly pressedResource: string;
}

export interface GuideIntroSkipImageUrls {
    readonly normal?: string;
    readonly pressed?: string;
}

export interface IGuideIntroVideoPlayer {
    play(): Promise<GuideIntroVideoResult>;
    destroy(): void;
}

export interface GuideIntroPlayerCreateOptions {
    readonly config: GuideIntroVideoConfig;
    readonly platform: GuideIntroVideoPlatform;
    readonly url: string;
    readonly skipLayout: GuideIntroSkipLayout;
    readonly skipFrames: GuideIntroSkipFrameNames;
    readonly skipImageUrls?: GuideIntroSkipImageUrls;
    readonly canvasHost?: unknown;
    readonly onNativeSkip?: () => void;
}

export interface GuideIntroPlayerHandle {
    readonly player: IGuideIntroVideoPlayer;
    readonly surface: GuideIntroVideoSurface;
}

export interface GuideIntroPlatformEnvironment {
    readonly hasWechatApi: boolean;
    readonly hasDouyinApi: boolean;
    readonly isNative: boolean;
    readonly nativeOs: 'android' | 'ios' | 'other' | '';
    readonly isBrowser: boolean;
}

export function disabledGuideIntroVideoConfig(): GuideIntroVideoConfig {
    return {
        enabled: false,
        videoAsset: '',
        videoUrl: '',
        videoVersion: '',
        videoHash: '',
        aspectRatio: GUIDE_INTRO_DEFAULT_ASPECT_RATIO,
        durationMs: 0,
        timeoutMs: GUIDE_INTRO_DEFAULT_TIMEOUT_MS,
        prefetchEnabled: false,
        skipEnabled: true,
    };
}

export function parseGuideIntroVideoConfig(rows: readonly unknown[]): GuideIntroVideoConfig {
    if (!Array.isArray(rows) || rows.length === 0) return disabledGuideIntroVideoConfig();
    const first = rows.find(row => row && typeof row === 'object') as Record<string, unknown> | undefined;
    if (!first) return disabledGuideIntroVideoConfig();
    const videoAsset = toText(first.videoAsset).trim();
    const videoUrl = toText(first.videoUrl).trim();
    const durationMs = toPositiveNumber(first.durationMs);
    const timeoutMs = toPositiveNumber(first.timeoutMs);
    const configuredTimeout = timeoutMs > 0 ? Math.max(timeoutMs, durationMs + 5000) : Math.max(GUIDE_INTRO_DEFAULT_TIMEOUT_MS, durationMs + 5000);
    return {
        enabled: toBoolean(first.enabled),
        videoAsset,
        videoUrl,
        videoVersion: toText(first.videoVersion).trim(),
        videoHash: toText(first.videoHash).trim(),
        aspectRatio: parseGuideIntroAspectRatio(first.aspectRatio),
        durationMs,
        timeoutMs: configuredTimeout,
        prefetchEnabled: toBoolean(first.prefetchEnabled),
        skipEnabled: first.skipEnabled === undefined || first.skipEnabled === null || first.skipEnabled === ''
            ? true
            : toBoolean(first.skipEnabled),
    };
}

export function parseGuideIntroAspectRatio(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
    const text = toText(value).trim();
    if (!text) return GUIDE_INTRO_DEFAULT_ASPECT_RATIO;
    const parts = text.split(/[:xX/]/).map(item => Number(item.trim()));
    if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1];
    const numeric = Number(text);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : GUIDE_INTRO_DEFAULT_ASPECT_RATIO;
}

export function resolveGuideIntroVideoAsset(config: GuideIntroVideoConfig): string {
    const asset = config.videoAsset.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    return /^[A-Za-z0-9_./-]+$/.test(asset) && !asset.includes('..') ? asset.replace(/\.mp4$/i, '') : '';
}

export function resolveGuideIntroVideoUrl(config: GuideIntroVideoConfig): string {
    const url = config.videoUrl.trim();
    if (!url) return '';
    if (/^https?:\/\/\S+$/i.test(url)) return url;
    return '';
}

export function isGuideIntroVideoEnabled(config: GuideIntroVideoConfig): boolean {
    return config.enabled && (resolveGuideIntroVideoAsset(config).length > 0 || resolveGuideIntroVideoUrl(config).length > 0);
}

export function resolveGuideIntroVideoPlatform(env: GuideIntroPlatformEnvironment): GuideIntroVideoPlatform {
    if (env.hasWechatApi) return 'wechatgame';
    if (env.hasDouyinApi) return 'bytedance';
    if (env.isNative) {
        if (env.nativeOs === 'android') return 'android';
        if (env.nativeOs === 'ios') return 'ios';
    }
    return 'web';
}

export function shouldPlayGuideIntroVideo(input: GuideIntroEligibilityInput): boolean {
    const { config, saved, steps, remoteProgressed } = input;
    if (remoteProgressed === true) return false;
    if (!isGuideIntroVideoEnabled(config)) return false;
    const firstMainStep = steps.find(step => step.triggerType === 'firstLogin')
        ?? steps.find(step => step.triggerType !== 'event')
        ?? steps[0];
    if (!firstMainStep || firstMainStep.stepId !== GUIDE_INTRO_FIRST_STEP_ID) return false;
    if (!saved) return true;
    if (saved.introVideoSeen === true) return false;
    if (saved.skipped) return false;
    if (saved.completedSteps.length > 0) return false;
    if ((saved.grantedSteps?.length ?? 0) > 0) return false;
    if (saved.playedEventSteps.length > 0) return false;
    if (saved.pendingEventStepId) return false;
    if (saved.dialogProgress.length > 0) return false;
    return saved.currentStepId === '' || saved.currentStepId === GUIDE_INTRO_FIRST_STEP_ID;
}

export function resolveGuideIntroSkipLayout(viewport: GuideIntroViewport, safeAreaTop: number): GuideIntroSkipLayout {
    const viewportWidth = Math.max(1, viewport.width);
    const viewportHeight = Math.max(1, viewport.height);
    const edge = GUIDE_INTRO_SKIP_EDGE_MARGIN;
    const width = Math.max(1, Math.min(GUIDE_INTRO_SKIP_BUTTON_WIDTH, viewportWidth - edge * 2));
    const height = Math.max(1, Math.min(GUIDE_INTRO_SKIP_BUTTON_HEIGHT, viewportHeight - edge * 2));
    const longScreenExtra = Math.max(0, viewportHeight - viewportWidth * (GUIDE_INTRO_DESIGN_HEIGHT / GUIDE_INTRO_DESIGN_WIDTH));
    const safeTop = Number.isFinite(safeAreaTop) ? Math.max(0, safeAreaTop) : 0;
    const top = edge + Math.max(Math.min(GUIDE_INTRO_SKIP_LONG_SCREEN_INSET, longScreenExtra / 2), safeTop);
    const left = viewportWidth - edge - width;
    return {
        top,
        right: edge,
        width,
        height,
        normalized: {
            left: left / viewportWidth,
            top: top / viewportHeight,
            width: width / viewportWidth,
            height: height / viewportHeight,
        },
    };
}

export function resolveGuideIntroCoverRect(viewport: GuideIntroViewport, aspectRatio: number): GuideIntroCoverRect {
    const viewportWidth = Math.max(1, viewport.width);
    const viewportHeight = Math.max(1, viewport.height);
    const aspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : GUIDE_INTRO_DEFAULT_ASPECT_RATIO;
    const viewportAspect = viewportWidth / viewportHeight;
    if (viewportAspect > aspect) {
        const height = viewportWidth / aspect;
        return {
            left: 0,
            top: (viewportHeight - height) / 2,
            width: viewportWidth,
            height,
        };
    }
    const width = viewportHeight * aspect;
    return {
        left: (viewportWidth - width) / 2,
        top: 0,
        width,
        height: viewportHeight,
    };
}

export function resolveGuideIntroPixelRect(
    normalized: GuideIntroNormalizedRect,
    screenWidth: number,
    screenHeight: number,
): GuideIntroPixelRect {
    const width = Math.max(1, screenWidth);
    const height = Math.max(1, screenHeight);
    const left = Math.round(normalized.left * width);
    const top = Math.round(normalized.top * height);
    const right = Math.round((normalized.left + normalized.width) * width);
    const bottom = Math.round((normalized.top + normalized.height) * height);
    return {
        left,
        top,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
    };
}

export function resolveGuideIntroTimeoutMs(config: GuideIntroVideoConfig): number {
    if (Number.isFinite(config.timeoutMs) && config.timeoutMs > 0) return Math.max(5000, config.timeoutMs);
    const duration = Number.isFinite(config.durationMs) && config.durationMs > 0 ? config.durationMs : 0;
    return Math.max(5000, duration + 5000);
}

function toText(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function toBoolean(value: unknown): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    const text = toText(value).trim().toLowerCase();
    return text === '1' || text === 'true' || text === 'yes';
}

function toPositiveNumber(value: unknown): number {
    const numeric = typeof value === 'number' ? value : Number(toText(value).trim());
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}