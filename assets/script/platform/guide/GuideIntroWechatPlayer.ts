import { Camera, Canvas, Color, director, Layers } from 'cc';
import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
    type IGuideIntroVideoPlayer,
} from '../../core/guide/GuideIntroVideo';

interface WechatVideoInstance {
    onPlay?(callback: () => void): void;
    onTimeUpdate?(callback: () => void): void;
    onLoadedMetadata?(callback: () => void): void;
    onEnded?(callback: () => void): void;
    onError?(callback: (error: unknown) => void): void;
    play(): void;
    pause?(): void;
    stop?(): void;
    destroy(): void;
}

interface WechatWindowInfo {
    readonly windowWidth?: number;
    readonly windowHeight?: number;
    readonly screenWidth?: number;
    readonly screenHeight?: number;
}

interface WechatVideoApi {
    createVideo(options: Record<string, unknown>): WechatVideoInstance;
    getWindowInfo?(): WechatWindowInfo;
    getSystemInfoSync?(): WechatWindowInfo;
}

interface CameraSnapshot {
    readonly camera: Camera;
    readonly visibility: number;
    readonly clearFlags: Camera['clearFlags'];
    readonly clearColor: Color;
}

function getWechatApi(): WechatVideoApi | null {
    const host = globalThis as unknown as { wx?: WechatVideoApi };
    if (!host.wx || typeof host.wx.createVideo !== 'function') return null;
    return host.wx;
}

export class GuideIntroWechatVideoPlayer implements IGuideIntroVideoPlayer {
    private video: WechatVideoInstance | null = null;
    private settled = false;
    private resolvePlayback: ((result: GuideIntroVideoResult) => void) | null = null;
    private firstFrameTimer: ReturnType<typeof setTimeout> | null = null;
    private started = false;
    private cameras: CameraSnapshot[] = [];

    constructor(private readonly options: GuideIntroPlayerCreateOptions) {
    }

    play(): Promise<GuideIntroVideoResult> {
        return new Promise<GuideIntroVideoResult>(resolve => {
            if (this.settled) {
                resolve('error');
                return;
            }
            this.resolvePlayback = resolve;
            const api = getWechatApi();
            if (!api) {
                this.finish('error');
                return;
            }
            try {
                this.prepareTransparentCanvas();
                this.video = this.createVideo(api);
                this.firstFrameTimer = setTimeout(() => {
                    if (!this.started) this.finish('error');
                }, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS);
                this.video.play();
            } catch (error) {
                console.warn('[GuideIntroWechatVideoPlayer] 微信视频创建失败', error);
                this.finish('error');
            }
        });
    }

    destroy(): void {
        this.clearFirstFrameTimer();
        const video = this.video;
        this.video = null;
        if (video) {
            try {
                video.pause?.();
                video.stop?.();
                video.destroy();
            } catch (error) {
                console.warn('[GuideIntroWechatVideoPlayer] 释放微信视频失败', error);
            }
        }
        this.restoreTransparentCanvas();
        if (!this.settled) {
            this.settled = true;
            const resolve = this.resolvePlayback;
            this.resolvePlayback = null;
            resolve?.('error');
        }
    }

    private createVideo(api: WechatVideoApi): WechatVideoInstance {
        const info = api.getWindowInfo?.() ?? api.getSystemInfoSync?.() ?? {};
        const width = info.windowWidth ?? info.screenWidth ?? 720;
        const height = info.windowHeight ?? info.screenHeight ?? 1280;
        const video = api.createVideo({
            src: this.options.url,
            x: 0,
            y: 0,
            width,
            height,
            autoplay: false,
            loop: false,
            controls: false,
            showProgress: false,
            showProgressInControlMode: false,
            showCenterPlayBtn: false,
            enableProgressGesture: false,
            enablePlayGesture: false,
            underGameView: true,
            objectFit: 'cover',
            backgroundColor: '#000000',
            muted: false,
            autoPauseIfNavigate: true,
            autoPauseIfOpenNative: true,
        });
        video.onPlay?.(this.onPlay);
        video.onTimeUpdate?.(this.onPlay);
        video.onLoadedMetadata?.(this.onPlay);
        video.onEnded?.(this.onEnded);
        video.onError?.(this.onError);
        return video;
    }

    private prepareTransparentCanvas(): void {
        const scene = director.getScene();
        if (!scene) return;
        const cameras = scene.getComponentsInChildren(Camera);
        const canvasCamera = scene.getComponentInChildren(Canvas)?.cameraComponent ?? null;
        for (const camera of cameras) {
            if (!camera?.isValid) continue;
            const color = camera.clearColor;
            const snapshot: CameraSnapshot = {
                camera,
                visibility: camera.visibility,
                clearFlags: camera.clearFlags,
                clearColor: new Color(color.r, color.g, color.b, color.a),
            };
            this.cameras.push(snapshot);
            camera.clearColor = new Color(0, 0, 0, 0);
            if (camera === canvasCamera) camera.visibility = Layers.Enum.UI_3D;
        }
    }

    private restoreTransparentCanvas(): void {
        const snapshots = this.cameras;
        this.cameras = [];
        for (const snapshot of snapshots) {
            if (!snapshot.camera?.isValid) continue;
            snapshot.camera.visibility = snapshot.visibility;
            snapshot.camera.clearFlags = snapshot.clearFlags;
            snapshot.camera.clearColor = snapshot.clearColor;
        }
    }

    private readonly onPlay = (): void => {
        this.started = true;
        this.clearFirstFrameTimer();
    };

    private readonly onEnded = (): void => {
        this.finish('ended');
    };

    private readonly onError = (error: unknown): void => {
        console.warn('[GuideIntroWechatVideoPlayer] 微信视频播放失败', error);
        this.finish('error');
    };

    private finish(result: GuideIntroVideoResult): void {
        if (this.settled) return;
        this.settled = true;
        this.clearFirstFrameTimer();
        const resolve = this.resolvePlayback;
        this.resolvePlayback = null;
        resolve?.(result);
    }

    private clearFirstFrameTimer(): void {
        if (this.firstFrameTimer === null) return;
        clearTimeout(this.firstFrameTimer);
        this.firstFrameTimer = null;
    }
}

export function createGuideIntroWechatPlayer(options: GuideIntroPlayerCreateOptions): GuideIntroPlayerHandle {
    return {
        player: new GuideIntroWechatVideoPlayer(options),
        surface: 'cocos',
    };
}