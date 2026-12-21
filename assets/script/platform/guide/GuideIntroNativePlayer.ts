import {
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
    type IGuideIntroVideoPlayer,
} from '../../core/guide/GuideIntroVideo';

export const GUIDE_INTRO_NATIVE_EVENT = 'guide_intro_video';

export interface NativeBridgeLike {
    sendToNative(event: string, data?: string): void;
    onNative?: (event: string, data?: string | null) => void;
}

interface NativeResponse {
    readonly requestId?: unknown;
    readonly result?: unknown;
    readonly screenWidth?: unknown;
    readonly screenHeight?: unknown;
}

let requestSequence = 0;

export class GuideIntroNativeBridgePlayer implements IGuideIntroVideoPlayer {
    private requestId = '';
    private settled = false;
    private resolvePlayback: ((result: GuideIntroVideoResult) => void) | null = null;
    private previousOnNative: ((event: string, data?: string | null) => void) | undefined;
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly options: GuideIntroPlayerCreateOptions,
        private readonly bridge: NativeBridgeLike | null,
    ) {
    }

    play(): Promise<GuideIntroVideoResult> {
        return new Promise<GuideIntroVideoResult>(resolve => {
            if (this.settled) {
                resolve('error');
                return;
            }
            this.resolvePlayback = resolve;
            if (!this.bridge || typeof this.bridge.sendToNative !== 'function') {
                this.finish('error');
                return;
            }
            requestSequence += 1;
            this.requestId = `guide_intro_${Date.now()}_${requestSequence}`;
            this.previousOnNative = this.bridge.onNative;
            this.bridge.onNative = this.onNativeMessage;
            const timeoutMs = Math.max(5000, this.options.config.timeoutMs + 1000);
            this.timer = setTimeout(() => this.finish('error'), timeoutMs);
            try {
                this.bridge.sendToNative(GUIDE_INTRO_NATIVE_EVENT, JSON.stringify(this.buildPlayPayload()));
            } catch (error) {
                console.warn('[GuideIntroNativeBridgePlayer] 原生开场视频调用失败', error);
                this.finish('error');
            }
        });
    }

    destroy(): void {
        this.clearTimer();
        this.restoreBridge();
        if (this.bridge && this.requestId) {
            try {
                this.bridge.sendToNative(GUIDE_INTRO_NATIVE_EVENT, JSON.stringify({
                    action: 'destroy',
                    requestId: this.requestId,
                }));
            } catch (error) {
                console.warn('[GuideIntroNativeBridgePlayer] 原生开场视频释放失败', error);
            }
        }
        if (!this.settled) {
            this.settled = true;
            const resolve = this.resolvePlayback;
            this.resolvePlayback = null;
            resolve?.('error');
        }
    }

    private buildPlayPayload(): Record<string, unknown> {
        const normalized = this.options.skipLayout.normalized;
        return {
            action: 'play',
            requestId: this.requestId,
            url: this.options.url,
            durationMs: this.options.config.durationMs,
            timeoutMs: this.options.config.timeoutMs,
            skipEnabled: this.options.config.skipEnabled,
            skipRect: {
                left: normalized.left,
                top: normalized.top,
                width: normalized.width,
                height: normalized.height,
            },
            skipFrames: {
                normalResource: this.options.skipFrames.normalResource,
                pressedResource: this.options.skipFrames.pressedResource,
            },
        };
    }

    private readonly onNativeMessage = (event: string, data?: string | null): void => {
        if (event !== GUIDE_INTRO_NATIVE_EVENT) {
            this.previousOnNative?.(event, data);
            return;
        }
        if (!data) return;
        let response: NativeResponse;
        try {
            response = JSON.parse(data) as NativeResponse;
        } catch (error) {
            console.warn('[GuideIntroNativeBridgePlayer] 原生回调 JSON 解析失败', error);
            return;
        }
        if (response.requestId !== this.requestId) return;
        if (response.result === 'ended' || response.result === 'skipped' || response.result === 'error') {
            this.finish(response.result);
        }
    };

    private restoreBridge(): void {
        if (!this.bridge) return;
        if (this.bridge.onNative === this.onNativeMessage) {
            this.bridge.onNative = this.previousOnNative;
        }
        this.previousOnNative = undefined;
    }

    private finish(result: GuideIntroVideoResult): void {
        if (this.settled) return;
        this.settled = true;
        this.clearTimer();
        const resolve = this.resolvePlayback;
        this.resolvePlayback = null;
        resolve?.(result);
    }

    private clearTimer(): void {
        if (this.timer === null) return;
        clearTimeout(this.timer);
        this.timer = null;
    }
}

export function createGuideIntroNativePlayer(
    options: GuideIntroPlayerCreateOptions,
    bridge: NativeBridgeLike | null,
): GuideIntroPlayerHandle {
    return {
        player: new GuideIntroNativeBridgePlayer(options, bridge),
        surface: 'native',
    };
}