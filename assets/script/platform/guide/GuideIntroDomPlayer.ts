import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    resolveGuideIntroPixelRect,
    type GuideIntroPixelRect,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
    type IGuideIntroVideoPlayer,
} from '../../core/guide/GuideIntroVideo';

export interface GuideIntroDomRuntime {
    readonly document: Document | null;
    readonly window: Window | null;
}

interface DomElements {
    readonly video: HTMLVideoElement;
    readonly skip: HTMLButtonElement | null;
}

export class GuideIntroDomVideoPlayer implements IGuideIntroVideoPlayer {
    private elements: DomElements | null = null;
    private settled = false;
    private resolvePlayback: ((result: GuideIntroVideoResult) => void) | null = null;
    private firstFrameTimer: ReturnType<typeof setTimeout> | null = null;
    private started = false;
    private readonly runtime: GuideIntroDomRuntime;

    constructor(
        private readonly options: GuideIntroPlayerCreateOptions,
        runtime?: GuideIntroDomRuntime,
    ) {
        this.runtime = runtime ?? {
            document: typeof document === 'undefined' ? null : document,
            window: typeof window === 'undefined' ? null : window,
        };
    }

    play(): Promise<GuideIntroVideoResult> {
        return new Promise<GuideIntroVideoResult>(resolve => {
            if (this.settled) {
                resolve('error');
                return;
            }
            this.resolvePlayback = resolve;
            const doc = this.runtime.document;
            if (!doc || !doc.body) {
                this.finish('error');
                return;
            }
            try {
                const video = this.createVideo(doc);
                const skip = this.createSkipButton(doc, this.runtime.window);
                this.elements = { video, skip };
                doc.body.appendChild(video);
                if (skip) doc.body.appendChild(skip);
                this.bindWindowResize(skip);
                this.firstFrameTimer = setTimeout(() => {
                    if (!this.started) this.finish('error');
                }, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS);
                this.startPlayback(video);
            } catch (error) {
                console.warn('[GuideIntroDomVideoPlayer] DOM 视频初始化失败', error);
                this.finish('error');
            }
        });
    }

    destroy(): void {
        this.clearFirstFrameTimer();
        this.unbindWindowResize();
        const elements = this.elements;
        this.elements = null;
        if (elements) {
            const { video, skip } = elements;
            try {
                video.pause();
                video.removeAttribute('src');
                video.load();
            } catch (error) {
                console.warn('[GuideIntroDomVideoPlayer] 释放视频失败', error);
            }
            video.remove();
            skip?.remove();
        }
        if (!this.settled) {
            this.settled = true;
            this.resolvePlayback?.('error');
            this.resolvePlayback = null;
        }
    }

    private createVideo(doc: Document): HTMLVideoElement {
        const video = doc.createElement('video');
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.controls = false;
        video.autoplay = false;
        video.loop = false;
        video.preload = 'auto';
        video.muted = false;
        Object.assign(video.style, {
            position: 'fixed',
            left: '0',
            top: '0',
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            background: '#000',
            zIndex: '2147483000',
            pointerEvents: 'none',
        });
        video.addEventListener('loadeddata', this.onFirstFrame);
        video.addEventListener('canplay', this.onFirstFrame);
        video.addEventListener('playing', this.onFirstFrame);
        video.addEventListener('ended', this.onEnded);
        video.addEventListener('error', this.onError);
        video.src = this.options.url;
        return video;
    }

    private createSkipButton(doc: Document, win: Window | null): HTMLButtonElement | null {
        if (!this.options.config.skipEnabled) return null;
        const button = doc.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', '跳过');
        const normal = this.options.skipImageUrls?.normal ?? '';
        const pressed = this.options.skipImageUrls?.pressed ?? '';
        this.applySkipImage(button, normal, pressed);
        button.addEventListener('pointerdown', this.onSkipPointerDown);
        button.addEventListener('pointerup', this.onSkipPointerUp);
        button.addEventListener('pointerleave', this.onSkipPointerUp);
        button.addEventListener('pointercancel', this.onSkipPointerUp);
        button.addEventListener('click', this.onSkipClick);
        this.applySkipLayout(button, win);
        return button;
    }

    private applySkipImage(button: HTMLButtonElement, normal: string, pressed: string): void {
        Object.assign(button.style, {
            position: 'fixed',
            border: 'none',
            padding: '0',
            margin: '0',
            backgroundColor: 'transparent',
            backgroundRepeat: 'no-repeat',
            backgroundSize: '100% 100%',
            zIndex: '2147483001',
            cursor: 'pointer',
            color: '#ffffff',
            fontSize: '18px',
            lineHeight: '56px',
            textAlign: 'center',
        });
        if (normal) {
            button.style.backgroundImage = `url("${normal}")`;
            button.dataset.normalImage = normal;
            if (pressed) button.dataset.pressedImage = pressed;
            return;
        }
        button.textContent = '跳过';
        button.style.backgroundColor = 'rgba(0, 0, 0, 0.6)';
        button.style.borderRadius = '28px';
        button.style.border = '2px solid rgba(255, 255, 255, 0.7)';
    }

    private applySkipLayout(button: HTMLButtonElement | null, win: Window | null): void {
        if (!button) return;
        const viewportWidth = win?.innerWidth || 720;
        const viewportHeight = win?.innerHeight || 1280;
        const rect = resolveGuideIntroPixelRect(this.options.skipLayout.normalized, viewportWidth, viewportHeight);
        this.applyPixelRect(button, rect);
    }

    private applyPixelRect(element: HTMLElement, rect: GuideIntroPixelRect): void {
        element.style.left = `${rect.left}px`;
        element.style.top = `${rect.top}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
    }

    private startPlayback(video: HTMLVideoElement): void {
        const request = video.play();
        if (!request || typeof request.then !== 'function') return;
        request.catch(() => {
            video.muted = true;
            const retry = video.play();
            if (!retry || typeof retry.then !== 'function') return;
            retry.catch(() => this.finish('error'));
        });
    }

    private bindWindowResize(skip: HTMLButtonElement | null): void {
        this.runtime.window?.addEventListener('resize', this.onWindowResize);
        this.resizeSkip = skip;
    }

    private unbindWindowResize(): void {
        this.runtime.window?.removeEventListener('resize', this.onWindowResize);
        this.resizeSkip = null;
    }

    private resizeSkip: HTMLButtonElement | null = null;

    private readonly onFirstFrame = (): void => {
        this.started = true;
        this.clearFirstFrameTimer();
    };

    private readonly onEnded = (): void => {
        this.finish('ended');
    };

    private readonly onError = (): void => {
        this.finish('error');
    };

    private readonly onSkipPointerDown = (): void => {
        const button = this.resizeSkip;
        const pressed = button?.dataset.pressedImage;
        if (button && pressed) button.style.backgroundImage = `url("${pressed}")`;
    };

    private readonly onSkipPointerUp = (): void => {
        const button = this.resizeSkip;
        const normal = button?.dataset.normalImage;
        if (button && normal) button.style.backgroundImage = `url("${normal}")`;
    };

    private readonly onSkipClick = (): void => {
        this.finish('skipped');
    };

    private readonly onWindowResize = (): void => {
        this.applySkipLayout(this.resizeSkip, this.runtime.window);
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

export function createGuideIntroDomPlayer(options: GuideIntroPlayerCreateOptions): GuideIntroPlayerHandle {
    return {
        player: new GuideIntroDomVideoPlayer(options),
        surface: 'dom',
    };
}