import { ImageAsset, Layers, Node, Sprite, SpriteFrame, Texture2D, UITransform, Widget, view } from 'cc';
import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
    type IGuideIntroVideoPlayer,
} from '../../core/guide/GuideIntroVideo';

const MAX_CONSECUTIVE_UPLOAD_FAILURES = 3;

interface DouyinTimeUpdateEvent {
    readonly position?: number;
    readonly currentTime?: number;
}

interface DouyinOffscreenVideo {
    src: string;
    loop?: boolean;
    muted?: boolean;
    width?: number;
    height?: number;
    videoWidth?: number;
    videoHeight?: number;
    onCanplay?(callback: () => void): void;
    offCanplay?(callback: () => void): void;
    onCandraw?(callback: () => void): void;
    offCandraw?(callback: () => void): void;
    onPlay?(callback: () => void): void;
    offPlay?(callback: () => void): void;
    onTimeUpdate?(callback: (event?: DouyinTimeUpdateEvent) => void): void;
    offTimeUpdate?(callback: (event?: DouyinTimeUpdateEvent) => void): void;
    onEnded?(callback: () => void): void;
    offEnded?(callback: () => void): void;
    onError?(callback: (error: unknown) => void): void;
    offError?(callback: (error: unknown) => void): void;
    play(): void | Promise<void>;
    pause?(): void;
    destroy(): void;
}

interface DouyinVideoApi {
    createOffscreenVideo?: () => DouyinOffscreenVideo;
}

function getDouyinApi(): DouyinVideoApi | null {
    const host = globalThis as unknown as { tt?: DouyinVideoApi };
    if (!host.tt || typeof host.tt.createOffscreenVideo !== 'function') return null;
    return host.tt;
}

export class GuideIntroDouyinVideoPlayer implements IGuideIntroVideoPlayer {
    private video: DouyinOffscreenVideo | null = null;
    private videoNode: Node | null = null;
    private sprite: Sprite | null = null;
    private texture: Texture2D | null = null;
    private frame: SpriteFrame | null = null;
    private imageAsset: ImageAsset | null = null;
    private frameHandle: number | null = null;
    private firstFrameTimer: ReturnType<typeof setTimeout> | null = null;
    private settled = false;
    private started = false;
    private prepared = false;
    private uploadMethod: 'upload' | 'update' | 'none' = 'none';
    private resolvePlayback: ((result: GuideIntroVideoResult) => void) | null = null;
    private lastPosition = -1;
    private lastProgressAt: number | null = null;

    constructor(private readonly options: GuideIntroPlayerCreateOptions) {
    }

    play(): Promise<GuideIntroVideoResult> {
        return new Promise<GuideIntroVideoResult>(resolve => {
            if (this.settled) {
                resolve('error');
                return;
            }
            this.resolvePlayback = resolve;
            const api = getDouyinApi();
            const canvas = this.options.canvasHost as unknown as Node | null;
            if (!api || !canvas?.isValid) {
                this.finish('error');
                return;
            }
            try {
                this.mountVideoLayer(canvas);
                const video = api.createOffscreenVideo?.();
                if (!video) {
                    this.finish('error');
                    return;
                }
                this.video = video;
                video.loop = false;
                video.muted = false;
                video.onCanplay?.(this.onCanplay);
                video.onCandraw?.(this.onCandraw);
                video.onPlay?.(this.onPlay);
                video.onTimeUpdate?.(this.onTimeUpdate);
                video.onEnded?.(this.onEnded);
                video.onError?.(this.onError);
                this.firstFrameTimer = setTimeout(() => {
                    if (!this.started) this.finish('error');
                }, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS);
                video.src = this.options.url;
            } catch (error) {
                console.warn('[GuideIntroDouyinVideoPlayer] 抖音离屏视频初始化失败', error);
                this.finish('error');
            }
        });
    }

    destroy(): void {
        this.finish('error');
        const video = this.video;
        this.video = null;
        if (video) {
            try {
                video.offCanplay?.(this.onCanplay);
                video.offCandraw?.(this.onCandraw);
                video.offPlay?.(this.onPlay);
                video.offTimeUpdate?.(this.onTimeUpdate);
                video.offEnded?.(this.onEnded);
                video.offError?.(this.onError);
            } catch (error) {
                console.warn('[GuideIntroDouyinVideoPlayer] 解绑抖音离屏视频监听失败', error);
            }
            try {
                video.pause?.();
            } catch (error) {
                console.warn('[GuideIntroDouyinVideoPlayer] 暂停抖音离屏视频失败', error);
            }
            try {
                video.destroy();
            } catch (error) {
                console.warn('[GuideIntroDouyinVideoPlayer] 释放抖音离屏视频失败', error);
            }
        }
        this.clearDisplayedFrame();
        this.sprite = null;
        this.frame?.destroy();
        this.frame = null;
        if (this.texture) {
            try {
                this.texture.destroy();
            } catch (error) {
                console.warn('[GuideIntroDouyinVideoPlayer] 释放视频纹理失败', error);
            }
        }
        this.texture = null;
        this.imageAsset?.destroy();
        this.imageAsset = null;
        const node = this.videoNode;
        this.videoNode = null;
        if (node?.isValid) node.destroy();
    }

