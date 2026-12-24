import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    resolveGuideIntroTimeoutMs,
    type GuideIntroPlayerCreateOptions,
    type GuideIntroPlayerHandle,
    type GuideIntroVideoResult,
} from '../../../core/guide/GuideIntroVideo';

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

/** 从读表到地址解析共用准备时限，播放看门狗也要扣除已消耗的时间。 */
export class GuideIntroPreparation {
    private readonly startedAt: number;
    private readonly waiters = new Set<() => void>();
    private cancelled = false;

    constructor(
        private readonly schedule: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout> =
            (handler, timeoutMs) => setTimeout(handler, timeoutMs),
        private readonly unschedule: (handle: ReturnType<typeof setTimeout>) => void =
            (handle) => clearTimeout(handle),
        private readonly now: () => number = Date.now,
    ) {
        this.startedAt = this.now();
    }

    remaining(limitMs: number): number {
        return Math.max(0, limitMs - Math.max(0, this.now() - this.startedAt));
    }

    wait<T>(request: Promise<T>, limitMs = GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS): Promise<T | undefined> {
        const budget = Math.min(limitMs, this.remaining(GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS));
        return new Promise<T | undefined>(resolve => {
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | null = null;
            const finish = (value?: T): void => {
                if (settled) return;
                settled = true;
                this.waiters.delete(cancel);
                if (timer !== null) {
                    const handle = timer;
                    timer = null;
                    this.unschedule(handle);
                }
                resolve(value);
            };
            const cancel = (): void => finish(undefined);
            // 即使已退出，仍要消费已发出请求的迟到拒绝。
            Promise.resolve(request).then(value => finish(value), cancel);
            if (this.cancelled || budget <= 0) {
                cancel();
                return;
            }
            this.waiters.add(cancel);
            timer = this.schedule(cancel, budget);
            if (settled) {
                const handle = timer;
                timer = null;
                this.unschedule(handle);
            }
        });
    }

    cancel(): void {
        this.cancelled = true;
        const waiters = [...this.waiters];
        this.waiters.clear();
        for (const cancel of waiters) cancel();
    }
}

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

    run(options: GuideIntroVideoRunOptions, timeoutMs = resolveGuideIntroTimeoutMs(options.config)): Promise<GuideIntroVideoResult> {
        if (this.disposed || this.settle !== null || timeoutMs <= 0) return Promise.resolve('error');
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
                    const layer = this.deps.mountSkipLayer?.(() => finish('skipped')) ?? null;
                    if (settled) {
                        safeDestroy(() => layer?.destroy());
                        return;
                    }
                    // 即使跳过关闭，也必须有全屏输入拦截层。
                    if (!layer) {
                        finish('error');
                        return;
                    }
                    this.layer = layer;
                }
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