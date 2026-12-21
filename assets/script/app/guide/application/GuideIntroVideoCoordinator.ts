import {
    resolveGuideIntroTimeoutMs,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
} from '../model/GuideIntroVideoConfig';

export interface GuideIntroSkipLayerHandle {
    destroy(): void;
}

export interface GuideIntroVideoCoordinatorDeps {
    readonly createPlayer: (options: GuideIntroPlayerCreateOptions) => GuideIntroPlayerHandle | null;
    readonly mountSkipLayer?: (onSkip: () => void) => GuideIntroSkipLayerHandle | null;
    readonly setTimeoutFn?: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout>;
    readonly clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void;
}

export interface GuideIntroVideoRunOptions extends Omit<GuideIntroPlayerCreateOptions, 'onNativeSkip'> {}

export class GuideIntroVideoCoordinator {
    private handle: GuideIntroPlayerHandle | null = null;
    private layer: GuideIntroSkipLayerHandle | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private settle: ((result: GuideIntroVideoResult) => void) | null = null;
    private disposed = false;
    private readonly setTimeoutFn: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout>;
    private readonly clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;

    constructor(private readonly deps: GuideIntroVideoCoordinatorDeps) {
        this.setTimeoutFn = deps.setTimeoutFn ?? ((handler, timeoutMs) => setTimeout(handler, timeoutMs));
        this.clearTimeoutFn = deps.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
    }

    get isRunning(): boolean {
        return this.settle !== null;
    }

    run(options: GuideIntroVideoRunOptions): Promise<GuideIntroVideoResult> {
        if (this.disposed || this.settle !== null) return Promise.resolve('error');
        return new Promise<GuideIntroVideoResult>(resolve => {
            let settled = false;
            const finish = (result: GuideIntroVideoResult): void => {
                if (settled) return;
                settled = true;
                this.settle = null;
                this.clearTimer();
                const currentLayer = this.layer;
                const currentHandle = this.handle;
                this.layer = null;
                this.handle = null;
                safeDestroy(() => currentLayer?.destroy());
                safeDestroy(() => currentHandle?.player.destroy());
                resolve(result);
            };
            this.settle = finish;
            try {
                const handle = this.deps.createPlayer({ ...options });
                if (!handle) {
                    finish('error');
                    return;
                }
                this.handle = handle;
                if (handle.surface === 'cocos') {
                    const layer = this.deps.mountSkipLayer?.(() => this.skip()) ?? null;
                    this.layer = layer;
                }
                const timeoutMs = resolveGuideIntroTimeoutMs(options.config);
                this.timer = this.setTimeoutFn(() => finish('error'), timeoutMs);
                const playback = handle.player.play();
                Promise.resolve(playback).then(
                    result => finish(normalizeResult(result)),
                    () => finish('error'),
                );
            } catch (error) {
                console.warn('[GuideIntroVideoCoordinator] 开场视频启动失败', error);
                finish('error');
            }
        });
    }

    skip(): void {
        if (!this.settle) return;
        this.settle('skipped');
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.settle?.('error');
    }

    private clearTimer(): void {
        if (this.timer === null) return;
        const timer = this.timer;
        this.timer = null;
        this.clearTimeoutFn(timer);
    }
}

function normalizeResult(value: unknown): GuideIntroVideoResult {
    if (value === 'ended' || value === 'skipped' || value === 'error') return value;
    return 'error';
}

function safeDestroy(destroy: () => void): void {
    try {
        destroy();
    } catch (error) {
        console.warn('[GuideIntroVideoCoordinator] 释放开场视频资源失败', error);
    }
}