    private mountVideoLayer(canvas: Node): void {
        const node = new Node('GuideIntroVideoLayer');
        node.layer = Layers.Enum.UI_2D;
        const skipView = typeof canvas.getChildByName === 'function' ? canvas.getChildByName('GuideIntroVideo') : null;
        const skipIndex = skipView && Array.isArray(canvas.children) ? canvas.children.indexOf(skipView) : -1;
        if (skipIndex >= 0 && typeof canvas.insertChild === 'function') canvas.insertChild(node, skipIndex);
        else canvas.addChild(node);
        const size = view.getVisibleSize();
        const transform = node.addComponent(UITransform);
        transform.setContentSize(size.width, size.height);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.type = Sprite.Type.SIMPLE;
        const widget = node.addComponent(Widget);
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.left = 0;
        widget.right = 0;
        widget.top = 0;
        widget.bottom = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();
        this.videoNode = node;
        this.sprite = sprite;
    }

    private readonly onCanplay = (): void => {
        if (this.prepared || this.settled) return;
        this.prepared = true;
        const video = this.video;
        const sprite = this.sprite;
        if (!video || !sprite) {
            this.finish('error');
            return;
        }
        try {
            const image = new ImageAsset(video as unknown as HTMLCanvasElement);
            const texture = new Texture2D();
            this.imageAsset = image;
            this.texture = texture;
            texture.image = image;
            const frame = new SpriteFrame();
            this.frame = frame;
            frame.texture = texture;
            sprite.spriteFrame = frame;
            const playback = video.play();
            if (playback && typeof (playback as PromiseLike<void>).then === 'function') {
                void Promise.resolve(playback).catch(error => {
                    console.warn('[GuideIntroDouyinVideoPlayer] 抖音离屏视频播放失败', error);
                    this.finish('error');
                });
            }
        } catch (error) {
            console.warn('[GuideIntroDouyinVideoPlayer] 离屏视频纹理创建失败', error);
            this.finish('error');
        }
    };

    private readonly onCandraw = (): void => {
        if (this.settled || !this.prepared) return;
        this.ensureFrameLoop();
    };

    private readonly onPlay = (): void => {
        if (this.settled || !this.prepared) return;
        this.ensureFrameLoop();
    };

    private readonly onTimeUpdate = (event?: DouyinTimeUpdateEvent): void => {
        if (this.settled) return;
        const position = event?.position ?? event?.currentTime;
        if (typeof position !== 'number' || !Number.isFinite(position)) return;
        if (this.lastProgressAt === null || position > this.lastPosition) {
            this.lastPosition = position;
            this.lastProgressAt = Date.now();
        }
    };

    private readonly onEnded = (): void => {
        this.finish('ended');
    };

    private readonly onError = (error: unknown): void => {
        console.warn('[GuideIntroDouyinVideoPlayer] 抖音离屏视频播放失败', error);
        this.finish('error');
    };

    private ensureFrameLoop(): void {
        if (this.frameHandle !== null || this.settled) return;
        let failures = 0;
        const step = (): void => {
            this.frameHandle = null;
            if (this.settled) return;
            if (this.uploadFrame()) {
                failures = 0;
                if (!this.started) {
                    this.started = true;
                    this.clearFirstFrameTimer();
                }
            } else {
                failures += 1;
                if (this.started && failures >= MAX_CONSECUTIVE_UPLOAD_FAILURES) {
                    this.finish('error');
                    return;
                }
            }
            if (this.lastProgressAt !== null && Date.now() - this.lastProgressAt > GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS) {
                this.finish('error');
                return;
            }
            this.scheduleNextFrame(step);
        };
        this.scheduleNextFrame(step);
    }

    private scheduleNextFrame(callback: () => void): void {
        const host = globalThis as unknown as {
            requestAnimationFrame?: (handler: FrameRequestCallback) => number;
        };
        if (typeof host.requestAnimationFrame === 'function') {
            this.frameHandle = host.requestAnimationFrame(() => callback());
            return;
        }
        this.frameHandle = setTimeout(callback, 33) as unknown as number;
    }

    private stopFrameLoop(): void {
        if (this.frameHandle === null) return;
        const handle = this.frameHandle;
        this.frameHandle = null;
        const host = globalThis as unknown as {
            cancelAnimationFrame?: (id: number) => void;
        };
        if (typeof host.cancelAnimationFrame === 'function') {
            host.cancelAnimationFrame(handle);
            return;
        }
        clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
    }

    private uploadFrame(): boolean {
        const video = this.video;
        const texture = this.texture;
        const image = this.imageAsset;
        if (!video || !texture || !image) return false;
        const source = video as unknown as HTMLCanvasElement;
        let method = this.uploadMethod === 'update' ? 'update' : 'upload';
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                if (method === 'upload') {
                    texture.uploadData(source);
                    this.uploadMethod = 'upload';
                } else {
                    image.reset(source);
                    texture.updateImage();
                    this.uploadMethod = 'update';
                }
                return true;
            } catch (error) {
                if (attempt === 1) console.warn('[GuideIntroDouyinVideoPlayer] 视频帧上传失败', error);
                method = method === 'upload' ? 'update' : 'upload';
            }
        }
        return false;
    }

    private clearDisplayedFrame(): void {
        if (!this.sprite) return;
        this.sprite.spriteFrame = null;
    }

    private finish(result: GuideIntroVideoResult): void {
        if (this.settled) return;
        this.settled = true;
        this.clearFirstFrameTimer();
        this.stopFrameLoop();
        if (result === 'error') this.clearDisplayedFrame();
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

export function createGuideIntroDouyinPlayer(options: GuideIntroPlayerCreateOptions): GuideIntroPlayerHandle {
    return {
        player: new GuideIntroDouyinVideoPlayer(options),
        surface: 'cocos',
    };
}