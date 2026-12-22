import { Camera, Canvas, Color, director, Layers } from 'cc';
import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
    type IGuideIntroVideoPlayer,
} from '../../core/guide/GuideIntroVideo';

type WechatTimeUpdate = (event?: { readonly currentTime?: number; readonly position?: number }) => void;

function releaseVideoPart(release: () => unknown): void {
    try {
        const result = release();
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
            void Promise.resolve(result).catch(error => {
                console.warn('[GuideIntroWechatVideoPlayer] 释放微信视频失败', error);
            });
        }
    } catch (error) {
        console.warn('[GuideIntroWechatVideoPlayer] 释放微信视频失败', error);
    }
}

interface WechatVideoInstance {
    readonly currentTime?: number;
    onTimeUpdate?(callback: WechatTimeUpdate): void;
    offTimeUpdate?(callback: WechatTimeUpdate): void;
    offEnded?(callback: () => void): void;
    offError?(callback: (error: unknown) => void): void;
    onEnded?(callback: () => void): void;
    onError?(callback: (error: unknown) => void): void;
    play(): void | Promise<void>;
    pause?(): void | Promise<void>;
    stop?(): void | Promise<void>;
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
                const video = this.createVideo(api);
                this.video = video;
                video.onTimeUpdate?.(this.onTimeUpdate);
                video.onEnded?.(this.onEnded);
                video.onError?.(this.onError);
                if (this.settled) return;
                const playback = video.play();
                if (this.settled) return;
                if (!this.started) {
                    this.firstFrameTimer = setTimeout(() => {
                        if (!this.started) this.finish('error');
                    }, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS);
                }
                if (playback && typeof (playback as PromiseLike<void>).then === 'function') {
                    void Promise.resolve(playback).catch(error => {
                        console.warn('[GuideIntroWechatVideoPlayer] 微信视频播放失败', error);
                        this.finish('error');
                    });
                }
            } catch (error) {
                console.warn('[GuideIntroWechatVideoPlayer] 微信视频创建失败', error);
                this.finish('error');
            }
        });
    }

    destroy(): void {
        this.finish('error');
        this.releaseVideo();
        this.restoreTransparentCanvas();
    }

    private releaseVideo(): void {
        const video = this.video;
        this.video = null;
        if (!video) return;
        releaseVideoPart(() => video.offTimeUpdate?.(this.onTimeUpdate));
        releaseVideoPart(() => video.offEnded?.(this.onEnded));
        releaseVideoPart(() => video.offError?.(this.onError));
        releaseVideoPart(() => video.pause?.());
        releaseVideoPart(() => video.stop?.());
        releaseVideoPart(() => video.destroy());
    }

    private createVideo(api: WechatVideoApi): WechatVideoInstance {
        const info = api.getWindowInfo?.() ?? api.getSystemInfoSync?.() ?? {};
        const width = info.windowWidth ?? info.screenWidth ?? 720;
        const height = info.windowHeight ?? info.screenHeight ?? 1280;
        return api.createVideo({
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
            try {
                snapshot.camera.visibility = snapshot.visibility;
                snapshot.camera.clearFlags = snapshot.clearFlags;
                snapshot.camera.clearColor = snapshot.clearColor;
            } catch (error) {
                console.warn('[GuideIntroWechatVideoPlayer] 恢复摄像机状态失败', error);
            }
        }
    }

    private readonly onTimeUpdate: WechatTimeUpdate = event => {
        if (this.settled || this.started) return;
        const time = event?.position ?? event?.currentTime ?? this.video?.currentTime ?? 0;
        if (!Number.isFinite(time) || time <= 0) return;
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
        this.releaseVideo();
        this.restoreTransparentCanvas();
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